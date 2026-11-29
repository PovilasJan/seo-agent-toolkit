// Owner: Stream A. Signature is the contract; replace the body.
import type { AuditReport, BaselineDiff, ReportFormat } from '../types.js';
import { notImplemented } from '../core/errors.js';

/** json: stable machine output; md: report for humans/PRs; table: compact terminal table. */
export function renderReport(_report: AuditReport, _format: ReportFormat): string {
  return notImplemented('renderReport');
}

export function renderBaselineDiff(_diff: BaselineDiff, _format: ReportFormat): string {
  return notImplemented('renderBaselineDiff');
}
