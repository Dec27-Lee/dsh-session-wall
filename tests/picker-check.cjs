// Picker behaviour: archived and subagent rows hidden, search filters, the row
// cap holds, keyboard selects, and "new session" reaches the workspace flow.
const path = require('path')
const NM = path.resolve(__dirname, '../node_modules') + '/'
const React = require(NM + 'react')
const { createRoot } = require(NM + 'react-dom/client')
const { Window } = require(path.resolve(__dirname, '../node_modules/happy-dom'))

const window = new Window({ url: 'http://localhost/' })
globalThis.window = window
globalThis.document = window.document
globalThis.navigator = window.navigator
globalThis.HTMLElement = window.HTMLElement
globalThis.Element = window.Element
globalThis.Node = window.Node
globalThis.Event = window.Event
globalThis.requestAnimationFrame = fn => setTimeout(() => fn(Date.now()), 0)
globalThis.cancelAnimationFrame = id => clearTimeout(id)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let registered
window.__ModuleLoader__ = { load({ id, factory }) { registered = { id, exports: factory(() => React) } } }
require(path.resolve(__dirname, '../lib/client.js'))

const slots = []
let connected = []
const opened = []
const ctx = {
  effect(fn) { fn() },
  slots: {
    inject(name, fn) { fn(); return () => {} },
    register(options, component) { slots.push({ options, component }); return () => {} },
    // The real registry is one object: registration plus the read surface a cell head uses.
    subscribe() { return () => {} },
    getVersion() { return 0 },
    entries() { return [] },
  },
  sessions: { retain(id) { return { sessionId: id, release() {}, binding: {}, ready: Promise.resolve() } } },
  uiWorkspace: {
    openWorkspace() {},
    openSession(sessionId) { opened.push(sessionId) },
    // The registration closes over this service, so the stub lives here.
    connectWorkspace: async (workspaceId) => { connected.push(workspaceId); return 'fresh' },
  },
}
registered.exports.apply(ctx)
const panelComponent = slots.find(s => s.options.name === 'main' && s.options.key === 'session-wall').component

const row = (id, title, extra = {}) => ({
  id, displayTitle: title, running: false, blank: false, cwd: `E:/${id}`, ...extra,
})

const sessionsStore = (() => {
  let snapshot = { ids: [], byId: {}, projectionsBySession: {} }
  const listeners = new Set()
  return {
    set(next) { snapshot = next; for (const listener of [...listeners]) listener() },
    get() { return snapshot },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  }
})()
const workspaceStore = (() => {
  let snapshot = { items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: [] }], archivedSessionIds: [], pinnedSessionIds: [], phase: 'ready', state: 'ready' }
  const listeners = new Set()
  return {
    set(next) { snapshot = next; for (const listener of [...listeners]) listener() },
    get() { return snapshot },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
  }
})()

function useSessions(selector) {
  const [, bump] = React.useState(0)
  React.useEffect(() => sessionsStore.subscribe(() => bump(n => n + 1)), [])
  return selector(sessionsStore.get())
}
function useWorkspaces(selector) {
  const [, bump] = React.useState(0)
  React.useEffect(() => workspaceStore.subscribe(() => bump(n => n + 1)), [])
  return selector(workspaceStore.get())
}

const SessionProvider = ({ session, children }) => React.createElement('div', { 'data-session': session.sessionId }, children)
const renderSlot = () => React.createElement('div', { 'data-cell': '1' })
const { act } = React

async function main() {
  // 200 ordinary rows + hidden ones, to also exercise the mount cap.
  const byId = {}
  const ids = []
  for (let index = 0; index < 200; index += 1) {
    const id = `s${index}`
    ids.push(id)
    byId[id] = row(id, `会话 ${index}`)
  }
  ids.push('archived1'); byId.archived1 = row('archived1', '已归档的会话')
  ids.push('sub1'); byId.sub1 = row('sub1', '子代理会话', { origin: 'subagent' })
  sessionsStore.set({ ids, byId, projectionsBySession: {} })
  workspaceStore.set({ ...workspaceStore.get(), archivedSessionIds: ['archived1'], sessionIds: ['s1'] })

  /*
   * Start with one pane: an empty wall auto-opens a blank Session (covered by
   * empty-wall-check), which would add a Host call and shift the counts below.
   */
  window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [['s1']] }))
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(React.createElement(panelComponent, {
      sessions: ctx.sessions, renderSlot, SessionProvider, useSessions, useWorkspaces,
      openWorkspace() {},
    }))
  })

  const click = async element => act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
  const openPicker = async () => {
    const addButton = [...container.querySelectorAll('.sw-add > .sw-btn')][0]
    await click(addButton)
    // 选择已有会话 is the second row.
    await click([...container.querySelectorAll('.sw-menu-row')][1])
  }
  const rowTitles = () => [...container.querySelectorAll('.sw-pick-row .sw-pick-title')].map(n => n.textContent)
  const search = () => container.querySelector('.sw-search')
  const type = async value => act(async () => {
    const input = search()
    input.value = value
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })

  // --- A: archived and subagent rows never appear ------------------------
  await openPicker()
  const firstTitles = rowTitles()
  console.log('A. rows mounted:', firstTitles.length, '| first:', firstTitles[0], '| last:', firstTitles[firstTitles.length - 1])
  if (firstTitles.includes('已归档的会话')) throw new Error('archived row was offered')
  if (firstTitles.includes('子代理会话')) throw new Error('subagent row was offered')
  if (firstTitles.length !== 40) throw new Error('row cap not applied, mounted ' + firstTitles.length)

  // --- B: search narrows to the match, archive stays hidden --------------
  await type('会话 137')
  const searched = rowTitles()
  console.log('B. search "会话 137" ->', searched)
  if (searched.length !== 1 || searched[0] !== '会话 137') throw new Error('search did not narrow: ' + searched.join(','))

  await type('已归档')
  const archivedHits = rowTitles()
  console.log('   search "已归档" ->', archivedHits, '(archived must stay hidden)')
  if (archivedHits.length !== 0) throw new Error('search surfaced an archived row')

  // --- C: Enter adds the highlighted row and marks it added --------------
  await type('会话 3')
  const searchInput = search()
  await act(async () => { searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  const cells = [...container.querySelectorAll('.sw-cell-title')].map(n => n.textContent)
  const marked = container.querySelector('.sw-pick-row')?.getAttribute('data-added')
  console.log('C. after Enter: cells =', cells, '| row data-added =', marked)
  if (!cells.includes('会话 3')) throw new Error('Enter did not add the highlighted row')
  if (marked !== 'true') throw new Error('added row was not marked 已添加')

  /*
   * A picked Session gets a column of its own at the right edge.
   *
   * It used to land as one more cell at the bottom of the last column, which on
   * a wall that already had a stack read as "the wall will not make room". Equal
   * width by default; stacking is what the split controls are for.
   */
  const layout = [...container.querySelectorAll('.sw-col')].map(col =>
    [...col.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
  console.log('C2. layout after picking:', JSON.stringify(layout))
  if (layout.length !== 2) {
    throw new Error('picking on a seeded wall did not add exactly one column: ' + JSON.stringify(layout))
  }
  const pickedColumn = layout.findIndex(column => column.includes('会话 3'))
  if (pickedColumn === -1) throw new Error('the picked Session is in no column')
  if (layout[pickedColumn].length !== 1) {
    throw new Error('the picked Session was stacked on existing panes instead of starting a column: ' +
      JSON.stringify(layout[pickedColumn]))
  }
  if (pickedColumn !== layout.length - 1) {
    throw new Error('the picked Session did not open at the right edge: column ' + pickedColumn + ' of ' + layout.length)
  }

  /*
   * Re-opening the picker and clicking the row already on the wall must not add
   * it a second time. The row is still listed (marked 已添加), so the refusal has
   * to come from the picker, not from the row being absent.
   */
  await openPicker()
  const alreadyAdded = container.querySelector('.sw-pick-row[data-added="true"]')
  if (alreadyAdded === null) throw new Error('an added row is not marked 已添加')
  await click(alreadyAdded)
  const afterReclick = [...container.querySelectorAll('.sw-cell-title')].map(n => n.textContent)
  console.log('   after re-clicking an added row:', afterReclick)
  if (afterReclick.length !== cells.length) throw new Error('re-clicking an added row duplicated a cell')

  // --- D: Escape closes without adding ----------------------------------
  await openPicker()
  await act(async () => { search().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  const afterEscape = [...container.querySelectorAll('.sw-cell-title')].map(n => n.textContent)
  console.log('D. after Escape: cells =', afterEscape)
  if (container.querySelector('.sw-modal') !== null) throw new Error('Escape did not close the dialog')
  if (afterEscape.length !== cells.length) throw new Error('Escape added a cell')

  // --- E: new Session goes through the Workspace flow --------------------
  // 新建会话 is the add menu's first row.
  await click([...container.querySelectorAll('.sw-add > .sw-btn')][0])
  await click([...container.querySelectorAll('.sw-menu-row')][0])
  await act(async () => { await Promise.resolve() })
  console.log('E. connectWorkspace called with:', connected, '| cells =', [...container.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
  if (connected.length !== 1 || connected[0] !== 'w1') throw new Error('new session did not use the wall workspace: ' + connected)
  if (container.querySelector('.sw-modal') !== null) throw new Error('new session left the dialog open')

  // --- F: the cell head opens the Session in the main panel --------------
  await click(container.querySelector('.sw-cell .sw-open'))
  console.log('F. opened in main panel:', opened)
  if (opened.length !== 1) throw new Error('the open button did not reach openSession')

  /*
   * --- G: on a wall that already has columns ----------------------------
   *
   * This is the reported case. C only proved the empty wall, where "a column of
   * its own" and "the bottom of the last column" look the same. Two seeded
   * columns make the difference visible.
   */
  await act(async () => { root.unmount() })
  window.localStorage.setItem('dsh-session-wall.v1', JSON.stringify({ columns: [['s1'], ['s2']] }))
  const seeded = document.createElement('div')
  document.body.appendChild(seeded)
  const seededRoot = createRoot(seeded)
  await act(async () => {
    seededRoot.render(React.createElement(panelComponent, {
      sessions: ctx.sessions, renderSlot, SessionProvider, useSessions, useWorkspaces,
      openWorkspace() {},
    }))
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })

  const readLayout = () => [...seeded.querySelectorAll('.sw-col')].map(col =>
    [...col.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
  console.log('G. seeded layout:', JSON.stringify(readLayout()))

  // Pick an existing Session through the menu's second row.
  await click(seeded.querySelector('.sw-add > .sw-btn'))
  await click(seeded.querySelectorAll('.sw-menu-row')[1])
  // Pick one that is not already on the wall; added rows still show, marked.
  const pickRow = [...seeded.querySelectorAll('.sw-pick-row')]
    .find(candidate => candidate.getAttribute('data-added') !== 'true')
  if (pickRow === undefined) throw new Error('the picker offered no unadded row')
  const pickTitle = pickRow.querySelector('.sw-pick-title').textContent
  await click(pickRow)
  const grown = readLayout()
  console.log('G2. after picking', JSON.stringify(pickTitle), '->', JSON.stringify(grown))
  if (grown.length !== 3) throw new Error('picking a Session did not add a column: ' + JSON.stringify(grown))
  const newest = grown[grown.length - 1]
  if (newest.length !== 1) throw new Error('the picked Session shared a column with existing panes: ' + JSON.stringify(newest))
  if (newest[0] !== pickTitle) throw new Error('the new column is not the picked Session: ' + JSON.stringify(newest))
  await act(async () => { seededRoot.unmount() })

  console.log('ALL PICKER CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
