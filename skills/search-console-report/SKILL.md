---
name: search-console-report
description: Pull Google Search Console performance (queries, pages, clicks, impressions, CTR, position), sitemap status and URL inspection for the user's own verified property, and explain what changed. Use when asked about search traffic, indexing, which queries bring visitors, or why a page is not indexed.
argument-hint: "[days=28] [url-to-inspect]"
---

# Search Console report

Arguments: $ARGUMENTS

## Preconditions
- `GOOGLE_APPLICATION_CREDENTIALS` points at a service-account key (its `client_email` must be added as a user on the
  Search Console property) or an OAuth client file, and `GSC_SITE_URL` is set (`https://example.com/` or
  `sc-domain:example.com`). Both must be in the environment Claude Code was started from.
- If `seo_version` reports `gsc: false`, explain this setup (README, "Search Console") and stop. Never ask for key
  contents in the chat.

## Steps
1. `seo_gsc_report` with `{ days }` (default 28; the data lags by a few days). It returns totals, top queries and pages,
   sitemaps, and `previous` totals for the period of equal length before it.
2. Compare the two periods. For gains, losses, low-CTR pages and queries at positions 5-20, call `seo_gsc_query` with
   `dimensions: ["query"]` or `["page"]` for each period (at most 500 rows per call; `truncated` says when rows were cut).
   List pages with high impressions and low CTR as title/description candidates.
3. For "why is X not indexed": `seo_gsc_inspect_url` (quota 2000 per day per property). Quote `verdict`,
   `coverageState`, `indexingState`, `pageFetchState`, and `googleCanonical` vs `userCanonical`.
4. Cross-check with the last `seo_audit` findings for the same URLs (`seo_findings` with `url`) when available.
5. `seo_gsc_sitemaps` for submitted sitemaps with errors or warnings. To (re)submit one, call `seo_gsc_sitemap_submit`
   first without `submit` (dry-run), show the request, and send it with `submit: true` only after the user says yes.

## Rules
- Report numbers exactly as returned, with the date range. No forecasts.
- Search Console data covers Google only, and only the user's own property.
