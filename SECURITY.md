# Security policy

## Reporting
Please report vulnerabilities privately through GitHub's "Report a vulnerability" (Security tab) on
https://github.com/PovilasJan/seo-agent-toolkit. Do not open a public issue. We aim to reply within 7 days.

## Scope and design
- Credentials (Google service-account/OAuth files, API keys) are read from env vars or file paths you provide. They are
  never written to reports, caches, logs, MCP results or GitHub issues; URLs are redacted (`key=REDACTED`) in errors.
- The config file rejects secret fields so it can be committed safely.
- The crawler only fetches the configured site origin (plus robots.txt/sitemaps and host variants of that site).
- Actions with side effects (IndexNow submission, GitHub issue creation) require an explicit flag or confirmation.
- Optional dependencies (playwright, @huggingface/transformers) are loaded only when you use the features that need them.

## Supported versions
Only the latest minor release gets fixes.
