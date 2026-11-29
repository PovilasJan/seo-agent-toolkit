// Owner: Stream A. Signature is the contract; replace the body.
import type { CrawlResult, LinkGraph, TemplateDef, TemplateSummary } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** When no templates are configured, infer them from URL shapes (e.g. /listings/a, /listings/b -> /listings/*). */
export function inferTemplates(_urls: string[]): TemplateDef[] {
  return notImplemented('inferTemplates');
}

export function summariseTemplates(_crawl: CrawlResult, _templates: TemplateDef[], _graph: LinkGraph): TemplateSummary[] {
  return notImplemented('summariseTemplates');
}
