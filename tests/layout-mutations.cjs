/**
 * Mutation test for `layout-check.cjs`.
 *
 * The manual layout has five load-bearing rules: where a split lands, which
 * Workspace it inherits, that 新建列 appends without disturbing what is there,
 * that an emptied column disappears, and that the ceiling never turns the button
 * into a no-op.
 */
const { readFileSync, writeFileSync, copyFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const bundle = path.join(root, 'lib/client.js')
copyFileSync(bundle, path.join(__dirname, 'client.backup.js'))
const original = readFileSync(bundle, 'utf8')

const cases = [
  {
    name: '向下分裂 appends instead of inserting below its pane',
    from: 'columns[columnIndex].splice(row + 1, 0, sessionId)',
    to: 'columns[columnIndex].push(sessionId)',
  },
  {
    name: '向右分裂 puts the pane in the last column instead of the next',
    from: 'columns.splice(columnIndex + 1, 0, [sessionId])',
    to: 'columns.push([sessionId])',
  },
  {
    name: 'a split ignores the Workspace of the pane it came from',
    from: 'const anchor = beside?.targetId ?? flat[0]',
    to: 'const anchor = flat[0]',
  },
  {
    name: '新建列 inserts at the left edge instead of the right',
    from: 'return { columns: [...previous.columns, [sessionId]] }',
    to: 'return { columns: [[sessionId], ...previous.columns] }',
  },
  {
    name: 'both split buttons draw the same glyph',
    from: "h('path', { d: direction === 'right' ? 'M8 3.5v9' : 'M2 8h12' })",
    to: "h('path', { d: 'M8 3.5v9' })",
  },
  {
    name: '向右分裂 draws the horizontal divider',
    from: "direction === 'right' ? 'M8 3.5v9' : 'M2 8h12'",
    to: "direction === 'right' ? 'M2 8h12' : 'M8 3.5v9'",
  },
  {
    name: 'the open button goes back to a text arrow',
    from: '          }, openIcon()),',
    to: "          }, '\\u2197'),",
  },
  {
    name: 'the close button goes back to a text cross',
    from: '          }, closeIcon())))',
    to: "          }, '\\u00d7')))",
  },
  {
    name: 'the close button keeps a smaller box than the others',
    from: '  width: 22px; height: 22px; padding: 0; border-radius: 4px; }\n.sw-x > svg { display: block; }',
    to: '  width: 16px; height: 16px; padding: 0; border-radius: 4px; }\n.sw-x > svg { display: block; }',
  },
  {
    name: '新建列 re-flows the columns that were already there',
    from: 'return { columns: [...previous.columns, [sessionId]] }',
    to: 'return { columns: reflow([...flat, sessionId], previous.columns.length + 1) }',
  },
  {
    name: 'removal leaves an empty column behind',
    from: '.filter(column => column.length > 0)',
    to: '',
  },
  {
    name: 'the column ceiling turns 新建列 into a no-op',
    from: 'columns[columns.length - 1].push(sessionId)\n            return { columns }',
    to: 'return previous',
  },
  {
    name: 're-flow rounds each column up and loses the requested count',
    from: 'const base = Math.floor(total / columns)',
    to: 'const base = Math.ceil(total / columns)',
  },
]

let failed = 0
for (const testCase of cases) {
  const usePlain = original.includes(testCase.from)
  const crlfFrom = testCase.from.replaceAll('\n', '\r\n')
  const crlfTo = testCase.to.replaceAll('\n', '\r\n')
  const useCrlf = !usePlain && original.includes(crlfFrom)
  if (!usePlain && !useCrlf) {
    console.error('SKIP (anchor missing):', testCase.name)
    failed += 1
    continue
  }
  const next = usePlain
    ? original.replace(testCase.from, testCase.to)
    : original.replace(crlfFrom, crlfTo)
  if (next === original) {
    console.error('SKIP (mutation changed nothing):', testCase.name)
    failed += 1
    continue
  }
  writeFileSync(bundle, next, 'utf8')
  let red = false
  let reason = ''
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'layout-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 78)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, original, 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
