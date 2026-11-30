const isIp = (host) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[');
/** The www/apex counterpart of a host name, or undefined for IPs and single-label hosts such as "localhost". */
export function swapWww(hostname) {
    if (isIp(hostname) || !hostname.includes('.'))
        return undefined;
    return hostname.startsWith('www.') ? hostname.slice(4) : `www.${hostname}`;
}
/** True when b is the same site as a up to "www." and http/https (used to adopt the site's real canonical origin). */
export function isHostVariant(a, b) {
    const x = new URL(a);
    const y = new URL(b);
    const strip = (h) => h.replace(/^www\./, '');
    return strip(x.hostname) === strip(y.hostname);
}
/** Variants derived from site when none are configured: www/apex swap and http:// of the same host. */
export function deriveHostVariants(site) {
    const u = new URL(site);
    const port = u.port ? `:${u.port}` : '';
    const out = [];
    const swapped = swapWww(u.hostname);
    if (swapped)
        out.push(`${u.protocol}//${swapped}${port}/`);
    if (u.protocol === 'https:') {
        out.push(`http://${u.hostname}/`);
        if (swapped)
            out.push(`http://${swapped}/`);
    }
    return out;
}
/** Requests each variant without following redirects (manual hops, at most 3, to see where it ends). */
export async function checkHostVariants(fetcher, site, variants) {
    const canonicalOrigin = new URL(site).origin;
    const checks = [];
    for (const variant of variants) {
        let url = variant;
        let first;
        let permanent = true;
        let finalOrigin = new URL(variant).origin;
        for (let hop = 0; hop < 3; hop++) {
            const res = await fetcher.fetch(url, { followRedirects: false });
            const status = res.error ? 0 : res.status;
            const loc = res.headers['location'];
            const location = loc ? new URL(loc, url).toString() : undefined;
            first ??= { status, ...(location ? { location } : {}) };
            if (status >= 300 && status < 400 && location) {
                if (status !== 301 && status !== 308)
                    permanent = false;
                finalOrigin = new URL(location).origin;
                if (finalOrigin === canonicalOrigin)
                    break;
                url = location;
                continue;
            }
            break;
        }
        const f = first ?? { status: 0 };
        checks.push({
            url: variant,
            status: f.status,
            ...(f.location ? { location: f.location } : {}),
            redirectsToCanonical: f.status >= 300 && f.status < 400 && permanent && finalOrigin === canonicalOrigin,
        });
    }
    return checks;
}
//# sourceMappingURL=hosts.js.map