/**
 * Switching a pane's Workspace must not leave the wall.
 *
 * The shipped composer changes a blank Session's Workspace through
 * `openWorkspace`, which creates a Session and then sets the panel selection to
 * "conversation" so that Session is shown. With the wall on screen that throws the
 * grid away — the person was picking a folder, not leaving.
 *
 * The wall cannot patch `layout.selectPanel` (the service `ctx.get` returns is a
 * read-only Proxy), so it watches `panelInfo` — the store the main panel actually
 * renders from — and re-selects itself.
 *
 *   A a selection change away from the wall restores the wall
 *   B a deliberate handover is allowed to leave, once
 *   C with the wall unmounted, nothing is restored
 *   D the subscription is dropped on teardown
 *
 * Note on coverage: the `disposed || wallVisible.count === 0` pair in the restore
 * has no mutation of its own. Unmounting sets both in the same pass, so dropping
 * either half is still blocked by the other and the check cannot see the
 * difference — a mutation there stayed green and was removed rather than kept as
 * a check that proves nothing. The behaviour it guards (no restore once the wall
 * is gone) is covered by case C.
 *
 * The same applies to the ordering that caused the reported bug: re-reading
 * `wallVisible.count` inside the deferred task. In a browser the selection change
 * unmounts the panel before that task runs, so the count is already zero; here the
 * unmount is driven by `act()` and lands after it, so the mutation stays green.
 * That defect cannot be locked by these checks — it was found and fixed against
 * the live GUI, where the wall stayed on screen only after the count was read
 * once, synchronously.
 */
const path = require('node:path')
const NM = path.resolve(__dirname, '../node_modules') + '/'
const { Window } = require(path.resolve(__dirname, '../node_modules/happy-dom'))

const window = new Window({ url: 'http://localhost/' })
globalThis.window = window
globalThis.document = window.document
globalThis.navigator = window.navigator
globalThis.HTMLElement = window.HTMLElement
globalThis.Element = window.Element
globalThis.Node = window.Node
globalThis.MutationObserver = window.MutationObserver
globalThis.getComputedStyle = window.getComputedStyle.bind(window)
globalThis.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0)
globalThis.cancelAnimationFrame = id => clearTimeout(id)
globalThis.queueMicrotask = fn => Promise.resolve().then(fn)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = require(NM + 'react')
const { createRoot } = require(NM + 'react-dom/client')
const { act } = require(NM + 'react')

let registered
window.__ModuleLoader__ = { load({ id, factory }) { registered = { id, exports: factory(() => React) } } }
require(path.resolve(__dirname, '../lib/client.js'))

const STORAGE_KEY = 'dsh-session-wall.v1'
/** The plugin's handover window, mirrored so case B can outwait it. */
const HANDOVER_WINDOW_MS = 1000
const NO_TABS = []
const registrations = []
const cleanups = []
/** Every `selectPanel` call, in order. */
const selections = []
/*
 * The store the main panel renders from. A real snapshot store, because the wall
 * subscribes to it and the check has to drive it the way the product does.
 */
const panelInfo = (() => {
  let snapshot = { activePanelId: null }
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Set the selection the way `layout.selectPanel` does. */
    set(panelId) {
      snapshot = { ...snapshot, activePanelId: panelId }
      for (const listener of [...listeners]) listener()
    },
    listeners,
  }
})()
const layout = {
  panelInfo,
  selectPanel(panelId) {
    selections.push(panelId)
    panelInfo.set(panelId)
    /*
     * What React would render after this call settles. A non-wall value here means
     * the `main` slot swapped entries — i.e. the wall unmounted and every pane
     * inside it lost its state. Recorded so the check can prove that never happens.
     */
    rendered.push(panelInfo.getSnapshot().activePanelId)
  },
}
/** The panel id the UI would have rendered after each `selectPanel` settled. */
const rendered = []
/** Sessions the `↗` button asked the product to show. */
const shownSessions = []
/** The shipped method, before anything wraps it. */
const originalSelectPanel = layout.selectPanel
const ctx = {
  effect(fn) {
    const dispose = fn()
    if (typeof dispose === 'function') cleanups.push(dispose)
    return dispose
  },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { registrations.push({ options, component }); return () => {} },
    subscribe() { return () => {} },
    getVersion() { return 0 },
    entries() { return [] },
  },
  sessions: { retain(id) { return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } } },
  uiWorkspace: {
    openWorkspace() {},
    async connectWorkspace() { return 'unused' },
    openSession(id) { shownSessions.push(id) },
  },
  sidebarRight: {
    openTabs: { subscribe: () => () => {}, getSnapshot: () => NO_TABS },
    mounted: { subscribe: () => () => {}, getSnapshot: () => undefined },
    openResource() { throw new Error('no surface') },
    openTab() { throw new Error('no surface') },
    openContent() { throw new Error('no surface') },
  },
  get(name) { return name === 'layout' ? layout : undefined },
}
registered.exports.apply(ctx)
const panelComponent = registrations.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

const ids = ['a']
const rows = { a: { id: 'a', displayTitle: '格 a', running: false, blank: false, cwd: 'E:/a' } }
const useSessions = selector => selector({ ids, byId: rows, projectionsBySession: {} })
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ids }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})
const panelProps = {
  sessions: ctx.sessions,
  renderSlot: () => React.createElement('div', { className: 'stub-body' }),
  renderFactorySlot: () => React.createElement('div', { className: 'stub-body' }),
  SessionProvider: ({ children }) => children,
  useSessions,
  useWorkspaces,
  openWorkspace() {},
}

const container = document.createElement('div')
document.body.appendChild(container)
let root
/**
 * Let the restore task run.
 *
 * The wall restores from a macrotask, so promise ticks are not enough to observe
 * it — and a check that observes too early would pass on a build that never
 * restores at all.
 */
const afterRestore = async () => act(async () => {
  await new Promise(resolve => setTimeout(resolve, 0))
  for (let tick = 0; tick < 4; tick += 1) await Promise.resolve()
})

/** Press inside a pane: the person working in the wall. */
const pressPane = () => act(async () => {
  const pane = container.querySelector('.sw-cell')
  if (pane === null) throw new Error('the wall rendered no pane to press in')
  pane.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
})

/**
 * Press outside the wall: a sidebar row, the folder tree, the composer.
 *
 * The target only has to sit outside `.sw-root`; the wall reads the press by
 * asking whether it landed inside itself.
 */
const pressOutside = () => act(async () => {
  document.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
})

const main = async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a']] }))
  root = createRoot(container)
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await afterRestore()

  /*
   * --- A: a reveal elsewhere brings the wall back -----------------------
   *
   * This is the reported case: changing the Workspace creates a Session and
   * selects the conversation, which would unmount the wall.
   */
  /*
   * The person has to have pressed in the pane for this to count as "inside" —
   * that is exactly the reported gesture (open the Workspace menu in a pane, pick
   * a folder). Without it the navigation is a sidebar click and must be left
   * alone, which case E covers.
   */
  await pressPane()
  selections.length = 0
  rendered.length = 0
  layout.selectPanel(null)
  await afterRestore()
  console.log('A. selections after the reveal:', JSON.stringify(selections))
  if (selections[selections.length - 1] !== 'session-wall') {
    throw new Error('the wall was not restored after a reveal: ' + JSON.stringify(selections))
  }
  /*
   * The point of the synchronous restore: the wall must never be observed away
   * from itself. If it were, the slot would swap entries and every pane would
   * reload — the flash the person reported.
   */
  console.log('   rendered after each step:', JSON.stringify(rendered))
  if (rendered.length === 0 || rendered.some(id => id !== 'session-wall')) {
    throw new Error('the wall was observed away from itself, so the panes reloaded: ' + JSON.stringify(rendered))
  }
  if (panelInfo.getSnapshot().activePanelId !== 'session-wall') {
    throw new Error('the panel selection did not end on the wall: ' + panelInfo.getSnapshot().activePanelId)
  }

  /*
   * --- B: a deliberate handover may leave, with its follow-up -----------
   *
   * The ↗ button and a file link both ask for the conversation on purpose, and
   * mark it. Showing that Session runs two navigations — the reveal, then the one
   * that settles the panel — and both belong to the handover. Letting only the
   * first through left the sidebar showing the right file while the person stayed
   * on the wall.
   */
  const wallReturn = registered.exports.__wallReturnForTests
  if (wallReturn === undefined) throw new Error('the handover mark is not exposed for the check')
  wallReturn.set('sess-handover')
  /*
   * And the handover starts from inside a pane too (that is what ↗ is), so the
   * press says "inside" — the leave must be allowed on the mark alone.
   */
  await pressPane()
  selections.length = 0
  layout.selectPanel('conversation')
  await afterRestore()
  if (selections.length !== 1 || selections[0] !== 'conversation') {
    throw new Error('a deliberate handover was overridden: ' + JSON.stringify(selections))
  }
  /*
   * The follow-up navigation: it must be allowed too, or the panel never settles
   * on the conversation the handover asked for.
   */
  layout.selectPanel(null)
  await afterRestore()
  console.log('B. selections after a marked handover and its follow-up:', JSON.stringify(selections))
  if (selections.length !== 2 || selections[1] !== null) {
    throw new Error('the handover follow-up was dragged back to the wall: ' + JSON.stringify(selections))
  }
  /*
   * The window closes, so the wall comes back on the next reveal. That is the
   * difference between a guard and a permanent off switch.
   */
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, HANDOVER_WINDOW_MS + 50))
  })
  await pressPane()
  selections.length = 0
  layout.selectPanel(null)
  await afterRestore()
  console.log('   selections after the next reveal:', JSON.stringify(selections))
  if (selections[selections.length - 1] !== 'session-wall') {
    throw new Error('the handover mark was not consumed, so the guard stayed off')
  }
  /*
   * The mark itself must still be readable: the way-back button renders only for
   * the Session a handover opened, and closing the guard window by clearing the
   * mark is what made that button disappear.
   */
  const stillMarked = wallReturn.get()
  console.log('   handover mark after the window closed:', stillMarked)
  if (stillMarked !== 'sess-handover') {
    throw new Error('closing the guard window erased the mark the way-back button needs: ' + stillMarked)
  }

  /*
   * --- E: a navigation that began outside the wall is left alone --------
   *
   * Clicking a conversation in the sidebar also ends in `selectPanel(null)`, and
   * that one asks to leave. Only a navigation that grew out of a press inside the
   * wall is kept in — otherwise the sidebar would feel like it does not work.
   */
  await pressOutside()
  selections.length = 0
  layout.selectPanel(null)
  await afterRestore()
  console.log('E. selections after an outside press:', JSON.stringify(selections))
  if (selections.length !== 1) {
    throw new Error('a sidebar navigation was dragged back into the wall: ' + JSON.stringify(selections))
  }

  /*
   * --- G: a pane pressed just before an outside click still leaves ------
   *
   * This is the reported bug. Picking a pane and then clicking a Session in the
   * sidebar is one continuous motion that takes well under three seconds; the old
   * guard measured a clock instead of the press, so that second click read as
   * "inside" and a pane was swapped for a Session the person only asked to open.
   *
   * No delay between the two presses on purpose: the whole point is that the
   * interval must not matter.
   */
  await pressPane()
  await pressOutside()
  selections.length = 0
  layout.selectPanel(null)
  await afterRestore()
  console.log('G. selections after pane press then an immediate outside press:', JSON.stringify(selections))
  if (selections.length !== 1) {
    throw new Error('a sidebar click right after touching a pane was dragged back: ' + JSON.stringify(selections))
  }
  if (panelInfo.getSnapshot().activePanelId === 'session-wall') {
    throw new Error('the wall stayed in front after a sidebar click')
  }
  /*
   * And nothing was queued for a pane: the outside click must not have handed that
   * Session to the wall either, or the grid changes as soon as the wall is back.
   */
  console.log('   pane layout after G:', JSON.stringify(
    [...container.querySelectorAll('.sw-cell')].map(el => el.getAttribute('data-session')),
  ))

  /*
   * --- F: a selection that already is the wall does not re-select ---------
   *
   * Without this the restore answers its own write: selecting the wall publishes
   * a selection change, which schedules another restore, forever. The store is
   * the only thing being written, so the loop is invisible until the tab locks up.
   */
  await pressPane()
  selections.length = 0
  panelInfo.set('session-wall')
  await afterRestore()
  console.log('F. selections when the wall is already active:', JSON.stringify(selections))
  if (selections.length !== 0) {
    throw new Error('the restore answered its own write: ' + JSON.stringify(selections))
  }

  /*
   * --- H: the ↗ button announces itself like a link ---------------------
   *
   * ↗ is a deliberate departure, so it must set the handover mark. Without it the
   * guard read it as an accidental navigation and put the wall straight back, and
   * the button looked dead.
   */
  selections.length = 0
  shownSessions.length = 0
  const opener = container.querySelector('.sw-cell .sw-open')
  if (opener === null) throw new Error('the pane has no ↗ button to press')
  await act(async () => {
    opener.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  await act(async () => {
    opener.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await afterRestore()
  console.log('H. sessions shown by ↗:', JSON.stringify(shownSessions), '| mark:', wallReturn.get())
  if (shownSessions.length !== 1) {
    throw new Error('↗ did not ask the product to show the Session: ' + JSON.stringify(shownSessions))
  }
  if (wallReturn.get() !== shownSessions[0]) {
    throw new Error('↗ left no handover mark, so the guard drags the person back')
  }

  /*
   * --- I: opening the same Session again is a new trip -------------------
   *
   * This is the reported bug: jump to the session, come back with 「会话墙」,
   * click the same file again — and nothing happened, because the mark was already
   * set to that id and `set` returned early without reopening the window.
   */
  wallReturn.set('sess-same')                    // first trip
  if (wallReturn.claimHandover() !== true) throw new Error('the first trip was not allowed')
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, HANDOVER_WINDOW_MS + 50))
  })
  if (wallReturn.claimHandover() !== false) throw new Error('the window did not close')
  wallReturn.set('sess-same')                    // second trip, same Session
  const reopened = wallReturn.claimHandover() === true
  console.log('I. the same handover reopened its window:', reopened)
  if (!reopened) {
    throw new Error('a second trip to the same Session was dragged back')
  }

  /*
   * --- C: with the wall gone, nothing is restored -----------------------
   *
   * Otherwise every conversation opened from anywhere would bounce back.
   */
  await act(async () => { root.unmount() })
  await afterRestore()
  selections.length = 0
  layout.selectPanel(null)
  await afterRestore()
  console.log('C. selections with the wall closed:', JSON.stringify(selections))
  if (selections.length !== 1) {
    throw new Error('the wall interfered while closed: ' + JSON.stringify(selections))
  }

  /*
   * --- D: teardown drops the subscription -------------------------------
   *
   * A listener left on a shared store is a leak, and it would outlive the plugin.
   */
  for (const dispose of cleanups) dispose()
  console.log('D. subscribers left on panelInfo:', panelInfo.listeners.size)
  if (panelInfo.listeners.size !== 0) {
    throw new Error('the wall left a listener on the shared panel store')
  }
  if (layout.selectPanel !== originalSelectPanel) {
    throw new Error('the wall replaced the shared selectPanel')
  }

  console.log('ALL WORKSPACE-SWITCH CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
