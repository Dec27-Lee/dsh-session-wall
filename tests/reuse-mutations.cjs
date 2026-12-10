/**
 * Mutation test for `reuse-check.cjs`.
 *
 * The reported symptom — "you may only have one new conversation" — comes from a
 * reused blank being dropped without a word. These cases break the detection and
 * the explanation, one at a time.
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
    name: 'a reused blank is treated as a new Session (silently dropped)',
    from: 'if (flattenColumns(state.columns).includes(sessionId)) {\n              throw new DuplicateSessionError(sessionId)\n            }',
    to: 'void 0',
  },
  {
    name: 'a reused blank says nothing on screen',
    from: "wallNotice.show('空白会话已经在墙上，已替你指出来')",
    to: 'void 0',
  },
  {
    name: 'a reused blank is reported as a generic failure',
    from: "if (error instanceof DuplicateSessionError) {",
    to: "if (false) {",
  },
  {
    name: 'every notice is dressed as an error',
    from: "show(text, tone = 'info', ttl = NOTICE_TTL_MS) {",
    to: "show(text, tone = 'error', ttl = NOTICE_TTL_MS) {",
  },
  {
    name: 'a real failure is dressed as neutral guidance',
    from: "wallNotice.show('新建会话失败：' + reason.split('\\n')[0].slice(0, 60), 'error', 0)",
    to: "wallNotice.show('新建会话失败：' + reason.split('\\n')[0].slice(0, 60), 'info', 0)",
  },
  {
    name: 'the notice stays up forever',
    from: 'timer = ttl > 0\n            ? setTimeout(discard, ttl)\n            : undefined',
    to: 'timer = undefined',
  },
  {
    name: 'a failure opens the picker unasked',
    from: "wallNotice.show('新建会话失败：' + reason.split('\\n')[0].slice(0, 60), 'error', 0)",
    to: "wallNotice.show('新建会话失败：' + reason.split('\\n')[0].slice(0, 60), 'error', 0)\n            setPickerOpen(true)",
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
    execFileSync(process.execPath, [path.join(__dirname, 'reuse-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 84)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
