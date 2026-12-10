/**
 * Mutation test for `rail-click-check.cjs` on the rail-less build.
 *
 * The handover has four links that all matter: recognise the click, open the
 * real Session, wait for its surface, and replay exactly once. Each case breaks
 * one; a case that stays green means the assertion is decorative.
 */
const { readFileSync, writeFileSync, copyFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const bundle = path.join(root, 'lib/client.js')
const backup = path.join(__dirname, 'client.backup.js')
copyFileSync(bundle, backup)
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
    name: 'the wall does not open the real Session',
    from: 'openSessionForReal(sessionId)\n          flush()',
    to: 'flush()',
  },
  {
    name: 'the request is replayed with no surface (the old silent no-op)',
    from: 'if (mounted !== pending.sessionId) return',
    to: 'if (false) return',
  },
  {
    name: 'the replay goes through the guard and loops',
    from: 'const write = originals.get(name)',
    to: 'const write = sidebar[name]',
  },
  {
    name: 'the replay never happens because mounted is ignored',
    from: 'return store.subscribe(flush)',
    to: 'return store.subscribe(() => {})',
  },
  {
    name: 'only file addresses are handed over (the change card does nothing)',
    from: 'if (!address.startsWith(RESOURCE_PREFIX)) return false',
    to: 'if (!address.startsWith(\'dsh-resource://file/\')) return false',
  },
  {
    name: 'the address Session is ignored for every resource',
    from: 'const owner = sessionOfAddress(address) ?? lastTouchedSession.current',
    to: 'const owner = lastTouchedSession.current',
  },
  {
    name: 'a browser link is not attributed to the touched cell',
    from: 'const owner = lastTouchedSession.current\n            if (owner === undefined) return false\n            handOver(owner, { name, args })\n            return true',
    to: 'const owner = lastTouchedSession.current\n            if (owner === undefined) return false\n            return true',
  },
  {
    name: 'the guard keeps intercepting once the wall is off screen',
    from: 'if (wallVisible.count > 0 && handOverAddress(name, args)) return undefined',
    to: 'if (handOverAddress(name, args)) return undefined',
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
    execFileSync(process.execPath, [path.join(__dirname, 'rail-click-check.cjs')], { stdio: 'pipe' })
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
