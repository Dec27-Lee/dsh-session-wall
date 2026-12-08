/**
 * Mutation test for `notice-place-check.cjs`.
 *
 * The report was a notice stuck on screen that could not be dismissed. The cause
 * was that the element lived on `body`, outside the panel, and nothing removed
 * it: not the timeout, not the close button, not the plugin teardown. These cases
 * break each of those in turn.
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
    name: 'the notice is only hidden, never removed',
    from: "          document.getElementById(STYLE_ID + '-notice')?.remove()\n          host = undefined",
    to: "          if (host !== undefined) host.style.display = 'none'\n          host = undefined",
  },
  {
    name: 'the plugin teardown forgets the notice',
    // Both the notice discard and the stylesheet cleanup live in this teardown;
    // removing the notice line is what must turn the check red.
    from: '        wallNotice.discard()\n',
    to: '',
  },
  {
    name: 'the notice is anchored to the bottom again',
    from: 'top: 12px; transform: translateX(-50%)',
    to: 'bottom: 12px; transform: translateX(-50%)',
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
    execFileSync(process.execPath, [path.join(__dirname, 'notice-place-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 84)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, original, 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
