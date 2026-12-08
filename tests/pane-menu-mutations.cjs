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
const original = readFileSync(bundle, 'utf8')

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
  writeFileSync(bundle, next, 'utf8')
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

writeFileSync(bundle, original, 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
