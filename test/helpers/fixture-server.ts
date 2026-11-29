// Owner: scaffold. Serves test/fixtures/site on a random local port. No network beyond loopback.
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURE_SITE_DIR = fileURLToPath(new URL('../fixtures/site/', import.meta.url));

export interface LoggedRequest {
  method: string;
  path: string;
  host: string;
  userAgent: string;
  at: number;
}

export interface FixtureServer {
  /** Canonical origin, e.g. http://localhost:51234 */
  origin: string;
  /** Alias host that serves 200 instead of redirecting (reproduces "www serves 200"). */
  aliasOrigin: string;
  requests: LoggedRequest[];
  close: () => Promise<void>;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

async function resolveFile(root: string, path: string): Promise<{ file: string; body: Buffer } | undefined> {
  const clean = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, '');
  if (clean.startsWith('..')) return undefined;
  const candidates = path.endsWith('/')
    ? [join(root, clean, 'index.html')]
    : extname(clean)
      ? [join(root, clean)]
      : [join(root, `${clean}.html`), join(root, clean, 'index.html')];
  if (path === '/') candidates.unshift(join(root, 'index.html'));
  for (const file of candidates) {
    try {
      return { file, body: await readFile(file) };
    } catch {
      /* next */
    }
  }
  return undefined;
}

export async function startFixtureServer(opts: { root?: string; aliasRedirects?: boolean } = {}): Promise<FixtureServer> {
  const root = opts.root ?? FIXTURE_SITE_DIR;
  const requests: LoggedRequest[] = [];
  let origin = '';

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://placeholder');
    const host = req.headers.host ?? '';
    requests.push({ method: req.method ?? 'GET', path: url.pathname, host, userAgent: req.headers['user-agent'] ?? '', at: Date.now() });

    if (opts.aliasRedirects && host.startsWith('127.0.0.1')) {
      res.writeHead(301, { location: `${origin}${url.pathname}${url.search}` }).end();
      return;
    }
    if (url.pathname.startsWith('/img/')) {
      res.writeHead(200, { 'content-type': TYPES[extname(url.pathname)] ?? 'application/octet-stream' }).end(Buffer.alloc(16));
      return;
    }
    const found = await resolveFile(root, url.pathname);
    const send = (status: number, file: string, body: Buffer): void => {
      const type = TYPES[extname(file)] ?? 'application/octet-stream';
      const out = type.startsWith('image/') ? body : Buffer.from(body.toString('utf8').replaceAll('{{origin}}', origin), 'utf8');
      res.writeHead(status, { 'content-type': type, 'content-length': out.byteLength });
      res.end(req.method === 'HEAD' ? undefined : out);
    };
    if (found) return send(200, found.file, found.body);
    const notFound = await resolveFile(root, '/404.html');
    if (notFound) return send(404, notFound.file, notFound.body);
    res.writeHead(404).end();
  };

  const server = createServer((req, res) => {
    handler(req, res).catch(() => res.writeHead(500).end());
  });
  // '::' with dual-stack accepts both localhost (::1 or 127.0.0.1) and 127.0.0.1.
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '::', ipv6Only: false }, resolve));
  const { port } = server.address() as AddressInfo;
  origin = `http://localhost:${port}`;

  return {
    origin,
    aliasOrigin: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
