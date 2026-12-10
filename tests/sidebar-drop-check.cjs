/**
 * A Session dragged in from the sidebar lands where the blue box says it will.
 *
 * The product's own session rows already publish the Session id on the drag
 * (`ui-workspace/lib/client.js`: `dataTransfer.setData("text/plain", node.id)`),
 * so the wall is a plain drop target and the sidebar stays untouched. What has
 * to hold is that a drop reuses the internal rearrangement's zone geometry, and
 * that a Session already on the wall is moved rather than duplicated.
 *
 *   A a drop on a pane's right edge opens a column there
 *   B a drop on a pane's centre takes that pane's slot
 *   C a drop below a pane stacks it in the same column
 *   D a Session already on the wall is moved, never duplicated
 *   E a drag that ends outside the wall clears the preview and changes nothing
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

let registered
window.__ModuleLoader__ = { load({ id, factory }) { registered = { id, exports: factory(() => React) } } }
require(path.resolve('E:/Develop_E/dsh/plugin/dsh-session-wall/lib/client.js'))

const STORAGE_KEY = 'dsh-session-wall.v1'
const NO_TABS = []
const registrations = []

const ctx = {
  effect(fn) { fn(); return () => {} },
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
    async connectWorkspace() { return 'blank' },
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
const panelComponent = registrations
  .find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

const rows = {
  a: { id: 'a', displayTitle: '格 a', running: false, blank: false, cwd: 'E:/a' },
  b: { id: 'b', displayTitle: '格 b', running: false, blank: false, cwd: 'E:/a' },
  c: { id: 'c', displayTitle: '格 c', running: false, blank: false, cwd: 'E:/a' },
  x: { id: 'x', displayTitle: '外来 x', running: false, blank: false, cwd: 'E:/a' },
}
const useSessions = selector => selector({ ids: Object.keys(rows), byId: rows })
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ['a', 'b', 'c'] }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})

const container = document.createElement('div')
document.body.appendChild(container)
const settle = async () => act(async () => {
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
})
const paneIds = () => [...container.querySelectorAll('.sw-cell')].map(el => el.getAttribute('data-session'))
const dropBox = () => container.querySelector('.sw-drop')

const CELL_BOX = { left: 0, top: 0, width: 600, height: 400 }

/**
 * `elementFromPoint` needs layout happy-dom does not compute, so the hit test is
 * aimed at a pane. Everything downstream — the zone, the preview rectangle, the
 * layout edit — is the real code under test.
 */
function aimAt(id) {
  const node = container.querySelector(`[data-session="${id}"]`)
  if (node === null) return null
  node.getBoundingClientRect = () => ({ ...CELL_BOX, right: CELL_BOX.width, bottom: CELL_BOX.height, x: 0, y: 0 })
  document.elementFromPoint = () => node
  return node
}

/** A drag that carries a Session id, the way a sidebar row publishes one. */
function dragEvent(type, sessionId, x, y) {
  const event = new window.Event(type, { bubbles: true, cancelable: true })
  const dataTransfer = new window.DataTransfer()
  if (sessionId !== undefined) dataTransfer.setData('text/plain', sessionId)
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  Object.defineProperty(event, 'clientX', { value: x })
  Object.defineProperty(event, 'clientY', { value: y })
  return event
}

async function dragOver(sessionId, id, x, y) {
  aimAt(id)
  const event = dragEvent('dragover', sessionId, x, y)
  await act(async () => { document.dispatchEvent(event) })
  return event
}

async function drop(sessionId, id, x, y) {
  aimAt(id)
  await act(async () => {
    document.dispatchEvent(dragEvent('dragover', sessionId, x, y))
    document.dispatchEvent(dragEvent('drop', sessionId, x, y))
  })
}

const panelProps = {
  sessions: ctx.sessions,
  renderSlot: () => React.createElement('div', { className: 'stub-body' }),
  renderFactorySlot: () => React.createElement('div', { className: 'stub-body' }),
  SessionProvider: ({ children }) => children,
  useSessions,
  useWorkspaces,
  useSession: selector => selector({ blank: false, awaitingFirstTurn: false, running: false, promptAttempted: false, openState: 'open' }),
  useConversation: selector => selector({ activeTargets: new Set() }),
  openWorkspace() {},
}

async function mount(columns) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns }))
  container.innerHTML = ''
  const root = createRoot(container)
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await settle()
  /*
   * happy-dom computes no layout, so the grid would report a zero rect and the
   * drop-target bounds check would reject every point. Give it the box the
   * stubbed panes live in.
   */
  const grid = container.querySelector('.sw-grid')
  if (grid !== null) {
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, x: 0, y: 0 })
  }
  return root
}

const main = async () => {
  // --- A0: a drag that carries no Session is not ours
  //
  // Dropping a file or a link over the wall must not draw a preview, and the
  // drag must be left alone rather than claimed with preventDefault.
  let root = await mount([['a'], ['b']])
  const foreign = await dragOver(undefined, 'a', 580, 200)
  console.log('A0. preview for a drag with no Session:', dropBox() === null ? 'none' : 'drawn')
  if (dropBox() !== null) throw new Error('A0: a drag with no Session drew a preview')
  if (foreign.defaultPrevented) throw new Error('A0: a drag with no Session was claimed by the wall')

  // --- A0b: our own drag IS claimed, which is what lets the browser drop
  const ours = await dragOver('x', 'a', 580, 200)
  console.log('A0b. our drag claimed:', ours.defaultPrevented)
  if (!ours.defaultPrevented) throw new Error('A0b: the wall did not accept the drop, so no drop would fire')
  await act(async () => { document.dispatchEvent(dragEvent('dragend', 'x', 0, 0)) })
  await settle()
  await act(async () => { root.unmount() })

  // --- A: a drop on a pane's right edge opens a column there
  root = await mount([['a'], ['b']])
  console.log('start panes:', JSON.stringify(paneIds()))
  await dragOver('x', 'a', 580, 200)
  const preview = dropBox()
  if (preview === null) throw new Error('A: hovering a pane showed no preview')
  const zone = preview.getAttribute('data-zone')
  console.log('A. preview zone at the right edge:', zone)
  if (zone !== 'right') throw new Error(`A: preview zone ${zone}, wanted right`)
  await drop('x', 'a', 580, 200)
  await settle()
  const afterA = paneIds().join(',')
  console.log('A. panes after the drop:', afterA)
  if (afterA !== 'a,x,b') throw new Error(`A: panes ${afterA}, wanted a,x,b`)
  if (dropBox() !== null) throw new Error('A: the preview stayed after the drop')
  await act(async () => { root.unmount() })

  // --- B: a drop on a pane's centre takes that pane's slot
  root = await mount([['a'], ['b']])
  await drop('x', 'b', 300, 200)
  await settle()
  const afterB = paneIds().join(',')
  console.log('B. panes after a centre drop on "b":', afterB)
  if (afterB !== 'a,x') throw new Error(`B: panes ${afterB}, wanted a,x (b took the slot back to the sidebar)`)
  await act(async () => { root.unmount() })

  // --- C: a drop below a pane stacks it in the same column
  root = await mount([['a', 'b']])
  await drop('x', 'a', 300, 380)
  await settle()
  const afterC = paneIds().join(',')
  console.log('C. panes after a drop below "a":', afterC)
  if (afterC !== 'a,x,b') throw new Error(`C: panes ${afterC}, wanted a,x,b`)
  await act(async () => { root.unmount() })

  // --- D: a Session already on the wall is moved, never duplicated
  root = await mount([['a'], ['b']])
  await drop('b', 'a', 580, 200)
  await settle()
  const afterD = paneIds()
  console.log('D. panes after dragging "b" beside "a":', afterD.join(','))
  if (afterD.filter(id => id === 'b').length !== 1) {
    throw new Error(`D: "b" appears ${afterD.filter(id => id === 'b').length} times`)
  }
  if (afterD.join(',') !== 'a,b') throw new Error(`D: panes ${afterD}, wanted a,b`)
  await act(async () => { root.unmount() })

  // --- E: a drag that ends outside changes nothing
  root = await mount([['a'], ['b']])
  await dragOver('x', 'a', 580, 200)
  if (dropBox() === null) throw new Error('E: no preview to clear')
  await act(async () => { document.dispatchEvent(dragEvent('dragend', 'x', 0, 0)) })
  await settle()
  const afterE = paneIds().join(',')
  console.log('E. panes after a cancelled drag:', afterE)
  if (afterE !== 'a,b') throw new Error(`E: panes ${afterE}, wanted the original a,b`)
  if (dropBox() !== null) throw new Error('E: the preview stayed after a cancelled drag')
  await act(async () => { root.unmount() })

  // --- F: leaving the wall and releasing outside must change nothing
  //
  // The pointer can leave the wall and let go anywhere — the sidebar, the
  // composer, the desktop. The last zone seen inside must not survive that.
  root = await mount([['a'], ['b']])
  await dragOver('x', 'a', 580, 200)
  if (dropBox() === null) throw new Error('F: no preview to clear')
  const outside = await dragOver('x', 'a', 2000, 200)
  console.log('F. preview after leaving the wall:', dropBox() === null ? 'cleared' : 'still drawn')
  if (dropBox() !== null) throw new Error('F: the preview survived the pointer leaving the wall')
  if (outside.defaultPrevented) throw new Error('F: the wall claimed a drag outside itself')
  await act(async () => { document.dispatchEvent(dragEvent('drop', 'x', 2000, 200)) })
  await settle()
  const afterF = paneIds().join(',')
  console.log('F. panes after releasing outside:', afterF)
  if (afterF !== 'a,b') throw new Error(`F: releasing outside changed the wall: ${afterF}`)
  await act(async () => { root.unmount() })

  // --- F2: a drop that lands outside without a preceding outside `dragover`
  //
  // `dragover` is throttled, so the drop can arrive on the same tick as the move
  // that left the wall. The drop itself has to check where it is.
  root = await mount([['a'], ['b']])
  await dragOver('x', 'a', 580, 200)
  await act(async () => { document.dispatchEvent(dragEvent('drop', 'x', 2000, 200)) })
  await settle()
  const afterF2 = paneIds().join(',')
  console.log('F2. panes after a drop outside with no outside dragover:', afterF2)
  if (afterF2 !== 'a,b') throw new Error(`F2: a drop outside still rearranged the wall: ${afterF2}`)
  await act(async () => { root.unmount() })

  console.log('ALL SIDEBAR-DROP CHECKS PASSED')
}

main().catch(error => {
  console.error('FAILED:', error.message)
  process.exit(1)
})
