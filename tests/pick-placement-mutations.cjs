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
const original = readFileSync(bundle, 'utf8')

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
  writeFileSync(bundle, next, 'utf8')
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

writeFileSync(bundle, original, 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
