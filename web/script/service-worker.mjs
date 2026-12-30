import { createHash } from 'node:crypto';
import { FAVICON_FILES } from '../../config/asset.mjs';
import { CDN_ORIGIN } from '../../config/site.ts';

const CDN = CDN_ORIGIN;

/** 生成站点专属离线无日志 Service Worker */
export function buildServiceWorker(siteId, manifestVersion = '0') {
  const stable = FAVICON_FILES.map((name) => `${CDN}/${name}`);
  const shell = ['/zh-Hans-CN/', '/en-US/', '/zh-Hans-CN/404/', '/en-US/404/'];
  const digest = createHash('sha256')
    .update(JSON.stringify({ siteId, manifestVersion, stable, shell, localePrefetch: 1 }))
    .digest('hex').slice(0, 10);
  const cacheName = `homory-${siteId}-${manifestVersion}-${digest}`;
  const skipRule = siteId === 'api'
    ? 'if (/^\\/api(?:\\/|$)/.test(url.pathname)) return;'
    : siteId === 'app'
      ? 'if (/^\\/app(?:\\/|$)/.test(url.pathname) || request.headers.has("RSC") || url.searchParams.has("_rsc")) return;'
      : '';

  return `/* Homory ${siteId} offline service worker */
const CACHE = ${JSON.stringify(cacheName)};
const STABLE = ${JSON.stringify(stable)};
const SHELL = ${JSON.stringify(shell)};
const CDN_ORIGIN = ${JSON.stringify(CDN)};
const LOCALES = ["zh-Hans-CN", "en-US"];

function localeCounterpart(pathname) {
  if (/\\/(?:404|500)\\/$/.test(pathname)) return null;
  const match = pathname.match(/^\\/(zh-Hans-CN|en-US)(\\/.*)$/);
  if (!match) return null;
  const other = LOCALES.find((item) => item !== match[1]);
  return other ? "/" + other + match[2] : null;
}

function localeShell(pathname) {
  return pathname.startsWith("/en-US/") ? "/en-US/" : "/zh-Hans-CN/";
}

async function prefetchLocaleCounterpart(href, cachePromise) {
  try {
    const store = await cachePromise;
    const request = new Request(location.origin + href, { cache: "no-store" });
    const response = await fetch(request, { cache: "no-store" });
    if (cacheable(request, response)) await store.put(location.origin + href, response);
  } catch (e) { /* speculative prefetch is best effort */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(STABLE.map(async (href) => {
      try {
        const response = await fetch(href, { mode: 'cors', credentials: 'omit' });
        if (response.status === 200 && response.type !== 'opaque') await cache.put(href, response.clone());
      } catch (e) { /* offline install */ }
    }));
    await Promise.all(SHELL.map(async (href) => {
      try {
        const response = await fetch(href, { cache: 'no-store' });
        if (response.status === 200 && response.type !== 'opaque') await cache.put(location.origin + href, response.clone());
      } catch (e) { /* offline install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('homory-${siteId}-') && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

function cacheable(request, response) {
  return request.method === 'GET'
    && !request.headers.has('range')
    && response.status === 200
    && response.type !== 'opaque';
}

function corsRequest(request) {
  return new Request(request, { mode: 'cors', credentials: 'omit' });
}

async function dataUriFromCache(cache, href, mime) {
  const cached = await cache.match(href);
  if (!cached) return null;
  const buffer = await cached.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return 'data:' + mime + ';base64,' + btoa(binary);
}

async function offlineNavigation(response) {
  if (!response || !(response.headers.get('content-type') || '').includes('text/html')) return response;
  let html = await response.text();
  html = html.replace(/<link\\b[^>]*rel\\s*=\\s*["']?(?:shortcut\\s+icon|icon|apple-touch-icon)\\b[^>]*>/gi, '');
  const cache = await caches.open(CACHE);
  const svg = await dataUriFromCache(cache, CDN_ORIGIN + '/favicon.svg', 'image/svg+xml');
  const png32 = await dataUriFromCache(cache, CDN_ORIGIN + '/favicon-32.png', 'image/png');
  const png180 = await dataUriFromCache(cache, CDN_ORIGIN + '/favicon-180.png', 'image/png');
  const tags = [];
  if (svg) tags.push('<link rel="icon" type="image/svg+xml" href="' + svg + '">');
  if (png32) tags.push('<link rel="icon" type="image/png" sizes="32x32" href="' + png32 + '">');
  if (png180) tags.push('<link rel="apple-touch-icon" sizes="180x180" href="' + png180 + '">');
  if (tags.length && html.includes('</head>')) html = html.replace('</head>', tags.join('') + '</head>');
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('ETag');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-cache');
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
}

function offlineResponse() {
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.pathname === '/set-locale') return;
  ${skipRule}

  const cache = caches.open(CACHE);
  const navigation = request.mode === 'navigate';
  const key = navigation ? url.origin + url.pathname : url.origin + url.pathname + url.search;

  if (navigation) {
    const counterpart = localeCounterpart(url.pathname);
    if (counterpart) event.waitUntil(prefetchLocaleCounterpart(counterpart, cache));
    event.respondWith((async () => {
      const store = await cache;
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (cacheable(request, response)) await store.put(key, response.clone());
        return await offlineNavigation(response);
      } catch (e) {
        const shell = localeShell(url.pathname);
        const cached = (await store.match(key))
          || (await store.match(url.origin + shell))
          || (await store.match(url.origin + '/zh-Hans-CN/'))
          || (await store.match(url.origin + '/en-US/'));
        if (cached) return await offlineNavigation(cached);
        return offlineResponse();
      }
    })());
    return;
  }

  const stable = STABLE.includes(url.href);
  event.respondWith((async () => {
    const store = await cache;
    if (stable) {
      const cached = await store.match(key);
      if (cached) return cached;
      try {
        const response = await fetch(corsRequest(request));
        if (cacheable(request, response)) await store.put(key, response.clone());
        return response;
      } catch (e) {
        return offlineResponse();
      }
    }
    try {
      const response = await fetch(corsRequest(request));
      if (cacheable(request, response)) await store.put(key, response.clone());
      return response;
    } catch (e) {
      const cached = await store.match(key);
      return cached || offlineResponse();
    }
  })());
});
`;
}
