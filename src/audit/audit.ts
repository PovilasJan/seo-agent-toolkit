// Owner: Stream A. Signature is the contract; replace the body.
import type { AuditReport, CrawlResult, SeoConfig } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** Pure: builds graph and templates, runs every rule, sorts findings (severity, then category, then url). */
export function runAudit(_crawl: CrawlResult, _config: SeoConfig): AuditReport {
  return notImplemented('runAudit');
}
