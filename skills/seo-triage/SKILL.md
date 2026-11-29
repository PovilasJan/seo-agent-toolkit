---
name: seo-triage
description: Prioritise SEO audit findings into a short action list and, only after explicit confirmation, open GitHub issues for them with the gh CLI. Use after an seo-audit when the user wants a plan or tickets.
argument-hint: "[owner/repo]"
disable-model-invocation: true
---

# SEO triage

Target repository: $ARGUMENTS (ask for `owner/name` if empty).

## Steps
1. Use the latest audit: `seo_report` with `{ format: "md" }` for the summary, and `seo_findings` (filter by
   `severity`, `ruleId`, `template`) for details. If there is no report, run the `seo-audit` steps first.
2. Score each rule group: severity x pages affected x template reach. A fix in a shared template counts once.
   Put indexability, rendering and host problems first.
3. Show the plan as a numbered list: issue title, finding ids, URLs or template, fix, and an effort guess (S/M/L,
   marked as a guess).
4. Call `seo_issues_draft` (optionally with `ruleIds` and `maxIssues`). It saves the drafts and returns each with a
   `draftId`. Show the titles and the target repo, then ask: "Create these N issues in <repo>?"
5. Only after a clear yes in this conversation, call `seo_issues_create` with `{ repo, confirm: true }`, plus
   `draftIds` if the user picked a subset. It uses the gh CLI and skips drafts whose findings are already in an open
   issue. Report the created issue URLs and the skipped titles exactly as returned.

## Rules
- Never send `confirm: true` without that explicit yes. A yes to a plan is not a yes to creating issues.
- Issues contain public page data only (URLs, HTML evidence). Don't add Search Console exports or credentials unless
  the user asks.
- If gh is missing or not signed in, the tool returns an error with a hint; pass it on. Don't try to sign in.
