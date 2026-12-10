/**
 * Mutation test for `sidebar-drop-check.cjs`.
 *
 * Each case breaks one link in the sidebar drop chain: reading the Session out
 * of the drag, accepting the drop, using the right zone, or keeping the layout
 * edit from duplicating a Session that is already on the wall.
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
    name: 'the drop never reads the Session id out of the drag',
    from: "          const sessionId = event.dataTransfer?.getData('text/plain')",
    to: '          const sessionId = undefined',
  },
  {
    name: 'a drag that carries no Session is accepted anyway',
    from: "          return types !== undefined && Array.from(types).includes('text/plain')",
    to: '          return true',
  },
  {
    name: 'the drop is refused, so the browser never fires it',
    from: '          // Without this the browser refuses the drop entirely.\n          event.preventDefault()',
    to: '          // Without this the browser refuses the drop entirely.\n          void 0',
  },
  {
    name: 'the drop uses a fixed zone instead of the geometry',
    from: '          const zone = dropZoneAt(rect, { x: event.clientX, y: event.clientY })',
    to: "          const zone = 'over'",
  },
  {
    name: 'a Session already on the wall is inserted a second time',
    from: '          const onWall = flat.includes(sessionId)',
    to: '          const onWall = false',
  },
  {
    name: 'a cancelled drag leaves the preview on screen',
    from: "          setDrag(current => (current?.external === true ? null : current))",
    to: '          void 0',
  },
  {
    name: 'the last zone survives the pointer leaving the wall',
    from: '          if (!inside) {\n            if (externalLatest.current !== null) {\n              externalLatest.current = null',
    to: '          if (false) {\n            if (externalLatest.current !== null) {\n              externalLatest.current = null',
  },
  {
    name: 'the drop does not check where it landed',
    from: '          if (!inside) return\n          const sessionId = event.dataTransfer?.getData(\'text/plain\')',
    to: '          const sessionId = event.dataTransfer?.getData(\'text/plain\')',
  },
]

const results = []
for (const item of cases) {
  if (!original.includes(item.from)) {
    results.push(`SKIP (anchor missing): ${item.name}`)
    continue
  }
  writeFileSync(bundle, original.replace(item.from, item.to), 'utf8')
  let output = ''
  let failed = false
  try {
    output = execFileSync(process.execPath, [path.join(__dirname, 'sidebar-drop-check.cjs')], {
      encoding: 'utf8',
      stdio: 'pipe',
    })
  } catch (error) {
    failed = true
    output = String(error.stdout ?? '') + String(error.stderr ?? '')
  }
  const reason = output.split(/\r?\n/).find(l => l.startsWith('FAILED:')) ?? ''
  results.push(failed
    ? `RED as expected :: ${item.name} -> ${reason.trim()}`
    : `STILL GREEN :: ${item.name}`)
}

writeFileSync(bundle, keepEol(original), 'utf8')
for (const line of results) console.log(line)
const missed = results.filter(l => l.startsWith('STILL GREEN')).length
const skipped = results.filter(l => l.startsWith('SKIP')).length
if (missed > 0 || skipped > 0) process.exit(1)
