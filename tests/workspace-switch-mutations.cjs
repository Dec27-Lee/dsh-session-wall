/**
 * Mutation test for `workspace-switch-check.cjs`.
 *
 * The fix watches `panelInfo` and re-selects the wall, except for a marked
 * handover. Each case breaks one of those obligations.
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
    name: 'the wall is never restored, so switching a Workspace still leaves it',
    from: "          try {\n            layout.selectPanel(PANEL_ID)\n          } catch (error) {\n            console.warn('[session-wall] cannot keep the wall in front', error)\n          }",
    to: '          void 0',
  },
  {
    name: 'a marked handover is dragged back, killing the ↗ button',
    from: '          if (wallReturn.claimHandover()) return',
    to: '          void 0',
  },
  {
    name: 'only the handover itself leaves and its follow-up is dragged back',
    /*
     * The reported bug: the sidebar opened on the right file while the person
     * stayed on the wall. One pass instead of a window reproduces it exactly.
     */
    from: '          return now < handoverUntil',
    to: '          return false',
  },
  {
    name: 'the handover mark is cleared when the window closes, so the way-back button disappears',
    from: "          if (handoverUntil === 0) handoverUntil = now + HANDOVER_WINDOW_MS\n          return now < handoverUntil",
    to: '          if (handoverUntil === 0) handoverUntil = now + HANDOVER_WINDOW_MS\n          if (now >= handoverUntil) sessionId = undefined\n          return now < handoverUntil',
  },
  {
    name: '↗ opens without a handover mark, so the guard puts the wall straight back',
    from: '      const openCell = React.useCallback((sessionId) => {\n        wallReturn.set(sessionId)\n        openSession(sessionId)',
    to: '      const openCell = React.useCallback((sessionId) => {\n        openSession(sessionId)',
  },
  {
    name: 'a second trip to the same Session does not reopen the window',
    from: '          sessionId = id\n          handoverUntil = 0',
    to: '          if (sessionId === id) return\n          sessionId = id\n          handoverUntil = 0',
  },
  {
    name: 'the handover window never closes, so the guard stays off forever',
    from: '          return now < handoverUntil',
    to: '          return true',
  },
  {
    name: 'the subscription is left on the shared store',
    from: '          disposed = true\n          if (typeof unsubscribe === \'function\') unsubscribe()',
    to: '          disposed = true',
  },
  {
    name: 'the restore runs on a wall that never left, consuming the handover mark',
    from: '          if (active === PANEL_ID) return',
    to: '          void 0',
  },
  {
    name: 'an outside press is dragged back into the wall',
    from: '          if (!pressedInsideWall.current) return',
    to: '          void 0',
  },
  {
    name: 'every press counts as inside, which is the clock-based behaviour that caused the report',
    /*
     * This is the regression that shipped. Measuring a 3-second window instead of
     * the press location made a pane click then a sidebar click read as "inside",
     * so a pane was swapped for a Session the person only asked to open. Forcing
     * the flag true reproduces exactly that: the press location stops mattering.
     */
    from: "          pressedInsideWall.current = typeof target?.closest === 'function' &&\n            target.closest('.sw-root') !== null",
    to: '          pressedInsideWall.current = true',
  },
  {
    name: 'the restore is deferred, so the wall leaves and comes back (the pane-reload flash)',
    from: "          try {\n            layout.selectPanel(PANEL_ID)\n          } catch (error) {\n            console.warn('[session-wall] cannot keep the wall in front', error)\n          }\n        }\n        const unsubscribe",
    to: "          setTimeout(() => {\n            try {\n              layout.selectPanel(PANEL_ID)\n            } catch (error) {\n              console.warn('[session-wall] cannot keep the wall in front', error)\n            }\n          }, 0)\n        }\n        const unsubscribe",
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
    execFileSync(process.execPath, [path.join(__dirname, 'workspace-switch-check.cjs')], { stdio: 'pipe' })
  } catch (error) {
    red = true
    const text = String(error.stdout ?? '') + String(error.stderr ?? '')
    const line = text.split(/\r?\n/).find(l => l.includes('FAILED:'))
    reason = line === undefined ? '' : ' -> ' + line.trim().slice(0, 86)
  }
  console.log((red ? 'RED as expected' : 'STILL GREEN = useless check') + ' :: ' + testCase.name + reason)
  if (!red) failed += 1
}

writeFileSync(bundle, keepEol(original), 'utf8')
console.log(failed === 0 ? 'ALL MUTATIONS CAUGHT' : failed + ' mutation(s) not caught')
process.exit(failed === 0 ? 0 : 1)
