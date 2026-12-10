/**
 * The menu used to close itself from the same pointerdown listener that a row's
 * click depended on: the close committed a render, the row unmounted, and the
 * click never landed. That is "clicking 新建会话 does nothing".
 *
 * These cases mutate exactly that coordination, so a green run proves the check
 * is measuring it.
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
    name: 'the outside listener closes the menu on a press inside it (the row never fires)',
    from: 'const inside = root !== null && event.target instanceof Node && root.contains(event.target)\n          if (inside) return\n          close(false)',
    to: 'close(false)',
  },
  {
    name: 'rows lose their click handler and only carry a data attribute',
    from: "                'data-action': 'new',\n                onClick: () => { setMenuOpen(false); startSession() },",
    to: "                'data-action': 'new',",
  },
  {
    name: '新建会话 opens the picker instead of creating',
    from: "onClick: () => { setMenuOpen(false); startSession() },",
    to: "onClick: () => { setMenuOpen(false); setPickerOpen(true) },",
  },
  {
    name: 'a create that never answers is never reported',
    from: "wallNotice.show('新建会话超时，请重试', 'error')",
    to: 'void 0',
  },
  {
    name: 'a refused create shows nothing on screen',
    from: "wallNotice.show('新建会话失败：' + reason.split('\\n')[0].slice(0, 60), 'error', 0)",
    to: 'void 0',
  },
  {
    name: 'a reused blank points at nothing, so the click looks dead',
    from: '              pointAtPane(error.sessionId)',
    to: '              void 0',
  },
  {
    name: 'a reused blank says nothing on screen',
    from: "              wallNotice.show('空白会话已经在墙上，已替你指出来')",
    to: '              void 0',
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
    execFileSync(process.execPath, [path.join(__dirname, 'create-path-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 80)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
