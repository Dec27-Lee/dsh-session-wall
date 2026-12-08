/**
 * The empty wall is a blank conversation, not a card of ours.
 *
 * Requirement: opening the wall with no Sessions must show the product's own new
 * -conversation surface (greeting, composer, workspace picker), and choosing
 * 选择已有会话 from 添加会话 must REPLACE it rather than sit beside it.
 *
 *   A an empty wall opens a blank Session by itself and shows it as the pane
 *   B no self-drawn entry card is involved
 *   C picking from that state replaces the blank
 *   D a wall that already has Sessions is left alone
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
const created = []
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
    async connectWorkspace(workspaceId) {
      created.push(workspaceId)
      nextId += 1
      return 'blank-' + nextId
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
const panelComponent = registrations.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component
if (panelComponent === undefined) throw new Error('the wall panel did not register')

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
const shape = () => [...container.querySelectorAll('.sw-col')].map(col =>
  [...col.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
/** The ids stored in the layout, flattened. */
const storedIds = () => {
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (raw === null) return []
  const parsed = JSON.parse(raw)
  if (Array.isArray(parsed.columns)) return parsed.columns.flat()
  return Array.isArray(parsed.ids) ? parsed.ids : []
}

const main = async () => {
  // --- A: an empty wall opens a blank Session by itself ------------------
  window.localStorage.removeItem(STORAGE_KEY)
  created.length = 0
  await mount()
  console.log('A. blank Session requests:', created.length, '| shape:', JSON.stringify(shape()))
  if (created.length !== 1) throw new Error('an empty wall did not open a blank Session: ' + created.length)
  if (storedIds().length === 0) throw new Error('the blank Session was not placed in the layout')

  /*
   * --- B: no card of our own --------------------------------------------
   *
   * The earlier build answered an empty wall with a heading, a primary button and
   * a switch. The requirement is that the surface be the product's own, so no
   * empty-state element may remain mounted beside the blank pane.
   */
  console.log('B. entry card present:', container.querySelector('.sw-empty-primary') !== null,
    '| panes:', container.querySelectorAll('.sw-cell').length)
  if (container.querySelector('.sw-empty-primary') !== null) throw new Error('the wall still shows its own entry card')
  if (container.querySelector('.sw-empty') !== null) {
    throw new Error('an empty-state element is still mounted beside the blank Session')
  }
  if (container.querySelectorAll('.sw-cell').length !== 1) throw new Error('the blank Session is not shown as a pane')

  // --- C: picking replaces the blank ------------------------------------
  await press(container.querySelector('.sw-add > .sw-btn'))
  await press(container.querySelectorAll('.sw-menu-row')[1])
  await settle()
  const pickRows = [...container.querySelectorAll('.sw-pick-row')]
  if (pickRows.length === 0) throw new Error('the picker offered nothing')
  const pickTitle = pickRows[0].querySelector('.sw-pick-title').textContent
  await press(pickRows[0])
  await settle()
  const afterPick = shape()
  console.log('C. after picking', JSON.stringify(pickTitle), '->', JSON.stringify(afterPick))
  if (afterPick.length !== 1) throw new Error('picking added a column beside the blank: ' + JSON.stringify(afterPick))
  if (afterPick[0].length !== 1) throw new Error('picking stacked instead of replacing: ' + JSON.stringify(afterPick))
  if (afterPick[0][0] !== pickTitle) throw new Error('the blank was not replaced by the picked Session: ' + JSON.stringify(afterPick))

  // --- D: a wall that already has Sessions is untouched -----------------
  await unmount()
  created.length = 0
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['s1', 's2']] }))
  await mount()
  console.log('D. existing wall — blank requests:', created.length, '| shape:', JSON.stringify(shape()))
  if (created.length !== 0) throw new Error('a wall with Sessions opened another blank')
  if (shape()[0].length !== 2) throw new Error('an existing layout was changed: ' + JSON.stringify(shape()))

  console.log('ALL EMPTY-WALL CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
