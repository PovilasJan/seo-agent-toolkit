// Owner: Stream C. Opt-in installer for the heavy optional peers (PM decision 2026-11-30:
// `seo-agent setup --embeddings --playwright`; nothing heavy installs automatically).
//
// The peers are installed into a separate user-level "extras" folder (SEO_AGENT_EXTRAS_DIR, default
// ~/.seo-agent-toolkit/extras), not into the package root: npm does not place a root optional peer when a
// package-lock.json exists, even when it is named on the command line (issue #4). The library loads them from that
// folder through core/optional.ts. After installing, setup resolves each package from the folder and fails (exit 3)
// when it is not there, so a "success" message always means the package landed.
//
// Install commands come from the docs:
// - playwright: `npm i playwright` then `npx playwright install chromium` (https://playwright.dev/docs/library)
// - transformers.js: `npm i @huggingface/transformers` (https://huggingface.co/docs/transformers.js/en/index)
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SeoError } from '../core/errors.js';
import { extrasVersion, prepareExtrasDir, resolveFromExtras } from '../core/optional.js';

export interface SetupStep {
  description: string;
  cmd: string;
  args: string[];
  cwd: string;
}

export interface SetupPlan {
  /** The folder the packages are installed into. */
  extrasDir: string;
  /** Packages that must resolve from extrasDir after the steps ran. */
  packages: string[];
  steps: SetupStep[];
}

/** dist/cli/setup.js or src/cli/setup.ts -> package root. */
export function packageRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..');
}

async function peerRange(root: string, name: string): Promise<string> {
  try {
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { peerDependencies?: Record<string, string> };
    return pkg.peerDependencies?.[name] ?? 'latest';
  } catch {
    return 'latest';
  }
}

export async function planSetup(opts: { embeddings?: boolean; playwright?: boolean }, extrasDir: string, root = packageRoot()): Promise<SetupPlan> {
  const steps: SetupStep[] = [];
  const specs: string[] = [];
  const packages: string[] = [];
  const what: string[] = [];
  if (opts.embeddings) {
    packages.push('@huggingface/transformers');
    specs.push(`@huggingface/transformers@${await peerRange(root, '@huggingface/transformers')}`);
    what.push('keyword clustering (pulls onnxruntime-node and sharp; the ~118 MB model downloads on first use)');
  }
  if (opts.playwright) {
    packages.push('playwright');
    specs.push(`playwright@${await peerRange(root, 'playwright')}`);
    what.push('raw vs rendered diff');
  }
  if (specs.length > 0) {
    // The extras folder has its own package.json, so this is a normal (saving) install there: a later setup run for the
    // other extra keeps what the first one added.
    steps.push({ description: `Install ${specs.join(' and ')} into ${extrasDir}: ${what.join('; ')}.`, cmd: 'npm', args: ['install', '--no-audit', '--no-fund', ...specs], cwd: extrasDir });
  }
  if (opts.playwright) {
    steps.push({ description: 'Download the Chromium build Playwright uses.', cmd: 'npx', args: ['playwright', 'install', 'chromium'], cwd: extrasDir });
  }
  return { extrasDir, packages, steps };
}

export type StepRunner = (step: SetupStep) => Promise<number>;

/**
 * Runs a fixed command. npm/npx are .cmd shims on Windows, which Node can't start directly, so they go through
 * cmd.exe with every argument (not the command name) double-quoted (the args are constants from planSetup, never user input; quoting also
 * keeps the `^` in version ranges literal). The cwd is passed as an option, not on the command line.
 */
export const defaultStepRunner: StepRunner = (step) =>
  new Promise((resolve, reject) => {
    const [cmd, args] =
      process.platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', `"${step.cmd} ${step.args.map((a) => `"${a}"`).join(' ')}"`]] : [step.cmd, step.args];
    const child = spawn(cmd as string, args as string[], { cwd: step.cwd, stdio: ['ignore', 'inherit', 'inherit'], windowsVerbatimArguments: process.platform === 'win32' });
    child.on('error', (e) => reject(new SeoError('NETWORK', `${step.cmd} failed to start: ${e.message}`)));
    child.on('exit', (code) => resolve(code ?? 1));
  });

export interface SetupResult {
  extrasDir: string;
  installed: { name: string; version: string | null; resolved: string }[];
}

/** Prepares the extras folder, runs the steps, then checks that every package resolves from the folder. */
export async function runSetup(plan: SetupPlan, run: StepRunner = defaultStepRunner, log: (s: string) => void = (s) => console.error(s)): Promise<SetupResult> {
  await prepareExtrasDir(plan.extrasDir);
  for (const step of plan.steps) {
    log(`> ${step.cmd} ${step.args.join(' ')}   (in ${step.cwd})`);
    const code = await run(step);
    if (code !== 0) throw new SeoError('NETWORK', `${step.cmd} ${step.args.join(' ')} exited with ${code}`);
  }
  const installed: SetupResult['installed'] = [];
  const missing: string[] = [];
  for (const name of plan.packages) {
    const resolved = await resolveFromExtras(name, plan.extrasDir);
    if (!resolved) {
      missing.push(name);
      continue;
    }
    installed.push({ name, version: (await extrasVersion(name, plan.extrasDir)) ?? null, resolved });
  }
  if (missing.length > 0) {
    throw new SeoError('OPTIONAL_DEP_MISSING', `npm finished, but ${missing.join(' and ')} does not resolve from ${plan.extrasDir}`, {
      hint: 'Check the npm output above. Set SEO_AGENT_EXTRAS_DIR to another writable folder and run setup again.',
    });
  }
  return { extrasDir: plan.extrasDir, installed };
}
