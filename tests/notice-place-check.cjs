/**
 * Where the notice sits and what it looks like.
 *
 * The report was "put it at the top, in a normal bubble" — a layout fact, so it
 * is asserted on computed style rather than by eye.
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
const registrationList = []
const cleanups = []
/** Answer for the next create call. */
let answer = () => 'a'
const ctx = {
  // Keep every dispose so the teardown case can run them, the way the loader does.
  effect(fn) {
    const dispose = fn()
    if (typeof dispose === 'function') cleanups.push(dispose)
    return dispose
  },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { registrationList.push({ options, component }); return () => {} },
    subscribe() { return () => {} },
    getVersion() { return 0 },
    entries() { return [] },
  },
  sessions: { retain(id) { return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } } },
  uiWorkspace: { openWorkspace() {}, async connectWorkspace() { return answer() }, openSession() {} },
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

const useSessions = selector => selector({
  ids: ['a'],
  byId: { a: { id: 'a', displayTitle: '会话', running: false, blank: true, cwd: 'E:/a' } },
})
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ['a'] }],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'ready',
})
const panelProps = {
  useSessions,
  useWorkspaces,
  useSession: selector => selector({ blank: true, awaitingFirstTurn: false, running: false, promptAttempted: false, openState: 'open' }),
  useConversation: selector => selector({ activeTargets: new Set() }),
  SessionProvider: ({ children }) => children,
  renderSlot: () => React.createElement('div', { className: 'stub-body' }),
  renderFactorySlot: () => React.createElement('div', { className: 'stub-body' }),
  sessions: ctx.sessions,
}

const container = document.createElement('div')
document.body.appendChild(container)
const root = createRoot(container)

/** Press the way a person does: pointerdown, then click. */
const press = async element => {
  await act(async () => {
    element.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  await act(async () => {
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
}

/** Ask the Host for a new Session; the Host answers with the blank already up. */
const createAgain = async () => {
  await press(container.querySelector('.sw-add > .sw-btn'))
  const row = container.querySelectorAll('.sw-menu-row')[0]
  if (row === undefined) throw new Error('the add menu did not open')
  await press(row)
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

const main = async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a']] }))
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await act(async () => { await Promise.resolve() })

  // Trigger the reuse guidance.
  await createAgain()

  const notice = document.querySelector('#dsh-session-wall-notice')
  if (notice === null) throw new Error('no notice element')
  const style = globalThis.getComputedStyle(notice)
  console.log('notice style:', JSON.stringify({
    position: style.position,
    top: style.top,
    bottom: style.bottom,
    left: style.left,
    tone: notice.getAttribute('data-tone'),
    radius: style.borderRadius,
    zIndex: style.zIndex,
  }))

  /*
   * Top, not bottom: the report was that a bottom banner covers the transcript
   * the person is reading. The stylesheet must pin it with `top`.
   */
  if (style.top === '' || style.top === 'auto') {
    throw new Error('the notice is not anchored to the top: top=' + style.top)
  }
  if (style.bottom !== '' && style.bottom !== 'auto') {
    throw new Error('the notice is still anchored to the bottom: bottom=' + style.bottom)
  }
  // A bubble, not a full-width bar.
  if (!/^\d+(\.\d+)?px$/.test(style.borderRadius.trim())) {
    throw new Error('the notice is not a rounded bubble: ' + style.borderRadius)
  }
  if (style.position !== 'fixed') throw new Error('the notice is not fixed: ' + style.position)

  /*
   * --- the close button must remove it, not just hide it ----------------
   *
   * The stuck banner could be closed but stayed in the document; a later reload
   * brought it back. "Hidden" and "gone" are different, and only `gone` is
   * durable.
   */
  const closeButton = notice.querySelector('.sw-notice-x')
  if (closeButton === null) throw new Error('the notice has no close button')
  await act(async () => {
    closeButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  const afterClose = document.querySelector('#dsh-session-wall-notice')
  console.log('notice after the close button:', afterClose === null ? 'removed' : 'STILL THERE')
  if (afterClose !== null) throw new Error('the close button only hid the notice')

  /*
   * --- the notice must not outlive the plugin ---------------------------
   *
   * The reported symptom was a notice stuck on screen that could not be
   * dismissed: it lived on `body`, outside the panel, and nothing removed it
   * when the plugin was torn down or the page reloaded. The teardown must take
   * it away.
   */
  /*
   * Show it again before tearing down: the close-button case above already
   * removed the node, and a teardown with nothing to clean proves nothing.
   */
  await createAgain()
  if (document.querySelector('#dsh-session-wall-notice') === null) {
    throw new Error('the notice could not be shown again for the teardown case')
  }

  if (cleanups.length === 0) throw new Error('the plugin registered no teardown to check')
  await act(async () => { for (const dispose of cleanups) dispose() })
  const afterTeardown = document.querySelector('#dsh-session-wall-notice')
  console.log('notice after teardown:', afterTeardown === null ? 'removed' : 'STILL THERE')
  if (afterTeardown !== null) throw new Error('the notice survived the plugin teardown')

  console.log('ALL NOTICE PLACEMENT CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
