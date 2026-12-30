import '../../config/environment.mjs';
import { createServer, request as httpRequest } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { negotiateLocale } from '../../shared/config/source/locale.ts';
import { SITE_IDS, SITE_REGISTRY } from '../../config/site.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function isImmutable(file) {
  return /\.[0-9a-f]{10}\.(?:css|js|woff2|png|svg|webp|json|ico)$/.test(file) || /[\\/]_astro[\\/]/.test(file);
}

function serveFile(req, res, file, status = 200) {
  const ext = file.slice(file.lastIndexOf('.'));
  const headers = {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': isImmutable(file) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Access-Control-Allow-Origin': '*',
  };
  if (ext === '.webmanifest') headers['Cache-Control'] = 'public, max-age=86400';
  const buffer = readFileSync(file);
  headers.ETag = `"${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}"`;
  if (req.headers['if-none-match'] === headers.ETag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  res.writeHead(status, headers);
  res.end(buffer);
}

function negotiate(req, res) {
  const cookie = req.headers.cookie ?? '';
  const match = cookie.match(/(?:^|;\s*)homory_locale=(zh-Hans-CN|en-US)(?:;|$)/);
  const locale = match ? match[1] : negotiateLocale(req.headers['accept-language']);
  res.writeHead(302, { Location: `/${locale}/`, 'Cache-Control': 'private, no-store' });
  res.end();
}

function setLocale(req, res, url) {
  const to = url.searchParams.get('to') ?? '';
  const safe = /^\/(zh-Hans-CN|en-US)\/.*$/.test(to) && !to.includes('..') ? to : '/zh-Hans-CN/';
  const locale = safe.startsWith('/en-US/') ? 'en-US' : 'zh-Hans-CN';
  const host = req.headers.host ?? '';
  const isProductionHost = host === 'homory.com' || host.endsWith('.homory.com');
  const cookie = isProductionHost
    ? `homory_locale=${locale}; Path=/; Domain=.homory.com; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`
    : `homory_locale=${locale}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;
  res.writeHead(302, {
    Location: safe,
    'Set-Cookie': cookie,
    'Cache-Control': 'private, no-store',
  });
  res.end();
}

function proxy(req, res, target) {
  const upstream = new URL(target);
  const request = httpRequest({
    hostname: upstream.hostname,
    port: upstream.port,
    method: req.method,
    path: req.url,
    headers: { ...req.headers, host: upstream.host },
  }, (response) => {
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
  });
  request.on('error', () => {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`Upstream unavailable: ${target}`);
  });
  req.pipe(request);
}

function createSiteServer(siteId) {
  const buildDir = join(ROOT, 'build', siteId);
  const assetDir = join(ROOT, 'shared', 'asset', 'build');
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${SITE_REGISTRY[siteId].host}`);
    if (url.pathname === '/index.html') {
      res.writeHead(301, { Location: '/', 'Cache-Control': 'no-cache' });
      res.end();
      return;
    }
    if (url.pathname === '/') return negotiate(req, res);
    if (url.pathname === '/set-locale') return setLocale(req, res, url);
    if (siteId === 'api' && /^\/api(?:\/|$)/.test(url.pathname)) return proxy(req, res, 'http://127.0.0.1:12345');
    if (siteId === 'app' && /^\/app(?:\/|$)/.test(url.pathname)) return proxy(req, res, 'http://127.0.0.1:6789');

    const isAsset = /^\/(?:font|icon|style|json|_astro)\/|^\/favicon|^\/og-image\.png$|^\/filling\.png$|^\/(?:manifest|asset)\.json$/.test(url.pathname);
    const astroSite = url.pathname.match(/^\/_astro\/(www|api|app|cdn)\//)?.[1];
    const roots = siteId === 'cdn'
      ? [isAsset ? assetDir : buildDir, ...(astroSite ? [join(ROOT, 'build', astroSite)] : []), assetDir]
      : [buildDir, assetDir];
    const rel = url.pathname.replace(/^\/+/, '');
    for (const root of roots) {
      const candidates = [join(root, rel), join(root, rel, 'index.html')];
      for (const file of candidates) {
        if (existsSync(file) && statSync(file).isFile()) return serveFile(req, res, file);
      }
    }
    const errorPage = join(buildDir, url.pathname.startsWith('/en-US') ? 'en-US' : 'zh-Hans-CN', '404', 'index.html');
    if (existsSync(errorPage)) return serveFile(req, res, errorPage, 404);
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end('Not Found');
  });
}

for (const siteId of SITE_IDS) {
  createSiteServer(siteId).listen(SITE_REGISTRY[siteId].devPort, '127.0.0.1', () => {
    console.log(`[dev] ${siteId}: http://${SITE_REGISTRY[siteId].host}:${SITE_REGISTRY[siteId].devPort}/`);
  });
}
