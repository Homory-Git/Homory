import type { APIRoute } from 'astro';
import { LOCALES } from '@locale';
import { buildSitemap } from '../../../script/sitemap.mjs';
import { SITE_REGISTRY } from '@config/site';

export const GET: APIRoute = () => new Response(buildSitemap(SITE_REGISTRY.cdn.origin, [
  { path: '/', alternates: [...LOCALES] },
  { path: '/font/', alternates: [...LOCALES] },
  { path: '/font/inter/', alternates: [...LOCALES] },
  { path: '/font/jetbrains-mono/', alternates: [...LOCALES] },
  { path: '/font/oppo-sans/', alternates: [...LOCALES] },
  { path: '/icon/', alternates: [...LOCALES] },
  { path: '/icon/tabler/', alternates: [...LOCALES] },
  { path: '/index-versioned/', alternates: [...LOCALES] },
  { path: '/index-stable/', alternates: [...LOCALES] },
]), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
