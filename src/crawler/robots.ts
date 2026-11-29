// Owner: Stream A. Signature is the contract; replace the body.
// RFC 9309: https://www.rfc-editor.org/rfc/rfc9309.html
import type { RobotsTxt } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';
import { notImplemented } from '../core/errors.js';

/** Parse robots.txt text. status: HTTP status of the fetch (0 = unreachable). */
export function parseRobots(_text: string, _url: string, _status: number): RobotsTxt {
  return notImplemented('parseRobots');
}

/** Longest-match wins, allow wins ties, * and $ supported, /robots.txt always allowed. */
export function isAllowed(_robots: RobotsTxt, _url: string, _userAgent: string): boolean {
  return notImplemented('isAllowed');
}

export async function fetchRobots(_fetcher: PoliteFetcher, _origin: string): Promise<RobotsTxt> {
  return notImplemented('fetchRobots');
}
