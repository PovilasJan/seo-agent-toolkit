import { DOCS, defineRule, finding, okPages } from './util.js';
/**
 * LocalBusiness and the schema.org subtypes we recognise (assumption: list typed from schema.org's LocalBusiness
 * hierarchy, not exhaustive; unknown subtypes only get @type coverage).
 */
export const LOCAL_BUSINESS_TYPES = new Set([
    'LocalBusiness', 'AnimalShelter', 'AutomotiveBusiness', 'AutoRental', 'ChildCare', 'Dentist', 'DryCleaningOrLaundry',
    'EmergencyService', 'EmploymentAgency', 'EntertainmentBusiness', 'FinancialService', 'FoodEstablishment', 'Restaurant',
    'GovernmentOffice', 'HealthAndBeautyBusiness', 'HomeAndConstructionBusiness', 'InternetCafe', 'LegalService', 'Library',
    'LodgingBusiness', 'Hotel', 'MedicalBusiness', 'ProfessionalService', 'RadioStation', 'RealEstateAgent', 'RecyclingCenter',
    'SelfStorage', 'ShoppingCenter', 'SportsActivityLocation', 'Store', 'TelevisionStation', 'TouristInformationCenter', 'TravelAgency',
]);
const ARTICLE_TYPES = new Set(['Article', 'NewsArticle', 'BlogPosting']);
const typesOf = (o) => {
    const t = o['@type'];
    return (Array.isArray(t) ? t : t === undefined ? [] : [t]).filter((x) => typeof x === 'string').map((x) => x.replace(/^(https?:\/\/schema\.org\/|schema:)/i, ''));
};
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (o, key) => {
    if (!isObj(o))
        return false;
    const v = o[key];
    return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
};
const first = (v) => (Array.isArray(v) ? v[0] : v);
const all = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
/** Top-level entities and @graph members of every parsed JSON-LD block. */
export function entities(p) {
    const out = [];
    const add = (n) => {
        if (Array.isArray(n))
            n.forEach(add);
        else if (isObj(n)) {
            if (n['@type'] !== undefined)
                out.push(n);
            if (n['@graph'] !== undefined)
                add(n['@graph']);
        }
    };
    for (const b of p.jsonLd)
        if (b.parsed !== undefined)
            add(b.parsed);
    return out;
}
/** Every value of a key anywhere in the JSON-LD (e.g. all "telephone" values). */
function deepValues(node, key, out = []) {
    if (Array.isArray(node))
        node.forEach((n) => deepValues(n, key, out));
    else if (isObj(node)) {
        for (const [k, v] of Object.entries(node)) {
            if (k === key)
                out.push(...all(v));
            deepValues(v, key, out);
        }
    }
    return out;
}
/** Returns the missing required/recommended fields for one entity, or undefined if no feature applies. */
function checkEntity(e) {
    const types = typesOf(e);
    const req = [];
    const rec = [];
    if (types.some((t) => LOCAL_BUSINESS_TYPES.has(t))) {
        if (!has(e, 'name'))
            req.push('name');
        if (!has(e, 'address'))
            req.push('address');
        const geo = first(e['geo']);
        if (!has(geo, 'latitude') || !has(geo, 'longitude'))
            rec.push('geo.latitude/longitude');
        for (const k of ['url', 'telephone', 'openingHoursSpecification', 'priceRange'])
            if (!has(e, k))
                rec.push(k);
        return { type: types.find((t) => LOCAL_BUSINESS_TYPES.has(t)), doc: DOCS.sd('local-business'), required: req, recommended: rec };
    }
    if (types.includes('Product')) {
        if (!has(e, 'name'))
            req.push('name');
        if (!has(e, 'review') && !has(e, 'aggregateRating') && !has(e, 'offers'))
            req.push('one of offers / review / aggregateRating');
        for (const o of all(e['offers'])) {
            if (!isObj(o))
                continue;
            const priced = has(o, 'price') || has(first(o['priceSpecification']), 'price') || has(o, 'lowPrice');
            if (!priced)
                req.push('offers.price');
            if (!has(o, 'priceCurrency') && !has(first(o['priceSpecification']), 'priceCurrency'))
                rec.push('offers.priceCurrency');
        }
        const ar = first(e['aggregateRating']);
        if (isObj(ar)) {
            if (!has(ar, 'ratingValue'))
                req.push('aggregateRating.ratingValue');
            if (!has(ar, 'ratingCount') && !has(ar, 'reviewCount'))
                req.push('aggregateRating.ratingCount or reviewCount');
        }
        return { type: 'Product', doc: DOCS.sd('product-snippet'), required: [...new Set(req)], recommended: [...new Set(rec)] };
    }
    if (types.includes('BreadcrumbList')) {
        const items = all(e['itemListElement']);
        if (items.length === 0)
            req.push('itemListElement');
        items.forEach((it, i) => {
            if (!isObj(it))
                return;
            if (!has(it, 'position'))
                req.push(`itemListElement[${i}].position`);
            if (!has(it, 'name') && !has(first(it['item']), 'name'))
                req.push(`itemListElement[${i}].name`);
            if (i < items.length - 1 && !has(it, 'item'))
                req.push(`itemListElement[${i}].item`);
        });
        return { type: 'BreadcrumbList', doc: DOCS.sd('breadcrumb'), required: req, recommended: rec };
    }
    if (types.includes('Review')) {
        if (!has(e, 'author'))
            req.push('author');
        if (!has(first(e['itemReviewed']), 'name'))
            req.push('itemReviewed.name');
        if (!has(first(e['reviewRating']), 'ratingValue'))
            req.push('reviewRating.ratingValue');
        return { type: 'Review', doc: DOCS.sd('review-snippet'), required: req, recommended: rec };
    }
    if (types.includes('AggregateRating')) {
        if (!has(first(e['itemReviewed']), 'name'))
            req.push('itemReviewed.name');
        if (!has(e, 'ratingValue'))
            req.push('ratingValue');
        if (!has(e, 'ratingCount') && !has(e, 'reviewCount'))
            req.push('ratingCount or reviewCount');
        return { type: 'AggregateRating', doc: DOCS.sd('review-snippet'), required: req, recommended: rec };
    }
    if (types.includes('Event')) {
        if (!has(e, 'name'))
            req.push('name');
        if (!has(e, 'startDate'))
            req.push('startDate');
        const loc = first(e['location']);
        if (!has(e, 'location'))
            req.push('location');
        else if (isObj(loc) && typesOf(loc).includes('Place')) {
            if (!has(loc, 'address'))
                req.push('location.address');
            if (!has(loc, 'name'))
                rec.push('location.name');
        }
        return { type: 'Event', doc: DOCS.sd('event'), required: req, recommended: rec };
    }
    if (types.includes('Organization')) {
        for (const k of ['name', 'url', 'logo', 'address', 'sameAs', 'contactPoint'])
            if (!has(e, k))
                rec.push(k);
        return { type: 'Organization', doc: DOCS.sd('organization'), required: req, recommended: rec };
    }
    const art = types.find((t) => ARTICLE_TYPES.has(t));
    if (art) {
        for (const k of ['headline', 'image', 'datePublished', 'dateModified', 'author'])
            if (!has(e, k))
                rec.push(k);
        return { type: art, doc: DOCS.sd('article'), required: req, recommended: rec };
    }
    return undefined;
}
function siteEntityName(ctx) {
    if (ctx.config.local.nap?.name)
        return ctx.config.local.nap.name;
    const home = ctx.crawl.pages.find((p) => p.url === ctx.crawl.site);
    const org = home ? entities(home).find((e) => typesOf(e).includes('Organization')) : undefined;
    return typeof org?.['name'] === 'string' ? org['name'] : undefined;
}
// ---- NAP helpers ----
const PHONE_LABEL_RE = /(?:phone|tel\.?|telephone|telefon\w*|t\u00E9l\w*|mob\.?|mobile)\s*[:.]?\s*(\+?\d[\d\s().\-/]{5,}\d)/giu;
/** Digits only. */
export const phoneDigits = (s) => s.replace(/\D/g, '');
/** Two numbers match when their last 8 digits (or all, if shorter) agree, so "+370 612 34567" = "8 612 34567". */
export const samePhone = (a, b) => {
    const n = Math.min(8, a.length, b.length);
    return n >= 6 && a.slice(-n) === b.slice(-n);
};
/** Phones on a page: labelled numbers in the main text ("Phone +1 555 0100") and JSON-LD "telephone" values. */
export function pagePhones(p) {
    const out = new Set();
    for (const m of p.textSample.matchAll(PHONE_LABEL_RE))
        if (m[1])
            out.add(phoneDigits(m[1]));
    for (const b of p.jsonLd)
        for (const v of deepValues(b.parsed, 'telephone'))
            if (typeof v === 'string')
                out.add(phoneDigits(v));
    return [...out].filter((d) => d.length >= 6);
}
const normText = (s) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function addressString(a) {
    if (typeof a === 'string')
        return a;
    if (isObj(a))
        return [a['streetAddress'], a['addressLocality'], a['postalCode']].filter((x) => typeof x === 'string').join(' ');
    return undefined;
}
export const schemaRules = [
    defineRule('schema.parse-error', 'JSON-LD does not parse', 'structured-data', 'error', [DOCS.sdGallery], (ctx, rule) => okPages(ctx).flatMap((p) => p.jsonLd
        .map((b, i) => ({ b, i }))
        .filter(({ b }) => b.parseError)
        .map(({ b, i }) => finding(rule, {
        page: p,
        discriminator: String(i),
        message: `JSON-LD block ${i + 1} is not valid JSON: ${b.parseError}`,
        evidence: [{ kind: 'json', detail: 'Raw block', value: b.raw }],
        fix: 'Fix the JSON syntax (quotes, commas, escaping) of this script block.',
    })))),
    defineRule('schema.required-missing', 'Structured data misses required fields', 'structured-data', 'error', [DOCS.sdGallery], (ctx, rule) => okPages(ctx).flatMap((p) => entities(p)
        .map((e, i) => ({ c: checkEntity(e), i }))
        .filter(({ c }) => c && c.required.length > 0)
        .map(({ c, i }) => finding(rule, {
        page: p,
        discriminator: `${c.type}:${i}`,
        message: `${c.type} is missing required ${c.required.join(', ')}`,
        evidence: [{ kind: 'json', detail: `Missing on ${c.type}`, value: c.required }],
        fix: `Add ${c.required.join(', ')} to the ${c.type} markup (see ${c.doc}).`,
    })))),
    defineRule('schema.recommended-missing', 'Structured data misses recommended fields', 'structured-data', 'notice', [DOCS.sdGallery], (ctx, rule) => okPages(ctx).flatMap((p) => entities(p)
        .map((e, i) => ({ c: checkEntity(e), i }))
        .filter(({ c }) => c && c.recommended.length > 0)
        .map(({ c, i }) => finding(rule, {
        page: p,
        discriminator: `${c.type}:${i}`,
        message: `${c.type} could add ${c.recommended.join(', ')}`,
        evidence: [{ kind: 'json', detail: `Recommended for ${c.type}`, value: c.recommended }],
        fix: `Add the recommended fields where you have real data (see ${c.doc}).`,
    })))),
    defineRule('schema.no-rich-result', 'Markup type with no rich result', 'structured-data', 'notice', [DOCS.sd('faqpage')], (ctx, rule) => okPages(ctx)
        .filter((p) => p.jsonLd.some((b) => b.types.includes('FAQPage')))
        .map((p) => finding(rule, {
        page: p,
        message: 'FAQPage markup: Google says FAQ rich results no longer appear in Search from 2026-05-07',
        fix: 'Keep the visible FAQ if it helps users; do not expect a rich result from this markup.',
    }))),
    defineRule('schema.self-serving-review', 'Self-serving review markup', 'structured-data', 'warning', [DOCS.sd('review-snippet')], (ctx, rule) => {
        const name = siteEntityName(ctx);
        if (!name)
            return [];
        return okPages(ctx).flatMap((p) => entities(p)
            .filter((e) => typesOf(e).some((t) => t === 'Organization' || LOCAL_BUSINESS_TYPES.has(t)))
            .filter((e) => (has(e, 'aggregateRating') || has(e, 'review')) && typeof e['name'] === 'string' && normText(e['name']) === normText(name))
            .map((e) => finding(rule, {
            page: p,
            discriminator: String(e['name']),
            message: `Rating/review markup on the site's own ${typesOf(e)[0]} "${String(e['name'])}"`,
            fix: 'Remove aggregateRating/review from your own Organization/LocalBusiness; Google does not show self-serving review snippets.',
        })));
    }),
    defineRule('local.business-incomplete', 'LocalBusiness/Service without geo or areaServed', 'local', 'warning', [DOCS.sd('local-business')], (ctx, rule) => okPages(ctx).flatMap((p) => entities(p)
        .map((e, i) => ({ e, i, types: typesOf(e) }))
        .filter(({ e, types }) => types.includes('Service') ? !has(e, 'areaServed') : types.some((t) => LOCAL_BUSINESS_TYPES.has(t)) && !has(e, 'geo') && !has(e, 'areaServed'))
        .map(({ i, types }) => finding(rule, {
        page: p,
        discriminator: `${types[0]}:${i}`,
        message: types.includes('Service') ? 'Service has no areaServed' : `${types[0]} has neither geo nor areaServed`,
        fix: 'Add geo (latitude/longitude) and/or areaServed so the location is explicit.',
    })))),
    defineRule('local.nap-inconsistent', 'Phone/address differs from the site NAP', 'local', 'warning', [DOCS.sd('local-business')], (ctx, rule) => {
        const pages = okPages(ctx);
        const phonesByPage = new Map(pages.map((p) => [p.url, pagePhones(p)]));
        let sitePhone = ctx.config.local.nap?.phone ? phoneDigits(ctx.config.local.nap.phone) : undefined;
        if (!sitePhone) {
            // Inferred: the phone found on the most pages (needs at least 2).
            const counts = new Map();
            for (const list of phonesByPage.values())
                for (const ph of list)
                    counts.set(ph, (counts.get(ph) ?? 0) + 1);
            const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
            if (top && top[1] >= 2)
                sitePhone = top[0];
        }
        const siteAddress = ctx.config.local.nap?.address ? normText(ctx.config.local.nap.address) : undefined;
        const out = [];
        for (const p of pages) {
            const phones = phonesByPage.get(p.url) ?? [];
            const odd = sitePhone ? phones.filter((ph) => !samePhone(ph, sitePhone)) : [];
            if (odd.length > 0) {
                out.push(finding(rule, {
                    page: p,
                    discriminator: 'phone',
                    message: `Phone ${odd.join(', ')} differs from the site phone ${sitePhone}`,
                    evidence: [{ kind: 'text', detail: `Site phone (${ctx.config.local.nap?.phone ? 'config' : 'most common on the site'}) vs this page`, value: { site: sitePhone, page: phones } }],
                    fix: 'Use the same phone number everywhere (text and JSON-LD), or configure local.nap if this page is a different business.',
                }));
            }
            if (siteAddress) {
                const addrs = entities(p)
                    .filter((e) => typesOf(e).some((t) => LOCAL_BUSINESS_TYPES.has(t) || t === 'Organization'))
                    .map((e) => addressString(first(e['address'])))
                    .filter((a) => !!a);
                const bad = addrs.filter((a) => {
                    const n = normText(a);
                    return n && !siteAddress.includes(n) && !n.includes(siteAddress);
                });
                if (bad.length > 0) {
                    out.push(finding(rule, {
                        page: p,
                        discriminator: 'address',
                        message: `JSON-LD address "${bad[0]}" differs from the configured address`,
                        evidence: [{ kind: 'text', detail: 'Configured vs page', value: { site: ctx.config.local.nap?.address, page: bad } }],
                        fix: 'Use the same address in the page and its LocalBusiness markup as in your business listings.',
                    }));
                }
            }
        }
        return out;
    }),
];
//# sourceMappingURL=schema.js.map