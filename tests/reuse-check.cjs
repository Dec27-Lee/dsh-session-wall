/**
 * "Can I not create a second one?"
 *
 * The Host's `connectWorkspace` reuses a blank Session in the Workspace
 * (`ui-workspace/lib/client.js:1417-1431`), so a wall that already holds that
 * blank gets the same id back and the insert is dropped as a duplicate — the
 * click looks like "you may only have one".
 *
 *   A a Host that always answers with the same id must say why, not go silent
 *   B the same click with a fresh id still adds a pane
 *   C a preset is forwarded, because the Host skips a blank listing another one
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
const registrationList = []
const calls = []
let nextId = 0
/** What the fake Host answers with; tests swap this. */
let answer = () => 'fresh-' + (++nextId)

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
    async connectWorkspace(workspaceId, options) {
      calls.push({ workspaceId, options })
      return answer()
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
const panelComponent = registrationList.find(r => r.options.name === 'main' && r.options.key === 'session-wall').component

const row = (id, n) => ({ id, displayTitle: '会话' + n, running: false, blank: false, cwd: 'E:/a' })
let sessionIds = ['a']
let rows = { a: row('a', 0) }
const useSessions = selector => selector({ ids: sessionIds, byId: rows })
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds }],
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
const press = async el => {
  await act(async () => {
    el.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  await act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}
const settle = async () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
const noticeText = () => {
  const el = document.querySelector('#dsh-session-wall-notice')
  return el === null || el.style.display === 'none' ? undefined : el.textContent
}
const hideNotice = () => {
  const el = document.querySelector('#dsh-session-wall-notice')
  if (el !== null) el.style.display = 'none'
}
const newSession = async () => {
  await press(container.querySelector('.sw-add > .sw-btn'))
  await press(container.querySelectorAll('.sw-menu-row')[0])
  await settle()
}
const columns = () => container.querySelectorAll('.sw-col').length

const main = async () => {
  // Start with one Session already on the wall, as the report describes.
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a']] }))
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await act(async () => { await Promise.resolve() })
  console.log('0. starting columns:', columns())

  // --- B: a fresh id adds a pane ----------------------------------------
  await newSession()
  console.log('B. after one create — columns:', columns(), '| notice:', noticeText() ?? '(none)')
  if (columns() !== 2) throw new Error('a fresh create did not add a column: ' + columns())
  if (noticeText() !== undefined) throw new Error('a fresh create warned: ' + noticeText())

  // --- C: the preset is forwarded ---------------------------------------
  console.log('C. host calls:', JSON.stringify(calls.map(c => c.options)))
  if (calls.length !== 1) throw new Error('expected exactly one Host call by now: ' + calls.length)

  /*
   * --- A: the Host reuses the blank already on the wall -----------------
   *
   * This is the reported case: a second "新建会话" answers with the id that is
   * already in a pane. Dropping it silently is what made it look like the wall
   * refuses a second Session, so it has to explain itself.
   */
  answer = () => 'a'
  hideNotice()
  const before = columns()
  await newSession()
  const shown = noticeText()
  console.log('A. reused id — columns:', before, '->', columns(), '| notice:', shown ?? '(none)')
  if (columns() !== before) throw new Error('a duplicate id grew the wall')
  if (shown === undefined) throw new Error('a reused blank said nothing: the click looks refused')
  /*
   * The reuse is normal Host behaviour, so it must not be dressed as a failure:
   * the bubble carries the neutral tone and says what to do next. Only a real
   * refusal may be red.
   */
  const tone = document.querySelector('#dsh-session-wall-notice').getAttribute('data-tone')
  console.log('   tone:', tone)
  if (tone !== 'info') throw new Error('a reused blank was reported in the error tone: ' + tone)
  if (!shown.includes('空会话')) throw new Error('the notice does not explain the reuse: ' + shown)
  // Short: it reports the fact, not a paragraph of advice.
  if (shown.length > 20) throw new Error('the notice is too long: ' + shown.length + ' chars — ' + shown)
  /*
   * The guidance must not open the picker. Choosing an existing Session is a
   * different intent, and the person who just pressed 新建会话 is not asking for
   * it — opening it anyway answers a question they did not ask.
   */
  const pickerAfterReuse = container.querySelectorAll('.sw-modal').length
  console.log('   picker opened by the guidance:', pickerAfterReuse)
  if (pickerAfterReuse !== 0) throw new Error('the reuse guidance opened the Session picker')

  /*
   * It also must not stay up. A note about something that already happened
   * should report and leave; a permanent banner competes with the work.
   */
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 4500)) })
  const leftover = document.querySelector('#dsh-session-wall-notice')
  console.log('   element after the timeout:', leftover === null ? 'removed' : 'still in the document')
  if (leftover !== null) throw new Error('the guidance stayed in the document instead of leaving')

  /*
   * --- D: a real refusal is still an error ------------------------------
   *
   * Without this the tone assertion above could pass on a build that never sets
   * the error tone at all, which would make red guidance invisible.
   */
  answer = async () => { throw new Error('session create failed: agent-preset/invalid') }
  hideNotice()
  await newSession()
  const failureTone = document.querySelector('#dsh-session-wall-notice').getAttribute('data-tone')
  const failureText = noticeText()
  console.log('D. refusal — tone:', failureTone, '| notice:', failureText ?? '(none)')
  if (failureTone !== 'error') throw new Error('a real refusal did not use the error tone: ' + failureTone)
  if (!failureText.includes('失败')) throw new Error('a refusal does not say it failed: ' + failureText)
  const pickerAfterFailure = container.querySelectorAll('.sw-modal').length
  console.log('   picker opened by the failure:', pickerAfterFailure)
  if (pickerAfterFailure !== 0) throw new Error('a failure opened the Session picker unasked')

  console.log('ALL REUSE CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
