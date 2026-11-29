# Fixture site: Acme Boats

Generic listings marketplace used by the tests. Served by `test/helpers/fixture-server.ts`.
Canonical host: `localhost:PORT`. Alias host `127.0.0.1:PORT` serves 200 (reproduces "www serves 200 instead of 301").

| Case | Where | Expected rule id |
|---|---|---|
| SSR skeleton ("Loading…", no h1, content only after JS) | /search, /help | render.skeleton, h1.missing |
| Same title + description on many pages | /search, /help, /login, /forgot-password vs / | title.duplicate, meta-description.duplicate |
| Alias host serves 200, no 301 | 127.0.0.1 vs localhost | hosts.variant-not-redirected |
| Auth pages indexable | /login, /forgot-password | indexability.auth-page-indexable |
| Image without alt | / (hero), /listings/lake-canoe, river-raft* | images.alt-missing |
| noindex page blocked by robots.txt | /account | robots.blocks-noindex |
| LocalBusiness missing required address | /listings/lake-canoe | schema.required-missing |
| NAP phone differs | /listings/lake-canoe | local.nap-inconsistent |
| Near-duplicate thin pages in one template | /listings/river-raft, /listings/river-raft-2 | duplicates.near-duplicate, content.thin |
| Empty location page | /cities/emptyville | content.thin (template "cities") |
| Orphan page in sitemap | /orphan-guide | links.orphan |
| Sitemap URL returns 404 | /gone | sitemap.non-200 |
| hreflang missing return link | /nl/ does not link back to /lt/ | hreflang.missing-return |
| Lithuanian / Dutch diacritics survive extraction | /lt/, /nl/ | (extraction test) |
