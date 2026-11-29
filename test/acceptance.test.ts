// Owner: Stream A (C adds the CLI/MCP rows). Acceptance criteria from a real audit, reproduced generically
// in test/fixtures/site (see its README). Turn each `it.todo` into a real test as the rule ships;
// the PM does not merge the "audit" milestone while any of these is still todo.
import { describe, it } from 'vitest';

describe('acceptance: audit of the fixture site detects', () => {
  it.todo('render.skeleton on /search and /help ("Loading…" placeholder, no h1, client-only content)');
  it.todo('h1.missing on /search and /help');
  it.todo('title.duplicate and meta-description.duplicate across /, /search, /help, /login, /forgot-password');
  it.todo('hosts.variant-not-redirected: alias host answers 200 instead of 301 to the canonical host');
  it.todo('indexability.auth-page-indexable on /login and /forgot-password');
  it.todo('images.alt-missing on /, /listings/lake-canoe, /listings/river-raft*; decorative alt="" is not flagged');
  it.todo('robots.blocks-noindex on /account');
  it.todo('schema.required-missing: LocalBusiness without address on /listings/lake-canoe');
  it.todo('local.nap-inconsistent: phone on /listings/lake-canoe differs from the site NAP');
  it.todo('duplicates.near-duplicate: /listings/river-raft and /listings/river-raft-2 (template "listings")');
  it.todo('content.thin on /cities/emptyville');
  it.todo('links.orphan: /orphan-guide is in the sitemap but has no internal links');
  it.todo('sitemap.non-200: /gone returns 404');
  it.todo('hreflang.missing-return: /nl/ does not link back to /lt/');
  it.todo('no false positives on the healthy pages: /, /listings/harbour-kayak, /cities/riverton (errors only)');
});

describe('acceptance: crawler politeness', () => {
  it.todo('never requests /account (Disallow) and fetches robots.txt first');
  it.todo('respects ratePerSecond (gaps between requests >= 1/rate) and maxPages');
  it.todo('sends the configured User-Agent on every request');
});

describe('acceptance: rendered diff (skipped when playwright is not installed)', () => {
  it.todo('/search: h1 "Find a boat" and 2 internal links exist only after JS');
});

describe('acceptance: baseline', () => {
  it.todo('saving a snapshot, then removing an h1 / adding noindex / dropping a sitemap URL gives regressions and exit code 1');
});
