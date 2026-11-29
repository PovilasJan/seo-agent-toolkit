// Owner: Stream A. Signature is the contract; replace the body.
import type { FetchResult, PageData } from '../types.js';
import { notImplemented } from '../core/errors.js';

export interface ExtractContext {
  site: string;
  depth: number;
  inSitemap: boolean;
  template?: string;
}

/** Parse one fetched HTML page (cheerio) into PageData. Pure: no network. */
export function extractPage(_fetched: FetchResult, _ctx: ExtractContext): PageData {
  return notImplemented('extractPage');
}
