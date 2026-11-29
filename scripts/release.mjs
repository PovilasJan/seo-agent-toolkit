#!/usr/bin/env node
/* global process, console */
// Builds dist/ and commits the installable plugin to the `release` branch (PM decision 2026-11-30).
// main stays source-only; the marketplace entry pins `ref: "release"`, and Claude Code runs no build step when it
// installs a plugin (https://code.claude.com/docs/en/plugins/loading, "Limits on the dependency install").
//
// It never pushes. After it finishes, review the commit and push it yourself:  git push origin release
//
// Usage: node scripts/release.mjs [--branch release] [--allow-dirty] [--skip-build] [--keep-dev-deps]
//
// What goes on the release branch: dist/ (without source maps), .claude-plugin/, .mcp.json, skills/, README.md,
// LICENSE, SECURITY.md, package.json and package-lock.json. devDependencies are removed from both, because the
// automatic install has a 60-second timeout and skips plugins whose package.json and lockfile disagree.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BRANCH = opt('--branch', 'release');
const out = (s) => process.stdout.write(`${s}\n`);
const die = (s) => {
  console.error(`release: ${s}`);
  process.exit(1);
};

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (cwd, ...a) => {
  try {
    git(cwd, ...a);
    return true;
  } catch {
    return false;
  }
};

const root = git(process.cwd(), 'rev-parse', '--show-toplevel');
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// 1. Preconditions -------------------------------------------------------------
if (!/^[A-Za-z0-9._/-]+$/.test(BRANCH) || BRANCH === 'main') die(`refusing branch name "${BRANCH}"`);
if (!flag('--allow-dirty') && git(root, 'status', '--porcelain') !== '') die('working tree is not clean (commit or stash, or pass --allow-dirty)');

const pkg = readJson('package.json');
const plugin = readJson('.claude-plugin/plugin.json');
const versionTs = readFileSync(join(root, 'src/core/version.ts'), 'utf8').match(/TOOL_VERSION = '([^']+)'/)?.[1];
if (pkg.version !== plugin.version || pkg.version !== versionTs) {
  die(`version mismatch: package.json ${pkg.version}, plugin.json ${plugin.version}, src/core/version.ts ${versionTs}`);
}
const version = pkg.version;
const sourceSha = git(root, 'rev-parse', 'HEAD');

// 2. Build ---------------------------------------------------------------------
if (!flag('--skip-build')) {
  out('> npm run build');
  // npm is a .cmd shim on Windows; run it through cmd.exe explicitly (fixed arguments, no user input).
  if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm run build'], { cwd: root, stdio: 'inherit' });
  else execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
}
for (const f of ['dist/cli/index.js', 'dist/mcp/server.js', 'dist/index.js']) {
  if (!existsSync(join(root, f))) die(`${f} is missing after the build`);
}

// 3. Release worktree ----------------------------------------------------------
const work = mkdtempSync(join(tmpdir(), 'seo-agent-release-'));
rmSync(work, { recursive: true, force: true });
if (gitOk(root, 'show-ref', '--verify', '--quiet', `refs/heads/${BRANCH}`)) {
  git(root, 'worktree', 'add', work, BRANCH);
} else if (gitOk(root, 'show-ref', '--verify', '--quiet', `refs/remotes/origin/${BRANCH}`)) {
  git(root, 'worktree', 'add', '-b', BRANCH, work, `origin/${BRANCH}`);
} else {
  git(root, 'worktree', 'add', '--detach', work);
  git(work, 'checkout', '--orphan', BRANCH);
}

let commitSha;
try {
  // Start from an empty tree; every release is a full snapshot of the files below.
  if (git(work, 'ls-files') !== '') git(work, 'rm', '-r', '-q', '-f', '.');
  for (const name of readdirSync(work)) if (name !== '.git') rmSync(join(work, name), { recursive: true, force: true });

  // 4. Copy the plugin files ---------------------------------------------------
  const copy = (rel) => cpSync(join(root, rel), join(work, rel), { recursive: true, filter: (src) => !src.endsWith('.map') });
  for (const rel of ['dist', '.claude-plugin', '.mcp.json', 'skills', 'README.md', 'LICENSE', 'SECURITY.md', '.gitattributes']) {
    if (existsSync(join(root, rel))) copy(rel);
  }

  const relPkg = { ...pkg };
  const lock = readJson('package-lock.json');
  if (!flag('--keep-dev-deps')) {
    delete relPkg.devDependencies;
    if (lock.packages?.['']) delete lock.packages[''].devDependencies;
    for (const [key, entry] of Object.entries(lock.packages ?? {})) {
      if (key === '') continue;
      if (entry.dev) delete lock.packages[key];
      else if (entry.devOptional) {
        delete entry.devOptional;
        entry.optional = true;
      }
    }
  }
  // Scripts that need the sources (tests, typecheck) don't apply on the release branch.
  relPkg.scripts = {};
  writeFileSync(join(work, 'package.json'), `${JSON.stringify(relPkg, null, 2)}\n`);
  writeFileSync(join(work, 'package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
  writeFileSync(join(work, '.gitignore'), 'node_modules/\n.seo-agent/\n.env\n');
  writeFileSync(
    join(work, 'RELEASE.md'),
    `# Release ${version}\n\nBuilt from ${sourceSha} on main by scripts/release.mjs. This branch is generated: don't edit it.\n` +
      'Sources, tests and issues live on main: https://github.com/PovilasJan/seo-agent-toolkit\n',
  );

  // 5. Commit ------------------------------------------------------------------
  git(work, 'add', '-A');
  if (gitOk(work, 'diff', '--cached', '--quiet') && gitOk(work, 'rev-parse', '--verify', '--quiet', 'HEAD')) {
    out(`release: ${BRANCH} already matches ${version} (${sourceSha.slice(0, 12)}); nothing to commit`);
    commitSha = git(work, 'rev-parse', 'HEAD');
  } else {
    git(work, 'commit', '-q', '-m', `Release v${version}\n\nBuilt from ${sourceSha} by scripts/release.mjs.`);
    commitSha = git(work, 'rev-parse', 'HEAD');
    const files = git(work, 'ls-files').split('\n').length;
    const bytes = git(work, 'ls-files').split('\n').reduce((n, f) => n + statSync(join(work, f)).size, 0);
    out(`release: committed ${commitSha} on ${BRANCH}: v${version}, ${files} files, ${bytes} bytes`);
  }
} finally {
  git(root, 'worktree', 'remove', '--force', work);
}

out(`release: not pushed. Review with  git log -1 --stat ${BRANCH}  then push with  git push origin ${BRANCH}`);
out(`release: ${JSON.stringify({ branch: BRANCH, version, sourceSha, commitSha })}`);
