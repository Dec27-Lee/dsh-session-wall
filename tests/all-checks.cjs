/**
 * Suite runner: every behavioural check in one command.
 *
 * Each file is an independent process with its own happy-dom and its own plugin
 * instance, so one failure cannot poison the next. Use this before reporting.
 */
const { execFileSync } = require('node:child_process')
const path = require('node:path')

const files = [
  'render-check.cjs',
  'picker-check.cjs',
  'rerender-check.cjs',
  'rail-click-check.cjs',
  'entry-check.cjs',
  'layout-check.cjs',
  'create-path-check.cjs',
  'reuse-check.cjs',
  'notice-place-check.cjs',
  'empty-wall-check.cjs',
  'pick-placement-check.cjs',
  'drag-check.cjs',
  'workspace-switch-check.cjs',
  'archive-check.cjs',
  'pane-menu-check.cjs',
  'sidebar-drop-check.cjs',
  'session-panel-check.cjs',
]

let failed = 0
for (const file of files) {
  try {
    execFileSync(process.execPath, [path.join(__dirname, file)], { stdio: 'pipe' })
    console.log(file + ' exit=0')
  } catch (error) {
    failed += 1
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    console.log(file + ' exit=1' + (line === undefined ? '' : ' :: ' + line.trim().slice(0, 96)))
  }
}
console.log(failed === 0 ? 'ALL SUITES PASSED' : failed + ' suite(s) failed')
process.exit(failed === 0 ? 0 : 1)
