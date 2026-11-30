import type { HostCheck } from '../types.js';
import type { PoliteFetcher } from '../core/http.js';
/** The www/apex counterpart of a host name, or undefined for IPs and single-label hosts such as "localhost". */
export declare function swapWww(hostname: string): string | undefined;
/** True when b is the same site as a up to "www." and http/https (used to adopt the site's real canonical origin). */
export declare function isHostVariant(a: string, b: string): boolean;
/** Variants derived from site when none are configured: www/apex swap and http:// of the same host. */
export declare function deriveHostVariants(site: string): string[];
/** Requests each variant without following redirects (manual hops, at most 3, to see where it ends). */
export declare function checkHostVariants(fetcher: PoliteFetcher, site: string, variants: string[]): Promise<HostCheck[]>;
