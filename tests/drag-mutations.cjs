/**
 * Mutation test for `drag-check.cjs`.
 *
 * The geometry mirrors herdr's `drop_zone_at` / `drop_zone_rect`; the moves are
 * the wall's own. Each case breaks one of those rules and must turn the check red.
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
    name: 'the edge band widens from a quarter to half the span',
    from: '      return nearest.share < 1 / EDGE_SHARE ? nearest.side : \'over\'',
    to: '      return nearest.share < 1 / 2 ? nearest.side : \'over\'',
  },
  {
    name: 'the edge band is dropped, so every drop swaps',
    from: '      return nearest.share < 1 / EDGE_SHARE ? nearest.side : \'over\'',
    to: "      return 'over'",
  },
  {
    name: 'a pane too small to cut still offers the cut',
    from: '      ].filter(candidate => candidate.allowed)',
    to: '      ]',
  },
  {
    name: 'the preview covers the whole pane instead of the half',
    from: "      if (zone === 'left') return { left: rect.left, top: rect.top, width: rect.width / 2, height: rect.height }",
    to: '      if (zone === \'left\') return rect',
  },
  {
    name: 'a side drop lands on the wrong side',
    from: "            const insertAt = zone === 'left' ? targetColumn : targetColumn + 1",
    to: '            const insertAt = targetColumn',
  },
  {
    name: 'an above drop lands below the target',
    from: "          columns[targetColumn].splice(zone === 'top' ? row : row + 1, 0, sessionId)",
    to: '          columns[targetColumn].splice(row + 1, 0, sessionId)',
  },
  {
    name: 'a middle drop does nothing instead of swapping',
    from: '            const columns = previous.columns.map(column => column.map(id => {\n              if (id === sessionId) return targetId\n              if (id === targetId) return sessionId\n              return id\n            }))\n            return { columns }',
    to: '            return previous',
  },
  {
    name: 'the moved pane is copied instead of removed',
    from: '            .map(column => column.filter(id => id !== sessionId))\n            .filter(column => column.length > 0)',
    to: "            .map(column => [...column])\n            .filter(column => column.length > 0)",
  },
  {
    name: 'the grip shrinks back to a fixed 18px target',
    from: '  flex: 1 1 auto; min-width: 18px; height: 18px; padding: 0; border-radius: 4px;',
    to: '  flex: none; width: 18px; height: 18px; padding: 0; border-radius: 4px;',
  },
  {
    name: 'the title takes the space back, leaving the grip fixed',
    from: '  text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; min-width: 0; }',
    to: '  text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }',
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
    execFileSync(process.execPath, [path.join(__dirname, 'drag-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 88)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
