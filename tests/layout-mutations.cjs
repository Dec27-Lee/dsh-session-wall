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
/*
 * Normalise newlines before matching. This checkout has core.autocrlf=true, so a
 * fresh `git checkout` hands the file CRLF line endings, and every anchor below is
 * written with plain \n — without this a multi-line anchor misses and its case
 * silently becomes a SKIP instead of a failure.
 */
const raw = readFileSync(bundle, 'utf8')
/*
 * Match against plain newlines but write back in the file's own style: this
 * checkout uses core.autocrlf=true, so leaving LF behind would make every run
 * look like a source change.
 */
const keepEol = (text) => (raw.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text)
const original = raw.replace(/\r\n/g, '\n')
/*
 * Ctrl-C during a mutation would otherwise leave the bundle mutated: this is the
 * only cleanup that runs when the loop below never reaches its restore.
 */
process.on('exit', () => {
  try { writeFileSync(bundle, keepEol(original), 'utf8') } catch {}
})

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
  writeFileSync(bundle, keepEol(next), 'utf8')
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

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
