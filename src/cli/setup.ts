// Owner: Stream C. Opt-in installer for the heavy optional peers (PM decision 2026-11-30:
// `seo-agent setup --embeddings --playwright`; nothing heavy installs automatically).
// The peers are installed into the package root, because the library loads them with a bare dynamic
// import (`import('@huggingface/transformers')`, `import('playwright')`), which Node resolves from the
// package's own node_modules. Install commands come from the docs:
// - playwright: `npm i playwright` then `npx playwright install chromium` (https://playwright.dev/docs/library)
// - transformers.js: `npm i @huggingface/transformers` (https://huggingface.co/docs/transformers.js/en/index)
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SeoError } from '../core/errors.js';

export interface SetupStep {
  description: string;
  cmd: string;
  args: string[];
  cwd: string;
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

export async function planSetup(opts: { embeddings?: boolean; playwright?: boolean }, root = packageRoot()): Promise<SetupStep[]> {
  const steps: SetupStep[] = [];
  // One npm install for all specs: npm prunes packages that are not in package.json, so a second
  // `npm install --no-save` would remove what the first one added.
  const specs: string[] = [];
  const what: string[] = [];
  if (opts.embeddings) {
    specs.push(`@huggingface/transformers@${await peerRange(root, '@huggingface/transformers')}`);
    what.push('keyword clustering (pulls onnxruntime-node and sharp; the ~118 MB model downloads on first use)');
  }
  if (opts.playwright) {
    specs.push(`playwright@${await peerRange(root, 'playwright')}`);
    what.push('raw vs rendered diff');
  }
  if (specs.length > 0) {
    steps.push({ description: `Install ${specs.join(' and ')}: ${what.join('; ')}.`, cmd: 'npm', args: ['install', '--no-save', '--no-audit', '--no-fund', ...specs], cwd: root });
  }
  if (opts.playwright) {
    steps.push({ description: 'Download the Chromium build Playwright uses.', cmd: 'npx', args: ['playwright', 'install', 'chromium'], cwd: root });
  }
  return steps;
}

export type StepRunner = (step: SetupStep) => Promise<number>;

/**
 * Runs a fixed command. npm/npx are .cmd shims on Windows, which Node can't start directly, so they go through
 * cmd.exe with every argument (not the command name) double-quoted (the args are constants from planSetup, never user input; quoting also
 * keeps the `^` in version ranges literal).
 */
export const defaultStepRunner: StepRunner = (step) =>
  new Promise((resolve, reject) => {
    const [cmd, args] =
      process.platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', `"${step.cmd} ${step.args.map((a) => `"${a}"`).join(' ')}"`]] : [step.cmd, step.args];
    const child = spawn(cmd as string, args as string[], { cwd: step.cwd, stdio: ['ignore', 'inherit', 'inherit'], windowsVerbatimArguments: process.platform === 'win32' });
    child.on('error', (e) => reject(new SeoError('NETWORK', `${step.cmd} failed to start: ${e.message}`)));
    child.on('exit', (code) => resolve(code ?? 1));
  });

export async function runSetup(steps: SetupStep[], run: StepRunner = defaultStepRunner, log: (s: string) => void = (s) => console.error(s)): Promise<void> {
  for (const step of steps) {
    log(`> ${step.cmd} ${step.args.join(' ')}   (in ${step.cwd})`);
    const code = await run(step);
    if (code !== 0) throw new SeoError('NETWORK', `${step.cmd} ${step.args.join(' ')} exited with ${code}`);
  }
}
