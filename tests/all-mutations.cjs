/**
 * Every mutation suite in one command.
 *
 * Each suite backs up `lib/client.js`, breaks it one way at a time, and requires
 * its check to go red. A check that stays green under a mutation is not measuring
 * the thing it claims to measure.
 */
const { execFileSync } = require('node:child_process')
const { unlinkSync, existsSync, copyFileSync } = require('node:fs')
const path = require('node:path')

const bundle = path.join(__dirname, '..', 'lib', 'client.js')
const backup = path.join(__dirname, 'client.backup.js')
/*
 * A run that is killed mid-mutation (Ctrl-C, a tool timeout) cannot clean up after
 * itself: the bundle is left holding that mutation and the backup is left behind.
 * The copy is the pre-mutation original, so putting it back is safe and is the
 * only way the next run is not measuring a broken file.
 */
if (existsSync(backup)) {
  copyFileSync(backup, bundle)
  console.log('recovered lib/client.js from an interrupted run')
}

const suites = [
  'layout-mutations.cjs',
  'entry-mutations.cjs',
  'create-path-mutations.cjs',
  'reuse-mutations.cjs',
  'notice-place-mutations.cjs',
  'rail-click-mutations.cjs',
  'picker-mutations.cjs',
  'empty-wall-mutations.cjs',
  'pick-placement-mutations.cjs',
  'drag-mutations.cjs',
  'workspace-switch-mutations.cjs',
  'archive-mutations.cjs',
  'pane-menu-mutations.cjs',
  'sidebar-drop-mutations.cjs',
  'session-panel-mutations.cjs',
]

let failed = 0
for (const suite of suites) {
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, suite)], { stdio: 'pipe' })
    const lines = String(out).trim().split(/\r?\n/)
    const caught = lines.filter(l => l.startsWith('RED')).length
    const missed = lines.filter(l => l.startsWith('STILL GREEN')).length
    console.log(suite + ': caught ' + caught + ', missed ' + missed)
  } catch (error) {
    failed += 1
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const missed = text.split(/\r?\n/).filter(l => l.startsWith('STILL GREEN'))
    const skip = text.split(/\r?\n/).filter(l => l.includes('SKIP'))
    console.log(suite + ' INCOMPLETE')
    for (const line of missed) console.log('   ' + line.trim().slice(0, 100))
    for (const line of skip) console.log('   ' + line.trim().slice(0, 100))
  }
}
/*
 * Each suite copies `lib/client.js` aside before breaking it. The copy is restored
 * afterwards but the backup file is left on disk, so the run tidies it up once —
 * and only on a run that reached this point, which is why the recovery above
 * exists for the ones that did not.
 */
try { unlinkSync(backup) } catch {}
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' suite(s) incomplete')
process.exit(failed === 0 ? 0 : 1)
