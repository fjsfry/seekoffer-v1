import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyBuild } from './web-build-id.mjs';
import handler from 'serve-handler';
import { createLocalStack } from '../workers/seekoffer-api/tests/local-stack.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, '.next-web');

export async function startPreview(port = 3303, testAccounts = false) {
  if (!existsSync(join(output, 'index.html'))) throw new Error('Run npm run build before starting the preview.');
  verifyBuild();
  const server = createServer((req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
    if (!apiUrl) return res.writeHead(503).end();
    // A production export can be inspected locally without sending logins,
    // analytics or payment requests to external services.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' " +
        apiUrl.origin +
        "; form-action 'self'; frame-ancestors 'none'; base-uri 'self'"
    );
    res.setHeader('Cache-Control', 'no-store');
    return handler(req, res, { public: output, directoryListing: false, symlinks: false, cleanUrls: true });
  });
  let apiUrl;
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const webPort = server.address().port;
  try {
    const { api, url, count } = await createLocalStack({ port: 8787, webPort, testAccounts });
    apiUrl = url;
    return {
      url: 'http://127.0.0.1:' + webPort,
      apiUrl: url.origin,
      count,
      async close() {
        server.close();
        server.closeAllConnections();
        await api.dispose();
      }
    };
  } catch (error) {
    server.close();
    throw error;
  }
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const preview = await startPreview(Number(process.env.PORT || 3303));
  console.log('SeekOffer local preview:', preview.url, 'API:', preview.apiUrl, 'notices:', preview.count);
  process.once('SIGINT', () => void preview.close());
  process.once('SIGTERM', () => void preview.close());
}
