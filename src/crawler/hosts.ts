// Owner: Stream A. Signature is the contract; replace the body.
import type { HostCheck } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';
import { notImplemented } from '../core/errors.js';

/** Variants derived from site when none are configured: www/apex swap and http:// of the same host. */
export function deriveHostVariants(_site: string): string[] {
  return notImplemented('deriveHostVariants');
}

/** Requests each variant without following redirects. */
export async function checkHostVariants(_fetcher: PoliteFetcher, _site: string, _variants: string[]): Promise<HostCheck[]> {
  return notImplemented('checkHostVariants');
}
