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
const original = readFileSync(bundle, 'utf8')

const cases = [
  {
    name: 'a reused blank is treated as a new Session (silently dropped)',
    from: 'if (flattenColumns(state.columns).includes(sessionId)) {\n              throw new DuplicateSessionError(sessionId)\n            }',
    to: 'void 0',
  },
  {
    name: 'a reused blank says nothing on screen',
    from: "wallNotice.show('已有空会话，直接用了它')",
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
  writeFileSync(bundle, next, 'utf8')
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

writeFileSync(bundle, original, 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
