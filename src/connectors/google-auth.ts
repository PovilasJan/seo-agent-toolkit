// Owner: Stream B. Signature is the contract; replace the body.
// google-auth-library: service account JSON or OAuth installed-app client. Import lazily.
import type { SeoConfig } from '../types.js';
import { notImplemented } from '../core/errors.js';

export const GSC_READONLY_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

/** Returns a bearer token for the given scopes. Never logs or returns the credentials file content. */
export async function getGoogleAccessToken(_config: SeoConfig, _scopes: string[]): Promise<string> {
  return notImplemented('getGoogleAccessToken');
}
