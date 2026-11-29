// Owner: scaffold. Loaded by vitest before every test file: real fetch may only reach loopback.
// Connector tests inject a fake fetch through `deps`; nothing in the suite may call Google, Bing, Wikimedia or Hugging Face.
const realFetch = globalThis.fetch;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (!LOOPBACK.has(url.hostname)) {
    throw new Error(`Network access is disabled in tests (attempted ${url.origin}). Inject a fake fetch via deps.`);
  }
  return realFetch(input, init);
}) as typeof globalThis.fetch;
// Model downloads: tests use createFakeEmbedder(); the real embedder is only exercised by `npm run test:models` (manual, networked).
