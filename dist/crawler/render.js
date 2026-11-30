import { importOptional } from '../core/optional.js';
export const PLAYWRIGHT_HINT = 'Install the optional renderer: seo-agent setup --playwright --yes (installs playwright and Chromium into the extras folder)';
/** Resource types not needed for the DOM; blocked to keep rendering light on the target site. */
const BLOCKED = new Set(['image', 'media', 'font']);
export async function createRenderer(opts) {
    const pw = await importOptional('playwright', { missing: { message: 'playwright is not installed', hint: PLAYWRIGHT_HINT } });
    const browser = await pw.chromium.launch({ headless: true });
    const context = await browser.newContext({ userAgent: opts.userAgent });
    return {
        async render(url) {
            const page = await context.newPage();
            try {
                await page.route('**/*', (route) => (BLOCKED.has(route.request().resourceType()) ? route.abort() : route.continue()));
                await page.goto(url, { waitUntil: 'networkidle', timeout: opts.timeoutMs });
                return { html: await page.content(), finalUrl: page.url() };
            }
            finally {
                await page.close();
            }
        },
        async close() {
            await context.close();
            await browser.close();
        },
    };
}
/** Compare raw extraction with the extraction of the rendered DOM. title/description/canonical are set when JS adds or changes them. */
export function diffRendered(raw, rendered) {
    const rawLinks = new Set(raw.links.filter((l) => l.internal).map((l) => l.href));
    const newLinks = [...new Set(rendered.links.filter((l) => l.internal && !rawLinks.has(l.href)).map((l) => l.href))];
    const rawH1 = new Set(raw.h1);
    const rawTypes = new Set(raw.jsonLd.flatMap((b) => b.types));
    return {
        onlyAfterJs: {
            ...(rendered.title && rendered.title !== raw.title ? { title: rendered.title } : {}),
            ...(rendered.metaDescription && rendered.metaDescription !== raw.metaDescription ? { metaDescription: rendered.metaDescription } : {}),
            ...(rendered.canonical && rendered.canonical !== raw.canonical ? { canonical: rendered.canonical } : {}),
            h1: rendered.h1.filter((h) => !rawH1.has(h)),
            internalLinks: newLinks.length,
            linkSample: newLinks.slice(0, 10),
            jsonLdTypes: [...new Set(rendered.jsonLd.flatMap((b) => b.types))].filter((t) => !rawTypes.has(t)),
            wordCountRaw: raw.wordCount,
            wordCountRendered: rendered.wordCount,
        },
        renderedAt: new Date().toISOString(),
    };
}
//# sourceMappingURL=render.js.map