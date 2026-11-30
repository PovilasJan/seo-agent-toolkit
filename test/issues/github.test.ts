// Owner: Stream C. The gh CLI is replaced by a recording runner; nothing is executed.
import { describe, expect, it } from 'vitest';
import { FINDING_MARKER_PREFIX, createIssues, draftId, draftIssues, trackedFindingIds, type CommandRunner } from '../../src/issues/github.js';
import type { Finding } from '../../src/types.js';

const f = (id: string, extra: Partial<Finding> = {}): Finding => ({
  id,
  ruleId: id.split(':')[0] as string,
  severity: 'warning',
  category: 'content',
  message: 'Something is wrong.',
  url: `https://acme-boats.example/${id.split(':')[1]}`,
  evidence: [{ kind: 'text', detail: 'observed thing' }],
  fix: 'Fix it.',
  docs: ['https://developers.google.com/search/docs/essentials'],
  ...extra,
});

function recorder(responses: Record<string, string> = {}): { run: CommandRunner; calls: { args: string[]; input?: string }[] } {
  const calls: { args: string[]; input?: string }[] = [];
  let n = 0;
  const run: CommandRunner = async (cmd, args, opts = {}) => {
    expect(cmd).toBe('gh');
    calls.push({ args, input: opts.input });
    const key = `${args[0]} ${args[1]}`;
    if (key === 'issue create') return { stdout: `https://github.com/octo/site/issues/${++n}\n`, stderr: '' };
    return { stdout: responses[key] ?? '[]', stderr: '' };
  };
  return { run, calls };
}

describe('draftIssues', () => {
  const findings = [
    f('title.duplicate:a'),
    f('title.duplicate:b'),
    f('h1.missing:c', { severity: 'error' }),
    f('content.thin:d', { template: 'listing' }),
    f('content.thin:e', { template: 'listing' }),
    f('content.thin:f', { template: 'city' }),
  ];

  it('groups by rule and template, worst severity first, then by size', () => {
    const drafts = draftIssues(findings, { maxIssues: 10 });
    expect(drafts.map((d) => d.findingIds)).toEqual([['h1.missing:c'], ['content.thin:d', 'content.thin:e'], ['title.duplicate:a', 'title.duplicate:b'], ['content.thin:f']]);
    expect(drafts[0]?.labels).toEqual(['seo', 'severity:error']);
    expect(drafts[1]?.title).toContain('template listing');
  });

  it('respects maxIssues and is deterministic', () => {
    expect(draftIssues(findings, { maxIssues: 2 })).toHaveLength(2);
    expect(draftIssues(findings, { maxIssues: 10 })).toEqual(draftIssues([...findings].reverse().reverse(), { maxIssues: 10 }));
    expect(draftIssues([], { maxIssues: 5 })).toEqual([]);
  });

  it('body lists fix, docs, evidence and one marker per finding id', () => {
    const [d] = draftIssues([f('title.duplicate:a'), f('title.duplicate:b')], { maxIssues: 1 });
    expect(d?.body).toContain('**Suggested fix:** Fix it.');
    expect(d?.body).toContain('https://developers.google.com/search/docs/essentials');
    expect(d?.body).toContain('observed thing');
    expect(d?.body).toContain(`${FINDING_MARKER_PREFIX}title.duplicate:a -->`);
    expect(d?.body).toContain(`${FINDING_MARKER_PREFIX}title.duplicate:b -->`);
  });

  it('caps the listed findings and the body size for huge groups', () => {
    const many = Array.from({ length: 3000 }, (_, i) => f(`links.orphan:${i}`));
    const [d] = draftIssues(many, { maxIssues: 1 });
    expect(d?.body.length).toBeLessThanOrEqual(60_000);
    expect(d?.body).toContain('and 2950 more');
    expect(d?.findingIds).toHaveLength(3000);
  });

  it('draftId is stable regardless of finding order', () => {
    const a = { title: 't', body: 'b', labels: [], findingIds: ['x', 'y'] };
    expect(draftId(a)).toBe(draftId({ ...a, findingIds: ['y', 'x'] }));
    expect(draftId(a)).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('createIssues', () => {
  const drafts = draftIssues([f('title.duplicate:a'), f('h1.missing:c', { severity: 'error' })], { maxIssues: 10 });

  it('refuses without confirm and with a malformed repo, before calling gh', async () => {
    const { run, calls } = recorder();
    await expect(createIssues(drafts, { repo: 'octo/site', confirm: false }, run)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(createIssues(drafts, { repo: 'octo/site; rm -rf /', confirm: true }, run)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(calls).toHaveLength(0);
  });

  it('creates issues through gh with the body on stdin and only existing labels', async () => {
    const { run, calls } = recorder({ 'label list': JSON.stringify([{ name: 'seo' }]) });
    const res = await createIssues(drafts, { repo: 'octo/site', confirm: true }, run);
    expect(res).toEqual({ created: ['https://github.com/octo/site/issues/1', 'https://github.com/octo/site/issues/2'], skipped: [] });
    expect(calls[0]?.args).toEqual(['issue', 'list', '--repo', 'octo/site', '--state', 'open', '--limit', '1000', '--json', 'number,body']);
    const creates = calls.filter((c) => c.args[1] === 'create');
    expect(creates[0]?.args).toEqual(['issue', 'create', '--repo', 'octo/site', '--title', drafts[0]?.title, '--body-file', '-', '--label', 'seo']);
    expect(creates[0]?.input).toBe(drafts[0]?.body);
  });

  it('skips drafts whose findings are already tracked in open issues', async () => {
    const open = [{ number: 3, body: `old issue\n${FINDING_MARKER_PREFIX}h1.missing:c -->\n` }];
    const { run, calls } = recorder({ 'issue list': JSON.stringify(open), 'label list': '[]' });
    const res = await createIssues(drafts, { repo: 'octo/site', confirm: true }, run);
    expect(res.skipped).toEqual([drafts.find((d) => d.findingIds.includes('h1.missing:c'))?.title]);
    expect(res.created).toHaveLength(1);
    expect(calls.filter((c) => c.args[1] === 'create')).toHaveLength(1);
  });

  it('trackedFindingIds reads markers from issue bodies', async () => {
    const open = [
      { number: 1, body: `${FINDING_MARKER_PREFIX}a:1 -->\n${FINDING_MARKER_PREFIX}b:2 -->` },
      { number: 2, body: null },
    ];
    const { run } = recorder({ 'issue list': JSON.stringify(open) });
    expect([...(await trackedFindingIds('octo/site', run))]).toEqual(['a:1', 'b:2']);
  });
});

describe('draftIssues with mixed messages and fixes in one group (#6)', () => {
  const group = [
    f('schema.required-missing:biz', { message: 'LocalBusiness is missing required address', fix: 'Add address to the LocalBusiness markup.', docs: ['https://example.org/local'] }),
    f('schema.required-missing:p1', { message: 'Product is missing required one of offers / review / aggregateRating', fix: 'Add offers, review or aggregateRating to the Product markup.', docs: ['https://example.org/product'] }),
    f('schema.required-missing:p2', { message: 'Product is missing required one of offers / review / aggregateRating', fix: 'Add offers, review or aggregateRating to the Product markup.', docs: ['https://example.org/product'] }),
  ];

  it('uses a neutral title, lists every distinct fix and doc, and each finding with its own message', () => {
    const [d] = draftIssues(group, { maxIssues: 1 });
    expect(d?.title).toBe('[SEO] schema.required-missing on 3 pages');
    expect(d?.body).not.toContain('**Problem:** LocalBusiness');
    expect(d?.body).toContain('**Suggested fixes:**');
    expect(d?.body).toContain('- Add address to the LocalBusiness markup. (1 finding)');
    expect(d?.body).toContain('- Add offers, review or aggregateRating to the Product markup. (2 findings)');
    expect(d?.body).toContain('https://example.org/local');
    expect(d?.body).toContain('https://example.org/product');
    expect(d?.body).toContain('https://acme-boats.example/p1: Product is missing required one of offers');
    expect(d?.body).toContain('https://acme-boats.example/biz: LocalBusiness is missing required address');
  });

  it('a template group with different counts gets "on N pages (template x)"', () => {
    const thin = [f('content.thin:a', { template: 'listings', message: '84 visible words' }), f('content.thin:b', { template: 'listings', message: '97 visible words' })];
    const [d] = draftIssues(thin, { maxIssues: 1 });
    expect(d?.title).toBe('[SEO] content.thin on 2 pages (template listings)');
    expect(d?.body).toContain('**Suggested fix:** Fix it.');
  });
});
