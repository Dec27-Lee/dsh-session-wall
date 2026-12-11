/**
 * The pane Session panel: each pane can show the environment and subagents of
 * the Session it holds.
 *
 * The product ships this panel, but it lives in the conversation title bar and
 * owns the Chat view's single aside occupant, so a pane cannot host it. What the
 * pane does instead is read the same two stores the shipped panel reads.
 *
 *   A the header button opens the card with an environment and a subagents section
 *   B the folder row names the directory and its parent, from the projection
 *   C subagent rows run first, mark the finished ones, and drop external tasks
 *   D an unread catalog is not reported as "no subagents"
 *   E the durations read as whole seconds, at two units at most
 *   F a press outside closes it, Escape closes it, a press inside does not
 *   G background jobs: live first, dots by outcome, hidden rows named
 *   H the job roster is only watched while the panel is open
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
require(path.resolve(__dirname, '../lib/client.js'))

const STORAGE_KEY = 'dsh-session-wall.v1'
const NO_TABS = []

/** A subscribable store so the check can move a Session from unread to read. */
function storeOf(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    set(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

const workspacesStore = storeOf({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ['a'] }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})

/*
 * A running child whose open turn began 45 seconds ago, so its row has to show
 * `45秒` — not a huge number computed from an epoch-0 start.
 */
const RUNNING_SINCE = Date.now() - 45_000

const rowA = (extra) => ({
  id: 'a',
  displayTitle: '格 a',
  running: false,
  blank: false,
  cwd: 'E:/a',
  updatedAt: 0,
  ...extra,
})

/**
 * Three children: `b1` running, `b2` finished, `b3` external. The catalog lists
 * them newest-last so the order the panel computes is not the order it reads.
 *
 * `b2` finished a moment ago, so its update time is NEWER than the running
 * child's turn start. Without the running-first key it would sort to the top,
 * which is what makes the order check able to fail.
 */
const catalogOpen = {
  ids: ['a'],
  byId: {
    a: rowA(),
    b1: { id: 'b1', displayTitle: '跑着的', running: true, updatedAt: 5, projectionValues: {
      title: '跑着的',
      subagentTiming: { settledMs: 0, active: { since: RUNNING_SINCE, through: RUNNING_SINCE } },
    } },
    b2: { id: 'b2', displayTitle: '完事的', running: false, updatedAt: Date.now(), projectionValues: {
      title: '完事的',
      subagentTiming: { settledMs: 485000, lastTurnCompleted: true },
    } },
    b3: { id: 'b3', displayTitle: '外部任务', running: false, updatedAt: 10 },
  },
  projectionsBySession: {
    a: {
      state: 'ready',
      error: null,
      values: {
        workingDirectory: 'E:/Develop_E/dsh/plugin',
        subagentCatalog: [
          { id: 'b3', mode: 'external', createdAt: 100, name: '外部任务' },
          { id: 'b2', mode: 'continuable', createdAt: 20, name: '完事的', label: '完事的' },
          { id: 'b1', mode: 'continuable', createdAt: 10, name: '跑着的', label: '跑着的' },
        ],
      },
    },
  },
}

const catalogUnread = {
  ids: ['a'],
  byId: { a: rowA() },
  projectionsBySession: {
    a: { state: 'loading', error: null, values: { workingDirectory: 'E:/Develop_E/dsh/plugin' } },
  },
}

const catalogEmpty = {
  ids: ['a'],
  byId: { a: rowA() },
  projectionsBySession: {
    a: { state: 'ready', error: null, values: { workingDirectory: 'E:/Develop_E/dsh/plugin', subagentCatalog: [] } },
  },
}

const sessionStore = storeOf(catalogOpen)

/*
 * A job roster with one live job, one completed with a nonzero exit code, one
 * killed, one failed, and two more live ones so a group of three still fits —
 * the fold is exercised separately, below, by a roster of seven.
 */
const jobsSnapshot = (rows) => ({ rows, observed: {} })
const jobStore = storeOf(jobsSnapshot({}))
/** How many roster streams are open right now. */
let watching = 0

const ctx = {
  effect(fn) { fn(); return () => {} },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { registrations.push({ options, component }); return () => {} },
    subscribe() { return () => {} },
    getVersion() { return 0 },
    entries() { return [] },
  },
  sessions: {
    retain(id) { return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } },
    list: { getSnapshot: () => sessionStore.getSnapshot() },
  },
  uiWorkspace: {
    openWorkspace() {},
    async connectWorkspace() { return 'blank' },
    openSession() {},
    pinSession() { return Promise.resolve() },
    unpinSession() { return Promise.resolve() },
    archiveSession() { return Promise.resolve() },
    forkSession() { return Promise.resolve() },
  },
  sidebarRight: {
    openTabs: { subscribe: () => () => {}, getSnapshot: () => NO_TABS },
    mounted: { subscribe: () => () => {}, getSnapshot: () => undefined },
    openResource() { throw new Error('no surface') },
    openTab() { throw new Error('no surface') },
    openContent() { throw new Error('no surface') },
  },
  /*
   * Only the job service is present: the wall reaches background jobs through
   * `ctx.get('jobs')` precisely so a host without the job controller still
   * activates, so the fake has to answer that question the same way. Returning
   * the model itself exercises the plugin's own binding of `getSnapshot` and
   * `subscribe`, which is the part that would break silently.
   */
  get(name) {
    if (name !== 'jobs') return undefined
    return {
      state: jobStore,
      watchRows: () => {
        watching += 1
        return () => { watching -= 1 }
      },
    }
  },
}
const registrations = []
registered.exports.apply(ctx)
const panelComponent = registrations.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

const useSessions = (selector) => {
  React.useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot, sessionStore.getSnapshot)
  return selector(sessionStore.getSnapshot())
}
const useWorkspaces = (selector) => {
  React.useSyncExternalStore(workspacesStore.subscribe, workspacesStore.getSnapshot, workspacesStore.getSnapshot)
  return selector(workspacesStore.getSnapshot())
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
const root = createRoot(container)
const settle = async () => act(async () => {
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
})
const press = async (el) => {
  await act(async () => { el.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true })) })
  await act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const toggle = () => container.querySelector('.sw-cell-head .sw-panel-toggle')
const card = () => container.querySelector('.sw-panel')
const sectionOf = (name) => card() === null ? undefined : card().querySelector(`[data-panel-section="${name}"]`)
const subagentRows = () => [...container.querySelectorAll('.sw-panel [data-subagent]')]
const openPanel = async () => {
  const button = toggle()
  if (button === null) throw new Error('the pane header has no Session panel button')
  await press(button)
  await settle()
  if (card() === null) throw new Error('the button opened no panel')
}
const closePanel = async () => {
  if (card() === null) return
  await press(toggle())
  await settle()
}

const main = async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a']] }))
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await settle()

  /*
   * --- A: the button opens both sections -------------------------------
   */
  console.log('A. header button present:', toggle() !== null, '| panel open before press:', card() !== null)
  await openPanel()
  console.log('A. sections:', JSON.stringify([...card().querySelectorAll('[data-panel-section]')].map(el => el.dataset.panelSection)))
  if (sectionOf('environment') === undefined) throw new Error('the panel has no environment section')
  if (sectionOf('subagents') === undefined) throw new Error('the panel has no subagents section')
  const expanded = toggle().getAttribute('aria-expanded')
  console.log('A. aria-expanded:', expanded)
  if (expanded !== 'true') throw new Error('the button does not report the panel as open: ' + expanded)
  /*
   * It sits immediately before ⋯ — both open a popover, so they read as one
   * pair of controls, and `↗` / ✕ stay apart from them.
   */
  const headerOrder = [...container.querySelector('.sw-cell-line').children].map(el => el.className)
  const at = headerOrder.indexOf('sw-panel-slot')
  console.log('A. header order:', JSON.stringify(headerOrder))
  if (at < 0) throw new Error('the panel control is not in the pane header: ' + JSON.stringify(headerOrder))
  if (headerOrder[at + 1] !== 'sw-cell-more') {
    throw new Error('the panel control is not immediately before the ⋯ menu: ' + JSON.stringify(headerOrder.slice(at)))
  }

  /*
   * --- B: the folder row reads name then parent ------------------------
   */
  const folder = sectionOf('environment').querySelector('.sw-panel-text')
  console.log('B. folder row:', JSON.stringify(folder === null ? undefined : folder.textContent))
  if (folder === null) throw new Error('the environment section has no folder row')
  if (!folder.textContent.includes('plugin') || !folder.textContent.includes('E:/Develop_E/dsh')) {
    throw new Error('the folder row does not name the directory and its parent: ' + folder.textContent)
  }

  /*
   * --- C: running first, finished marked, external dropped -------------
   */
  const ids = subagentRows().map(row => row.getAttribute('data-subagent'))
  console.log('C. subagent rows:', JSON.stringify(ids))
  if (ids[0] !== 'b1') throw new Error('the running subagent is not first: ' + JSON.stringify(ids))
  if (ids.includes('b3')) throw new Error('an external task is listed as a subagent: ' + JSON.stringify(ids))
  if (ids.length !== 2) throw new Error('expected two local subagents, got ' + ids.length)
  const dots = subagentRows().map(row => {
    const dot = row.querySelector('.sw-panel-dot')
    return dot === null ? undefined : dot.dataset.state
  })
  console.log('C. dots:', JSON.stringify(dots))
  if (dots[0] !== 'ongoing') throw new Error('the running row is not marked running')
  if (dots[1] !== 'done') throw new Error('the finished row is not marked done')
  const progress = sectionOf('subagents').querySelector('.sw-panel-count')
  console.log('C. progress:', JSON.stringify(progress === null ? undefined : progress.textContent))
  if (progress === null || !progress.textContent.includes('1 已完成') || !progress.textContent.includes('1 进行中')) {
    throw new Error('the section title does not count the rows: ' + (progress === null ? 'none' : progress.textContent))
  }

  /*
   * --- D: an unread catalog is not "no subagents" ----------------------
   *
   * The two look identical as an empty list, and reporting an unread catalog as
   * empty would be a wrong answer rather than a missing one.
   */
  await closePanel()
  sessionStore.set(catalogUnread)
  await settle()
  await openPanel()
  const unread = sectionOf('subagents').textContent
  console.log('D. unread catalog:', JSON.stringify(unread))
  if (!unread.includes('未读取') && !unread.includes('正在读取')) {
    throw new Error('an unread catalog is not reported as unread: ' + unread)
  }
  if (unread.includes('没有子智能体')) throw new Error('an unread catalog is reported as having no subagents')
  await closePanel()
  sessionStore.set(catalogEmpty)
  await settle()
  await openPanel()
  const empty = sectionOf('subagents').textContent
  console.log('D. read, empty catalog:', JSON.stringify(empty))
  if (!empty.includes('没有子智能体')) throw new Error('a read, empty catalog is not reported as empty: ' + empty)

  /*
   * --- E: durations read as whole seconds ------------------------------
   */
  sessionStore.set(catalogOpen)
  await closePanel()
  await settle()
  await openPanel()
  const spans = subagentRows().map(row => {
    const span = row.querySelector('.sw-panel-span')
    return span === null ? undefined : span.textContent
  })
  console.log('E. durations:', JSON.stringify(spans))
  if (spans[1] !== '8分05秒') throw new Error('the finished duration is not compact whole seconds: ' + spans[1])
  console.log('E. running duration at 45s:', JSON.stringify(spans[0]))
  if (spans[0] !== '45秒') throw new Error('a running duration is not whole seconds: ' + spans[0])

  /*
   * --- F: dismissal ----------------------------------------------------
   *
   * A press anywhere in the pane is someone working, not someone closing it.
   */
  await act(async () => {
    container.querySelector('.sw-cell-main').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  await settle()
  console.log('F. open after a press inside the pane:', card() !== null)
  if (card() === null) throw new Error('a press inside the pane closed its own panel')

  await act(async () => {
    container.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  await settle()
  console.log('F. open after a press outside:', card() !== null)
  if (card() !== null) throw new Error('the panel stayed open after a press outside it')

  await openPanel()
  await act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await settle()
  console.log('F. open after Escape:', card() !== null)
  if (card() !== null) throw new Error('the panel ignored Escape')

  /*
   * --- G: background jobs ----------------------------------------------
   *
   * The section appears only once the Session has a job, live work leads, and
   * the dot says why a settled job stopped — a nonzero exit is the command
   * reporting failure, `killed` is work ended on request, `failed` is the job
   * itself breaking. Those are three different outcomes and three different
   * colours in the shipped panel.
   */
  jobStore.set(jobsSnapshot({
    a: [
      { id: 'j1', kind: 'bash', label: 'npm run build', status: 'running', startedAt: Date.now() - 90_000, output: { total: 0, earliest: 0 } },
      { id: 'j5', kind: 'bash', label: 'npm run watch', status: 'running', startedAt: Date.now() - 5_000, output: { total: 0, earliest: 0 } },
      { id: 'j2', kind: 'bash', label: 'npm test', status: 'completed', exitCode: 3, startedAt: 1, finishedAt: 2, output: { total: 0, earliest: 0 } },
      { id: 'j3', kind: 'bash', label: 'sleep 99', status: 'killed', startedAt: 1, finishedAt: 2, output: { total: 0, earliest: 0 } },
      { id: 'j4', kind: 'bash', label: 'broken', status: 'failed', startedAt: 1, finishedAt: 2, output: { total: 0, earliest: 0 } },
    ],
  }))
  await openPanel()
  const jobsSection = sectionOf('jobs')
  console.log('G. jobs section present:', jobsSection !== undefined)
  if (jobsSection === undefined) throw new Error('a Session with a background job shows no jobs section')
  const jobIds = [...jobsSection.querySelectorAll('[data-job]')].map(el => el.getAttribute('data-job'))
  console.log('G. job rows:', JSON.stringify(jobIds))
  /*
   * Two live jobs, started five seconds apart: the newer one leads, which is
   * the one ordering the shipped section uses and the reason this fixture has
   * two live rows at all — with a single live row any sort looks correct.
   */
  if (jobIds[0] !== 'j5' || jobIds[1] !== 'j1') {
    throw new Error('the live jobs are not ordered newest first: ' + JSON.stringify(jobIds))
  }
  const jobDots = [...jobsSection.querySelectorAll('[data-job]')].map(el => el.querySelector('.sw-panel-dot').dataset.state)
  console.log('G. job dots:', JSON.stringify(jobDots))
  if (jobDots[0] !== 'ongoing') throw new Error('a running job is not marked ongoing: ' + JSON.stringify(jobDots))
  if (jobDots[1] !== 'ongoing') throw new Error('the second running job is not marked ongoing')
  if (jobDots[2] !== 'warning') throw new Error('a nonzero exit is not marked as a command failure')
  if (jobDots[3] !== 'warning') throw new Error('a killed job is not marked as ended on request')
  if (jobDots[4] !== 'error') throw new Error('a failed job is not marked as broken')
  const count = jobsSection.querySelector('.sw-panel-count')
  console.log('G. live count:', JSON.stringify(count === null ? undefined : count.textContent))
  if (count === null || !count.textContent.includes('2 进行中')) throw new Error('the jobs heading does not count live work')

  /*
   * More rows than one glance holds are named, not dropped.
   */
  const many = []
  for (let index = 0; index < 7; index += 1) {
    many.push({ id: 'k' + index, kind: 'bash', label: 'job ' + index, status: 'completed', startedAt: index, finishedAt: index, output: { total: 0, earliest: 0 } })
  }
  jobStore.set(jobsSnapshot({ a: many }))
  await settle()
  const settledRows = [...sectionOf('jobs').querySelectorAll('[data-job]')].length
  const hidden = sectionOf('jobs').querySelector('[data-jobs-hidden="settled"]')
  console.log('G. seven settled: shown', settledRows, '| hidden note', JSON.stringify(hidden === null ? undefined : hidden.textContent))
  if (settledRows !== 5) throw new Error('seven settled jobs did not hold back to five: ' + settledRows)
  if (hidden === null || !hidden.textContent.includes('2')) throw new Error('the held-back settled rows are not named')

  /*
   * --- H: the roster is watched only while the panel is open ------------
   *
   * A wall of nine panes must not hold nine job streams for panels nobody
   * opened.
   */
  await closePanel()
  console.log('H. streams while closed:', watching)
  if (watching !== 0) throw new Error('the panel holds a job stream while closed: ' + watching)
  await openPanel()
  console.log('H. streams while open:', watching)
  if (watching !== 1) throw new Error('the open panel is not watching exactly one roster: ' + watching)
  await closePanel()
  console.log('H. streams after closing again:', watching)
  if (watching !== 0) throw new Error('closing the panel did not release the stream: ' + watching)

  await act(async () => { root.unmount() })
  console.log('ALL SESSION-PANEL CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
