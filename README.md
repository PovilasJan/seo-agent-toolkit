# seo-agent-toolkit

Open SEO toolkit for AI agents: a polite crawler, a technical site audit, Google Search Console / PageSpeed Insights /
CrUX / Bing data, and multilingual keyword mapping. One TypeScript package with three faces: a **CLI**, an **MCP
server** and a **Claude Code plugin**. MIT licensed.

Free and official data sources come first. Paid keyword data is optional and only goes through adapters with your own
keys. The toolkit never scrapes Google.

It is built for sites whose value is in product, listing and location pages backed by real inventory, rather than in a
blog: template-aware audits, entity/location page coverage, internal linking, and structured data per page type.

> Status: 0.1.0, first release. Tested offline against a local fixture site and mocked APIs; see the limits below.

## Contents
- [What it checks](#what-it-checks)
- [Install](#install)
- [Use with Claude Code](#use-with-claude-code)
- [CLI](#cli)
- [MCP server](#mcp-server)
- [Configuration and keys](#configuration-and-keys)
- [Data sources](#data-sources)
- [Limits](#limits)
- [Ethics and safety](#ethics-and-safety)
- [Development](#development)

## What it checks
- **Crawlability and indexability:** robots.txt (RFC 9309), sitemaps, status codes, redirects, noindex, canonicals,
  host variants (www/apex, http/https), indexable login and account pages.
- **Rendering:** pages whose raw HTML is a "Loading…" skeleton; an optional raw vs JS-rendered diff (playwright).
- **On-page:** titles, descriptions, h1, duplicates, thin pages, image alt text.
- **Product and landing pages at scale:** URL templates, near-duplicates per template, location/entity page coverage
  (doorway risk), internal link graph, orphans, click depth.
- **Structured data:** JSON-LD parse errors and Google's required and recommended fields per rich-result type.
- **i18n:** hreflang (return links, self-reference, x-default, codes), `lang`, UTF-8 and diacritics.
- **Local:** NAP consistency, LocalBusiness completeness (address, geo, areaServed).
- **Data:** Search Console performance, sitemaps and URL inspection; PageSpeed lab data and CrUX field data; Bing query
  stats; IndexNow (dry-run by default).
- **Keywords:** cluster queries by meaning, map clusters to pages, find gaps and cannibalisation.
  **Similarity is not search volume.**
- **Regression gate:** snapshot an audit, then diff later audits against it; exit code 1 on regressions.

Every finding has a stable `id`, a severity, a category, evidence, a suggested fix and links to the official docs
behind the rule.

## Install
Requirements: **Node.js 22 or 24 (LTS)**. `engines` is `>=22.13`; Node 25 works but prints engine warnings during
`npm install`.

### Claude Code plugin (recommended)
```
claude plugin marketplace add https://github.com/PovilasJan/seo-agent-toolkit.git
claude plugin install seo-agent-toolkit@seo-agent-toolkit
```
- **The `release` branch is required.** The plugin installs from the `release` branch, which carries the built
  `dist/`; `main` has no build output. Until `release` exists on GitHub, the install fails.
- **HTTPS, no SSH key needed.** Both the marketplace URL above and the plugin source in `marketplace.json` are HTTPS git
  URLs, so the repository is cloned over HTTPS.
- Claude Code installs the runtime dependencies from the lockfile when it copies the plugin.

### CLI from source
```
git clone https://github.com/PovilasJan/seo-agent-toolkit.git
cd seo-agent-toolkit
npm ci && npm run build && npm link     # puts seo-agent and seo-agent-mcp on your PATH
```
There is no npm release yet.

### Optional extras
Two features need heavy optional packages. Nothing heavy installs on its own; you opt in:
```
seo-agent setup --embeddings --playwright          # prints the plan
seo-agent setup --embeddings --playwright --yes    # runs it
```
Plugin users without the CLI on their PATH can run the same command with Node from the plugin folder:
`node <plugin folder>/dist/cli/index.js setup --embeddings --yes`.
- `--embeddings` installs `@huggingface/transformers` for keyword clustering. The default model
  (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, quantized, about 118 MB) downloads on first use and is cached in
  `SEO_AGENT_MODEL_DIR` (plugin: the plugin data directory; CLI: `.seo-agent/models`).
- `--playwright` installs `playwright` and its Chromium build for `render-diff` and `--render auto|always`.

Both install into a user-level **extras folder**, `~/.seo-agent-toolkit/extras` (override with
`SEO_AGENT_EXTRAS_DIR`), not into the package. The CLI and the plugin's MCP server load them from there, so one setup
serves both and survives plugin updates. Setup checks that each package resolves from that folder afterwards and exits
with code 3 if it does not. A plain `npm i @huggingface/transformers` / `npm i playwright` inside this repository does
**not** work: they are optional peer dependencies, and npm does not place those when a lockfile exists.

## Use with Claude Code
Skills (type them as slash commands, or let Claude pick them up):

| Skill | What it does |
|---|---|
| `/seo-agent-toolkit:seo-audit [site] [max-pages]` | Crawl, audit, optional render diff / baseline / Search Console, then the top problems with fixes |
| `/seo-agent-toolkit:search-console-report [days] [url]` | Search Console performance with a period comparison, URL inspection, sitemaps |
| `/seo-agent-toolkit:keyword-map [langs]` | Candidate queries (Search Console, written by Claude, yours) → clusters → gaps and cannibalisation |
| `/seo-agent-toolkit:seo-triage [owner/repo]` | Prioritised plan, then GitHub issues **only after you say yes**. You start this one yourself; Claude doesn't invoke it on its own. |

The MCP server `seo` exposes 25 tools, named `mcp__plugin_seo-agent-toolkit_seo__<tool>` in Claude Code. See
[docs/mcp-tools.md](docs/mcp-tools.md).

Keys: set the environment variables (see [Configuration and keys](#configuration-and-keys)) in the shell you start
Claude Code from. The plugin passes them to the MCP server and never asks for key contents in the chat. Reports go to
`<project>/.seo-agent/`, and a `seo-agent.config.json` in the project root is picked up.

## CLI
```
seo-agent <command> [options]
```
Every command accepts `--site <url>`, `--config <file>`, `--format json|md|table`, `--out <file>`, `--max-pages <n>`,
`--rate <req/s>`, `--user-agent <ua>` and `--quiet`. The default format is `table` in a terminal and `json` when the
output is piped, so agents get JSON. Progress goes to stderr.

| Command | What it does |
|---|---|
| `crawl` | Crawl politely and save `crawls/<id>.json` (`--render`, `--include`, `--exclude`, `--max-depth`) |
| `audit` | Crawl (or `--crawl <id>`), run every rule, write `reports/<id>.json` and `.md` (`--fail-on error\|warning`, `--template name=/path/*`) |
| `page <url>` | On-page check of one URL (`--performance` adds PageSpeed, `--strategy`, `--render`) |
| `render-diff <url...>` | Raw HTML vs rendered DOM (needs playwright) |
| `robots [url...]` | Fetch robots.txt and test URLs (`--ua <token>`; `--ai` tests the AI crawler list below, `--ai-crawlers a,b` your own tokens) |
| `sitemap [url]` | Fetch and validate sitemaps |
| `links` | Orphans, deep pages, least-linked pages of the last crawl (`--template`, `--limit`) |
| `findings` | Filter and page through the last report (`--rule`, `--severity`, `--category`, `--template`, `--url`, `--limit`, `--offset`) |
| `report` | Print a saved report (`--crawl <id>`) |
| `baseline save` / `baseline diff` | Snapshot the last audit / diff the last audit against it (`--against <id>`) |
| `gsc report` / `gsc query` / `gsc inspect <url>` / `gsc sitemaps` | Search Console (`--days`, `--no-compare`, `--start`, `--end`, `--dimensions`, `--filter dim:op:expr`) |
| `gsc sitemaps submit <url>` | Submit a sitemap to Search Console; **dry-run unless `--submit`** |
| `gsc login [--write]` | One-time browser consent for an OAuth client JSON |
| `psi <url>` | PageSpeed Insights (`--strategy`, `--category`) |
| `crux` | CrUX field data (`--origin` or `--url`, `--form-factor`; `--history [--periods n]` for the History API) |
| `bing queries` | Bing Webmaster query stats |
| `indexnow --urls <file\|->` | IndexNow request; **dry-run unless `--submit`** |
| `keywords map --queries <file\|->` | Cluster queries and map them to pages of the last crawl; needs `--site` only when no crawl is saved (`--lang`, `--crawl`, thresholds) |
| `keywords demand --topic lang:Article` | Wikipedia pageviews (topic interest, not search volume; `--start`, `--end` as YYYYMMDD) |
| `keywords volume --paid` | **Paid** volumes via your DataForSEO or Semrush account (`--adapter`, `--location`, `--language`) |
| `issues draft` / `issues create --repo owner/name --yes` | GitHub issues via `gh`; create needs `--yes` |
| `setup --embeddings --playwright [--yes]` | Install the optional extras into the extras folder |
| `mcp` | Start the MCP server on stdio |

Site URLs must be `http://` or `https://`; other schemes (`file:`, `ftp:`) are a usage error (exit 2).

**Exit codes:** `0` ok · `1` gate failed (`--fail-on` threshold hit, or baseline regressions) · `2` usage or config
error · `3` runtime error (network, auth, quota) · `4` not implemented.

Examples:
```
seo-agent audit --site https://example.com/ --max-pages 50 --format md --out audit.md
seo-agent audit --template listing=/listings/* --template city=/cities/* --fail-on error
seo-agent baseline save                 # after a good audit
seo-agent audit && seo-agent baseline diff   # exit 1 on regressions: a local gate before a release
seo-agent findings --rule schema --severity error --format table
seo-agent gsc report --days 28
seo-agent psi https://example.com/ --strategy mobile
seo-agent keywords map --queries queries.txt --lang lt
seo-agent indexnow --urls changed.txt              # dry-run; add --submit to send
seo-agent issues draft && seo-agent issues create --repo you/site --yes
```

Artifacts live in the data directory (default `.seo-agent/`, git-ignored): `crawls/`, `reports/`, `snapshots/`,
`issues/`, `keywords/`, `models/`. Ids are UTC timestamps such as `20261130T101500Z`.

## MCP server
```
seo-agent mcp          # or: seo-agent-mcp
```
It speaks MCP over stdio (`@modelcontextprotocol/server` v2) and logs only to stderr. Every tool has an input and an
output schema. Errors come back as tool errors (`isError: true`) with the text `<CODE>: message` and a `hint:` line.
Secrets never appear in results: `seo_version` only says whether a key is set, and URLs in error messages are redacted.

To keep tool outputs small, `seo_audit` returns at most 25 findings plus the report paths; page through the rest with
`seo_findings`. Full list with inputs and outputs: [docs/mcp-tools.md](docs/mcp-tools.md).

Generic MCP client config:
```json
{ "mcpServers": { "seo": { "command": "seo-agent-mcp", "env": { "SEO_AGENT_DATA_DIR": "/path/to/project/.seo-agent" } } } }
```

## Configuration and keys
Precedence, lowest to highest: defaults < `seo-agent.config.json` < environment variables < CLI flags / tool arguments.

`seo-agent.config.json` (optional, safe to commit; **it refuses secrets**):
```json
{
  "site": "https://example.com/",
  "userAgent": "examplebot/1.0 (+https://example.com/bot)",
  "crawl": { "maxPages": 200, "ratePerSecond": 1, "exclude": ["/admin/**"] },
  "templates": [
    { "name": "listing", "pattern": "/listings/*", "expectedSchema": ["Product"] },
    { "name": "city", "pattern": "/cities/*", "entityLinkPattern": "/listings/*", "minEntityLinks": 3 }
  ],
  "local": { "nap": { "name": "Example Ltd", "phone": "+1 555 0100" } }
}
```

Secrets and per-machine settings come from environment variables only (copy `.env.example`):

| Variable | For |
|---|---|
| `SEO_AGENT_SITE`, `SEO_AGENT_USER_AGENT`, `SEO_AGENT_DATA_DIR`, `SEO_AGENT_MODEL_DIR` | Default site, crawler identity, data and model folders |
| `SEO_AGENT_EXTRAS_DIR` | Where `setup` installs the optional extras (default `~/.seo-agent-toolkit/extras`) |
| `GOOGLE_APPLICATION_CREDENTIALS`, `GSC_SITE_URL` | Search Console (see below) |
| `PSI_API_KEY` | PageSpeed Insights (optional) |
| `CRUX_API_KEY` | CrUX (required for CrUX) |
| `BING_WEBMASTER_API_KEY`, `BING_SITE_URL` | Bing Webmaster Tools |
| `INDEXNOW_KEY`, `INDEXNOW_KEY_LOCATION` | IndexNow |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD`, `SEMRUSH_API_KEY` | Optional **paid** keyword volumes |

**Host variants** (www/apex, http/https) are derived from `site` for real domains only, not for `localhost` or IP
addresses. When you test a staging copy on localhost, list the variants yourself in `crawl.hostVariants`
(http/https URLs).

The plugin also sets `SEO_AGENT_CONFIG` to `<project>/seo-agent.config.json`; the MCP server uses that file when it
exists.

### Search Console
Use your own credentials for a property you have verified. Either:
- a **service account**: create a key file, add the service account's `client_email` as a user on the Search Console
  property, and point `GOOGLE_APPLICATION_CREDENTIALS` at the key file; or
- an **OAuth client** JSON file (Desktop app). Run `seo-agent gsc login` once: it prints a Google consent URL, waits
  for the redirect on `127.0.0.1`, and stores only the refresh token in `<data dir>/google-oauth-token.json`.

Set `GSC_SITE_URL` to the property: `https://example.com/` (URL-prefix property) or `sc-domain:example.com` (Domain
property). Reading uses the read-only scope `webmasters.readonly`. Submitting a sitemap
(`gsc sitemaps submit <url> --submit`, or the `seo_gsc_sitemap_submit` tool with `submit: true`) needs the read/write
scope `webmasters`; with an OAuth client, run `seo-agent gsc login --write` first.

### AI crawlers
`seo-agent robots --ai` (MCP: `seo_robots` with `aiCrawlers: true`) checks which of these robots.txt tokens your
robots.txt allows. Pass `--ai-crawlers` / `aiCrawlerTokens` to test your own list instead. Each token comes from its
vendor's page (read 2026-11-30); vendors change these, so check the page before you rely on one.

| Token | Vendor | What it is for | Source |
|---|---|---|---|
| `GPTBot` | OpenAI | Content that may be used to train generative AI models | [OpenAI bots](https://developers.openai.com/api/docs/bots) |
| `OAI-SearchBot` | OpenAI | Surfacing sites in ChatGPT search | same |
| `ChatGPT-User` | OpenAI | Fetches on user actions; OpenAI says robots.txt may not apply | same |
| `ClaudeBot` | Anthropic | Content that may help train generative AI models | [Anthropic crawler article](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) |
| `Claude-SearchBot` | Anthropic | Search result quality | same |
| `Claude-User` | Anthropic | Fetches when a user asks Claude a question | same |
| `Google-Extended` | Google | Product token for Gemini training and grounding use; no separate crawler, no effect on Search | [Google common crawlers](https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers) |
| `PerplexityBot` | Perplexity | Surfacing and linking sites in Perplexity search | [Perplexity bots](https://docs.perplexity.ai/guides/bots) |
| `Perplexity-User` | Perplexity | Fetches to answer a user question | same |
| `Applebot-Extended` | Apple | Use of Applebot data for training Apple models; does not crawl | [Applebot](https://support.apple.com/en-us/119829) |
| `CCBot` | Common Crawl | Open web dataset | [CCBot](https://commoncrawl.org/ccbot) |

Blocking a training token doesn't remove you from that vendor's search features, and the reverse; decide per token.

## Data sources

| Source | Used for | Auth | Limits | Docs |
|---|---|---|---|---|
| Own crawler | Audit, links, templates, structured data | none | Obeys robots.txt; default 1 request/s per host (max 5), 200 pages (MCP: 50, max 1000) | [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html), [sitemaps.org](https://www.sitemaps.org/protocol.html) |
| Search Console API | Performance, sitemaps, URL inspection | Your service account or OAuth client | Search Analytics 1,200 queries/min per site and per user; URL Inspection 2,000/day and 600/min per site. Over the short-term quota: wait 15 minutes | [usage limits](https://developers.google.com/webmaster-tools/limits) |
| PageSpeed Insights API v5 | Lighthouse lab data + field data | API key optional | Not stated on Google's get-started page; the connector backs off on HTTP 429 | [reference](https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed) |
| Chrome UX Report API | Real-user p75 metrics (28-day window) | API key | Pages and origins with too little traffic have no data | [CrUX API](https://developer.chrome.com/docs/crux/api) |
| Bing Webmaster API | Query stats | API key (Settings › API Access) | See Bing docs | [getting access](https://learn.microsoft.com/en-us/bingwebmaster/getting-access) |
| IndexNow | Notify search engines of changed URLs | Key file hosted on your site | Up to 10,000 URLs per request | [documentation](https://www.indexnow.org/documentation) |
| Wikimedia pageviews | Topic-interest hints per language wiki | none. Wikimedia asks for a User-Agent with contact info; the default UA has only the repo URL, so set `--user-agent` / `SEO_AGENT_USER_AGENT` with your contact details | One request at a time | [page views API](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/reference/page-views.html) |
| Local embedding model | Query clustering and page matching | none | ~118 MB download once; runs on your machine | [model card](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) |
| DataForSEO / Semrush (optional, **paid**) | Search volume | Your account | Billed per request by the provider | [DataForSEO](https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/live/), [Semrush](https://developer.semrush.com/api/v3/analytics/keyword-reports/) |

## Limits
What the toolkit does **not** do, by design:
- **No rank tracking by scraping.** Positions come from Search Console (your own property) and Bing only. Google's spam
  policies list scraping results for rank checking as a violation.
- **No search volume without a paid adapter.** Keyword clusters group queries by meaning; **similarity is not search
  volume**. A cluster with no page is a possible gap, not proof of demand. Demand hints (Search Console impressions,
  Wikipedia pageviews) always name their source.
- **No backlink index.** Only your internal link graph.
- **No competitor traffic or domain overviews.** That needs third-party clickstream or SERP data.
- **No AI-answer citation tracking.** It checks whether AI crawlers may fetch your pages (robots.txt) and whether key
  content is in the raw HTML.
- **No page generation.** It reports thin and doorway-risk pages; it doesn't create pages.
- **Field data needs traffic.** CrUX has no data for low-traffic pages and origins.
- **JavaScript rendering is opt-in** (`--render auto|always`, playwright), because it is slow and heavy.

## Ethics and safety
- **Polite crawling:** robots.txt is obeyed, the crawler identifies itself with a configurable User-Agent, defaults to
  1 request per second per host and 200 pages, backs off on 429/503 and honours `Retry-After`. Before a crawl the CLI
  prints the effective limits. Set a User-Agent with your contact details when you crawl sites you don't own, and keep
  such runs small.
- **No Google scraping:** the toolkit never fetches Google search results or autocomplete (Google's spam policies on
  automated queries). Keyword candidates come from you, from Claude, from Search Console or from a paid adapter.
- **Nothing is submitted without an explicit step:** IndexNow and sitemap submission need `--submit` / `submit: true`; GitHub issues need
  `--yes` / `confirm: true`, and the triage skill asks you first.
- **Secrets stay in the environment:** the config file refuses them, and they are never written to reports, caches,
  logs, tool results or issues.

## Development
`npm ci && npm test && npm run build`. Tests run offline (no network). See [CONTRIBUTING.md](CONTRIBUTING.md) and
[SECURITY.md](SECURITY.md).

## License
MIT
