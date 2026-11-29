# API response fixtures (Stream B)

Synthetic responses shaped like the documented responses. Values are made up unless noted; field names follow the docs.

| File | Shape source |
|---|---|
| gsc-searchanalytics.json | https://developers.google.com/webmaster-tools/v1/searchanalytics/query (response body) |
| gsc-sitemaps-list.json | https://developers.google.com/webmaster-tools/v1/sitemaps (resource) and /sitemaps/list |
| gsc-url-inspection.json | https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult |
| google-error-404.json, google-error-403.json | usual Google JSON error body (assumed shape; not on a page opened for this stream) |
| psi-runpagespeed.json | https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed ; audit ids and units from Lighthouse source (core/audits/metrics) |
| crux-queryrecord.json | https://developer.chrome.com/docs/crux/api |
| crux-history.json | https://developer.chrome.com/docs/crux/history-api |
| bing-getquerystats.json | JSON response sample on the GetQueryStats method page (learn.microsoft.com), sample values |
| bing-geturlsubmissionquota.json | JSON response sample on the GetUrlSubmissionQuota method page, sample values |
| bing-error.json | JSON error sample on https://learn.microsoft.com/en-us/bingwebmaster/getting-started |
| wikimedia-per-article.json | real response of a live GET on 2026-11-30 (en.wikipedia.org, Unmanned_aerial_vehicle, monthly, 20260901..20261031) |
| dataforseo-search-volume.json | https://docs.dataforseo.com/v3/keywords_data/google_ads/search_volume/live/ |
| semrush-v4-metrics.json | https://developer.semrush.com/api/v4/seo/keyword-reports/ (Get keyword metrics) |
