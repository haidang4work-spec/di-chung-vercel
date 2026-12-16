// Máy chủ chạy thử trên máy: phục vụ thư mục public/ và các hàm trong api/ giống Vercel.
// Dùng: DATABASE_URL=postgres://… DB_DRIVER=pg node scripts/dev-server.mjs
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT || 3000);
const vercel = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
const securityHeaders = Object.fromEntries(vercel.headers[0].headers.map((x) => [x.key, x.value]));
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/[^a-z-]/g, '');
      const mod = await import(join(root, 'api', name + '.js'));
      const fn = mod[req.method];
      if (!fn) { res.writeHead(405, securityHeaders).end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
      const response = await fn(new Request(url, {method: req.method, headers: req.headers, body}));
      res.writeHead(response.status, {...securityHeaders, ...Object.fromEntries(response.headers)});
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (path.endsWith('/')) path += 'index.html';
    const file = await readFile(join(root, 'public', path));
    res.writeHead(200, {...securityHeaders, 'content-type': types[extname(path)] || 'application/octet-stream'});
    res.end(file);
  } catch (err) {
    if (err.code !== 'ENOENT' && err.code !== 'ERR_MODULE_NOT_FOUND') console.error(err);
    res.writeHead(404, securityHeaders).end('Not found');
  }
}).listen(port, () => console.log(`Đi Chung chạy ở http://localhost:${port}`));
