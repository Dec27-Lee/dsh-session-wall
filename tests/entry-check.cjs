/**
 * Two entry points that must stay reachable without hunting for them.
 *
 *   A "＋ 添加会话" offers both intents immediately: 新建会话 / 选择已有会话
 *   B each row does exactly its own thing (new → connectWorkspace, existing → picker)
 *   C the menu dismisses on Escape and on an outside click
 *   D the picker no longer hides a second "新建会话" button
 *   E the Session header offers a way back only for the Session a handover opened
 *   F that button calls layout.selectPanel with the wall's panel id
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

const SESSION = 's1'
const OTHER = 's2'
const NO_TABS = []
const openTabs = { subscribe: () => () => {}, getSnapshot: () => NO_TABS }

const mountedListeners = new Set()
let mountedValue
const sidebarRight = {
  openTabs,
  mounted: {
    subscribe(listener) { mountedListeners.add(listener); return () => mountedListeners.delete(listener) },
    getSnapshot: () => mountedValue,
  },
  openResource() { if (mountedValue === undefined) throw new Error('no surface') },
  openTab() { if (mountedValue === undefined) throw new Error('no surface') },
  openContent() { if (mountedValue === undefined) throw new Error('no surface') },
}

/** Panel selections asked of the layout service. */
const panelSelections = []
const layout = {
  selectPanel(id) { panelSelections.push(id) },
}

const registrations = []
const workspaceConnects = []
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
    connectWorkspace: async (id) => { workspaceConnects.push(id); return 'new-1' },
    openSession() {},
  },
  sidebarRight,
  get(name) { return name === 'layout' ? layout : undefined },
}
registered.exports.apply(ctx)

const panel = registrations.find(r => r.options.name === 'main' && r.options.key === 'session-wall')
const sessionReporter = registrations.find(r => r.options.name === 'conversation.session.header.actions')
const returnAction = registrations.find(r => r.options.name === 'conversation.header.leading')
const sidebarRow = registrations.find(r => r.options.name === 'sidebar.panellist')
if (panel === undefined) throw new Error('the wall panel did not register')
if (sessionReporter === undefined) throw new Error('the Session reporter did not register')
if (returnAction === undefined) throw new Error('the return button did not register at the header leading edge')
if (sidebarRow === undefined) throw new Error('the sidebar row did not register')
/*
 * The wall sits second, immediately after 插件 and before 自动化任务.
 *
 * The list sorts by `order` ascending (`ui-sidebar/lib/client.js:575`). 插件
 * declares 0 and is hardcoded as always-first (`:26`, `:471`, `:482`); 自动化任务
 * declares 10. So the wall's order must be strictly between them — that interval
 * is what "second" means, and getting it wrong is silent: the row still renders,
 * only in the wrong place.
 */
const PLUGINS_ORDER = 0
const SCHEDULES_ORDER = 10
const order = sidebarRow.options.order
console.log('sidebar row order:', order, '(插件 ' + PLUGINS_ORDER + ', 自动化任务 ' + SCHEDULES_ORDER + ')')
if (typeof order !== 'number') throw new Error('the sidebar row declares no numeric order: ' + order)
if (!(order > PLUGINS_ORDER)) {
  throw new Error('the wall is above 插件, which the sidebar pins first: order=' + order)
}
if (!(order < SCHEDULES_ORDER)) {
  throw new Error('the wall is below 自动化任务, so it is not second: order=' + order)
}
/*
 * The place is the point. It used to ride in the right-hand action cluster,
 * where it read as one more utility and was missed after a jump; the way out
 * belongs before the title.
 */
if (returnAction.options.name !== 'conversation.header.leading') {
  throw new Error('the return button is not in the leading slot: ' + returnAction.options.name)
}
if (sessionReporter.component === returnAction.component) {
  throw new Error('the reporter and the button are the same component')
}

const rows = {
  [SESSION]: { id: SESSION, displayTitle: '会话一', running: false, blank: false, cwd: 'E:/a' },
  [OTHER]: { id: OTHER, displayTitle: '会话二', running: false, blank: false, cwd: 'E:/a' },
}
const useSessions = selector => selector({ ids: [SESSION, OTHER], byId: rows })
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

const click = async element => {
  await act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const addButton = () => [...container.querySelectorAll('.sw-add > .sw-btn')][0]
const newColumnRow = () => menuRows()[0]
const menuRows = () => [...container.querySelectorAll('.sw-menu-row')]

const main = async () => {
  /*
   * Start with one pane: an empty wall auto-opens a blank Session now (covered
   * by empty-wall-check), which would consume the Host call this case attributes
   * to 新建列.
   */
  window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [[SESSION]] }))
  await act(async () => { root.render(React.createElement(panel.component, panelProps)) })
  await act(async () => { await Promise.resolve() })

  /*
   * --- A: making a new pane is its own button ---------------------------
   *
   * Starting a Session used to hide one level inside the picker's menu. Both
   * reachable actions now sit in the toolbar: 新建列 creates a Session and a
   * column in one click; 添加会话 is only for picking an existing one.
   */
  console.log('A. toolbar buttons:', JSON.stringify(
    [...container.querySelectorAll('.sw-toolbar .sw-btn')].map(b => b.textContent.trim())))
  if (addButton() === undefined) throw new Error('the toolbar has no add button')
  if (menuRows().length !== 0) throw new Error('the menu is open before the button was clicked')
  await click(addButton())
  const labels = menuRows().map(row => row.querySelector('.sw-menu-title').textContent)
  console.log('   rows after clicking 添加会话:', JSON.stringify(labels))
  if (labels.length !== 2) throw new Error('expected exactly two choices, got ' + labels.length)
  if (!labels[0].includes('新建')) throw new Error('新建会话 is not the first choice: ' + labels[0])
  if (!labels[1].includes('已有')) throw new Error('选择已有会话 is not offered: ' + labels[1])

  // --- C: Escape dismisses ----------------------------------------------
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  console.log('C. rows after Escape:', menuRows().length)
  if (menuRows().length !== 0) throw new Error('Escape did not dismiss the menu')

  // --- C2: an outside click dismisses -----------------------------------
  await click(addButton())
  if (menuRows().length !== 2) throw new Error('the menu did not reopen')
  await act(async () => {
    document.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  console.log('   rows after an outside pointerdown:', menuRows().length)
  if (menuRows().length !== 0) throw new Error('an outside click did not dismiss the menu')

  // --- B: 新建列 creates a Session without opening anything --------------
  await act(async () => {
    document.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  await click(addButton())
  await click(newColumnRow())
  await act(async () => { await Promise.resolve() })
  console.log('B. workspace connects after 新建列:', JSON.stringify(workspaceConnects),
    '| picker open:', container.querySelectorAll('.sw-modal').length)
  if (workspaceConnects.length !== 1) {
    throw new Error('新建列 did not create a Session: ' + workspaceConnects.length)
  }
  if (container.querySelectorAll('.sw-modal').length !== 0) {
    throw new Error('新建列 opened the picker instead of creating')
  }
  // One seeded pane plus the created one.
  if (container.querySelectorAll('.sw-col').length !== 2) {
    throw new Error('新建列 did not put the Session in a column of its own: ' +
      container.querySelectorAll('.sw-col').length)
  }

  // --- B2: the second row opens the picker ------------------------------
  await click(addButton())
  await click(menuRows()[1])
  const modal = container.querySelectorAll('.sw-modal').length
  console.log('B2. picker opened by 选择已有会话:', modal,
    '| connects unchanged:', workspaceConnects.length)
  if (modal !== 1) throw new Error('选择已有会话 did not open the picker')
  if (workspaceConnects.length !== 1) throw new Error('选择已有会话 created a Session')

  // --- D: the picker no longer hides a second create button -------------
  const footerLabels = [...container.querySelectorAll('.sw-modal-foot button')]
    .map(b => b.textContent.trim())
  console.log('D. picker footer buttons:', JSON.stringify(footerLabels))
  if (footerLabels.some(label => label.includes('新建'))) {
    throw new Error('the picker still offers its own create button')
  }
  const close = [...container.querySelectorAll('.sw-modal-foot button')]
    .find(b => b.textContent.trim() === '关闭')
  await click(close)

  // --- E: the return button belongs to the handed-over Session only ------
  const headerFor = async sessionId => {
    /*
     * The two slots are mounted separately, the way the product does it: the
     * per-Session reporter knows the id, the leading button knows the place.
     */
    const reporterHost = document.createElement('div')
    document.body.appendChild(reporterHost)
    const reporterRoot = createRoot(reporterHost)
    await act(async () => {
      reporterRoot.render(React.createElement(sessionReporter.component, { sessionId }))
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const headerRoot = createRoot(host)
    await act(async () => {
      headerRoot.render(React.createElement(returnAction.component, {}))
    })
    const unmount = async () => {
      await act(async () => { headerRoot.unmount() })
      await act(async () => { reporterRoot.unmount() })
    }
    return { host, headerRoot, reporterRoot, unmount }
  }
  const before = await headerFor(SESSION)
  console.log('E. return button before any handover:', before.host.querySelectorAll('.sw-return').length)
  if (before.host.querySelectorAll('.sw-return').length !== 0) {
    throw new Error('the return button shows before anything was handed over')
  }
  await before.unmount()

  // Hand over, the way a wall click does.
  await act(async () => { sidebarRight.openResource('dsh-resource://file/session/' + SESSION + '/a.ts') })
  await act(async () => { await Promise.resolve() })

  const target = await headerFor(SESSION)
  const shown = target.host.querySelectorAll('.sw-return').length
  console.log('E2. return button for the handed-over Session:', shown)
  if (shown !== 1) throw new Error('the handed-over Session has no way back to the wall')
  await target.unmount()

  /*
   * Only one Session header is on screen at a time, so the unrelated case swaps
   * the reporter rather than mounting a second header beside it.
   */
  const otherSession = await headerFor(OTHER)
  const shownElsewhere = otherSession.host.querySelectorAll('.sw-return').length
  console.log('E3. return button for an unrelated Session:', shownElsewhere)
  if (shownElsewhere !== 0) throw new Error('the return button leaked into an unrelated Session')

  // --- F: it asks the layout for the wall panel -------------------------
  await otherSession.unmount()
  const finalTarget = await headerFor(SESSION)
  await click(finalTarget.host.querySelector('.sw-return'))
  console.log('F. panel selections:', JSON.stringify(panelSelections))
  if (panelSelections.length !== 1 || panelSelections[0] !== 'session-wall') {
    throw new Error('the return button did not select the wall panel: ' + JSON.stringify(panelSelections))
  }

  await finalTarget.unmount()
  console.log('ALL ENTRY CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
