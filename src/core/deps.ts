import type { Deps } from '../types.js';

export const defaultDeps: Deps = {
  fetch: (...args) => globalThis.fetch(...args),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export function withDeps(partial?: Partial<Deps>): Deps {
  return { ...defaultDeps, ...partial };
}
