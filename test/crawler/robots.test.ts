import { describe, expect, it } from 'vitest';
import { isAllowed, parseRobots, productToken } from '../../src/crawler/robots.js';

const UA = 'seo-agent-toolkit/0.1.0 (+https://github.com/PovilasJan/seo-agent-toolkit)';
const url = (p: string): string => `https://example.com${p}`;

describe('robots.txt (RFC 9309)', () => {
  it('takes the product token from the UA', () => {
    expect(productToken(UA)).toBe('seo-agent-toolkit');
    expect(productToken('Googlebot')).toBe('googlebot');
  });

  it('parses groups, sitemaps and invalid lines', () => {
    const r = parseRobots('# c\nUser-agent: A\nUser-agent: B\nDisallow: /x\nnonsense\nAllow: /x/y # tail\nSitemap: /s.xml\nDisallow: /orphan-rule-ok\n', url('/robots.txt'), 200);
    expect(r.groups).toEqual([{ userAgents: ['a', 'b'], rules: [{ type: 'disallow', path: '/x' }, { type: 'allow', path: '/x/y' }, { type: 'disallow', path: '/orphan-rule-ok' }] }]);
    expect(r.sitemaps).toEqual(['https://example.com/s.xml']);
    expect(r.invalidLines).toEqual([{ line: 5, text: 'nonsense' }]);
  });

  it('rules before any user-agent are invalid', () => {
    expect(parseRobots('Disallow: /\nUser-agent: *\nAllow: /', url('/robots.txt'), 200).invalidLines).toHaveLength(1);
  });

  it('longest match wins, allow wins ties, * and $ work', () => {
    const r = parseRobots('User-agent: *\nDisallow: /p\nAllow: /p/ok\nDisallow: /*.pdf$\nAllow: /tie\nDisallow: /tie\nDisallow: /q?*sort=', url('/robots.txt'), 200);
    expect(isAllowed(r, url('/p/x'), UA)).toBe(false);
    expect(isAllowed(r, url('/p/ok/1'), UA)).toBe(true);
    expect(isAllowed(r, url('/a/file.pdf'), UA)).toBe(false);
    expect(isAllowed(r, url('/a/file.pdf?x=1'), UA)).toBe(true);
    expect(isAllowed(r, url('/tie'), UA)).toBe(true);
    expect(isAllowed(r, url('/q?a=1&sort=2'), UA)).toBe(false);
    expect(isAllowed(r, url('/other'), UA)).toBe(true);
  });

  it('a group naming the product token replaces *; matching groups merge', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: seo-agent-toolkit\nDisallow: /a\n\nUser-agent: SEO-AGENT-TOOLKIT\nDisallow: /b', url('/robots.txt'), 200);
    expect(isAllowed(r, url('/c'), UA)).toBe(true);
    expect(isAllowed(r, url('/a'), UA)).toBe(false);
    expect(isAllowed(r, url('/b'), UA)).toBe(false);
    expect(isAllowed(r, url('/c'), 'OtherBot/1')).toBe(false);
  });

  it('status: 4xx allows all, 5xx/unreachable disallows all, /robots.txt always allowed', () => {
    expect(isAllowed(parseRobots('User-agent: *\nDisallow: /', url('/robots.txt'), 404), url('/x'), UA)).toBe(true);
    expect(isAllowed(parseRobots('', url('/robots.txt'), 503), url('/x'), UA)).toBe(false);
    expect(isAllowed(parseRobots('', url('/robots.txt'), 0), url('/x'), UA)).toBe(false);
    expect(isAllowed(parseRobots('', url('/robots.txt'), 0), url('/robots.txt'), UA)).toBe(true);
  });

  it('percent-encoding is compared consistently', () => {
    const r = parseRobots('User-agent: *\nDisallow: /café', url('/robots.txt'), 200);
    expect(isAllowed(r, url('/caf%C3%A9/menu'), UA)).toBe(false);
  });
});
