// Owner: Stream A. Core Web Vitals from field data (CrUX via PSI or the CrUX API).
// Thresholds (p75 "poor"): https://web.dev/articles/defining-core-web-vitals-thresholds
import type { AuditRule, Finding, PerformanceSummary } from '../../types.js';
import { DOCS, defineRule, finding, type RuleDef } from './util.js';

/** Poor when p75 is above these values (LCP and INP in ms, CLS unitless). */
export const CWV_POOR = {
  largest_contentful_paint: 4000,
  interaction_to_next_paint: 500,
  cumulative_layout_shift: 0.25,
} as const;

const RULE: RuleDef = {
  id: 'perf.cwv-poor',
  title: 'Core Web Vitals poor in field data',
  category: 'performance',
  defaultSeverity: 'warning',
  docs: [DOCS.cwvThresholds, DOCS.crux],
};

/**
 * Findings from performance summaries. runAudit has no performance data (AuditContext carries none),
 * so callers that fetched PSI/CrUX use this, or attachPerformance() in audit.ts.
 */
export function performanceFindings(perf: PerformanceSummary[]): Finding[] {
  const out: Finding[] = [];
  for (const s of perf) {
    const metrics = s.field?.metrics ?? {};
    const poor: string[] = [];
    for (const [name, limit] of Object.entries(CWV_POOR)) {
      const raw = metrics[name]?.p75;
      const v = typeof raw === 'string' ? Number(raw) : raw;
      if (typeof v === 'number' && Number.isFinite(v) && v > limit) poor.push(`${name} p75 ${v} > ${limit}`);
    }
    if (poor.length === 0) continue;
    out.push(
      finding(RULE, {
        url: s.url,
        discriminator: s.strategy,
        message: `Poor Core Web Vitals (${s.strategy}): ${poor.join('; ')}`,
        evidence: [{ kind: 'metric', detail: 'Field p75 (28-day CrUX)', value: poor }],
        fix: 'Investigate with the PSI lab diagnostics for this URL; fix the largest contributors first.',
      }),
    );
  }
  return out;
}

/** Registered so the rule id appears in the catalog; it yields nothing without performance data. */
export const perfRules: AuditRule[] = [defineRule(RULE.id, RULE.title, RULE.category, RULE.defaultSeverity, RULE.docs, () => [])];
