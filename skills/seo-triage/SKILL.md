---
name: seo-triage
description: Prioritise SEO audit findings into a short action list and, only after explicit confirmation, open GitHub issues for them with the gh CLI. Use after an seo-audit when the user wants a plan or tickets.
argument-hint: "[owner/repo]"
disable-model-invocation: true
---

# SEO triage

Owner: Stream C.

## Steps
1. Load the latest report (`seo_report` with `{ format: "json" }`), or run `seo_audit` first.
2. Score each rule group: severity x pages affected x template reach (a template-level fix counts once).
   Put indexability, rendering and host problems first.
3. Show the plan as a numbered list: issue title, finding ids, URLs/template, fix, effort guess (S/M/L, marked as a guess).
4. Call `seo_issues_draft` to get issue drafts. Show titles and target repo. Ask: "Create these N issues in <repo>?"
5. Only on a clear yes, call `seo_issues_create` with `{ repo, confirm: true }`. It skips findings already in an open issue.
   Report the created issue URLs exactly as returned.

## Rules
- Never create issues without the explicit yes in this conversation.
- Issues contain only public page data (URLs, HTML evidence); never credentials or Search Console exports unless the user asks.
