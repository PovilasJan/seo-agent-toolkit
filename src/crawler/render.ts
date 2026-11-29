// Owner: Stream A. Signature is the contract; replace the body.
// Optional peer dependency: playwright. Import it lazily; throw OPTIONAL_DEP_MISSING with an install hint when absent.
import type { PageData, RenderedDiff } from '../types.js';
import { notImplemented } from '../core/errors.js';

export interface Renderer {
  render: (url: string) => Promise<{ html: string; finalUrl: string }>;
  close: () => Promise<void>;
}

export async function createRenderer(_opts: { userAgent: string; timeoutMs: number }): Promise<Renderer> {
  return notImplemented('createRenderer');
}

/** Compare raw extraction with the extraction of the rendered DOM. */
export function diffRendered(_raw: PageData, _rendered: PageData): RenderedDiff {
  return notImplemented('diffRendered');
}
