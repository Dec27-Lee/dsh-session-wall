/**
 * Archiving a Session takes its pane off the wall.
 *
 * Archiving is the product's way of putting a conversation away, and it can be
 * done from the right rail while the wall is on screen. The picker already hid
 * archived Sessions from its candidates, but a pane already on the wall stayed
 * there — a Session the rest of the product treats as gone, still on screen.
 *
 *   A archiving one Session removes that pane and leaves the others
 *   B archiving the last Session empties the wall
 *   C a Session that is not archived keeps its pane (the effect must not over-reach)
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
/**
 * The workspaces store, written the way the product writes it.
 *
 * A real snapshot store, because the wall subscribes to it; driving a plain
 * object would never notify and the effect under test would never run.
 */
const workspaces = (() => {
  let snapshot = {
    items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ['a', 'b'] }],
    archivedSessionIds: [],
    pinnedSessionIds: [],
    phase: 'ready',
    state: 'ready',
  }
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setArchived(ids) {
      snapshot = { ...snapshot, archivedSessionIds: ids }
      for (const listener of [...listeners]) listener()
    },
  }
})()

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
const panelComponent = registrations.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

const rows = {
  a: { id: 'a', displayTitle: '格 a', running: false, blank: false, cwd: 'E:/a' },
  b: { id: 'b', displayTitle: '格 b', running: false, blank: false, cwd: 'E:/a' },
}
const useSessions = selector => selector({ ids: ['a', 'b'], byId: rows })
/*
 * A subscribing hook, like the product's: the wall reads `archivedSessionIds`
 * through it, so a store change has to re-render the panel. A plain
 * `selector(getSnapshot())` would never re-run and the effect would never fire.
 */
const useWorkspaces = selector => {
  React.useSyncExternalStore(workspaces.subscribe, workspaces.getSnapshot, workspaces.getSnapshot)
  return selector(workspaces.getSnapshot())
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

const container = document.createElement('div')
document.body.appendChild(container)
const settle = async () => act(async () => {
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
})
/** The Session ids currently drawn as panes, left to right. */
const paneIds = () => [...container.querySelectorAll('.sw-cell')].map(el => el.getAttribute('data-session'))

const main = async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a'], ['b']] }))
  const root = createRoot(container)
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await settle()
  console.log('start panes:', JSON.stringify(paneIds()))
  if (paneIds().length !== 2) throw new Error('the wall did not mount two panes: ' + JSON.stringify(paneIds()))

  /*
   * --- A: archiving one Session removes its pane ------------------------
   */
  await act(async () => { workspaces.setArchived(['a']) })
  await settle()
  console.log('A. panes after archiving "a":', JSON.stringify(paneIds()))
  if (paneIds().includes('a')) throw new Error('an archived Session kept its pane')
  if (!paneIds().includes('b')) throw new Error('archiving "a" also removed "b": ' + JSON.stringify(paneIds()))

  /*
   * --- C: an unarchived Session keeps its pane --------------------------
   *
   * The effect must remove exactly what was archived, not everything it can see.
   */
  await act(async () => { workspaces.setArchived([]) })
  await settle()
  console.log('C. panes after unarchiving:', JSON.stringify(paneIds()))
  if (paneIds().includes('a')) throw new Error('an unarchived Session came back, which is not this feature')

  /*
   * --- B: archiving the last Session empties the wall -------------------
   */
  await act(async () => { workspaces.setArchived(['a', 'b']) })
  await settle()
  const left = paneIds()
  console.log('B. panes after archiving everything:', JSON.stringify(left))
  /*
   * The wall's own empty state opens a fresh blank Session, so "no panes" is the
   * wrong assertion — what matters is that none of the archived ones are left.
   */
  if (left.includes('a') || left.includes('b')) {
    throw new Error('archiving every Session left panes behind: ' + JSON.stringify(left))
  }

  await act(async () => { root.unmount() })
  console.log('ALL ARCHIVE CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
