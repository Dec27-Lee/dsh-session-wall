// Render check: exercises the wall components with stubbed slot props under
// react-dom/server, so a broken tree fails here instead of in the app.
const path = require('path')
const NM = 'E:/Develop_E/tt/tt-design-space-ai/node_modules/'
const React = require(NM + 'react')
const { renderToString } = require(NM + 'react-dom/server')

let registered
globalThis.window = {
  localStorage: {
    store: new Map(),
    getItem(k) { return this.store.has(k) ? this.store.get(k) : null },
    setItem(k, v) { this.store.set(k, v) },
  },
  __ModuleLoader__: { load({ id, factory }) { registered = { id, exports: factory(() => React) } } },
}
globalThis.document = undefined

require(path.resolve('E:/Develop_E/dsh/plugin/dsh-session-wall/lib/client.js'))

// Capture the registered slot components so the test can render them directly.
const slots = []
const ctx = {
  effect(fn) { fn() },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { slots.push({ options, component }); return () => {} },
  },
  sessions: {
    retain(id) {
      if (id === 'boom') throw new Error('retain failed')
      return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() }
    },
  },
  uiWorkspace: { openWorkspace() {} },
}
registered.exports.apply(ctx)

const byName = (name, key) => slots.find(s => s.options.name === name && (key === undefined || s.options.key === key))

// --- Sidebar icon ---------------------------------------------------------
const iconHtml = renderToString(React.createElement(byName('sidebar.panellist').component, { size: 16, selected: false }))
if (!iconHtml.includes('<svg')) throw new Error('sidebar icon did not render an svg')
console.log('sidebar icon: ok')

// --- Wall panel -----------------------------------------------------------
const rows = {
  s1: { id: 's1', displayTitle: '第一条会话', running: true, blank: false, cwd: 'E:/a' },
  s2: { id: 's2', displayTitle: '第二条会话', running: false, blank: true, cwd: 'E:/b' },
}
const list = { ids: ['s1', 's2'], byId: rows, phase: 'ready', projectionsBySession: {} }

let retained = []
const Sessions = {
  retain(id) { retained.push(id); return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } },
}
const panel = byName('main', 'session-wall').component
const base = {
  useSessions: selector => selector(list),
  /*
   * No Workspace: the auto-open for an empty wall needs one, so this render stays
   * on the waiting line and the assertions below measure the toolbar and the
   * absence of a self-drawn entry card.
   */
  useWorkspaces: selector => selector({ items: [], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready', state: 'ready' }),
  renderSlot: (name) => React.createElement('div', { 'data-cell': name }, 'cell'),
  SessionProvider: ({ session, children }) => React.createElement('div', { 'data-session': session.sessionId }, children),
  sessions: Sessions,
  openWorkspace() {},
  connectWorkspace: async () => 's3',
}
const emptyHtml = renderToString(React.createElement(panel, base))
/*
 * An empty wall is momentary now: the panel opens a blank Session on mount, so
 * a server render (no effects) shows the waiting line, not a card. What matters
 * is that it never presents itself as the entry point.
 */
if (emptyHtml.includes('sw-empty-primary')) throw new Error('the wall drew its own entry card')
/*
 * Server rendering runs no effects, so the auto-open has not started yet: the
 * momentary line is the "waiting" one, not "正在打开". Either is fine; a card is
 * not.
 */
if (!emptyHtml.includes('sw-empty')) throw new Error('empty state missing: ' + emptyHtml.slice(0, 200))
if (!emptyHtml.includes('会话墙')) throw new Error('toolbar title missing')
console.log('wall panel (empty): ok')

// --- Cell body ------------------------------------------------------------
const cell = byName('session-wall.cell').component
const cellBase = {
  sessionId: 's1',
  useSession: selector => selector({ blank: false, running: true, promptAttempted: true, openState: 'open', awaitingFirstTurn: false }),
  useConversation: selector => selector({ activeTargets: new Set(['chat']) }),
  useSessions: selector => selector({ byId: rows }),
  renderFactorySlot: (name, props) => React.createElement('div', { 'data-factory': name, 'data-variant': props.variant }, 'content'),
  openWorkspace() {},
}
const cellHtml = renderToString(React.createElement(cell, cellBase))
if (!cellHtml.includes('data-factory="conversation.content"')) throw new Error('cell did not render the conversation factory')
if (!cellHtml.includes('data-variant="embedded"')) throw new Error('cell did not use the embedded variant')
console.log('cell body: ok (embedded conversation.content)')

// --- retain failure must not crash the panel -----------------------------
Sessions.retain = () => { throw new Error('retain failed') }
const survived = renderToString(React.createElement(panel, base))
if (!survived.includes('会话墙')) throw new Error('panel crashed on retain failure')
console.log('retain failure: contained')

console.log('ALL RENDER CHECKS PASSED')
