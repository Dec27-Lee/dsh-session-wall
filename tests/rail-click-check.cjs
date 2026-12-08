/**
 * Clicking a file link or a link on the wall hands the request to the real
 * Session, then replays it in the shipped Sidebar.
 *
 * Why hand over instead of drawing the surface in the cell: the shipped Sidebar
 * adopts a Session's store only for the Session the page-wide column shows, so
 * a write aimed at a cell can never land there (`actionsFor` -> undefined, every
 * write a silent no-op). The wall therefore opens that Session for real, and
 * replays the same call once `mounted` names it.
 *
 * Checked here:
 *   A the wall opens one cell and offers no rail of its own
 *   B a file click asks the product to show that Session (the real one)
 *   C the request is NOT replayed before the Sidebar has that surface
 *   D once `mounted` names the Session, the exact call is replayed once
 *   E a browser link with no Session targets the last-touched cell
 *   F a foreign Session's file is not attributed to this cell
 *   G with the wall off screen the product's own write runs untouched
 */
const path = require('node:path')
const NM = 'E:/Develop_E/tt/tt-design-space-ai/node_modules/'
const { Window } = require('E:/Develop_E/dsh/plugin/dsh-session-wall/node_modules/happy-dom')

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

process.on('unhandledRejection', reason => {
  console.error('UNHANDLED REJECTION:', reason && reason.stack ? reason.stack.split('\n').slice(0, 4).join('\n') : reason)
})

let registered
window.__ModuleLoader__ = { load({ id, factory }) { registered = { id, exports: factory(() => React) } } }
require(path.resolve('E:/Develop_E/dsh/plugin/dsh-session-wall/lib/client.js'))

const SESSION = 's1'
const NO_TABS = []
const openTabs = { subscribe: () => () => {}, getSnapshot: () => NO_TABS }

/** The shipped Sidebar's `mounted` store: a real subscribable snapshot. */
const mountedListeners = new Set()
let mountedValue
const mounted = {
  subscribe(listener) {
    mountedListeners.add(listener)
    return () => mountedListeners.delete(listener)
  },
  getSnapshot: () => mountedValue,
}
const setMounted = (value) => {
  mountedValue = value
  for (const listener of mountedListeners) listener()
}

/** Every write that reached the shipped controller. */
const shippedWrites = []
const sidebarRight = {
  openTabs,
  mounted,
  openResource(address, options) {
    shippedWrites.push({ name: 'openResource', address, options })
    if (mountedValue === undefined) throw new Error('sidebarRight: no session surface is mounted')
  },
  openTab(kind, options) {
    shippedWrites.push({ name: 'openTab', kind, options })
    if (mountedValue === undefined) throw new Error('sidebarRight: no session surface is mounted')
  },
  openContent() {
    shippedWrites.push({ name: 'openContent' })
    if (mountedValue === undefined) throw new Error('sidebarRight: no session surface is mounted')
  },
}

/** Sessions the wall asked the product to show. */
const shown = []
const readPaths = []
const filesFace = {
  read(sessionId, filePath) {
    readPaths.push({ sessionId, filePath })
    return Promise.resolve({ ok: true, value: { offset: 1, text: 'body', lines: 1, eof: true } })
  },
}

const registrations = []
const ctx = {
  effect(fn) { fn() },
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
    connectWorkspace: async () => 'x',
    openSession(sessionId) { shown.push(sessionId) },
  },
  sidebarRight,
  get(name) { return name === 'remote.workspaceFiles' ? filesFace : undefined },
}
registered.exports.apply(ctx)

const panel = registrations.find(r => r.options.name === 'main' && r.options.key === 'session-wall')
const sessionRow = { id: SESSION, displayTitle: '会话一', running: false, blank: false, cwd: 'E:/a' }
const useSessions = selector => selector({ ids: [SESSION], byId: { [SESSION]: sessionRow } })
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: [SESSION] }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})

const panelProps = {
  useSessions,
  useWorkspaces,
  useSession: selector => selector({ blank: false, awaitingFirstTurn: false, running: false, promptAttempted: false, openState: 'open' }),
  useConversation: selector => selector({ activeTargets: new Set() }),
  SessionProvider: ({ children }) => children,
  renderSlot: () => React.createElement('div', { className: 'stub-body' }),
  renderFactorySlot: () => React.createElement('div', { className: 'stub-body' }),
  sessions: ctx.sessions,
  openTabs,
}

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)

const main = async () => {
  await act(async () => { root.render(React.createElement(panel.component, panelProps)) })
  await act(async () => { await Promise.resolve() })

  const add = [...container.querySelectorAll('.sw-add > .sw-btn')][0]
  await act(async () => { add.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  const openPicker = [...container.querySelectorAll('.sw-menu-row')][1]
  await act(async () => { openPicker.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  const pick = [...container.querySelectorAll('.sw-pick-row')][0]
  await act(async () => { pick.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  const close = [...container.querySelectorAll('.sw-modal-foot button')].find(b => b.textContent.trim() === '关闭')
  await act(async () => { close.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })

  console.log('A. cells:', container.querySelectorAll('.sw-cell').length,
    '| open buttons:', container.querySelectorAll('.sw-open').length)
  if (container.querySelectorAll('.sw-cell').length !== 1) throw new Error('the wall did not mount one cell')

  // --- B: a file click asks the product to show that Session --------------
  const address = 'dsh-resource://file/session/' + SESSION + '/src/clicked.ts'
  let threw = false
  try {
    await act(async () => { sidebarRight.openResource(address) })
  } catch (error) {
    threw = true
  }
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  console.log('B. threw to the caller:', threw, '| sessions asked to show:', JSON.stringify(shown))
  if (threw) throw new Error('the click escaped as an error instead of handing over')
  if (shown.length !== 1 || shown[0] !== SESSION) {
    throw new Error('the wall did not open the real Session for the click: ' + JSON.stringify(shown))
  }

  // --- C: nothing is replayed before the Sidebar has a surface -----------
  console.log('C. shipped writes before the surface exists:', shippedWrites.length)
  if (shippedWrites.length !== 0) {
    throw new Error('the request was replayed with no Sidebar surface: ' + JSON.stringify(shippedWrites))
  }

  // --- D: once the Session is on screen, replay exactly once -------------
  await act(async () => { setMounted(SESSION) })
  await act(async () => { await Promise.resolve() })
  console.log('D. shipped writes after the surface appeared:', JSON.stringify(shippedWrites))
  if (shippedWrites.length !== 1) {
    throw new Error('expected exactly one replay, got ' + shippedWrites.length)
  }
  const replay = shippedWrites[0]
  if (replay.name !== 'openResource' || replay.address !== address) {
    throw new Error('the replay did not carry the original request: ' + JSON.stringify(replay))
  }
  // A second mount flip must not replay again.
  await act(async () => { setMounted(undefined) })
  await act(async () => { setMounted(SESSION) })
  console.log('   after another mount flip, writes:', shippedWrites.length)
  if (shippedWrites.length !== 1) throw new Error('the request was replayed more than once')

  // --- E: a browser link with no Session targets the last-touched cell ---
  await act(async () => { setMounted(undefined) })
  await act(async () => {
    container.querySelector('.sw-cell').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  const beforeLink = shippedWrites.length
  await act(async () => {
    sidebarRight.openTab('browser', { params: { url: 'https://example.com/doc' } })
  })
  await act(async () => { await Promise.resolve() })
  console.log('E. sessions asked to show after the browser link:', JSON.stringify(shown))
  if (shown[shown.length - 1] !== SESSION) {
    throw new Error('the browser link did not target the touched cell')
  }
  if (shippedWrites.length !== beforeLink) {
    throw new Error('the browser link was replayed with no surface')
  }
  await act(async () => { setMounted(SESSION) })
  await act(async () => { await Promise.resolve() })
  const browserReplay = shippedWrites[shippedWrites.length - 1]
  console.log('   replayed:', JSON.stringify(browserReplay))
  if (browserReplay.name !== 'openTab' || browserReplay.kind !== 'browser'
    || browserReplay.options?.params?.url !== 'https://example.com/doc') {
    throw new Error('the browser replay did not carry the URL: ' + JSON.stringify(browserReplay))
  }

  /*
   * --- E2: the change card's review address is handed over too -----------
   *
   * "已编辑 N 个文件" opens a turn review at
   * `dsh-resource://changes-review/session/<id>/<seq>/<turn>`, not a file
   * address. Recognising only the `file` type left this click doing nothing on
   * the wall while an ordinary file link worked — so the exact address is
   * driven here.
   */
  await act(async () => { setMounted(undefined) })
  const showCountBeforeReview = shown.length
  const writesBeforeReview = shippedWrites.length
  const reviewAddress = 'dsh-resource://changes-review/session/' + SESSION + '/7/3'
  let reviewThrew = false
  try {
    await act(async () => { sidebarRight.openResource(reviewAddress, { params: { index: 0 } }) })
  } catch (error) {
    reviewThrew = true
  }
  await act(async () => { await Promise.resolve() })
  console.log('E2. review click threw:', reviewThrew,
    '| sessions asked to show:', JSON.stringify(shown.slice(showCountBeforeReview)),
    '| writes before surface:', shippedWrites.length - writesBeforeReview)
  if (reviewThrew) throw new Error('the review click escaped as an error')
  if (shown.length === showCountBeforeReview) {
    throw new Error('the change card click did not open the real Session')
  }
  if (shown[shown.length - 1] !== SESSION) {
    throw new Error('the review address was attributed to the wrong Session')
  }
  if (shippedWrites.length !== writesBeforeReview) {
    throw new Error('the review click was replayed with no Sidebar surface')
  }
  await act(async () => { setMounted(SESSION) })
  await act(async () => { await Promise.resolve() })
  const reviewReplay = shippedWrites[shippedWrites.length - 1]
  console.log('   replayed:', JSON.stringify(reviewReplay))
  if (reviewReplay.name !== 'openResource' || reviewReplay.address !== reviewAddress) {
    throw new Error('the review replay did not carry the original address: ' + JSON.stringify(reviewReplay))
  }
  if (reviewReplay.options?.params?.index !== 0) {
    throw new Error('the review replay dropped its navigation parameters')
  }

  // --- F: a foreign Session's file is not shown in this cell -------------
  await act(async () => { setMounted(undefined) })
  const showCount = shown.length
  await act(async () => {
    sidebarRight.openResource('dsh-resource://file/session/other-session/src/x.ts')
  })
  await act(async () => { await Promise.resolve() })
  console.log('F. shown after a foreign address:', JSON.stringify(shown.slice(showCount)))
  if (shown.length === showCount) {
    throw new Error('a foreign address was dropped instead of handed over')
  }
  if (shown[shown.length - 1] !== 'other-session') {
    throw new Error('the foreign address was attributed to the wrong Session')
  }

  // --- G: with the wall off screen the product's write runs untouched ----
  await act(async () => { root.unmount() })
  await act(async () => { setMounted(SESSION) })
  const before = shippedWrites.length
  const shownBefore = shown.length
  sidebarRight.openResource('dsh-resource://file/session/' + SESSION + '/src/after.ts')
  console.log('G. writes after the wall left the screen:', shippedWrites.length - before,
    '| sessions asked to show:', shown.length - shownBefore)
  if (shippedWrites.length === before) {
    throw new Error('the guard kept intercepting after the wall left the screen')
  }
  /*
   * The handover and the shipped write both end in a Sidebar write, so counting
   * writes alone cannot tell them apart. Opening the Session is what only the
   * handover does: with the wall gone, nothing may navigate.
   */
  if (shown.length !== shownBefore) {
    throw new Error('the guard navigated away even though the wall had left the screen')
  }

  console.log('ALL CLICK HANDOVER CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
