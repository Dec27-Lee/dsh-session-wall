/**
 * Does the create path actually work when the Host cooperates?
 *
 * The wall's own checks all run against stubs, so a passing suite only proves
 * the wall calls `connectWorkspace` and reacts to the result. This drives the
 * real desktop build's `uiWorkspace` replacement shape — the exact signatures
 * read from `dsh-client-ui-workspace/lib/client.js` — and asserts a column
 * appears.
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
globalThis.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0)
globalThis.cancelAnimationFrame = id => clearTimeout(id)
globalThis.queueMicrotask = fn => Promise.resolve().then(fn)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = require(NM + 'react')
const { createRoot } = require(NM + 'react-dom/client')
const { act } = require(NM + 'react')

let registered
window.__ModuleLoader__ = { load({ id, factory }) { registered = { id, exports: factory(() => React) } } }
/**
 * Collect pending timers so the timeout case can fire them deliberately instead
 * of waiting the real 15 seconds.
 */
const realSetTimeout = globalThis.setTimeout
let fakeTimers = null
window.setTimeout = globalThis.setTimeout = (fn, ms, ...rest) => {
  if (fakeTimers !== null && ms >= 1000) {
    fakeTimers.push(fn)
    return 0
  }
  return realSetTimeout(fn, ms, ...rest)
}
require(path.resolve(__dirname, '../lib/client.js'))

const NO_TABS = []
const registrationList = []
const created = []
let n = 0

/**
 * Mirrors the shipped controller: `connectWorkspace` resolves to a Session id
 * and the new Session then shows up in the Sessions store.
 */
const sessions = {
  // The seeded pane needs a summary row, or it renders as a broken cell.
  ids: ['seed'],
  byId: { seed: { id: 'seed', displayTitle: '种子会话', running: false, blank: false, cwd: 'E:/a' } },
}
const ctx = {
  effect(fn) { fn() },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { registrationList.push({ options, component }); return () => {} },
    subscribe() { return () => {} },
    getVersion() { return 0 },
    entries() { return [] },
  },
  sessions: { retain(id) { return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } } },
  uiWorkspace: {
    openWorkspace() {},
    async connectWorkspace(workspaceId) {
      created.push(workspaceId)
      n += 1
      const id = 'new-' + n
      // The Host names a Session and the list picks it up; a real create does this.
      sessions.ids.push(id)
      sessions.byId[id] = { id, displayTitle: '新会话 ' + n, running: false, blank: true, cwd: 'E:/a' }
      return id
    },
    openSession() {},
  },
  sidebarRight: {
    openTabs: { subscribe: () => () => {}, getSnapshot: () => NO_TABS },
    mounted: { subscribe: () => () => {}, getSnapshot: () => undefined },
    openResource() { throw new Error('no surface') },
    openTab() { throw new Error('no surface') },
    openContent() { throw new Error('no surface') },
  },
  get() { return undefined },
}
registered.exports.apply(ctx)
const panelComponent = registrationList.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

let storeVersion = 0
const storeListeners = new Set()
const useSessions = selector => {
  // A stable primitive per call keeps React from looping.
  void storeVersion
  return selector({ ids: [...sessions.ids], byId: { ...sessions.byId }, projectionsBySession: {} })
}
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: [...sessions.ids] }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})

const panelProps = {
  useSessions,
  useWorkspaces,
  useSession: selector => selector({ blank: true, awaitingFirstTurn: false, running: false, promptAttempted: false, openState: 'open' }),
  useConversation: selector => selector({ activeTargets: new Set() }),
  SessionProvider: ({ children }) => children,
  renderSlot: () => React.createElement('div', { className: 'stub-body' }),
  renderFactorySlot: () => React.createElement('div', { className: 'stub-body' }),
  sessions: ctx.sessions,
}

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
  const click = async el => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  /**
   * Press the way a person does: pointerdown first, then click. A synthetic
   * `click` alone hides the bug where the menu closes on the press and the row
   * is gone by the time the click resolves.
   */
  const press = async el => {
    await act(async () => {
      el.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
    })
    await click(el)
  }
const settle = async () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
const wallNoticeHidden = () => {
  const el = document.querySelector('#dsh-session-wall-notice')
  if (el !== null) el.style.display = 'none'
}

const columns = () => container.querySelectorAll('.sw-col').length
/** Column count a refusal case started with. */
const refusedBaseline = { current: 0 }
const noticeText = () => {
  const el = document.querySelector('#dsh-session-wall-notice')
  return el === null || el.style.display === 'none' ? undefined : el.textContent
}

const main = async () => {
  /*
   * Start from a wall that already holds one Session: the auto-opened blank for
   * an empty wall would otherwise consume one Host call and shift every count
   * below. That auto-open is covered by empty-wall-check.
   */
  window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [['seed']] }))
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await act(async () => { await Promise.resolve() })

  console.log('0. build marker:', container.querySelector('.sw-build')?.textContent)
  if (container.querySelector('.sw-build') === undefined) throw new Error('no build marker')

  // --- create through the menu ------------------------------------------
  await click(container.querySelector('.sw-add > .sw-btn'))
  const rows = [...container.querySelectorAll('.sw-menu-row')]
  console.log('1. menu:', JSON.stringify(rows.map(r => r.querySelector('.sw-menu-title').textContent)))
  // A real press, not just a click: this is the shape that used to swallow itself.
  await press(rows[0])
  await settle()
  storeVersion += 1
  await act(async () => { await Promise.resolve() })
  console.log('2. after 新建会话 — columns:', columns(), '| cells:', container.querySelectorAll('.sw-cell').length,
    '| notice:', noticeText() ?? '(none)')
  if (created.length !== 1) throw new Error('the Host was never asked to create: ' + created.length)
  // One seeded column, one created: two.
  if (columns() !== 2) throw new Error('a successful create did not produce a column: ' + columns())
  if (noticeText() !== undefined) throw new Error('a successful create left an error notice: ' + noticeText())

  // --- split right -------------------------------------------------------
  await click(container.querySelectorAll('.sw-split')[0])
  await settle()
  storeVersion += 1
  await act(async () => { await Promise.resolve() })
  console.log('3. after 向右分裂 — columns:', columns(), '| split notice:', noticeText() ?? '(none)')
  if (columns() !== 3) throw new Error('向右分裂 did not add a column: ' + columns())

  // --- split down --------------------------------------------------------
  await click(container.querySelectorAll('.sw-split')[1])
  await settle()
  storeVersion += 1
  await act(async () => { await Promise.resolve() })
  const shape = [...container.querySelectorAll('.sw-col')].map(c => c.querySelectorAll('.sw-cell').length)
  console.log('4. after 向下分裂 — shape:', JSON.stringify(shape))
  if (shape[0] !== 2) throw new Error('向下分裂 did not stack in the first column: ' + JSON.stringify(shape))

  /*
   * --- 5: a refusal and a non-answer are both visible --------------------
   *
   * These are the two ways a click can fail to produce a column. Either must
   * say so on screen; a silent failure is what gets reported as "nothing
   * happened", and it is the harder of the two to notice from the outside.
   */
  const refuse = async (impl, label, fireTimers) => {
    const saved = ctx.uiWorkspace.connectWorkspace
    ctx.uiWorkspace.connectWorkspace = impl
    /**
     * The auto-open effect runs once per wall instance. Reset the module's
     * memory of it so this case starts from a plain wall with one seeded pane.
     */
    registrationList.length = 0
    registered.exports.apply(ctx)
    const panel = registrationList.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component
    const host = document.createElement('div')
    document.body.appendChild(host)
    const hostRoot = createRoot(host)
    wallNoticeHidden()
    fakeTimers = fireTimers ? [] : null
    // Same reason as the main case: an empty wall would auto-open a blank and
    // fire the very refusal this case is trying to attribute to the click.
    window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [['seed']] }))
    await act(async () => { hostRoot.render(React.createElement(panel, panelProps)) })
    await act(async () => { await Promise.resolve() })
    refusedBaseline.current = host.querySelectorAll('.sw-col').length
    await press(host.querySelector('.sw-add > .sw-btn'))
    await press(host.querySelectorAll('.sw-menu-row')[0])
    await settle()
    if (fireTimers) {
      const pending = fakeTimers ?? []
      fakeTimers = null
      await act(async () => { for (const fn of pending) fn() })
      await settle()
    }
    fakeTimers = null
    const shown = noticeText()
    // The wall restores its previous layout from localStorage, so the baseline
    // is whatever it started with, not zero.
    const before = refusedBaseline.current
    const after = host.querySelectorAll('.sw-col').length
    console.log('5' + label + ' — notice:', shown ?? '(none)', '| columns:', before, '->', after)
    if (shown === undefined) throw new Error('a failed create said nothing on screen' + label)
    if (after !== before) throw new Error('a failed create produced a column' + label)
    ctx.uiWorkspace.connectWorkspace = saved
    await act(async () => { hostRoot.unmount() })
    wallNoticeHidden()
  }

  await refuse(async () => { throw new Error('session create failed: agent-preset/invalid') }, ' refusal', false)
  await refuse(() => new Promise(() => {}), ' timeout', true)

  /*
   * --- 6: the Host reuses a blank that is already a pane ----------------
   *
   * `createInWorkspace` looks for a reusable blank before creating anything, so
   * "new session" can come back with a Session the wall is already showing. The
   * session cannot be added twice, but the click still has to end somewhere the
   * person can see — otherwise it reads as a dead button, which is exactly how
   * it was reported ("sometimes it is slow", meaning sometimes nothing happens).
   */
  {
    const saved = ctx.uiWorkspace.connectWorkspace
    ctx.uiWorkspace.connectWorkspace = async () => 'seed'
    registrationList.length = 0
    registered.exports.apply(ctx)
    const panel = registrationList.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component
    const host = document.createElement('div')
    document.body.appendChild(host)
    const hostRoot = createRoot(host)
    wallNoticeHidden()
    window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [['seed']] }))
    await act(async () => { hostRoot.render(React.createElement(panel, panelProps)) })
    await act(async () => { await Promise.resolve() })

    const pane = host.querySelector('.sw-cell[data-session="seed"]')
    if (pane === null) throw new Error('6: the seeded pane is missing')
    const columnsBefore = host.querySelectorAll('.sw-col').length

    await press(host.querySelector('.sw-add > .sw-btn'))
    await press(host.querySelectorAll('.sw-menu-row')[0])
    await settle()

    const pointed = host.querySelector('.sw-cell[data-session="seed"]').classList.contains('sw-point')
    const columnsAfter = host.querySelectorAll('.sw-col').length
    const shown = noticeText()
    console.log('6. reused a blank already on the wall — pointed:', pointed,
      '| notice:', shown ?? '(none)', '| columns:', columnsBefore, '->', columnsAfter)
    if (columnsAfter !== columnsBefore) throw new Error('6: the reused Session was added a second time')
    if (!pointed) throw new Error('6: the click pointed at nothing, so it reads as a dead button')
    if (shown === undefined) throw new Error('6: the click said nothing on screen')

    ctx.uiWorkspace.connectWorkspace = saved
    await act(async () => { hostRoot.unmount() })
    wallNoticeHidden()
  }

  console.log('ALL CREATE-PATH CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
