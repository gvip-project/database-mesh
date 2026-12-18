/** Serves dist/ under BASE_PATH on this machine only, for the browser tests. */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const dist = path.join(import.meta.dirname, '..', '..', 'dist');
const base = (process.env.BASE_PATH ?? '').replace(/^\/+|\/+$/g, '');
const prefix = base ? `/${base}/` : '/';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

if (!existsSync(path.join(dist, 'index.html'))) {
  console.error('There is no build to serve: run "npm run build" first.');
  process.exit(1);
}

const isFile = (file: string) => existsSync(file) && statSync(file).isFile();

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  let file: string | undefined;
  if (url.pathname.startsWith(prefix)) {
    const inside = path.join(dist, path.normalize(`/${decodeURIComponent(url.pathname.slice(prefix.length))}`));
    file = [inside, path.join(inside, 'index.html')].find(isFile);
  }
  if (!file) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
}).listen(Number(process.env.UI_PORT ?? 4317), '127.0.0.1');
