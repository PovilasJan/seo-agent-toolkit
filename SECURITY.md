# Security policy

## Reporting
Please report vulnerabilities privately through GitHub's "Report a vulnerability" (Security tab) on
https://github.com/PovilasJan/seo-agent-toolkit. Do not open a public issue. We aim to reply within 7 days.

## Scope and design
- **Credentials** (Google service-account or OAuth files, API keys) are read from environment variables or file paths
  you provide. They are never written to reports, caches, logs, MCP results or GitHub issues. Error messages pass
  through a redactor that replaces `key=`, `apikey=`, `api_key=`, `access_token=` and `token=` query values with
  `REDACTED`. The MCP tool `seo_version` reports only whether a key is set.
- **The config file rejects secret fields**, so `seo-agent.config.json` can be committed safely.
- **Crawling** stays on the configured site origin (plus its robots.txt, sitemaps and host variants), obeys robots.txt
  and is rate-limited. Single-URL tools (`page`, `render-diff`) check robots.txt too.
- **Side effects need an explicit step:** IndexNow and Search Console sitemap submission (`--submit` / `submit: true`), GitHub issue creation
  (`--yes` / `confirm: true`, and the triage skill asks you first), paid keyword APIs (`--paid`; the MCP tool tells the
  agent to call it only on request). The `setup` command prints its plan and runs it only with `--yes`.
- **GitHub issues** are created with the `gh` CLI through `execFile` (no shell); the repository name is validated, the
  body is passed on stdin, and only labels that already exist in the repository are applied.
- **Optional dependencies** (playwright, @huggingface/transformers) are loaded only when you use the features that need
  them, and installed only by `seo-agent setup … --yes`.
- **Output size:** MCP tools return capped summaries and write full reports to the data directory, so large crawls don't
  flood the agent's context.

## Supported versions
Only the latest minor release gets fixes.
