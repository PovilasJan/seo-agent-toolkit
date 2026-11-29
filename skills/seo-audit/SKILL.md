---
name: seo-audit
description: Run a technical SEO audit of a website (crawl, indexability, rendering, duplicates, internal links, structured data, hreflang, local signals) and summarise the top problems with fixes. Use when asked to audit, check or review a site's SEO, or before/after a release that changes public pages.
argument-hint: "[site-url] [max-pages]"
---

# SEO audit

Tools come from this plugin's MCP server `seo` (full names `mcp__plugin_seo-agent-toolkit_seo__<tool>`).
Arguments: $ARGUMENTS

## Steps
1. Get the site URL from the arguments or ask for it. Use `maxPages` 50 for a first run, and for any site the user
   doesn't control. Tell the user the crawl obeys robots.txt, identifies itself with its User-Agent and runs at about
   1 request per second.
2. Call `seo_audit` with `{ site, maxPages }`. It returns the summary, at most 25 top findings, per-template summaries,
   host checks and `reportPath` / `markdownPath` (the full report on disk). Don't paste the whole report into the chat.
   For more findings, call `seo_findings` with filters (`ruleId`, `severity`, `category`, `template`, `url`) and paging.
3. If findings include `render.skeleton`, offer `seo_render_diff` on 1-3 of those URLs. It needs playwright
   (`seo-agent setup --playwright`); if the tool returns `OPTIONAL_DEP_MISSING`, say so and move on.
4. If a snapshot exists from an earlier run, call `seo_baseline` with `{ mode: "diff" }` and lead with regressions.
   After a good audit the user wants to keep as the reference, offer `{ mode: "save" }`.
5. If `seo_version` shows `gsc: true`, add `seo_gsc_report` for the same property.
6. Answer with:
   - one line on scope: pages crawled, date, user agent, limits used;
   - the top 5-10 problems grouped by rule, most impact first (indexability, rendering and host problems before
     cosmetic ones), each with its stable finding `id`, the affected URLs or template, and the fix;
   - what was not checked (for example no field data, no rendering, pages over the limit).
7. Offer `/seo-agent-toolkit:seo-triage` to turn the findings into GitHub issues. Never create issues from this skill.

## Rules
- Never claim rankings or traffic changes. Findings are checks against documented guidance; cite the `docs` links.
- Product, location and listing pages backed by real inventory matter more than blog posts. Thin or empty location
  pages are a doorway risk, not an opportunity to generate more pages.
- Against sites the user doesn't control, keep runs small (50 pages or fewer) and read-only.
