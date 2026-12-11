/**
 * Mutation test for `session-panel-check.cjs`.
 *
 * The pane Session panel is a second reading of two stores the product already
 * owns. Each case breaks one obligation: the button, the two sections, the
 * folder row, the subagent filter and order, the done mark, the unread
 * distinction, the duration shape, and dismissal.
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
    name: 'the header offers no Session panel button',
    from: "          h(PanePanel, { sessionId, useSessions, useWorkspaces, useJobs, watchJobs }),\n",
    to: '',
  },
  {
    name: 'the button opens nothing',
    from: '        open && h(SessionPanelCard, {',
    to: '        false && h(SessionPanelCard, {',
  },
  {
    name: 'the card drops the environment section',
    from: "        h('div', { className: 'sw-panel-section', 'data-panel-section': 'environment' },",
    to: "        h('div', { className: 'sw-panel-section', 'data-panel-section': 'subagents-only' },",
  },
  {
    name: 'the card drops the subagents section',
    from: "        h('div', { className: 'sw-panel-section', 'data-panel-section': 'subagents' },",
    to: "        h('div', { className: 'sw-panel-section', 'data-panel-section': 'agents-only' },",
  },
  {
    name: 'the folder row names only the folder, not its parent',
    from: "      return { name: trimmed.slice(cut + 1), parent }",
    to: "      return { name: trimmed.slice(cut + 1), parent: '' }",
  },
  {
    name: 'external tasks are listed as subagents',
    from: "        .filter(entry => entry.mode !== 'external')",
    to: '        .filter(() => true)',
  },
  {
    name: 'the running subagent is not ordered first',
    from: '        .sort((left, right) => Number(right.running) - Number(left.running) || right.at - left.at)',
    to: '        .sort((left, right) => right.at - left.at)',
  },
  {
    name: 'an inactive subagent is never marked done',
    from: '          const done = !running && timing !== undefined && timing.lastTurnCompleted === true',
    to: '          const done = false',
  },
  {
    name: 'an unread catalog reads as having no subagents',
    from: "          catalogState === 'loading'\n            ? h('div', { className: 'sw-panel-detail' }, '正在读取…')",
    to: "          catalogState === 'loading'\n            ? h('div', { className: 'sw-panel-detail' }, '没有子智能体')",
  },
  {
    name: 'durations round to minutes instead of whole seconds',
    from: "      if (minutes < 60) return minutes + '分' + String(total % 60).padStart(2, '0') + '秒'",
    to: "      if (minutes < 60) return minutes + '分'",
  },
  {
    name: 'the panel ignores an outside press',
    from: '          if (inside) return\n          close(false)',
    to: '          if (inside || true) return\n          close(false)',
  },
  {
    name: 'a press inside the pane closes its own panel',
    from: "        paneRef.current = typeof button.closest === 'function' ? button.closest('.sw-cell') : null",
    to: '        paneRef.current = button',
  },
  {
    /*
     * The order the header states: the two popover controls sit together, with
     * the leaving controls (`↗`, ✕) apart from them. This swaps the panel back
     * to the other side of `↗`, where it was before it was asked to sit by ⋯ —
     * still exactly one control, just in the wrong place.
     *
     * Moving one line is two edits, so this case carries its own pair.
     */
    name: 'the panel control is not immediately before the ⋯ menu',
    steps: [
      {
        from: '          h(PanePanel, { sessionId, useSessions, useWorkspaces, useJobs, watchJobs }),\n',
        to: '',
      },
      {
        from: "          h('button', {\n            type: 'button',\n            className: 'sw-open',\n            title: '在主面板打开',\n            onClick: () => onOpen(sessionId),\n          }, openIcon()),\n",
        to: "          h(PanePanel, { sessionId, useSessions, useWorkspaces, useJobs, watchJobs }),\n          h('button', {\n            type: 'button',\n            className: 'sw-open',\n            title: '在主面板打开',\n            onClick: () => onOpen(sessionId),\n          }, openIcon()),\n",
      },
    ],
  },
  {
    /*
     * Background jobs: live work leads, and the dot distinguishes the three
     * ways a job can end. Each is one obligation, so each is its own case —
     * a single "jobs are sorted" case would stay green when only the dot is
     * wrong.
     */
    name: 'the live job is not first',
    from: '      live.sort((left, right) => right.startedAt - left.startedAt)\n',
    to: '      live.sort((left, right) => left.startedAt - right.startedAt)\n',
  },
  {
    name: 'a running job is not marked ongoing',
    from: "        case 'running': return 'ongoing'\n",
    to: "        case 'running': return 'idle'\n",
  },
  {
    name: 'a nonzero exit code is not marked as a command failure',
    from: "        case 'completed': return job.exitCode === undefined || job.exitCode === 0 ? 'done' : 'warning'\n",
    to: "        case 'completed': return 'done'\n",
  },
  {
    name: 'a killed job is not marked as ended on request',
    from: "        case 'killed': return 'warning'\n",
    to: "        case 'killed': return 'done'\n",
  },
  {
    name: 'a failed job is not marked as broken',
    from: '        default: return ' + "'error'\n",
    to: '        default: return ' + "'done'\n",
  },
  {
    name: 'the jobs heading does not count live work',
    from: "                : h('span', { className: 'sw-panel-count' }, background.live.length + ' 进行中')),",
    to: '                : null),',
  },
  {
    name: 'the held-back rows are dropped instead of named',
    from: "            background.settledHidden > 0\n              ? h('div', { className: 'sw-panel-more', 'data-jobs-hidden': 'settled' }, '还有 ' + background.settledHidden + ' 个已结束')\n              : null)",
    to: '            null)',
  },
  {
    name: 'the roster is watched even while the panel is closed',
    from: "        if (!open || typeof watchJobs !== 'function') return undefined\n",
    to: "        if (typeof watchJobs !== 'function') return undefined\n",
  },
  {
    name: 'the roster stream is never released',
    from: "        return watchJobs(sessionId)\n",
    to: '        watchJobs(sessionId)\n        return undefined\n',
  },
]

let failed = 0
for (const testCase of cases) {
  /* A case is one edit, or an ordered pair when a line has to move. */
  const steps = testCase.steps === undefined ? [{ from: testCase.from, to: testCase.to }] : testCase.steps
  let next = original
  let missing = false
  for (const step of steps) {
    const usePlain = next.includes(step.from)
    const crlfFrom = step.from.replaceAll('\n', '\r\n')
    const crlfTo = step.to.replaceAll('\n', '\r\n')
    if (!usePlain && !next.includes(crlfFrom)) {
      missing = true
      break
    }
    next = usePlain ? next.replace(step.from, step.to) : next.replace(crlfFrom, crlfTo)
  }
  if (missing) {
    console.error('SKIP (anchor missing):', testCase.name)
    failed += 1
    continue
  }
  if (next === original) {
    console.error('SKIP (mutation changed nothing):', testCase.name)
    failed += 1
    continue
  }
  writeFileSync(bundle, keepEol(next), 'utf8')
  let red = false
  let reason = ''
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'session-panel-check.cjs')], { stdio: 'pipe' })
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
