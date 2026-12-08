/**
 * The wall is manual: columns are built by splitting and by 新建列.
 *
 *   F  an older stored layout (flat ids + count) still loads as columns
 *   A  向下分裂 inserts the new pane directly below the split one
 *   H  a split inherits the Workspace of the pane it came from
 *   B  向右分裂 puts the new pane in a column immediately to the right
 *   C  columns may hold different numbers of panes
 *   D  新建列 appends a column at the right edge, with no width measurement
 *   E  removing the only pane of a column drops that column
 *   G  新建列 works on an empty wall, where no cell exists to split from
 *   I  past the column ceiling the wall still does something (grows the stack)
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
globalThis.ResizeObserver = window.ResizeObserver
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
const sidebarRight = {
  openTabs: { subscribe: () => () => {}, getSnapshot: () => NO_TABS },
  mounted: { subscribe: () => () => {}, getSnapshot: () => undefined },
  openResource() { throw new Error('no surface') },
  openTab() { throw new Error('no surface') },
  openContent() { throw new Error('no surface') },
}

const created = []
let nextCreated = 0
const registrationList = []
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
    connectWorkspace: async (workspaceId) => {
      created.push(workspaceId)
      nextCreated += 1
      return 'new-' + nextCreated
    },
    openSession() {},
  },
  sidebarRight,
  get() { return undefined },
}
registered.exports.apply(ctx)
const panelComponent = registrationList.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

const row = (id, n) => ({ id, displayTitle: '会话' + n, running: false, blank: false, cwd: 'E:/a' })
let sessionIds = ['a', 'b', 'c', 'd']
let rows = Object.fromEntries(sessionIds.map((id, index) => [id, row(id, index)]))
const useSessions = selector => selector({ ids: sessionIds, byId: rows })
/*
 * Two Workspaces, and 会话 a is the first cell: a split that falls back to
 * "the first cell's Workspace" would look correct if every cell shared one.
 */
const useWorkspaces = selector => selector({
  items: [
    { workspaceId: 'wa', path: 'E:/a', title: 'wa', sessionIds: ['a'] },
    { workspaceId: 'wb', path: 'E:/b', title: 'wb', sessionIds: ['b', 'c', 'd'] },
  ],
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
}

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)
const click = async el => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })

const shape = () => [...container.querySelectorAll('.sw-col')]
  .map(col => [...col.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
const columnOf = index => container.querySelectorAll('.sw-col')[index]
const splitIn = (columnIndex, rowIndex, direction) => {
  const cell = columnOf(columnIndex).querySelectorAll('.sw-cell')[rowIndex]
  const buttons = [...cell.querySelectorAll('.sw-split')]
  return direction === 'right' ? buttons[0] : buttons[1]
}
const addButton = () => container.querySelectorAll('.sw-add > .sw-btn')[0]
/** Open the add menu and choose 新建会话, then let the Workspace promise settle. */
const newColumn = async () => {
  await click(addButton())
  await click(container.querySelectorAll('.sw-menu-row')[0])
  await act(async () => { await Promise.resolve() })
}

const main = async () => {
  // --- F: an older stored shape still loads as columns --------------------
  // Five ids over two columns: only an even deal gives [3,2]; rounding each
  // column up would give [4,1] and leave a column nearly empty.
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ids: ['a', 'b', 'c', 'd', 'a2'], columns: 2 }))
  sessionIds = ['a', 'b', 'c', 'd', 'a2']
  rows = Object.fromEntries(sessionIds.map((id, index) => [id, row(id, index)]))
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await act(async () => { await Promise.resolve() })
  const legacy = shape()
  console.log('F. legacy {ids:5,columns:2} rendered as:', JSON.stringify(legacy))
  if (legacy.length !== 2) throw new Error('legacy layout did not become two columns: ' + JSON.stringify(legacy))
  if (legacy.flat().join(',') !== '会话0,会话1,会话2,会话3,会话4') {
    throw new Error('legacy reading order changed: ' + JSON.stringify(legacy))
  }
  const legacySpread = legacy.map(column => column.length)
  if (Math.max(...legacySpread) - Math.min(...legacySpread) > 1) {
    throw new Error('legacy migration left the columns uneven: ' + JSON.stringify(legacySpread))
  }
  if ('layout' in stored()) throw new Error('the stored state still carries a layout mode')

  /*
   * --- the split buttons carry a glyph, not an arrow --------------------
   *
   * The arrows said "move" and "go down"; splitting draws a new edge through a
   * pane. Both must be icons, and the two must differ — one divides left/right,
   * the other top/bottom — or the pair is unreadable.
   */
  const firstCell = columnOf(0).querySelectorAll('.sw-cell')[0]
  const glyphs = [...firstCell.querySelectorAll('.sw-split')].map(button => button.querySelector('svg'))
  console.log('glyphs:', JSON.stringify(glyphs.map(g => g === null ? '(none)' : g.tagName)))
  if (glyphs.some(g => g === null)) throw new Error('a split button has no icon')
  const divider = svg => [...svg.querySelectorAll('path')].map(p => p.getAttribute('d')).join(' ')
  const [rightDivider, downDivider] = glyphs.map(divider)
  console.log('dividers:', JSON.stringify({ right: rightDivider, down: downDivider }))
  if (rightDivider === downDivider) throw new Error('both split buttons drew the same icon')
  // Right split severs left from right (a vertical edge); down split, horizontal.
  if (!rightDivider.includes('v9')) throw new Error('向右分裂 is not a vertical divider: ' + rightDivider)
  if (!downDivider.includes('h12')) throw new Error('向下分裂 is not a horizontal divider: ' + downDivider)

  /*
   * --- all four head controls are icons of one size ---------------------
   *
   * The open button was a text arrow and the close button a text cross, both in
   * text-sized boxes: beside two 22px icon buttons they read as a different
   * control family, and the close was visibly smaller.
   */
  const heads = [...firstCell.querySelectorAll('.sw-split, .sw-open, .sw-x')]
  const icons = heads.map(button => button.querySelector('svg'))
  console.log('head controls:', JSON.stringify(heads.map((b, index) => ({
    cls: b.className,
    icon: icons[index] === null ? '(none)' : 'svg',
  }))))
  if (heads.length !== 4) throw new Error('expected four head controls, found ' + heads.length)
  if (icons.some(icon => icon === null)) throw new Error('a head control still shows text instead of an icon')
  const widths = heads.map(button => globalThis.getComputedStyle(button).width)
  console.log('head control widths:', JSON.stringify(widths))
  if (new Set(widths).size !== 1) throw new Error('the head controls are not one size: ' + JSON.stringify(widths))

  // --- A: split down inserts below its own pane --------------------------
  const beforeDown = shape()
  await click(splitIn(0, 0, 'down'))
  await act(async () => { await Promise.resolve() })
  const afterDown = shape()
  console.log('A. after 向下分裂 on the first pane:', JSON.stringify(afterDown))
  if (afterDown[0].length !== beforeDown[0].length + 1) {
    throw new Error('向下分裂 did not add a pane to the same column: ' + JSON.stringify(afterDown))
  }
  if (afterDown[0][1] !== 'new-1') {
    throw new Error('向下分裂 did not insert directly below its pane: ' + JSON.stringify(afterDown))
  }

  // --- H: a split inherits its own pane's Workspace, not the first one ---
  // Column 1 row 0 is 会话2, which lives in 'wb'; the first cell 会话0 is 'wa'.
  await click(splitIn(1, 0, 'down'))
  await act(async () => { await Promise.resolve() })
  console.log('H. workspaces asked for each split:', JSON.stringify(created))
  if (created[0] !== 'wa') throw new Error('the first split did not use its pane Workspace: ' + created[0])
  if (created[1] !== 'wb') {
    throw new Error('a split used the first cell Workspace instead of its own: ' + JSON.stringify(created))
  }

  // --- B: split right makes the next column ------------------------------
  await click(splitIn(0, 0, 'right'))
  await act(async () => { await Promise.resolve() })
  const afterRight = shape()
  console.log('B. after 向右分裂 on the first pane:', JSON.stringify(afterRight))
  if (afterRight.length !== 3) throw new Error('向右分裂 did not create a column: ' + JSON.stringify(afterRight))
  if (afterRight[1].length !== 1 || afterRight[1][0] !== 'new-3') {
    throw new Error('向右分裂 did not put the new pane immediately to the right: ' + JSON.stringify(afterRight))
  }

  // --- C: stacks may differ in height ------------------------------------
  const heights = afterRight.map(column => column.length)
  console.log('C. cells per column:', JSON.stringify(heights))
  if (new Set(heights).size === 1) throw new Error('the layout is still a uniform grid')

  // --- D: 新建列 appends at the right edge -------------------------------
  const beforeNew = shape()
  await newColumn()
  const afterNew = shape()
  console.log('D. after 新建列:', JSON.stringify(afterNew))
  if (afterNew.length !== beforeNew.length + 1) {
    throw new Error('新建列 did not add a column: ' + JSON.stringify(afterNew))
  }
  if (afterNew[afterNew.length - 1].length !== 1) {
    throw new Error('新建列 did not put the new pane alone in the last column: ' + JSON.stringify(afterNew))
  }
  // Nothing may re-flow the columns that were already there.
  if (JSON.stringify(afterNew.slice(0, beforeNew.length)) !== JSON.stringify(beforeNew)) {
    throw new Error('新建列 disturbed the existing columns: ' + JSON.stringify(afterNew))
  }

  // --- E: removing the last pane of a column drops the column ------------
  const soloColumn = shape().findIndex(column => column.length === 1)
  if (soloColumn === -1) throw new Error('setup: expected a column holding a single pane')
  const panesBefore = shape().flat().length
  const columnsBefore = shape().length
  await click(columnOf(soloColumn).querySelector('.sw-x'))
  const afterRemove = shape()
  console.log('E. after removing the only pane of column', soloColumn, ':', JSON.stringify(afterRemove))
  if (afterRemove.flat().length !== panesBefore - 1) throw new Error('removing a pane did not remove exactly one')
  if (afterRemove.length !== columnsBefore - 1) {
    throw new Error('the emptied column survived: ' + JSON.stringify(afterRemove))
  }

  // --- I: at the column ceiling the wall still reacts --------------------
  // Seed six single-pane columns directly: building them by clicking would hit
  // the nine-pane cap before the six-column cap.
  const six = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: six.map(id => [id]) }))
  sessionIds = six
  rows = Object.fromEntries(six.map((id, index) => [id, row(id, index)]))
  const capped0 = document.createElement('div')
  document.body.appendChild(capped0)
  const cappedRoot = createRoot(capped0)
  await act(async () => { cappedRoot.render(React.createElement(panelComponent, panelProps)) })
  await act(async () => { await Promise.resolve() })
  const full = [...capped0.querySelectorAll('.sw-col')].map(col => col.querySelectorAll('.sw-cell').length)
  console.log('I. seeded columns at the ceiling:', JSON.stringify(full))
  if (full.length !== 6) throw new Error('setup: expected six seeded columns: ' + full.length)
  await act(async () => {
    capped0.querySelector('.sw-add > .sw-btn').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    capped0.querySelectorAll('.sw-menu-row')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => { await Promise.resolve() })
  const capped = [...capped0.querySelectorAll('.sw-col')].map(col => col.querySelectorAll('.sw-cell').length)
  console.log('   after one more 新建列:', JSON.stringify(capped))
  if (capped.length !== 6) throw new Error('the wall grew past the column ceiling: ' + capped.length)
  if (capped[5] !== full[5] + 1) {
    throw new Error('新建列 did nothing at the ceiling, which reads as a dead button')
  }
  await act(async () => { cappedRoot.unmount() })

  /*
   * --- G: what an empty wall does ---------------------------------------
   *
   * An empty wall is no longer an absence: the panel opens a blank Session on
   * mount and shows it as the one pane, so the person lands on a normal new
   * conversation. 新建列 then adds the second column.
   */
  window.localStorage.clear()
  const fresh = document.createElement('div')
  document.body.appendChild(fresh)
  const freshRoot = createRoot(fresh)
  await act(async () => { freshRoot.render(React.createElement(panelComponent, panelProps)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  const booted = fresh.querySelectorAll('.sw-col').length
  console.log('G. empty wall auto-opened columns:', booted)
  if (booted !== 1) throw new Error('an empty wall did not show its blank Session as one pane: ' + booted)
  await act(async () => {
    fresh.querySelector('.sw-add > .sw-btn').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    fresh.querySelectorAll('.sw-menu-row')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => { await Promise.resolve() })
  const grown = fresh.querySelectorAll('.sw-col').length
  console.log('   after 新建列:', booted, '->', grown)
  if (grown !== booted + 1) throw new Error('新建列 did not add a column beside the blank')
  await act(async () => { freshRoot.unmount() })

  /*
   * --- J: a refused creation says so ------------------------------------
   *
   * The Host can refuse to make a Session (a profile missing a tool, a
   * Workspace that is gone). Swallowing that into console.warn left the button
   * looking dead — which is how "clicking does nothing" gets reported.
   */
  const refusing = document.createElement('div')
  document.body.appendChild(refusing)
  const refusingRoot = createRoot(refusing)
  let refuse = true
  const savedConnect = ctx.uiWorkspace.connectWorkspace
  ctx.uiWorkspace.connectWorkspace = async () => {
    if (refuse) throw new Error('session create failed: tool-office: never started')
    return 'ok-1'
  }
  // Re-register so the panel closes over the refusing connector.
  registrationList.length = 0
  registered.exports.apply(ctx)
  const refusedPanel = registrationList.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component
  // One seeded pane, so the auto-open for an empty wall is not what fails.
  window.localStorage.clear()
  // A real Session from the stub store: an unknown id would render as a broken
  // cell and muddy what this case is measuring.
  window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [['a']] }))
  await act(async () => { refusingRoot.render(React.createElement(refusedPanel, panelProps)) })
  await act(async () => { await Promise.resolve() })
  await act(async () => {
    refusing.querySelector('.sw-add > .sw-btn').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    refusing.querySelectorAll('.sw-menu-row')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  // The notice lives at body level now, so a torn-down panel cannot drop it.
  const shownNotice = document.querySelector('#dsh-session-wall-notice .sw-notice-text')
  console.log('J. notice after a refused creation:', shownNotice === null ? '(none)' : shownNotice.textContent)
  if (shownNotice === null) throw new Error('a refused creation showed nothing on screen')
  if (!shownNotice.textContent.includes('失败')) {
    throw new Error('the notice does not say the creation failed: ' + shownNotice.textContent)
  }
  // The seeded pane stays; a refusal must not add one.
  if (refusing.querySelectorAll('.sw-col').length !== 1) {
    throw new Error('a refused creation changed the column count: ' + refusing.querySelectorAll('.sw-col').length)
  }
  /*
   * ...and it must not answer a question nobody asked. Picking an existing
   * Session is a separate intent; opening that dialog after a failed create
   * would be the app choosing for the person.
   */
  console.log('   picker opened after the refusal:', refusing.querySelectorAll('.sw-modal').length)
  if (refusing.querySelectorAll('.sw-modal').length !== 0) {
    throw new Error('a refused creation opened the picker unasked')
  }
  // The way out must work: dismiss the notice.
  const dismiss = document.querySelector('#dsh-session-wall-notice .sw-notice-x')
  await act(async () => { dismiss.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  // Dismissing removes the node outright; hiding it left an element on `body`
  // that nothing could ever clear.
  const stillMounted = document.querySelector('#dsh-session-wall-notice') !== null
  console.log('   notice dismissed:', !stillMounted)
  if (stillMounted) throw new Error('the notice cannot be dismissed')
  ctx.uiWorkspace.connectWorkspace = savedConnect
  await act(async () => { refusingRoot.unmount() })

  console.log('ALL LAYOUT CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
