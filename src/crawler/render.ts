// Owner: Stream A. Raw vs rendered diff.
// Optional peer dependency: playwright (https://playwright.dev/docs/library). Imported lazily; OPTIONAL_DEP_MISSING when absent.
import type { PageData, RenderedDiff } from '../types.js';
import { SeoError } from '../core/errors.js';

export interface Renderer {
  render: (url: string) => Promise<{ html: string; finalUrl: string }>;
  close: () => Promise<void>;
}

/** The small part of the playwright API we use (typed locally so playwright stays optional at compile time). */
interface PwRoute {
  request: () => { resourceType: () => string };
  abort: () => Promise<void>;
  continue: () => Promise<void>;
}
interface PwPage {
  route: (pattern: string, handler: (route: PwRoute) => Promise<void>) => Promise<void>;
  goto: (url: string, opts: { waitUntil: 'networkidle' | 'load'; timeout: number }) => Promise<unknown>;
  content: () => Promise<string>;
  url: () => string;
  close: () => Promise<void>;
}
interface PwBrowser {
  newContext: (opts: { userAgent: string }) => Promise<{ newPage: () => Promise<PwPage>; close: () => Promise<void> }>;
  close: () => Promise<void>;
}
interface PwModule {
  chromium: { launch: (opts?: { headless?: boolean }) => Promise<PwBrowser> };
}

export const PLAYWRIGHT_HINT = 'Install the optional renderer: npm i playwright && npx playwright install chromium (or: seo-agent setup --playwright)';

/** Resource types not needed for the DOM; blocked to keep rendering light on the target site. */
const BLOCKED = new Set(['image', 'media', 'font']);

export async function createRenderer(opts: { userAgent: string; timeoutMs: number }): Promise<Renderer> {
  let pw: PwModule;
  try {
    const name = 'playwright';
    pw = (await import(name)) as PwModule;
  } catch (e) {
    throw new SeoError('OPTIONAL_DEP_MISSING', 'playwright is not installed', { hint: PLAYWRIGHT_HINT, cause: e });
  }
  const browser = await pw.chromium.launch({ headless: true });
  const context = await browser.newContext({ userAgent: opts.userAgent });
  return {
    async render(url) {
      const page = await context.newPage();
      try {
        await page.route('**/*', (route) => (BLOCKED.has(route.request().resourceType()) ? route.abort() : route.continue()));
        await page.goto(url, { waitUntil: 'networkidle', timeout: opts.timeoutMs });
        return { html: await page.content(), finalUrl: page.url() };
      } finally {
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
export function diffRendered(raw: PageData, rendered: PageData): RenderedDiff {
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
