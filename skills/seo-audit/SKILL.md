---
name: seo-audit
description: Run a technical SEO audit of a website (crawl, indexability, rendering, duplicates, internal links, structured data, hreflang, local signals) and summarise the top problems with fixes. Use when asked to audit, check or review a site's SEO, or before/after a release that changes public pages.
argument-hint: "[site-url] [max-pages]"
---

# SEO audit

Owner: Stream C. Tools come from this plugin's MCP server `seo`
(full names `mcp__plugin_seo-agent-toolkit_seo__<tool>`).

## Steps
1. Get the site URL from `$ARGUMENTS` or ask for it. Default `maxPages` 50 for a first run on a site you don't own.
   Tell the user the crawl obeys robots.txt and runs at about 1 request per second.
2. Call `seo_audit` with `{ site, maxPages }`. It returns a summary plus `reportPath` (full JSON + Markdown on disk).
   Do not paste the whole report into the chat; read the file only for the details you need.
3. If any page has the `render.skeleton` finding and playwright is installed, call `seo_render_diff` on 1-3 of those URLs.
4. If a previous snapshot exists, call `seo_baseline` with `{ mode: "diff" }` and lead with regressions.
5. If Search Console is configured (`seo_version` shows `gsc: true`), add `seo_gsc_report` for the same site.
6. Answer with:
   - one line on scope (pages crawled, date, user agent);
   - the top 5-10 findings, grouped by rule, most impact first, each with its stable `id`, the affected URLs/template and the fix;
   - what was not checked (e.g. no field data, no rendering).
7. Offer `/seo-agent-toolkit:seo-triage` to turn findings into GitHub issues. Never create issues without it.

## Rules
- Never claim rankings or traffic changes. Findings are checks against documented guidance, with links in `docs`.
- Against sites the user doesn't control, keep runs small (<= 50 pages) and read-only.
