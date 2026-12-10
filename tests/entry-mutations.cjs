/**
 * Mutation test for `entry-check.cjs`.
 *
 * Each case breaks one link the two entry points depend on: the menu offering
 * both intents, each row doing its own thing, dismissal, and the return button
 * being scoped to the handed-over Session.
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
    name: '选择已有会话 creates a Session instead of picking',
    from: 'onClick: () => { setMenuOpen(false); setPickerOpen(true) },',
    to: 'onClick: () => { setMenuOpen(false); startSession() },',
  },
  {
    name: '新建会话 opens the picker instead of creating',
    from: "onClick: () => { setMenuOpen(false); startSession() },",
    to: "onClick: () => { setMenuOpen(false); setPickerOpen(true) },",
  },
  {
    name: 'Escape does not dismiss the menu',
    from: "if (event.key === 'Escape') close(false)",
    to: "if (event.key === 'Escape') return",
  },
  {
    name: 'an outside click does not dismiss the menu',
    from: 'const inside = root !== null && event.target instanceof Node && root.contains(event.target)\n          if (inside) return\n          close(false)',
    to: 'const inside = root !== null && event.target instanceof Node && root.contains(event.target)\n          if (inside) return',
  },
  {
    name: 'the picker keeps a duplicate create button',
    from: "h('span', { className: 'sw-hint' }, '点一行即可加入；可继续点选多个'),",
    to: "h('button', { type: 'button', className: 'sw-btn', onClick: () => {} }, '＋ 新建会话'),\n            h('span', { className: 'sw-hint' }, '点一行即可加入；可继续点选多个'),",
  },
  {
    name: 'the return button ignores which Session was handed over',
    from: 'if (target === undefined || current !== target || typeof selectPanel !== \'function\') return null',
    to: 'if (typeof selectPanel !== \'function\') return null',
  },
  {
    name: 'the return button goes back to the right of the header',
    from: "        name: 'conversation.header.leading',",
    to: "        name: 'conversation.session.header.actions',",
  },
  {
    name: 'the sidebar row jumps above 插件, which cannot be displaced',
    from: '        order: 5,',
    to: '        order: -100,',
  },
  {
    name: 'the sidebar row falls below 自动化任务',
    from: '        order: 5,',
    to: '        order: 20,',
  },
  {
    name: 'the reporter never says which Session is mounted',
    from: 'React.useEffect(() => headerSession.report(sessionId), [sessionId])',
    to: 'React.useEffect(() => undefined, [sessionId])',
  },
  {
    name: 'the handover forgets to mark the return target',
    from: 'wallReturn.set(sessionId)\n          openSessionForReal(sessionId)',
    to: 'openSessionForReal(sessionId)',
  },
  {
    name: 'the return button selects the wrong panel',
    from: "selectPanel(PANEL_ID)",
    to: "selectPanel('conversation')",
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
    execFileSync(process.execPath, [path.join(__dirname, 'entry-check.cjs')], { stdio: 'pipe' })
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
