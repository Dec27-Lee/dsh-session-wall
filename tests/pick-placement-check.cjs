/**
 * A picked Session must land as a column of its own, at the right edge.
 *
 * It used to be appended to the bottom of the last column, which on a wall that
 * already had a stack read as "the wall will not make room".
 *
 *   A two seeded columns + one pick = three columns
 *   B the new column holds only the picked Session
 *   C the new column is the rightmost
 *   D the blank stand-in for an empty wall is REPLACED, not stacked beside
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
require(path.resolve('E:/Develop_E/dsh/plugin/dsh-session-wall/lib/client.js'))

const STORAGE_KEY = 'dsh-session-wall.v1'
const NO_TABS = []
const registrations = []
let nextId = 0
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
    async connectWorkspace() { nextId += 1; return 'blank-' + nextId },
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

const existing = ['s1', 's2', 's3']
const sessionIds = [...existing]
const rows = Object.fromEntries(existing.map(id => [id, {
  id, displayTitle: '已有 ' + id, running: false, blank: false, cwd: 'E:/a',
}]))
const useSessions = selector => selector({ ids: sessionIds, byId: rows })
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds }],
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
const click = async el => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
const press = async el => {
  await act(async () => {
    el.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  await click(el)
}
const settle = async () => act(async () => {
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
})
const mount = async () => {
  root = createRoot(container)
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await settle()
}
const unmount = async () => { await act(async () => { root.unmount() }) }
const layout = () => [...container.querySelectorAll('.sw-col')].map(col =>
  [...col.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
/** Open 添加会话 and pick the first row not already on the wall. */
const pickOne = async () => {
  await press(container.querySelector('.sw-add > .sw-btn'))
  await press(container.querySelectorAll('.sw-menu-row')[1])
  await settle()
  const row = [...container.querySelectorAll('.sw-pick-row')]
    .find(candidate => candidate.getAttribute('data-added') !== 'true')
  if (row === undefined) throw new Error('the picker offered no unadded row')
  const title = row.querySelector('.sw-pick-title').textContent
  await press(row)
  await settle()
  return title
}

const main = async () => {
  // --- A/B/C: three columns become four, the pick alone on the right ----
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['s1'], ['s2']] }))
  await mount()
  const before = layout()
  console.log('A. seeded:', JSON.stringify(before))
  if (before.length !== 2) throw new Error('the seed did not load as two columns: ' + JSON.stringify(before))

  const title = await pickOne()
  const after = layout()
  console.log('B. after picking', JSON.stringify(title), '->', JSON.stringify(after))
  if (after.length !== before.length + 1) {
    throw new Error('picking did not add a column: ' + JSON.stringify(after))
  }
  const newest = after[after.length - 1]
  if (newest.length !== 1) throw new Error('the picked Session shared a column with existing panes: ' + JSON.stringify(newest))
  if (newest[0] !== title) throw new Error('the new column is not the picked Session: ' + JSON.stringify(newest))

  /*
   * --- D: the stand-in for an empty wall is replaced --------------------
   *
   * A blank Session opened by an empty wall is not a choice, so picking takes its
   * pane instead of opening another column beside it.
   */
  await unmount()
  window.localStorage.removeItem(STORAGE_KEY)
  await mount()
  const booted = layout()
  console.log('D. empty wall settled on:', JSON.stringify(booted))
  if (booted.length !== 1) throw new Error('the empty wall did not settle on one column: ' + JSON.stringify(booted))
  const replacedWith = await pickOne()
  const replaced = layout()
  console.log('   after picking', JSON.stringify(replacedWith), '->', JSON.stringify(replaced))
  if (replaced.length !== 1) throw new Error('the stand-in was not replaced: ' + JSON.stringify(replaced))
  if (replaced[0][0] !== replacedWith) throw new Error('the wrong Session ended up in the pane: ' + JSON.stringify(replaced))

  console.log('ALL PICK-PLACEMENT CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
