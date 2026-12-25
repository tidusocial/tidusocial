import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const dir = fileURLToPath(new URL('./', import.meta.url));
const port = Number(process.env.PORT || 4173);
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  let file, type;
  if (path === '/' || path === '/preview.html') {
    file = resolve(dir, 'preview.html'); type = 'text/html; charset=utf-8';
  } else if (/^\/cards\/[a-z0-9-]+\.svg$/.test(path)) {
    file = resolve(dir, path.slice(1)); type = 'image/svg+xml';
  } else {
    res.writeHead(404).end('Not found'); return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(body);
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Unable to load preview');
  }
});
server.listen(port, '127.0.0.1', () => console.log('Preview running at http://127.0.0.1:' + port));
