# seo-agent-toolkit

Open SEO toolkit for AI agents: a polite crawler, a technical site audit, Google Search Console / PageSpeed Insights /
CrUX / Bing data, and multilingual keyword mapping. One TypeScript package with three faces: a CLI, an MCP server and a
Claude Code plugin. MIT licensed. Free and official data sources first; paid keyword data only through optional adapters
with your own keys.

> Status: 0.1.0 scaffold. Commands marked *(planned)* are being built; see `notes/10-architecture.md` in the planning repo.

## What it checks
<!-- Outline. Stream C fills in from the shipped rule list (src/audit/rules). -->
- Crawlability and indexability: robots.txt (RFC 9309), sitemaps, status codes, redirects, noindex, canonicals, host variants (www/apex, http/https).
- Rendering: pages whose raw HTML is a "Loading..." skeleton; optional raw vs JS-rendered diff (playwright).
- On-page: titles, descriptions, h1, duplicates, thin pages, image alt text.
- Product/landing pages at scale: URL templates, near-duplicates per template, location/entity page coverage, internal link graph, orphans, click depth.
- Structured data: JSON-LD parse errors and Google's required fields per rich-result type.
- i18n: hreflang (return links, self-reference, x-default, codes), `lang`, UTF-8/diacritics.
- Local: NAP consistency, LocalBusiness completeness (address, geo, areaServed).
- Data: Search Console performance, sitemaps and URL inspection; PageSpeed lab + CrUX field data; Bing query stats; IndexNow (dry-run by default).
- Keywords: cluster queries by meaning, map to pages, gaps and cannibalisation. Similarity is not search volume.

## Install
<!-- Outline -->
- Requirements: Node.js >= 22.13.
- CLI: `npm install -g seo-agent-toolkit` *(after the first npm release)* or clone + `npm ci && npm run build && npm link`.
- Optional: `npm i playwright && npx playwright install chromium` (rendered diff); `npm i @huggingface/transformers` (keyword clustering).

## Use with Claude Code
<!-- Outline -->
```
claude plugin marketplace add PovilasJan/seo-agent-toolkit
claude plugin install seo-agent-toolkit@seo-agent-toolkit
```
- Skills: `/seo-agent-toolkit:seo-audit`, `/seo-agent-toolkit:search-console-report`, `/seo-agent-toolkit:keyword-map`, `/seo-agent-toolkit:seo-triage`.
- MCP tools (server `seo`): list with schemas in docs/mcp-tools.md *(planned)*.
- Keys: set env vars before starting Claude Code (see `.env.example`). The plugin never asks for key contents in chat.

## CLI examples
<!-- Outline; every command supports --format json|md|table and --out <file> -->
```
seo-agent audit --site https://example.com/ --max-pages 50 --format md
seo-agent page https://example.com/some-page
seo-agent baseline save && seo-agent baseline diff     # exit 1 on regressions (local CI gate)
seo-agent gsc report --days 28
seo-agent psi https://example.com/ --strategy mobile
seo-agent keywords map --queries queries.txt --lang lt,nl
seo-agent indexnow --urls changed.txt                   # dry-run; add --submit to send
```

## Data sources
<!-- Table: source, what for, auth, quota, link to official docs -->

## Limits
<!-- What it doesn't do: no rank tracking by scraping, no backlink index, no search volume without a paid adapter, CrUX needs traffic, GSC needs a verified property -->

## Ethics and safety
- Obeys robots.txt, identifies itself with a configurable User-Agent, defaults to 1 request/second and 200 pages.
- Never scrapes Google search results or autocomplete (Google spam policies: automated queries).
- Never submits anything (IndexNow, GitHub issues) without an explicit flag or confirmation.
- Secrets come from env vars only; the config file refuses them.

## Development
`npm ci && npm test && npm run build`. Tests run offline against a local fixture site. See CONTRIBUTING.md.

## License
MIT
