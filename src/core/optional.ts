// Loader for the heavy optional packages (@huggingface/transformers, playwright).
//
// Why a separate folder: both are optional peerDependencies of this package. npm does not place a root optional peer
// when a package-lock.json exists, even when it is named on the command line (issue #4), so installing them into the
// package root does not work. `seo-agent setup` installs them into a user-level "extras" folder instead, and this module
// loads them from there.
//
// Resolution order:
// 1. A bare `import(name)` from this package (works when the package is installed next to the toolkit, e.g. a project
//    that depends on both).
// 2. The extras folder: setup writes `load.mjs` there, so the bare specifier is resolved from that folder's own
//    node_modules with normal ESM rules (exports, conditions).
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SeoError } from './errors.js';

export const EXTRAS_SHIM = 'load.mjs';

const SHIM_SOURCE = `// Written by \`seo-agent setup\`. Resolves and loads optional packages from this folder's node_modules.
export const load = (name) => import(name);
export const resolve = (name) => import.meta.resolve(name);
`;

const EXTRAS_PACKAGE_JSON = { name: 'seo-agent-toolkit-extras', private: true, description: 'Optional packages installed by `seo-agent setup`.' };

/** SEO_AGENT_EXTRAS_DIR, else ~/.seo-agent-toolkit/extras. An empty value counts as unset (the plugin's .mcp.json passes `${VAR:-}`). */
export function extrasDir(env: Record<string, string | undefined> = process.env): string {
  const v = env.SEO_AGENT_EXTRAS_DIR;
  return v && v.trim() !== '' ? v : join(homedir(), '.seo-agent-toolkit', 'extras');
}

/** Creates the extras folder with its own package.json (so npm installs there and keeps earlier installs) and the loader shim. */
export async function prepareExtrasDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  const pkg = join(dir, 'package.json');
  if (!existsSync(pkg)) await writeFile(pkg, `${JSON.stringify(EXTRAS_PACKAGE_JSON, null, 2)}\n`, 'utf8');
  await writeFile(join(dir, EXTRAS_SHIM), SHIM_SOURCE, 'utf8');
}

interface Shim {
  load: (name: string) => Promise<unknown>;
  resolve: (name: string) => string;
}

async function loadShim(dir: string): Promise<Shim | undefined> {
  const file = join(dir, EXTRAS_SHIM);
  if (!existsSync(file)) return undefined;
  return (await import(pathToFileURL(file).href)) as Shim;
}

const isNotFound = (e: unknown): boolean => {
  const code = (e as { code?: string } | undefined)?.code;
  return code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND' || code === 'ERR_PACKAGE_PATH_NOT_EXPORTED';
};

/** Where `name` resolves from the extras folder (a file URL), or undefined when it is not installed there. */
export async function resolveFromExtras(name: string, dir: string): Promise<string | undefined> {
  const shim = await loadShim(dir);
  if (!shim) return undefined;
  try {
    return shim.resolve(name);
  } catch (e) {
    if (isNotFound(e)) return undefined;
    throw e;
  }
}

/** The installed version in the extras folder, from node_modules/<name>/package.json. */
export async function extrasVersion(name: string, dir: string): Promise<string | undefined> {
  try {
    const pkg = JSON.parse(await readFile(join(dir, 'node_modules', ...name.split('/'), 'package.json'), 'utf8')) as { version?: string };
    return pkg.version;
  } catch {
    return undefined;
  }
}

export interface ImportOptionalOptions {
  /** Defaults to extrasDir(). */
  extrasDir?: string;
  /** The OPTIONAL_DEP_MISSING message and hint when the package is not found anywhere. */
  missing: { message: string; hint: string };
  /** Test seam for step 1 (the bare import). */
  bareImport?: (name: string) => Promise<unknown>;
}

/** Imports an optional package: bare import first, then the extras folder. OPTIONAL_DEP_MISSING when neither has it. */
export async function importOptional<T>(name: string, opts: ImportOptionalOptions): Promise<T> {
  const bare = opts.bareImport ?? ((n: string) => import(n));
  let firstError: unknown;
  try {
    return (await bare(name)) as T;
  } catch (e) {
    if (!isNotFound(e)) {
      throw new SeoError('OPTIONAL_DEP_MISSING', `${name} is installed but could not be loaded: ${String((e as Error)?.message ?? e).slice(0, 300)}`, {
        hint: opts.missing.hint,
        cause: e,
      });
    }
    firstError = e;
  }
  const dir = opts.extrasDir ?? extrasDir();
  const shim = await loadShim(dir);
  if (shim) {
    try {
      return (await shim.load(name)) as T;
    } catch (e) {
      if (!isNotFound(e)) {
        throw new SeoError('OPTIONAL_DEP_MISSING', `${name} (in ${dir}) could not be loaded: ${String((e as Error)?.message ?? e).slice(0, 300)}`, {
          hint: opts.missing.hint,
          cause: e,
        });
      }
    }
  }
  throw new SeoError('OPTIONAL_DEP_MISSING', opts.missing.message, { hint: opts.missing.hint, cause: firstError });
}
