---
name: search-console-report
description: Pull Google Search Console performance (queries, pages, clicks, impressions, CTR, position), sitemap status and URL inspection for the user's own verified property, and explain what changed. Use when asked about search traffic, indexing, which queries bring visitors, or why a page is not indexed.
argument-hint: "[days=28] [url-to-inspect]"
---

# Search Console report

Owner: Stream C (connectors by Stream B).

## Preconditions
- `GOOGLE_APPLICATION_CREDENTIALS` points at a service-account key (its `client_email` must be added as a user on the
  Search Console property) or an OAuth client file, and `GSC_SITE_URL` is set (`https://example.com/` or `sc-domain:example.com`).
- If `seo_version` reports `gsc: false`, explain the setup in README "Search Console" and stop. Never ask for the key content in chat.

## Steps
1. `seo_gsc_report` with `{ days }` (default 28; the data lags by a few days).
2. Compare with the previous period of equal length (the tool returns both) and list: biggest query/page gains and losses,
   pages with high impressions and low CTR (title/description candidates), queries at positions 5-20.
3. For "why is X not indexed": `seo_gsc_inspect_url` (quota: 2000 per day per property) and quote `coverageState`,
   `indexingState`, `pageFetchState`, `googleCanonical` vs `userCanonical`.
4. Cross-check with the last `seo_audit` findings for the same URLs when available.

## Rules
- Report numbers exactly as returned, with the date range. No forecasts.
- Search Console data is about Google only and only for the user's own property.
