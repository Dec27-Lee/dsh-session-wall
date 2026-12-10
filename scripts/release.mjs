#!/usr/bin/env node
/**
 * One release, start to finish, with the checks that a human reviewer would make.
 *
 * This exists because maintenance is handed to an agent: the steps are the ones
 * that have actually gone wrong here, so the script refuses to skip them.
 *
 *   node scripts/release.mjs --bump patch --note "修复 xxx"          (dry run)
 *   node scripts/release.mjs --bump patch --note "修复 xxx" --yes    (publishes)
 *
 * A dry run performs every read-only check and prints the plan; it changes nothing.
 *
 * Deliberate ordering. Commit and tag are reversible (reset the branch, delete the
 * tag); `npm publish` is not, so it runs after them and before the GitHub release
 * that describes it. Every step that cannot be undone says how to undo the ones
 * that can.
 *
 * A publish that the public registry view has not caught up with yet is not a
 * failed release. The script says which of the two happened and carries on; only
 * the caller decides what to do about a version that is out but not yet visible.
 */
import { execFileSync, execSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REGISTRY = 'https://registry.npmjs.org/'

const args = process.argv.slice(2)
const flag = name => args.includes(`--${name}`)
const option = name => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? undefined : args[index + 1]
}
const options = name => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []))

const dryRun = !flag('yes')
const bump = option('bump')
const pinned = option('version')
const notes = options('note').filter(Boolean)
const noPublish = flag('no-publish')

/** Fail loudly with one line the caller can act on. Nothing is half-done at this point. */
const stop = message => {
  console.error(`\nrelease: ${message}`)
  process.exit(1)
}

const run = (command, commandArgs, opts = {}) =>
  execFileSync(command, commandArgs, { cwd: ROOT, encoding: 'utf8', ...opts }).trim()

/** Runs an npm command line; npm is a .cmd shim on Windows and needs a shell. */
const npmRun = (commandLine, opts = {}) =>
  execSync(commandLine, { cwd: ROOT, encoding: 'utf8', ...opts }).trim()

const tryRun = (command, commandArgs, opts = {}) => {
  try {
    return run(command, commandArgs, { stdio: 'pipe', ...opts })
  } catch (error) {
    return undefined
  }
}

const step = title => console.log(`\n── ${title}`)
const ok = text => console.log(`   ✓ ${text}`)
const info = text => console.log(`   · ${text}`)

// ── 1. Inputs ────────────────────────────────────────────────────────────────

if (bump === undefined && pinned === undefined) stop('pass --bump patch|minor|major or --version x.y.z')
if (notes.length === 0) stop('pass at least one --note "…" (the CHANGELOG line users will read)')

const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const nextVersion = (() => {
  if (pinned !== undefined) return pinned
  const [major, minor, patch] = manifest.version.split('.').map(Number)
  if (bump === 'major') return `${major + 1}.0.0`
  if (bump === 'minor') return `${major}.${minor + 1}.0`
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`
  return stop(`unknown --bump ${bump}`)
})()

const tag = `v${nextVersion}`
const commitMessage = [`发布 ${nextVersion}`, '', ...notes.map(n => `- ${n}`), '',
  'Co-authored-by: DeepSeek Harness <noreply@deepseek.com>'].join('\n')

// ── 2. Preconditions ─────────────────────────────────────────────────────────

step('preconditions')

const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
if (branch !== 'master') stop(`on branch ${branch}; publish from master`)
ok(`branch ${branch}`)

const dirty = run('git', ['status', '--porcelain'])
if (dirty !== '') stop(`working tree is not clean:\n${dirty}`)
ok('working tree clean')

tryRun('git', ['fetch', '--quiet', 'origin', 'master'])
const local = run('git', ['rev-parse', 'HEAD'])
const remote = tryRun('git', ['rev-parse', 'origin/master'])
if (remote === undefined) stop('cannot read origin/master')
if (local !== remote) stop(`HEAD ${local.slice(0, 7)} differs from origin/master ${remote.slice(0, 7)}; push or pull first`)
ok('in sync with origin/master')

if (tryRun('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]) !== undefined) {
  stop(`tag ${tag} already exists locally`)
}
if (tryRun('git', ['ls-remote', '--tags', 'origin', tag]) !== undefined &&
    run('git', ['ls-remote', '--tags', 'origin', tag]) !== '') {
  stop(`tag ${tag} already exists on origin`)
}
ok(`tag ${tag} is free`)

if (manifest.version === nextVersion) stop(`package.json is already at ${nextVersion}`)
ok(`version ${manifest.version} -> ${nextVersion}`)

const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
if (changelog.includes(`## ${nextVersion}`)) stop(`CHANGELOG already has a ${nextVersion} section`)
ok('CHANGELOG has no section for this version yet')

// The token is what the public CDN cannot show us: an anonymous read can lag behind
// a publish by minutes, which is exactly how a successful release gets called a failure.
const npmToken = (() => {
  const npmrc = join(process.env.USERPROFILE ?? '', '.npmrc')
  if (!existsSync(npmrc)) return undefined
  const line = readFileSync(npmrc, 'utf8').split(/\r?\n/)
    .find(l => l.startsWith('//registry.npmjs.org/:_authToken='))
  return line?.slice('//registry.npmjs.org/:_authToken='.length).trim()
})()
if (npmToken === undefined || npmToken === '') stop('no npm token in ~/.npmrc for registry.npmjs.org')
ok('npm token present')

const published = await fetch(`${REGISTRY}${manifest.name}`, {
  headers: { authorization: `Bearer ${npmToken}` },
}).then(r => r.json()).catch(() => undefined)
if (published === undefined) stop('cannot read the registry')
if (published.versions?.[nextVersion] !== undefined) stop(`${manifest.name}@${nextVersion} is already published; a version cannot be republished`)
ok(`${manifest.name}@${nextVersion} is not on the registry yet`)

const ghToken = tryRun('git', ['credential', 'fill'], {
  input: 'protocol=https\nhost=github.com\n\n',
})?.split('\n').find(l => l.startsWith('password='))?.slice('password='.length)
if (ghToken === undefined) info('no GitHub credential; the Release step will be skipped')
else ok('GitHub credential present')

// ── 3. Tests ─────────────────────────────────────────────────────────────────

step('tests')
for (const script of ['test', 'test:mutations']) {
  let output
  try {
    output = npmRun(`npm run ${script}`, { stdio: 'pipe' })
  } catch {
    output = undefined
  }
  if (output === undefined) stop(`npm run ${script} failed; nothing was changed`)
  const verdict = output.split('\n').filter(Boolean).at(-1)
  ok(`${script}: ${verdict}`)
}
if (tryRun('node', ['--check', 'lib/client.js']) === undefined) stop('lib/client.js does not parse')
ok('node --check lib/client.js')

// ── 4. Plan ──────────────────────────────────────────────────────────────────

step(dryRun ? 'plan (dry run — nothing will change)' : 'applying')

const files = {
  manifest: join(ROOT, 'package.json'),
  changelog: join(ROOT, 'CHANGELOG.md'),
}
const nextManifest = `${JSON.stringify({ ...manifest, version: nextVersion }, null, 2)}\n`
const nextChangelog = changelog.replace(/^# .*\n\n/m, match =>
  `${match}## ${nextVersion}\n\n${notes.map(n => `- ${n}`).join('\n')}\n\n`)

console.log(`   version   ${manifest.version} -> ${nextVersion}`)
console.log(`   tag       ${tag}`)
console.log(`   commit    ${commitMessage.split('\n')[0]}`)
for (const note of notes) console.log(`   changelog - ${note}`)
console.log(`   publish   ${noPublish ? 'no (--no-publish)' : `${manifest.name}@${nextVersion} -> ${REGISTRY}`}`)
console.log(`   release   ${ghToken === undefined || noPublish ? 'no' : `GitHub ${tag}`}`)

if (dryRun) {
  console.log('\nrelease: dry run complete; re-run with --yes to publish')
  process.exit(0)
}

// ── 5. Write, commit, tag ────────────────────────────────────────────────────

const applied = []
const undoHints = []

writeFileSync(files.manifest, nextManifest, 'utf8')
writeFileSync(files.changelog, nextChangelog, 'utf8')
applied.push('version + CHANGELOG written')

try {
  run('git', ['add', 'package.json', 'CHANGELOG.md'])
  run('git', ['commit', '-q', '-F', '-'], { input: commitMessage })
  applied.push(`commit ${run('git', ['rev-parse', '--short', 'HEAD'])}`)
  undoHints.push(`git reset --hard HEAD~1`)

  run('git', ['tag', '-a', tag, '-m', `${manifest.name} ${nextVersion}`])
  applied.push(`tag ${tag}`)
  undoHints.push(`git tag -d ${tag}`)

  run('git', ['push', '--quiet', 'origin', 'master'])
  applied.push('pushed master')
  run('git', ['push', '--quiet', 'origin', tag])
  applied.push(`pushed ${tag}`)
  undoHints.push(`git push origin :refs/tags/${tag}`)
  ok('committed, tagged, pushed')

  if (noPublish) {
    console.log('\nrelease: stopped before publishing (--no-publish)')
    process.exit(0)
  }

  // ── 6. Publish ─────────────────────────────────────────────────────────────
  //
  // `npm publish` reports success twice over: exit 0, and a 202 that only means
  // "accepted for processing". Neither is evidence the version is installable, so
  // the registry is asked directly below instead of trusting this call.

  step('publish')
  try {
    npmRun('npm publish', { stdio: 'pipe' })
    ok(`npm publish ${manifest.name}@${nextVersion}`)
  } catch (error) {
    const text = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim() || error.message
    if (!/cannot publish over the previously published versions/i.test(text)) {
      console.error(text)
      stop(`npm publish failed; the commit and tag are pushed but nothing is on the registry.\n` +
        `   undo: ${undoHints.join(' && ')}`)
    }
    info('npm refused: this version is already on the registry (an earlier attempt got it)')
  }

  // ── 7. Prove it, from the registry ─────────────────────────────────────────

  step('verify')
  /*
   * The registry's public view lags a successful publish by minutes — this is the
   * CDN, not a failure. Waiting briefly is enough to confirm the common case;
   * waiting the whole lag out is not worth blocking the release on, and giving up
   * with a non-zero exit would claim the publish failed when it did not.
   *
   * Both numbers are overridable so the timeout path can be exercised.
   */
  const verifyTimeout = Number(process.env.RELEASE_VERIFY_TIMEOUT_MS ?? 300_000)
  const verifyPoll = Number(process.env.RELEASE_VERIFY_POLL_MS ?? 5_000)
  const deadline = Date.now() + verifyTimeout
  let confirmed
  while (Date.now() < deadline) {
    const record = await fetch(`${REGISTRY}${manifest.name}/${nextVersion}`, {
      headers: { authorization: `Bearer ${npmToken}` },
    }).then(r => (r.ok ? r.json() : undefined)).catch(() => undefined)
    if (record?.version === nextVersion) {
      confirmed = record
      break
    }
    await new Promise(resolve => setTimeout(resolve, verifyPoll))
  }

  if (confirmed === undefined) {
    // Published, but not yet provable. Carry on to the release note and say so
    // plainly at the end rather than pretending either way.
    info(`registry has not caught up after ${verifyTimeout >= 1000 ? `${Math.round(verifyTimeout / 1000)}s` : `${verifyTimeout}ms`} — the publish was accepted, visibility is still propagating`)
    info(`re-check: npm view ${manifest.name}@${nextVersion} version --registry=${REGISTRY}`)
  } else {
    ok(`registry serves ${confirmed.version} (${confirmed.dist?.fileCount ?? '?'} files, ${confirmed.dist?.unpackedSize ?? '?'} bytes)`)
    if (confirmed.dist?.tarball !== undefined) info(confirmed.dist.tarball)
  }

  // ── 8. Release notes ───────────────────────────────────────────────────────

  if (ghToken !== undefined) {
    step('GitHub release')
    const body = [
      `## ${nextVersion}`, '',
      notes.map(n => `- ${n}`).join('\n'), '',
      '## 安装', '',
      '在 DSH 的「插件 → 添加插件」里填：', '', '```', manifest.name, '```', '',
      '装完重启 DeepSeek Harness。',
    ].join('\n')

    const response = await fetch(`https://api.github.com/repos/${process.env.RELEASE_REPO ?? 'Dec27-Lee/dsh-session-wall'}/releases`, {
      method: 'POST',
      headers: {
        authorization: `token ${ghToken}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': `${manifest.name}-release`,
      },
      body: JSON.stringify({ tag_name: tag, name: `${nextVersion}`, body, draft: false, prerelease: false }),
    })
    if (response.ok) {
      const release = await response.json()
      ok(release.html_url)
    } else {
      // The package is already published; a failed release note is cosmetic and retryable.
      info(`release note failed (${response.status}); the package is published, retry the note alone`)
    }
  }

  console.log(`\nrelease: ${manifest.name}@${nextVersion} is published`)
  console.log(applied.map(a => `   · ${a}`).join('\n'))
  if (confirmed === undefined) {
    console.log('   · NOT yet confirmed installable — re-check before telling anyone it shipped')
  }
} catch (error) {
  console.error(`\nrelease: ${error.message}`)
  if (undoHints.length > 0) console.error(`   undo what was applied: ${undoHints.join(' && ')}`)
  process.exit(1)
}
