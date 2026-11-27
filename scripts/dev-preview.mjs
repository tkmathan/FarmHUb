import { readFile, readdir } from 'node:fs/promises';
import { createServer, request as send } from 'node:http';
import { join } from 'node:path';

const types = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const apiMethods = new Set(['GET', 'HEAD', 'POST', 'PATCH']);

export async function loadPreviewAssets(dist) {
  const assets = new Map([['/', {
    body: await readFile(join(dist, 'index.html')), type: 'text/html; charset=utf-8', cache: 'no-store',
  }]]);
  for (const entry of await readdir(join(dist, 'assets'), { withFileTypes: true })) {
    const match = /^[\w-]+-[\w-]{8}\.(js|css)$/.exec(entry.name);
    if (!entry.isFile() || !match) continue;
    assets.set('/assets/' + entry.name, {
      body: await readFile(join(dist, 'assets', entry.name)), type: types[match[1]],
      cache: 'private, max-age=31536000, immutable',
    });
  }
  if (assets.size === 1) throw new Error('Preview build did not emit any fingerprinted assets.');
  return assets;
}

export function createPreview(assets, backendPort) {
  let host;
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (!host) return response.writeHead(503).end('Preview is unavailable.');
    if (request.headers.host !== host) return response.writeHead(403).end('Untrusted preview host.');

    const path = request.url.split('?')[0];
    if (/^\/api\/v1\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\/?$/i.test(path) && apiMethods.has(request.method)) {
      proxyApi(request, response, backendPort, host);
      return;
    }
    const asset = assets.get(path);
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return response.writeHead(404).end('Not found.');
    response.writeHead(200, {
      'Content-Type': asset.type,
      'Content-Length': asset.body.length,
      'Cache-Control': asset.cache,
    }).end(request.method === 'HEAD' ? undefined : asset.body);
  });
  return {
    server,
    enable(origin) { host = new URL(origin).host; },
    disable() { host = undefined; },
  };
}

function proxyApi(request, response, port, host) {
  const headers = { host };
  for (const name of ['origin', 'content-type', 'content-length', 'x-csrf-token', 'sec-fetch-site']) {
    if (request.headers[name] !== undefined) headers[name] = request.headers[name];
  }
  const cookies = (request.headers.cookie ?? '').split(';').map((cookie) => cookie.trim())
    .filter((cookie) => /^__Host-farmdesk_(session|csrf)=/.test(cookie));
  if (cookies.length) headers.cookie = cookies.join('; ');
  const upstream = send({
    host: '127.0.0.1', port, path: request.url, method: request.method, headers, timeout: 15_000,
  }, (result) => {
    for (const name of ['content-type', 'content-length', 'set-cookie', 'retry-after', 'cross-origin-resource-policy']) {
      if (result.headers[name] !== undefined) response.setHeader(name, result.headers[name]);
    }
    response.writeHead(result.statusCode);
    result.on('error', () => response.destroy());
    result.pipe(response);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (response.headersSent) response.destroy();
    else response.writeHead(502).end('FarmHub API unavailable.');
  });
  response.on('close', () => upstream.destroy());
  request.on('error', () => upstream.destroy());
  request.pipe(upstream);
}
