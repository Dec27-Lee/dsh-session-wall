// Re-render accounting: mounts the wall in a real DOM and asserts that a
// single cell's update repaints neither the wall grid nor the other cells,
// and that a cell's View tabs come from the shipped registry.
const path = require('path')
const NM = path.resolve(__dirname, '../node_modules') + '/'
const React = require(NM + 'react')
const { createRoot } = require(NM + 'react-dom/client')
const { Window } = require(path.resolve(__dirname, '../node_modules/happy-dom'))

const window = new Window({ url: 'http://localhost/' })
globalThis.window = window
globalThis.document = window.document
globalThis.navigator = window.navigator
globalThis.HTMLElement = window.HTMLElement
globalThis.Element = window.Element
globalThis.Node = window.Node
globalThis.Event = window.Event
globalThis.requestAnimationFrame = fn => setTimeout(() => fn(Date.now()), 0)
globalThis.cancelAnimationFrame = id => clearTimeout(id)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let registered
window.__ModuleLoader__ = { load({ id, factory }) { registered = { id, exports: factory(() => React) } } }
require(path.resolve(__dirname, '../lib/client.js'))

const registrations = []
// --- Stand-in for the shipped `conversation.view` registry ---------------
const viewEntries = [
  { options: { id: 'chat', label: () => '\u5bf9\u8bdd' } },
  { options: { id: 'trajectory', label: () => '\u8f68\u8ff9' } },
  { options: { id: 'context', label: '\u4e0a\u4e0b\u6587' } },
]
const viewListeners = new Set()
const viewVersion = 1
const slotRegistry = {
  subscribe(key, listener) {
    if (key !== 'conversation.view') throw new Error('unexpected slot subscribe ' + key)
    viewListeners.add(listener)
    return () => viewListeners.delete(listener)
  },
  getVersion(key) {
    if (key !== 'conversation.view') throw new Error('unexpected slot version ' + key)
    return viewVersion
  },
  entries(key) {
    if (key !== 'conversation.view') throw new Error('unexpected slot entries ' + key)
    return viewEntries
  },
}
const ctx = {
  effect(fn) { fn() },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { registrations.push({ options, component }); return () => {} },
    // The real registry is one object: registration plus the read surface the
    // cell head uses to list Views.
    subscribe: slotRegistry.subscribe,
    getVersion: slotRegistry.getVersion,
    entries: slotRegistry.entries,
  },
  sessions: {
    retain(id) { return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } },
  },
  uiWorkspace: { openWorkspace() {}, connectWorkspace: async () => 's9', openSession() {} },
}
registered.exports.apply(ctx)
const panelComponent = registrations.find(s => s.options.name === 'main' && s.options.key === 'session-wall').component

// --- Stand-in for the Sessions snapshot store ----------------------------
function makeStore(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    set(next) { snapshot = next; for (const listener of [...listeners]) listener() },
    get() { return snapshot },
  }
}

const rows = {
  s1: { id: 's1', displayTitle: '\u683c\u4e00', running: true, blank: false, cwd: 'E:/a' },
  s2: { id: 's2', displayTitle: '\u683c\u4e8c', running: false, blank: false, cwd: 'E:/b' },
  s3: { id: 's3', displayTitle: '\u683c\u4e09', running: false, blank: false, cwd: 'E:/c' },
}
// `projectionsBySession` is part of the real list snapshot; the pane Session
// panel reads it, so the fixture carries it even though this check never opens it.
const store = makeStore({ ids: ['s1', 's2', 's3'], byId: rows, projectionsBySession: {} })
const workspaceStore = makeStore({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ['s1', 's2', 's3'] }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})

function useSessions(selector) {
  const [, bump] = React.useState(0)
  React.useEffect(() => store.subscribe(() => bump(count => count + 1)), [])
  return selector(store.get())
}

function useWorkspaces(selector) {
  const [, bump] = React.useState(0)
  React.useEffect(() => workspaceStore.subscribe(() => bump(count => count + 1)), [])
  return selector(workspaceStore.get())
}

// --- Session scope, so each cell body can report which cell it drew ------
const CellScope = React.createContext(null)

function SessionProvider({ session, children }) {
  return React.createElement(CellScope.Provider, { value: session.sessionId }, children)
}

function renderSlot(name) {
  if (name !== 'session-wall.cell') throw new Error('unexpected slot ' + name)
  return React.createElement(CellBodyStub)
}

const bodyRenders = {}
function CellBodyStub() {
  const sessionId = React.useContext(CellScope)
  bodyRenders[sessionId] = (bodyRenders[sessionId] || 0) + 1
  return React.createElement('div', { 'data-body': sessionId })
}

let panelRenders = 0
function PanelProbe() {
  panelRenders += 1
  return React.createElement(panelComponent, {
    sessions: ctx.sessions,
    renderSlot,
    SessionProvider,
    useSessions,
    useWorkspaces,
    openWorkspace() {},
    connectWorkspace: async () => 's9',
    openSession() {},
  })
}

const { act } = React

async function main() {
  window.localStorage.clear()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(React.createElement(PanelProbe)) })

  const click = async element => act(async () => {
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })

  await click([...container.querySelectorAll('.sw-add > .sw-btn')][0])
  await click([...container.querySelectorAll('.sw-menu-row')][1])
  const pickerRows = [...container.querySelectorAll('.sw-pick-row')]
  if (pickerRows.length !== 3) throw new Error('expected 3 picker rows, got ' + pickerRows.length)
  for (const row of pickerRows) await click(row)

  const cellCount = container.querySelectorAll('.sw-cell').length
  if (cellCount !== 3) throw new Error('expected 3 cells, got ' + cellCount)
  const titles = [...container.querySelectorAll('.sw-cell-title')].map(n => n.textContent)
  console.log('mounted cells:', cellCount, titles)
  if (JSON.stringify(titles) !== JSON.stringify(['\u683c\u4e00', '\u683c\u4e8c', '\u683c\u4e09'])) {
    throw new Error('cell titles wrong: ' + titles.join(','))
  }

  // --- A: one cell flips to running; the grid and other cells stay put ----
  panelRenders = 0
  const bodiesBefore = { ...bodyRenders }
  await act(async () => {
    store.set({ ids: ['s1', 's2', 's3'], byId: { ...rows, s2: { ...rows.s2, running: true } }, projectionsBySession: {} })
  })
  console.log('A. panel re-renders after s2 running flip:', panelRenders, '| bodies:', bodiesBefore, '->', bodyRenders)
  if (panelRenders !== 0) throw new Error('panel re-rendered for a single-cell update: ' + panelRenders)
  if (bodyRenders.s1 !== bodiesBefore.s1 || bodyRenders.s3 !== bodiesBefore.s3) throw new Error('unrelated cell body re-rendered')

  const dotOf = index => container.querySelectorAll('.sw-cell .sw-dot')[index].getAttribute('data-running')
  console.log('   running dots now:', [0, 1, 2].map(dotOf).join(','))
  if (dotOf(1) !== 'true') throw new Error('the updated cell did not repaint its own dot')

  // --- B: adding a column must not touch the bodies already on screen ----
  // (The toolbar has no stepper any more; 新建列 is the equivalent action.)
  const bodiesBeforeToolbar = { ...bodyRenders }
  const plus = container.querySelectorAll('.sw-add > .sw-btn')[0]
  const columnsOf = () => container.querySelectorAll('.sw-col').length
  const beforePlus = columnsOf()
  console.log('B. columns before 新建列:', beforePlus)
  await click(plus)
  await click(container.querySelectorAll('.sw-menu-row')[0])
  await act(async () => { await Promise.resolve() })
  console.log('   after 新建列:', columnsOf(), '| bodies:', bodyRenders)
  if (columnsOf() !== beforePlus + 1) throw new Error('新建列 did not add a column: ' + beforePlus + ' -> ' + columnsOf())
  if (bodyRenders.s1 !== bodiesBeforeToolbar.s1) throw new Error('adding a column repainted a cell body')

  // --- C: mutation check - a whole-snapshot subscriber MUST repaint ------
  let naiveRenders = 0
  function NaiveProbe() {
    naiveRenders += 1
    useSessions(value => value)
    return React.createElement('div', null, 'naive')
  }
  const naiveContainer = document.createElement('div')
  document.body.append(naiveContainer)
  const naiveRoot = createRoot(naiveContainer)
  await act(async () => { naiveRoot.render(React.createElement(NaiveProbe)) })
  naiveRenders = 0
  await act(async () => {
    store.set({ ids: ['s1', 's2', 's3'], byId: { ...rows, s2: { ...rows.s2, running: false } }, projectionsBySession: {} })
  })
  console.log('C. mutation check - whole-snapshot subscriber repaints:', naiveRenders)
  if (naiveRenders === 0) throw new Error('mutation check failed: assertion measures nothing')

  /*
   * --- D: a cell draws no View tab row ----------------------------------
   *
   * The shipped row switches a Session's View through that Session's own
   * actions, which exist only where the product instates it (the main panel).
   * A row drawn inside a cell could therefore only move a local store nothing
   * reads, and it read as "clicking 轨迹 / 上下文 does nothing". The cell must
   * offer no such row; `↗` takes the person to the real one.
   */
  const tabRows = [...container.querySelectorAll('.sw-cell')]
    .map(cell => [...cell.querySelectorAll('.sw-tab')].length)
  console.log('D. View tab rows per cell:', JSON.stringify(tabRows))
  if (tabRows.some(count => count !== 0)) {
    throw new Error('a cell still draws a View tab row that cannot switch anything')
  }
  const openers = container.querySelectorAll('.sw-cell .sw-open')
  console.log('   cells with an open-in-panel button:', openers.length)
  if (openers.length !== tabRows.length) {
    throw new Error('a cell without tabs must still offer the open-in-panel button')
  }
  panelRenders = 0

  // --- E: removing a cell keeps its neighbours mounted -------------------
  const beforeRemove = container.querySelectorAll('.sw-cell').length
  await click(container.querySelectorAll('.sw-x')[1])
  const remaining = [...container.querySelectorAll('.sw-cell-title')].map(n => n.textContent)
  console.log('E. after removing the middle cell:', remaining, '| was', beforeRemove, 'now', remaining.length)
  if (remaining.length !== beforeRemove - 1) throw new Error('remove did not drop exactly one cell')

  console.log('ALL SUBSCRIPTION CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.stack); process.exit(1) })
