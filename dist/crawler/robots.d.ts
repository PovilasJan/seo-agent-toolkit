import type { RobotsGroup, RobotsTxt } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';
/** Product token of a User-Agent string: "seo-agent-toolkit/0.1.0 (+https://...)" -> "seo-agent-toolkit" (RFC 9309 2.2.1). */
export declare function productToken(userAgent: string): string;
/** Parse robots.txt text. status: HTTP status of the fetch (0 = unreachable). */
export declare function parseRobots(text: string, url: string, status: number): RobotsTxt;
/** Groups that apply to this UA (2.2.1): product-token matches merged, else "*", else none. */
export declare function groupsFor(robots: RobotsTxt, userAgent: string): RobotsGroup[];
/** Longest-match wins, allow wins ties, * and $ supported, /robots.txt always allowed. */
export declare function isAllowed(robots: RobotsTxt, url: string, userAgent: string): boolean;
/** Fetches /robots.txt through the shared fetcher (it follows redirects; the crawler creates it with maxRedirects 5 per 2.3.1.2). */
export declare function fetchRobots(fetcher: PoliteFetcher, origin: string): Promise<RobotsTxt>;
