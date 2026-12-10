/**
 * Mutation test for `pane-menu-check.cjs`.
 *
 * The pane menu carries the shipped Session actions into a cell. Each case breaks
 * one obligation: wiring, the pin/unpin decision, refusal reporting, or dismissal.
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
    name: 'the menu rows reach no action at all',
    from: '          onSessionAction,\n          // `onDragStart` is a factory',
    to: '          // `onDragStart` is a factory',
  },
  {
    name: 'a pinned Session is still offered pin, not unpin',
    from: "h('span', { className: 'sw-menu-title' }, pinned ? '取消置顶' : '置顶会话')",
    to: "h('span', { className: 'sw-menu-title' }, '置顶会话')",
  },
  {
    name: 'the archive row asks the product for nothing',
    from: "case 'archive': return workspace.archiveSession(sessionId)",
    to: "case 'archive': return undefined",
  },
  {
    name: 'a refused action is swallowed',
    from: '        return Promise.resolve(attempt).catch((error) => {',
    to: '        return Promise.resolve(attempt).catch(() => undefined).then((value) => value, () => { return undefined }) || Promise.resolve().catch((error) => {',
  },
  {
    name: 'renaming goes back to window.prompt, which Electron disables',
    from: "        if (action === 'rename') {\n          setRenameTarget({ id: sessionId, title })\n          return\n        }",
    to: "        if (action === 'rename') {\n          const next = window.prompt('会话名称', title)\n          if (next !== null) runSessionAction('rename', sessionId, next)\n          return\n        }",
  },
  {
    name: 'the rename dialog commits an empty or unchanged title',
    from: "      const blocked = trimmed === '' || trimmed === (initial ?? '')",
    to: '      const blocked = false',
  },
  {
    name: 'the rename dialog is not prefilled with the current title',
    from: "      const [value, setValue] = React.useState(initial ?? '')",
    to: "      const [value, setValue] = React.useState('')",
  },
  {
    name: 'the menu ignores an outside press',
    from: '          if (inside) return\n          close(false)',
    to: '          if (inside || true) return\n          close(false)',
  },
  {
    name: 'a menu row loses its icon',
    from: "}, menuGlyph('rename'), h('span', { className: 'sw-menu-title' }, '重命名')),",
    to: "}, h('span', { className: 'sw-menu-title' }, '重命名')),",
  },
  {
    name: 'the menu offers an action the product does not expose here',
    from: "              h('button', {\n                type: 'button',\n                role: 'menuitem',\n                className: 'sw-menu-row sw-cell-menu-row',\n                'data-action': 'rename',",
    to: "              h('button', { type: 'button', role: 'menuitem', className: 'sw-menu-row sw-cell-menu-row', 'data-action': 'unread' }, h('span', { className: 'sw-menu-title' }, '标为未读')),\n              h('button', {\n                type: 'button',\n                role: 'menuitem',\n                className: 'sw-menu-row sw-cell-menu-row',\n                'data-action': 'rename',",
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
    execFileSync(process.execPath, [path.join(__dirname, 'pane-menu-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:') || l.includes('Error:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 86)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
