---
name: keyword-map
description: Group candidate search queries by meaning (multilingual, local embedding model) and map each group to the site's existing pages to find gaps (no page) and cannibalisation (several pages). Use when planning landing/product/location pages or checking keyword coverage. Similarity is not search volume.
argument-hint: "[language codes, e.g. lt,nl,en]"
---

# Keyword map

Owner: Stream C (keywords module by Stream B).

## Steps
1. Build the candidate list. Sources, in this order:
   - Search Console queries via `seo_gsc_report` (if configured): real queries with impressions.
   - Queries you (Claude) write for the user's offer, per language and location, based on the site's real inventory.
     Mark them `source: "agent"`.
   - Queries the user gives (`source: "user"`).
   Never scrape Google results or autocomplete.
2. Call `seo_keyword_map` with `{ queries, site }`. It uses the last crawl's pages (or crawls first).
   First run downloads the embedding model (~118 MB, cached); say so before calling.
3. Present: clusters with status `gap` / `covered` / `cannibalised`, the matching pages and similarity,
   and the demand hints with their source. Always repeat the `disclaimer` field.
4. For gaps, suggest a page only where real inventory exists (product/location pages backed by listings);
   flag thin or empty location pages as doorway risk instead of proposing them.
5. Optional: `seo_keyword_demand` for Wikipedia pageviews (topic interest per language wiki, not search volume),
   or paid volumes only if the user configured an adapter and explicitly asks.
