// Owner: Stream A. On-page rules: rendering, title, description, headings, images, content.
import type { AuditRule } from '../../types.js';
import { matchesPattern } from '../../core/url.js';
import { DEFAULT_MIN_WORDS } from '../templates.js';
import { DOCS, defineRule, duplicateGroups, finding, indexablePages, okPages } from './util.js';

/** Fewer visible words than this in raw HTML, together with a placeholder, marks a skeleton page. Heuristic. */
export const SKELETON_MAX_WORDS = 50;
/** Titles longer than this may be cut in results. Google states no limit; this is a notice-level heuristic. */
export const TITLE_MAX_CHARS = 60;

const norm = (s: string | undefined): string | undefined => s?.trim().toLowerCase().replace(/\s+/g, ' ') || undefined;

export const onPageRules: AuditRule[] = [
  defineRule('render.skeleton', 'Page is a client-side skeleton in raw HTML', 'rendering', 'error', [DOCS.javascript], (ctx, rule) =>
    okPages(ctx)
      .filter((p) => p.placeholders.length > 0 && (p.h1.length === 0 || p.wordCount < SKELETON_MAX_WORDS))
      .map((p) =>
        finding(rule, {
          page: p,
          message: `Raw HTML is a loading skeleton (${p.wordCount} words, ${p.h1.length} h1)`,
          evidence: [
            { kind: 'text', detail: 'Placeholder text in raw HTML', value: p.placeholders },
            { kind: 'metric', detail: 'Visible words in raw HTML', value: p.wordCount },
          ],
          fix: 'Render the main content, h1 and links on the server (SSR or pre-rendering) so crawlers get them without running JavaScript.',
        }),
      ),
  ),
  defineRule('render.js-only-content', 'Content appears only after JavaScript', 'rendering', 'warning', [DOCS.javascript], (ctx, rule) =>
    okPages(ctx)
      .filter((p) => {
        const o = p.rendered?.onlyAfterJs;
        return o !== undefined && (o.h1.length > 0 || o.internalLinks > 0 || o.jsonLdTypes.length > 0 || o.title !== undefined || o.canonical !== undefined);
      })
      .map((p) => {
        const o = p.rendered!.onlyAfterJs;
        return finding(rule, {
          page: p,
          message: `JavaScript adds ${o.h1.length} h1, ${o.internalLinks} internal links and ${o.jsonLdTypes.length} JSON-LD types`,
          evidence: [{ kind: 'json', detail: 'Present only in the rendered DOM', value: JSON.stringify(o) }],
          fix: 'Put the h1, internal links, title/canonical and JSON-LD in the server HTML.',
        });
      }),
  ),
  defineRule('title.missing', 'Missing <title>', 'content', 'error', [DOCS.title], (ctx, rule) =>
    indexablePages(ctx)
      .filter((p) => !p.title)
      .map((p) => finding(rule, { page: p, message: 'Page has no <title>', fix: 'Add a descriptive, unique <title> element.' })),
  ),
  defineRule('title.duplicate', 'Same <title> on several pages', 'duplicates', 'warning', [DOCS.title], (ctx, rule) =>
    duplicateGroups(indexablePages(ctx), (p) => norm(p.title)).flatMap((group) =>
      group.map((p) =>
        finding(rule, {
          page: p,
          message: `Title is shared with ${group.length - 1} other page(s)`,
          relatedUrls: group.filter((o) => o !== p).map((o) => o.url),
          evidence: [{ kind: 'html', detail: '<title>', value: p.title }],
          fix: 'Give every page a distinct title that describes its own content.',
        }),
      ),
    ),
  ),
  defineRule('title.too-long', 'Long <title>', 'content', 'notice', [DOCS.title], (ctx, rule) =>
    indexablePages(ctx)
      .filter((p) => (p.title?.length ?? 0) > TITLE_MAX_CHARS)
      .map((p) =>
        finding(rule, {
          page: p,
          message: `Title is ${p.title!.length} characters; Google truncates title links to fit the device width`,
          evidence: [{ kind: 'html', detail: '<title>', value: p.title }],
          fix: 'Put the most important words first; consider a shorter title.',
        }),
      ),
  ),
  defineRule('meta-description.missing', 'Missing meta description', 'content', 'warning', [DOCS.snippet], (ctx, rule) =>
    indexablePages(ctx)
      .filter((p) => !p.metaDescription)
      .map((p) => finding(rule, { page: p, message: 'Page has no meta description', fix: 'Add a meta description that summarises this specific page.' })),
  ),
  defineRule('meta-description.duplicate', 'Same meta description on several pages', 'duplicates', 'warning', [DOCS.snippet], (ctx, rule) =>
    duplicateGroups(indexablePages(ctx), (p) => norm(p.metaDescription)).flatMap((group) =>
      group.map((p) =>
        finding(rule, {
          page: p,
          message: `Meta description is shared with ${group.length - 1} other page(s)`,
          relatedUrls: group.filter((o) => o !== p).map((o) => o.url),
          evidence: [{ kind: 'html', detail: 'meta description', value: p.metaDescription }],
          fix: 'Write a description that accurately describes this specific page.',
        }),
      ),
    ),
  ),
  defineRule('h1.missing', 'Missing h1', 'content', 'error', [], (ctx, rule) =>
    indexablePages(ctx)
      .filter((p) => p.h1.length === 0)
      .map((p) => finding(rule, { page: p, message: 'Page has no h1 in the raw HTML', fix: 'Add one h1 that names the page topic, in the server HTML.' })),
  ),
  defineRule('h1.multiple', 'Several h1 elements', 'content', 'notice', [], (ctx, rule) =>
    indexablePages(ctx)
      .filter((p) => p.h1.length > 1)
      .map((p) =>
        finding(rule, {
          page: p,
          message: `Page has ${p.h1.length} h1 elements`,
          evidence: [{ kind: 'html', detail: 'h1 texts', value: p.h1 }],
          fix: 'Keep one h1 for the page topic; use h2-h6 for sections.',
        }),
      ),
  ),
  defineRule('images.alt-missing', 'Images without alt attribute', 'content', 'warning', [DOCS.images], (ctx, rule) =>
    okPages(ctx)
      .map((p) => ({ p, missing: p.images.filter((i) => i.alt === null) }))
      .filter((x) => x.missing.length > 0)
      .map(({ p, missing }) =>
        finding(rule, {
          page: p,
          message: `${missing.length} image(s) have no alt attribute`,
          evidence: [{ kind: 'url-list', detail: 'Image sources', value: missing.map((i) => i.src) }],
          fix: 'Add alt text that describes each image; use alt="" for purely decorative images.',
        }),
      ),
  ),
  defineRule('content.thin', 'Thin template page', 'content', 'warning', [DOCS.spam], (ctx, rule) => {
    const byName = new Map(ctx.config.templates.map((t) => [t.name, t]));
    return indexablePages(ctx)
      .filter((p) => p.template !== undefined && p.placeholders.length === 0)
      .filter((p) => p.wordCount < (byName.get(p.template!)?.minWordCount ?? DEFAULT_MIN_WORDS))
      .map((p) => {
        const min = byName.get(p.template!)?.minWordCount ?? DEFAULT_MIN_WORDS;
        return finding(rule, {
          page: p,
          message: `${p.wordCount} visible words, below ${min} for template "${p.template}"`,
          evidence: [{ kind: 'metric', detail: 'Visible words in main content', value: p.wordCount }],
          fix: 'Add useful, page-specific content (real inventory, details, prices), or noindex/merge the page until it has some.',
        });
      });
  }),
  defineRule('content.doorway-risk', 'Location/entity page with too few inventory links', 'content', 'warning', [DOCS.spam], (ctx, rule) =>
    ctx.config.templates
      .filter((t) => t.entityLinkPattern)
      .flatMap((t) => {
        const min = t.minEntityLinks ?? 1;
        return indexablePages(ctx)
          .filter((p) => p.template === t.name)
          .map((p) => ({
            p,
            n: new Set(
              p.links.filter((l) => l.internal && matchesPattern(new URL(l.href).pathname, t.entityLinkPattern!)).map((l) => l.href),
            ).size,
          }))
          .filter((x) => x.n < min)
          .map(({ p, n }) =>
            finding(rule, {
              page: p,
              message: `Links to ${n} ${t.entityLinkPattern} page(s); at least ${min} expected for template "${t.name}"`,
              evidence: [{ kind: 'metric', detail: `Distinct links matching ${t.entityLinkPattern}`, value: n }],
              fix: "Only publish location/entity pages that have real inventory to link to; noindex or remove empty ones (Google's doorway abuse policy).",
            }),
          );
      }),
  ),
  defineRule('duplicates.near-duplicate', 'Near-duplicate pages in a template', 'duplicates', 'warning', [DOCS.canonical], (ctx, rule) =>
    ctx.templates.flatMap((t) =>
      t.nearDuplicateGroups.flatMap((group) =>
        group.map((url) =>
          finding(rule, {
            url,
            template: t.name,
            message: `Visible text is nearly identical to ${group.length - 1} other "${t.name}" page(s)`,
            relatedUrls: group.filter((u) => u !== url),
            evidence: [{ kind: 'url-list', detail: 'Near-duplicate group (SimHash)', value: group }],
            fix: 'Make each page distinct (own description, details, photos), or point duplicates to one canonical URL.',
          }),
        ),
      ),
    ),
  ),
];
