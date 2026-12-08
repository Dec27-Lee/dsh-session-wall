/**
 * The pane menu: the shipped Session actions, reachable without leaving the wall.
 *
 * The wall has no Session list of its own, so a person who wants to rename or pin
 * what they are looking at had to open it in the main panel first. The ⋯ button
 * carries those actions into the pane.
 *
 *   A the menu opens and lists only actions the product actually exposes
 *   B pin toggles to unpin for a Session that is already pinned
 *   C archive asks the product to archive that Session
 *   D a refused action is reported instead of swallowed
 *   E an outside press closes the menu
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
/** What the pane menu asked the product to do. */
const acts = []
/** Set to an Error to make the next action refuse. */
let refusal
const workspacesStore = (() => {
  let snapshot = {
    items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ['a'] }],
    archivedSessionIds: [],
    pinnedSessionIds: ['a'],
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
    setPinned(ids) {
      snapshot = { ...snapshot, pinnedSessionIds: ids }
      for (const listener of [...listeners]) listener()
    },
  }
})()

const answer = (name) => {
  acts.push(name)
  if (refusal !== undefined) return Promise.reject(refusal)
  return Promise.resolve()
}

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
    using(id, options, fn) { return Promise.resolve(fn({ binding: { session: { rename: (t) => { acts.push('rename:' + t); return Promise.resolve() } } } })) },
    list: { getSnapshot: () => ({ ids: ['a'], byId: { a: { id: 'a', displayTitle: '格 a', running: false } } }) },
  },
  uiWorkspace: {
    openWorkspace() {},
    async connectWorkspace() { return 'blank' },
    openSession() {},
    pinSession() { return answer('pin') },
    unpinSession() { return answer('unpin') },
    archiveSession() { return answer('archive') },
    forkSession() { return answer('fork') },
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

const useSessions = selector => selector({
  ids: ['a'],
  byId: { a: { id: 'a', displayTitle: '格 a', running: false, blank: false, cwd: 'E:/a' } },
})
const useWorkspaces = selector => {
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
const menuRows = () => [...container.querySelectorAll('.sw-cell-more .sw-menu-row')]
const rowByAction = (action) => menuRows().find(row => row.getAttribute('data-action') === action)
const noticeText = () => {
  const el = document.querySelector('#dsh-session-wall-notice')
  return el === null || el.style.display === 'none' ? undefined : el.textContent
}

const main = async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a']] }))
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await settle()

  /*
   * --- A: the menu opens with the actions that exist --------------------
   *
   * 「标为未读」 belongs to a third-party plugin and 「应用内打开」 is this pane
   * already, so neither may appear: a row that cannot do anything is a lie.
   */
  const more = container.querySelector('.sw-cell-more .sw-more')
  if (more === null) throw new Error('the pane has no ⋯ button')
  await press(more)
  const labels = menuRows().map(row => row.textContent.trim())
  console.log('A. menu rows:', JSON.stringify(labels))
  if (menuRows().length === 0) throw new Error('the ⋯ button opened no menu')
  for (const forbidden of ['标为未读', '在应用中打开']) {
    if (labels.some(label => label.includes(forbidden))) {
      throw new Error('the menu offers an action the product does not expose here: ' + forbidden)
    }
  }
  /*
   * Every row carries its own glyph. A row with only text beside rows that have
   * icons reads as a different kind of item, so the whole list is checked rather
   * than a sample.
   */
  const glyphs = menuRows().map(row => row.querySelector('svg') !== null)
  console.log('A. rows with a glyph:', JSON.stringify(glyphs))
  if (glyphs.some(present => present === false)) {
    throw new Error('a menu row has no icon: ' + JSON.stringify(glyphs))
  }

  /*
   * --- B: pin flips to unpin for an already pinned Session --------------
   */
  console.log('B. pin row label while pinned:', (rowByAction('pin') ?? {}).textContent)
  const pinRow = rowByAction('pin')
  if (pinRow === undefined || !pinRow.textContent.includes('取消置顶')) {
    throw new Error('a pinned Session is not offered unpin: ' + JSON.stringify(labels))
  }
  await press(pinRow)
  await settle()
  console.log('   actions asked:', JSON.stringify(acts))
  if (!acts.includes('unpin')) throw new Error('pressing the pin row did not unpin: ' + JSON.stringify(acts))

  /*
   * --- C: archive reaches the product ----------------------------------
   */
  acts.length = 0
  await press(container.querySelector('.sw-cell-more .sw-more'))
  await press(rowByAction('archive'))
  await settle()
  console.log('C. actions asked:', JSON.stringify(acts))
  if (!acts.includes('archive')) throw new Error('the archive row did not archive: ' + JSON.stringify(acts))

  /*
   * --- D: a refused action is reported ---------------------------------
   *
   * Archive can refuse (running work needs confirmation). Swallowing that left the
   * row looking inert, which is exactly the complaint the menu is meant to avoid.
   */
  refusal = new Error('this Session is still running')
  acts.length = 0
  await press(container.querySelector('.sw-cell-more .sw-more'))
  await press(rowByAction('archive'))
  await settle()
  const shown = noticeText()
  console.log('D. notice after a refusal:', shown)
  if (shown === undefined || !shown.includes('操作失败')) {
    throw new Error('a refused action was swallowed instead of being reported')
  }
  refusal = undefined

  /*
   * --- E: an outside press closes the menu ------------------------------
   */
  await press(container.querySelector('.sw-cell-more .sw-more'))
  if (menuRows().length === 0) throw new Error('the menu did not reopen for the outside-press case')
  await act(async () => {
    container.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true }))
  })
  await settle()
  console.log('E. rows after an outside press:', menuRows().length)
  if (menuRows().length !== 0) throw new Error('the menu stayed open after an outside press')

  /*
   * --- F: renaming raises a dialog, not a prompt ------------------------
   *
   * `window.prompt` is disabled in Electron, so pressing 重命名 did nothing at
   * all. The product's own sidebar uses a dialog for the same job; so does this.
   */
  acts.length = 0
  await press(container.querySelector('.sw-cell-more .sw-more'))
  await press(rowByAction('rename'))
  await settle()
  const dialog = container.querySelector('.sw-rename')
  console.log('F. rename dialog opened:', dialog !== null)
  if (dialog === null) throw new Error('重命名 did not open a dialog')
  const input = dialog.querySelector('.sw-rename-input')
  const confirm = [...dialog.querySelectorAll('.sw-btn')].find(b => b.textContent.trim() === '重命名')
  if (input === null || confirm === undefined) throw new Error('the rename dialog is missing its input or button')
  console.log('   prefilled with the current title:', JSON.stringify(input.value))
  if (input.value !== '格 a') throw new Error('the dialog is not prefilled with the current title: ' + input.value)
  /*
   * An unchanged name cannot be committed — the product holds its button back for
   * the same reason, and an empty name is not a name.
   */
  console.log('   button held back while unchanged:', confirm.disabled)
  if (!confirm.disabled) throw new Error('the dialog offers to commit an unchanged title')

  await act(async () => {
    input.value = '新名字'
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await settle()
  await act(async () => {
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  await settle()
  console.log('F. actions asked:', JSON.stringify(acts))
  if (!acts.includes('rename:新名字')) {
    throw new Error('pressing Enter did not commit the new name: ' + JSON.stringify(acts))
  }
  if (container.querySelector('.sw-rename') !== null) {
    throw new Error('the dialog stayed open after a successful rename')
  }

  await act(async () => { root.unmount() })
  console.log('ALL PANE-MENU CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
