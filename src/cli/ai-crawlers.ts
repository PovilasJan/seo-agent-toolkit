// Owner: Stream C. Default AI crawler robots.txt tokens (PM decision 2026-11-30: ship a documented default list that
// users can override). Every token below was read on its vendor's page on 2026-11-30; the purpose is paraphrased.
export interface AiCrawler {
  token: string;
  vendor: string;
  purpose: string;
  docs: string;
}

export const AI_CRAWLERS: readonly AiCrawler[] = [
  { token: 'GPTBot', vendor: 'OpenAI', purpose: 'crawls content that may be used to train generative AI models', docs: 'https://developers.openai.com/api/docs/bots' },
  { token: 'OAI-SearchBot', vendor: 'OpenAI', purpose: 'surfaces sites in ChatGPT search features', docs: 'https://developers.openai.com/api/docs/bots' },
  { token: 'ChatGPT-User', vendor: 'OpenAI', purpose: 'fetches pages on user actions in ChatGPT (OpenAI says robots.txt may not apply)', docs: 'https://developers.openai.com/api/docs/bots' },
  { token: 'ClaudeBot', vendor: 'Anthropic', purpose: 'collects content that may help train generative AI models', docs: 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler' },
  { token: 'Claude-SearchBot', vendor: 'Anthropic', purpose: 'crawls to improve search results for Claude users', docs: 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler' },
  { token: 'Claude-User', vendor: 'Anthropic', purpose: 'fetches pages when a user asks Claude a question', docs: 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler' },
  { token: 'Google-Extended', vendor: 'Google', purpose: 'product token controlling use of crawled content for Gemini training and grounding (no separate crawler; no effect on Search)', docs: 'https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers' },
  { token: 'PerplexityBot', vendor: 'Perplexity', purpose: 'surfaces and links sites in Perplexity search results', docs: 'https://docs.perplexity.ai/guides/bots' },
  { token: 'Perplexity-User', vendor: 'Perplexity', purpose: 'fetches pages to answer a user question', docs: 'https://docs.perplexity.ai/guides/bots' },
  { token: 'Applebot-Extended', vendor: 'Apple', purpose: 'controls use of Applebot-crawled data for training Apple foundation models (does not crawl)', docs: 'https://support.apple.com/en-us/119829' },
  { token: 'CCBot', vendor: 'Common Crawl', purpose: 'Common Crawl open web dataset, widely used for AI training', docs: 'https://commoncrawl.org/ccbot' },
];

/** The default list, or the user's own tokens (unknown ones get vendor "custom"). */
export function aiCrawlerList(tokens?: string[]): AiCrawler[] {
  if (!tokens || tokens.length === 0) return [...AI_CRAWLERS];
  return tokens.map((t) => AI_CRAWLERS.find((c) => c.token.toLowerCase() === t.toLowerCase()) ?? { token: t, vendor: 'custom', purpose: 'user-supplied token', docs: '' });
}
