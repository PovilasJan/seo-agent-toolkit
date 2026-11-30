---
name: keyword-map
description: Group candidate search queries by meaning (multilingual, local embedding model) and map each group to the site's existing pages to find gaps (no page) and cannibalisation (several pages). Use when planning landing, product or location pages or checking keyword coverage. Similarity is not search volume.
argument-hint: "[language codes, e.g. lt,nl,en]"
---

# Keyword map

Languages: $ARGUMENTS

## Steps
1. Build the candidate list. Sources, in this order:
   - Search Console queries, if `seo_version` shows `gsc: true`: `seo_gsc_query` with `dimensions: ["query"]` for the
     last 90 days. Mark them `source: "gsc"`.
   - Queries you write for the user's real offer, per language and location, based on the site's actual inventory
     (products, listings, locations). Mark them `source: "agent"` and set `lang`.
   - Queries the user gives (`source: "user"`).
   Never scrape Google results or autocomplete, and never invent search volumes.
2. Call `seo_keyword_map` with `{ queries, site }` (or `crawlId`). It uses the latest crawl, or crawls `site` first when
   there is none. The first run downloads the embedding model (about 118 MB, cached afterwards); say so before calling.
   If it returns `OPTIONAL_DEP_MISSING`, tell the user to run `seo-agent setup --embeddings`.
3. Present the clusters with status `gap` / `covered` / `cannibalised`, the matching pages with their similarity,
   and any demand hints with their source. Always repeat the `disclaimer` field.
4. For gaps, suggest a page only where real inventory exists (product, listing or location pages backed by data).
   Flag thin or empty location pages as doorway risk instead of proposing more of them. For cannibalised clusters,
   suggest which page should own the topic and how to differentiate or merge the others.
5. Optional, only when the user asks:
   - `seo_keyword_demand` for Wikipedia pageviews (topic interest per language wiki, not search volume). Article
     titles come from you or the user; the tool doesn't search Wikipedia.
   - `seo_keyword_volume` for paid volumes, only if the user configured DataForSEO or Semrush and agrees to the cost.
