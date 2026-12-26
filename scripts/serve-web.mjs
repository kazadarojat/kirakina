/** Server kecil untuk mencoba versi web di komputer ini saja: npm run web */
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist-web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const port = Number(process.argv[2]) || 8080;

createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(root, name.endsWith('/') ? `${name}index.html` : name);
  const rel = path.relative(root, file);
  const st = !rel.startsWith('..') && !path.isAbsolute(rel) && statSync(file, { throwIfNoEntry: false });
  if (!st || !st.isFile()) { res.writeHead(404).end('Tidak ditemukan'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache' });
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`KiraKina web: http://localhost:${port}`));
