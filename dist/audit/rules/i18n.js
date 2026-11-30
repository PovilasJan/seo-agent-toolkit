import { normaliseUrl } from '../../core/url.js';
import { DOCS, defineRule, finding, okPages, pageMap, resolvedCanonical } from './util.js';
/** ISO 639-1 language codes (typed from the ISO list; see Not verified in notes/21-stream-a.md). */
const ISO_639_1 = new Set(('aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu ' +
    'fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko ' +
    'kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi ' +
    'pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ' +
    'ur uz ve vi vo wa wo xh yi yo za zh zu').split(' '));
/** ISO 3166-1 alpha-2 region codes. */
const ISO_3166_1 = new Set(('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG ' +
    'CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM ' +
    'GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC ' +
    'LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ ' +
    'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC ' +
    'TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' '));
/** Valid: "x-default", or ISO 639-1 language, optional 4-letter script, optional ISO 3166-1 alpha-2 region. */
export function isValidHreflang(code) {
    if (code.toLowerCase() === 'x-default')
        return true;
    const m = /^([a-z]{2})(?:-([a-z]{4}))?(?:-([a-z]{2}))?$/i.exec(code);
    return !!m && ISO_639_1.has(m[1].toLowerCase()) && (!m[3] || ISO_3166_1.has(m[3].toUpperCase()));
}
/**
 * Mojibake: UTF-8 bytes decoded as Windows-1252/Latin-1, e.g. "Ä…" for "ą", "Ã©" for "é", "â€™" for "’".
 * A lead char U+00C2..U+00DF followed by a char that cp1252 maps from bytes 0x80..0xBF.
 */
const MOJIBAKE_RE = /[\u00C2-\u00DF][\u00A0-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]|\u00E2\u20AC/gu;
export function mojibakeSamples(text) {
    const out = [];
    for (const m of text.matchAll(MOJIBAKE_RE)) {
        const i = m.index ?? 0;
        out.push(text.slice(Math.max(0, i - 15), i + 15));
        if (out.length >= 3)
            break;
    }
    return out;
}
const primary = (lang) => lang.toLowerCase().split(/[-_]/)[0] ?? '';
/** Absolute, normalised hreflang target; relative hrefs are resolved against the page (they are flagged separately). */
const absHref = (h, base) => {
    try {
        return /^https?:\/\//i.test(h) ? normaliseUrl(h) : base ? normaliseUrl(h, base) : undefined;
    }
    catch {
        return undefined;
    }
};
const withHreflang = (pages) => pages.filter((p) => p.hreflang.length > 0);
export const i18nRules = [
    defineRule('hreflang.invalid-code', 'Invalid hreflang code', 'i18n', 'error', [DOCS.hreflang], (ctx, rule) => withHreflang(okPages(ctx)).flatMap((p) => {
        const bad = [...new Set(p.hreflang.map((h) => h.hreflang).filter((c) => !isValidHreflang(c)))];
        return bad.length === 0
            ? []
            : [
                finding(rule, {
                    page: p,
                    message: `Invalid hreflang value(s): ${bad.join(', ')}`,
                    evidence: [{ kind: 'html', detail: 'hreflang values', value: bad }],
                    fix: 'Use an ISO 639-1 language code, optionally followed by an ISO 3166-1 alpha-2 region (e.g. "en-GB", not "en-UK"), or x-default.',
                }),
            ];
    })),
    defineRule('hreflang.relative-url', 'Relative hreflang URL', 'i18n', 'warning', [DOCS.hreflang], (ctx, rule) => withHreflang(okPages(ctx)).flatMap((p) => {
        const rel = p.hreflang.filter((h) => !/^https?:\/\//i.test(h.href));
        return rel.length === 0
            ? []
            : [
                finding(rule, {
                    page: p,
                    message: `${rel.length} hreflang link(s) use a relative URL`,
                    evidence: [{ kind: 'html', detail: 'Relative hrefs', value: rel.map((h) => `${h.hreflang} ${h.href}`) }],
                    fix: 'Use fully-qualified URLs (with scheme and host) in hreflang annotations.',
                }),
            ];
    })),
    defineRule('hreflang.missing-self', 'hreflang set without a self-reference', 'i18n', 'warning', [DOCS.hreflang], (ctx, rule) => withHreflang(okPages(ctx))
        .filter((p) => !p.hreflang.some((h) => absHref(h.href, p.finalUrl) === p.url))
        .map((p) => finding(rule, { page: p, message: 'Page lists alternates but not itself', fix: 'Add an hreflang link for the page itself to its own set.' }))),
    defineRule('hreflang.missing-return', 'hreflang return link missing', 'i18n', 'warning', [DOCS.hreflang], (ctx, rule) => {
        const pages = pageMap(ctx);
        const out = [];
        const seen = new Set();
        for (const p of withHreflang(okPages(ctx))) {
            for (const h of p.hreflang) {
                const target = absHref(h.href, p.finalUrl);
                if (!target || target === p.url)
                    continue;
                const q = pages.get(target);
                if (!q || q.status !== 200)
                    continue;
                const returns = q.hreflang.some((x) => absHref(x.href, q.finalUrl) === p.url);
                const key = `${q.url}->${p.url}`;
                if (returns || seen.has(key))
                    continue;
                seen.add(key);
                out.push(finding(rule, {
                    page: q,
                    discriminator: p.url,
                    message: `No hreflang link back to ${p.url}, which lists this page as "${h.hreflang}"`,
                    relatedUrls: [p.url],
                    evidence: [{ kind: 'url-list', detail: `hreflang on ${q.url}`, value: q.hreflang.map((x) => `${x.hreflang} ${x.href}`) }],
                    fix: `Add <link rel="alternate" hreflang="\u2026" href="${p.url}"> to this page (annotations must be reciprocal).`,
                }));
            }
        }
        return out;
    }),
    defineRule('hreflang.no-x-default', 'No x-default', 'i18n', 'notice', [DOCS.hreflang], (ctx, rule) => withHreflang(okPages(ctx))
        .filter((p) => !p.hreflang.some((h) => h.hreflang.toLowerCase() === 'x-default'))
        .map((p) => finding(rule, { page: p, message: 'hreflang set has no x-default', fix: 'Add an x-default alternate for users whose language matches none of the versions.' }))),
    defineRule('hreflang.canonical-conflict', 'Canonical points away from an hreflang page', 'i18n', 'warning', [DOCS.hreflang, DOCS.canonical], (ctx, rule) => withHreflang(okPages(ctx))
        .filter((p) => p.nonIndexableReasons.includes('canonical-elsewhere'))
        .map((p) => finding(rule, {
        page: p,
        message: `Page has hreflang annotations but its canonical points to ${p.canonical}`,
        relatedUrls: [resolvedCanonical(p) ?? p.canonical],
        fix: 'Each language version should be self-canonical; do not canonicalise one language to another.',
    }))),
    defineRule('i18n.lang-missing', 'No <html lang>', 'i18n', 'notice', [DOCS.hreflang], (ctx, rule) => okPages(ctx)
        .filter((p) => !p.htmlLang)
        .map((p) => finding(rule, { page: p, message: 'The <html> element has no lang attribute', fix: 'Set <html lang="\u2026"> to the page language.' }))),
    defineRule('i18n.lang-mismatch', 'hreflang and <html lang> disagree', 'i18n', 'warning', [DOCS.hreflang], (ctx, rule) => withHreflang(okPages(ctx)).flatMap((p) => {
        const self = p.hreflang.find((h) => absHref(h.href, p.finalUrl) === p.url && h.hreflang.toLowerCase() !== 'x-default');
        if (!self || !p.htmlLang || primary(self.hreflang) === primary(p.htmlLang))
            return [];
        return [
            finding(rule, {
                page: p,
                message: `Self hreflang is "${self.hreflang}" but <html lang> is "${p.htmlLang}"`,
                fix: 'Make the hreflang value for this page and its lang attribute name the same language.',
            }),
        ];
    })),
    defineRule('i18n.encoding', 'Not UTF-8 or garbled characters', 'i18n', 'error', [], (ctx, rule) => okPages(ctx).flatMap((p) => {
        const text = [p.title ?? '', p.metaDescription ?? '', ...p.h1, p.textSample].join(' ');
        const samples = mojibakeSamples(text);
        const replacement = text.includes('\uFFFD');
        const nonUtf8 = p.charset !== undefined && !/^utf-?8$/i.test(p.charset);
        if (!nonUtf8 && samples.length === 0 && !replacement)
            return [];
        const why = [nonUtf8 ? `declared charset ${p.charset}` : '', samples.length ? 'mojibake (UTF-8 read as Windows-1252)' : '', replacement ? 'U+FFFD replacement characters (bytes are not valid UTF-8)' : '']
            .filter(Boolean)
            .join('; ');
        return [
            finding(rule, {
                page: p,
                message: `Encoding problem: ${why}`,
                evidence: [{ kind: 'text', detail: 'Samples', value: samples.length ? samples : [p.charset ?? ''] }],
                fix: 'Serve UTF-8 bytes with Content-Type charset=utf-8 and <meta charset="utf-8">; fix text that was double-encoded.',
            }),
        ];
    })),
];
//# sourceMappingURL=i18n.js.map