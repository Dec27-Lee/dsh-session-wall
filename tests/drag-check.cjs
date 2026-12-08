/**
 * Rearranging panes by dragging the grip.
 *
 * The geometry mirrors herdr (`src/layout.rs`): within a quarter of a pane's span
 * counts as "against that edge" and splits; the middle swaps. Panes too small to
 * be cut one way do not offer that way at all.
 *
 *   A dropZoneAt: quarter rule, all four edges, and the middle
 *   B dropZoneRect: the preview is the half that will be taken
 *   C a tiny pane refuses the cut it cannot make
 *   D dragging a pane onto another's edge moves it there (no duplicate, no loss)
 *   E dropping onto the middle swaps the two places
 *   F dropping on nothing (or on itself) changes nothing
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
const pluginPath = path.resolve('E:/Develop_E/dsh/plugin/dsh-session-wall/lib/client.js')
require(pluginPath)
/** The geometry helpers are module-local; re-require to test them through the public path. */
const source = require('node:fs').readFileSync(pluginPath, 'utf8')

const STORAGE_KEY = 'dsh-session-wall.v1'
const NO_TABS = []
const registrations = []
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
    async connectWorkspace() { return 'unused' },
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

const ids = ['a', 'b', 'c', 'd']
const rows = Object.fromEntries(ids.map(id => [id, {
  id, displayTitle: '格 ' + id, running: false, blank: false, cwd: 'E:/a',
}]))
const useSessions = selector => selector({ ids, byId: rows })
const useWorkspaces = selector => selector({
  items: [{ workspaceId: 'w1', path: 'E:/a', title: 'w1', sessionIds: ids }],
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

/*
 * happy-dom reports every element rect as zero, which would make every pointer
 * read as the top-left corner. Give each pane a real box so the edge/middle
 * decision has something to decide on.
 */
const PANE = { width: 400, height: 300 }
const installGeometry = () => {
  const grid = container.querySelector('.sw-grid')
  if (grid !== null) grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1200, height: 600, right: 1200, bottom: 600 })
  /*
   * Lay the panes out the way the CSS does — a column is a vertical stack, and
   * columns sit side by side — instead of one flat row. A flat row would put two
   * panes of the same column on top of each other and make every pointer hit the
   * wrong one.
   */
  const columnWidth = 1200 / Math.max(1, container.querySelectorAll('.sw-col').length)
  container.querySelectorAll('.sw-col').forEach((column, columnIndex) => {
    const cells = [...column.querySelectorAll('.sw-cell')]
    const cellHeight = 600 / Math.max(1, cells.length)
    cells.forEach((cell, rowIndex) => {
      const left = columnIndex * columnWidth
      const top = rowIndex * cellHeight
      cell.getBoundingClientRect = () => ({
        left, top, width: columnWidth, height: cellHeight,
        right: left + columnWidth, bottom: top + cellHeight,
      })
    })
  })
  /*
   * `elementFromPoint` is what the drag reads; answer from the same boxes so the
   * test exercises the real code path instead of stubbing the decision.
   */
  document.elementFromPoint = (x, y) => {
    let hit = null
    container.querySelectorAll('.sw-cell').forEach(cell => {
      const box = cell.getBoundingClientRect()
      if (x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height) hit = cell
    })
    return hit
  }
}

const container = document.createElement('div')
document.body.appendChild(container)
let root
const settle = async () => act(async () => {
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
})
const shape = () => [...container.querySelectorAll('.sw-col')].map(col =>
  [...col.querySelectorAll('.sw-cell-title')].map(n => n.textContent))
const geometry = () => {
  /*
   * Load the module's own helpers by evaluating its function declarations in a
   * fresh context: they are pure, and copying them here would let the test and
   * the app drift apart.
   */
  const sandbox = {}
  const pick = name => {
    const start = source.indexOf('    function ' + name + '(')
    if (start === -1) throw new Error('helper not found in source: ' + name)
    let depth = 0
    let index = source.indexOf('{', start)
    const end = (() => {
      for (let i = index; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1
        else if (source[i] === '}') {
          depth -= 1
          if (depth === 0) return i + 1
        }
      }
      throw new Error('unbalanced braces for ' + name)
    })()
    return source.slice(start, end)
  }
  const constants = 'const EDGE_SHARE = 4; const LEAST_SPLIT_WIDTH = 24; const LEAST_SPLIT_HEIGHT = 10;'
  const body = constants + '\n' + pick('dropZoneAt') + '\n' + pick('dropZoneRect')
  // eslint-disable-next-line no-new-func
  const factory = new Function(body + '\nreturn { dropZoneAt, dropZoneRect }')
  Object.assign(sandbox, factory())
  return sandbox
}

const main = async () => {
  const { dropZoneAt, dropZoneRect } = geometry()

  // --- A: the quarter rule ----------------------------------------------
  const pane = { left: 0, top: 0, width: 400, height: 300 }
  const cases = [
    ['left', { x: 20, y: 150 }],
    ['right', { x: 380, y: 150 }],
    ['top', { x: 200, y: 20 }],
    ['bottom', { x: 200, y: 280 }],
    ['over', { x: 200, y: 150 }],
  ]
  for (const [expected, point] of cases) {
    const actual = dropZoneAt(pane, point)
    console.log('A.', JSON.stringify(point), '->', actual)
    if (actual !== expected) throw new Error('zone at ' + JSON.stringify(point) + ' was ' + actual + ', want ' + expected)
  }
  // Just past the quarter is the middle, not the edge.
  const justPast = dropZoneAt(pane, { x: 110, y: 150 })
  console.log('A2. x=110 (27.5% of width) ->', justPast)
  if (justPast !== 'over') throw new Error('the quarter boundary is off: ' + justPast)

  // --- B: the preview is the half that will be taken --------------------
  const halves = [
    ['left', { left: 0, top: 0, width: 200, height: 300 }],
    ['right', { left: 200, top: 0, width: 200, height: 300 }],
    ['top', { left: 0, top: 0, width: 400, height: 150 }],
    ['bottom', { left: 0, top: 150, width: 400, height: 150 }],
    ['over', { left: 0, top: 0, width: 400, height: 300 }],
  ]
  for (const [zone, expected] of halves) {
    const actual = dropZoneRect(pane, zone)
    console.log('B.', zone, '->', JSON.stringify(actual))
    for (const key of ['left', 'top', 'width', 'height']) {
      if (actual[key] !== expected[key]) {
        throw new Error('preview for ' + zone + ' has ' + key + '=' + actual[key] + ', want ' + expected[key])
      }
    }
  }

  // --- C: a pane too small to cut does not offer the cut ----------------
  const narrow = { left: 0, top: 0, width: 30, height: 300 }
  console.log('C. narrow pane at its left edge ->', dropZoneAt(narrow, { x: 2, y: 150 }))
  if (dropZoneAt(narrow, { x: 2, y: 150 }) !== 'over') {
    throw new Error('a 30px-wide pane offered a left split it cannot make')
  }
  if (dropZoneAt(narrow, { x: 200, y: 2 }) !== 'top') {
    throw new Error('a wide-enough height stopped offering a top split')
  }

  // --- D/E/F: the moves themselves --------------------------------------
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: [['a'], ['b', 'c'], ['d']] }))
  root = createRoot(container)
  await act(async () => { root.render(React.createElement(panelComponent, panelProps)) })
  await settle()
  installGeometry()
  console.log('D0. start:', JSON.stringify(shape()))
  if (shape().flat().length !== 4) throw new Error('the seed did not load: ' + JSON.stringify(shape()))

  const gripOf = title => {
    const cell = [...container.querySelectorAll('.sw-cell')]
      .find(candidate => candidate.querySelector('.sw-cell-title').textContent === title)
    const grip = cell.querySelector('.sw-grip')
    if (grip === null) throw new Error('no grip in ' + title)
    return grip
  }
  const dragTo = async (fromTitle, pointTarget, point) => {
    await act(async () => {
      gripOf(fromTitle).dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }))
    })
    await act(async () => {
      window.dispatchEvent(new window.PointerEvent('pointermove', { bubbles: true, clientX: point.x, clientY: point.y }))
    })
  const preview = container.querySelector('.sw-drop')
    await act(async () => {
      window.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, clientX: point.x, clientY: point.y }))
    })
    if (preview !== null) {
      console.log('   drag', JSON.stringify(fromTitle), '-> zone', preview.getAttribute('data-zone'),
        'at', JSON.stringify(point))
    }
    return preview
  }

  // Drop 'a' against the right edge of 'b' (b is the 2nd cell → x∈[400,800]).
  const boxOf = title => {
    const cell = [...container.querySelectorAll('.sw-cell')]
      .find(candidate => candidate.querySelector('.sw-cell-title').textContent === title)
    return cell.getBoundingClientRect()
  }
  const bBox = boxOf('格 b')
  // Just inside b's right edge, within the quarter band.
  const preview = await dragTo('格 a', '格 b', {
    x: bBox.left + bBox.width - 4,
    y: bBox.top + bBox.height / 2,
  })
  const previewBox = preview === null ? undefined : {
    width: preview.style.width, height: preview.style.height,
  }
  console.log('D. preview while over the right edge of 格 b:', JSON.stringify(previewBox))
  console.log('   after drop:', JSON.stringify(shape()))
  const afterMove = shape()
  const flat = afterMove.flat()
  if (flat.length !== 4) throw new Error('a move lost or duplicated a pane: ' + JSON.stringify(afterMove))
  if (new Set(flat).size !== 4) throw new Error('a move duplicated a title: ' + JSON.stringify(afterMove))
  const aCol = afterMove.findIndex(column => column.includes('格 a'))
  const bCol = afterMove.findIndex(column => column.includes('格 b'))
  /*
   * "Right edge of 格 b" means the new column sits to b's right. b's own column
   * index is measured after a was removed, so the assertion is about the final
   * order, not about the index arithmetic.
   */
  if (aCol <= bCol) {
    throw new Error('dropping on the right edge did not put 格 a to the right of 格 b: ' + JSON.stringify(afterMove))
  }
  if (afterMove[aCol].length !== 1) {
    throw new Error('the moved pane did not get a column of its own: ' + JSON.stringify(afterMove))
  }

  // --- E: the middle swaps ---------------------------------------------
  /*
   * Above/below: the pane joins the target's column on that side. Checked before
   * the swap, because a swap would also "not lose a pane" and the two must not be
   * allowed to look the same.
   */
  installGeometry()
  const beforeAbove = shape()
  /*
   * The drop target is whichever pane sits under the pointer, so pick the point
   * from the pane's own box — two panes side by side are not interchangeable.
   */
  const aboveTarget = beforeAbove.flat().find(title => title !== '格 d')
  const aboveBox = boxOf(aboveTarget)
  await dragTo('格 d', aboveTarget, { x: aboveBox.left + aboveBox.width / 2, y: 4 })
  const afterAbove = shape()
  console.log('E0. after dropping 格 d above', JSON.stringify(aboveTarget), '->', JSON.stringify(afterAbove))
  if (afterAbove.flat().length !== 4) throw new Error('an above drop lost or duplicated a pane: ' + JSON.stringify(afterAbove))
  const dCol = afterAbove.findIndex(column => column.includes('格 d'))
  const tCol = afterAbove.findIndex(column => column.includes(aboveTarget))
  if (dCol !== tCol) {
    throw new Error('an above drop did not join the target column: ' + JSON.stringify(afterAbove))
  }
  if (afterAbove[dCol].indexOf('格 d') !== afterAbove[dCol].indexOf(aboveTarget) - 1) {
    throw new Error('an above drop did not land directly above the target: ' + JSON.stringify(afterAbove))
  }

  installGeometry()
  const beforeSwap = shape()
  const swapSource = beforeSwap.flat()[0]
  const swapTarget = beforeSwap.flat()[1]
  const swapBox = boxOf(swapTarget)
  // The middle: past the quarter band on every side.
  await dragTo(swapSource, swapTarget, {
    x: swapBox.left + swapBox.width / 2,
    y: swapBox.top + swapBox.height / 2,
  })
  const afterSwap = shape()
  console.log('E. after dropping', JSON.stringify(swapSource), 'on the middle of',
    JSON.stringify(swapTarget), '->', JSON.stringify(afterSwap))
  if (afterSwap.flat().length !== 4) throw new Error('a swap lost or duplicated a pane: ' + JSON.stringify(afterSwap))
  /*
   * A swap is a trade, not a move: both panes must still be on the wall and each
   * must now sit in the other's place. "Same count" alone would pass for a move.
   */
  if (JSON.stringify(afterSwap) === JSON.stringify(beforeSwap)) {
    throw new Error('a middle drop left the layout untouched instead of swapping')
  }
  const beforeSourceSlot = beforeSwap.findIndex(column => column.includes(swapSource))
  const afterSourceSlot = afterSwap.findIndex(column => column.includes(swapSource))
  const afterTargetSlot = afterSwap.findIndex(column => column.includes(swapTarget))
  /*
   * A swap trades the two panes' places, so the comparison is positional: each
   * must now sit where the other was, cell for cell. "The column changed" would be
   * wrong whenever the two are in the same column, which is a legitimate swap.
   */
  const slotOf = (layout, id) => {
    for (let column = 0; column < layout.length; column += 1) {
      const row = layout[column].indexOf(id)
      if (row !== -1) return column + ':' + row
    }
    return 'missing'
  }
  const beforeSource = slotOf(beforeSwap, swapSource)
  const beforeTarget = slotOf(beforeSwap, swapTarget)
  const afterSource = slotOf(afterSwap, swapSource)
  const afterTarget = slotOf(afterSwap, swapTarget)
  console.log('   slot of', swapSource, ':', beforeSource, '->', afterSource,
    '| slot of', swapTarget, ':', beforeTarget, '->', afterTarget)
  if (afterSource !== beforeTarget) {
    throw new Error('a middle drop did not put the dragged pane where the target was: ' +
      beforeTarget + ' vs ' + afterSource)
  }
  if (afterTarget !== beforeSource) {
    throw new Error('a middle drop did not put the target where the dragged pane was: ' +
      beforeSource + ' vs ' + afterTarget)
  }

  // --- F: dropping on empty space changes nothing -----------------------
  installGeometry()
  const beforeNoop = JSON.stringify(shape())
  await dragTo('格 a', 'none', { x: 5000, y: 5000 })
  console.log('F. after dropping outside:', JSON.stringify(shape()))
  if (JSON.stringify(shape()) !== beforeNoop) throw new Error('dropping outside the grid changed the layout')

  /*
   * --- G: the drag target is the whole empty run, not the glyph ---------
   *
   * An 18px handle is a miss waiting to happen. The grip must grow to fill the
   * space between the title and the action buttons, so a press anywhere in that
   * run starts the drag. happy-dom does not compute flex layout, so this reads
   * the rule that sets it rather than a measured width.
   */
  /** One complete CSS rule, from its selector to its closing brace. */
  const cssRule = selector => {
    const start = source.indexOf(selector + ' {')
    if (start === -1) throw new Error('no CSS rule for ' + selector)
    const open = source.indexOf('{', start)
    const close = source.indexOf('}', open)
    if (close === -1) throw new Error('unterminated CSS rule for ' + selector)
    return source.slice(start, close + 1)
  }
  const gripRule = cssRule('.sw-grip')
  console.log('G. grip rule:', JSON.stringify(gripRule.split('\n').slice(0, 6).join(' ').slice(0, 160)))
  if (!/flex:\s*1 1 auto/.test(gripRule)) {
    throw new Error('the grip does not grow to fill the header run: ' + gripRule.slice(0, 120))
  }
  if (!/min-width:\s*18px/.test(gripRule)) {
    throw new Error('the grip lost its minimum width, so it can collapse to nothing')
  }
  /*
   * And the title must stop claiming all the space, or the grip has nothing to
   * grow into — the two rules only work as a pair.
   */
  const titleRule = cssRule('.sw-cell-title')
  console.log('   title rule:', JSON.stringify(titleRule.split('\n').slice(0, 2).join(' ').slice(0, 120)))
  if (/flex:\s*1[;\s]/.test(titleRule)) {
    throw new Error('the title still takes all the space, leaving the grip fixed-width')
  }

  console.log('ALL DRAG CHECKS PASSED')
}

main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
