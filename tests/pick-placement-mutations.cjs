/**
 * Mutation test for `pick-placement-check.cjs`.
 *
 * Two placements are being protected: a picked Session opens its own column at
 * the right edge, and the blank stand-in for an empty wall is replaced instead.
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
    name: 'a picked Session stacks at the bottom of the last column',
    from: '          return { columns: [...previous.columns, [id]] }',
    to: '          if (previous.columns.length === 0) return { columns: [[id]] }\n          const grown = previous.columns.map(column => [...column])\n          grown[grown.length - 1].push(id)\n          return { columns: grown }',
  },
  {
    name: 'a picked Session opens at the left edge',
    from: '          return { columns: [...previous.columns, [id]] }',
    to: '          return { columns: [[id], ...previous.columns] }',
  },
  {
    name: 'the blank stand-in is kept and the pick goes beside it',
    from: '          if (flat.length === 1 && flat[0] === bootRef.current.id) {\n            return { columns: [[id]] }\n          }',
    to: '          void 0',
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
    execFileSync(process.execPath, [path.join(__dirname, 'pick-placement-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 90)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
