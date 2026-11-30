// Loader for optional packages (#4): bare import first, then the extras folder written by `seo-agent setup`. No network.
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extrasDir, extrasVersion, importOptional, prepareExtrasDir, resolveFromExtras } from '../../src/core/optional.js';

const notFound = (): Error => Object.assign(new Error('Cannot find package'), { code: 'ERR_MODULE_NOT_FOUND' });
const missing = { message: 'fake-extra is not installed', hint: 'run setup' };

async function extrasWith(name?: string): Promise<string> {
  const dir = join(await mkdtemp(join(tmpdir(), 'seo-extras-')), 'extras');
  await prepareExtrasDir(dir);
  if (name) {
    const pkg = join(dir, 'node_modules', name);
    await mkdir(pkg, { recursive: true });
    // ESM-only exports (no "require" / "default" condition), like many modern packages.
    await writeFile(join(pkg, 'package.json'), JSON.stringify({ name, version: '1.2.3', type: 'module', exports: { '.': { import: './index.js' } } }), 'utf8');
    await writeFile(join(pkg, 'index.js'), 'export const hello = "from extras";\n', 'utf8');
  }
  return dir;
}

describe('optional package loader', () => {
  it('extrasDir: env override; an empty value counts as unset', () => {
    expect(extrasDir({ SEO_AGENT_EXTRAS_DIR: '/x/extras' })).toBe('/x/extras');
    expect(extrasDir({ SEO_AGENT_EXTRAS_DIR: '' })).toBe(join(homedir(), '.seo-agent-toolkit', 'extras'));
    expect(extrasDir({})).toBe(join(homedir(), '.seo-agent-toolkit', 'extras'));
  });

  it('falls back to the extras folder when the bare import is not found', async () => {
    // A name no other test uses: vitest's module runner caches bare-specifier resolutions across importers.
    const dir = await extrasWith('fake-extra-present');
    const mod = await importOptional<{ hello: string }>('fake-extra-present', { extrasDir: dir, missing, bareImport: async () => Promise.reject(notFound()) });
    expect(mod.hello).toBe('from extras');
    expect(await resolveFromExtras('fake-extra-present', dir)).toMatch(/^file:.*fake-extra-present/);
    expect(await extrasVersion('fake-extra-present', dir)).toBe('1.2.3');
  });

  it('OPTIONAL_DEP_MISSING when neither the package nor the extras folder has it', async () => {
    const dir = await extrasWith();
    await expect(importOptional('fake-extra', { extrasDir: dir, missing, bareImport: async () => Promise.reject(notFound()) })).rejects.toMatchObject({
      code: 'OPTIONAL_DEP_MISSING',
      message: 'fake-extra is not installed',
      hint: 'run setup',
    });
    expect(await resolveFromExtras('fake-extra', dir)).toBeUndefined();
    // setup never ran: no shim at all
    const empty = await mkdtemp(join(tmpdir(), 'seo-extras-none-'));
    await expect(importOptional('fake-extra', { extrasDir: empty, missing, bareImport: async () => Promise.reject(notFound()) })).rejects.toMatchObject({
      code: 'OPTIONAL_DEP_MISSING',
    });
  });

  it('an installed package that fails to load is reported as such, not as "not installed"', async () => {
    const err = Object.assign(new Error('native binding failed'), { code: 'ERR_DLOPEN_FAILED' });
    await expect(importOptional('fake-extra', { missing, bareImport: async () => Promise.reject(err) })).rejects.toMatchObject({
      code: 'OPTIONAL_DEP_MISSING',
      message: expect.stringContaining('could not be loaded: native binding failed'),
    });
  });

  it('prefers the bare import when it works', async () => {
    const mod = await importOptional<{ v: number }>('fake-extra', { extrasDir: '/nonexistent', missing, bareImport: async () => ({ v: 1 }) });
    expect(mod.v).toBe(1);
  });
});
