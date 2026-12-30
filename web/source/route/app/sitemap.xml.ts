import type { APIRoute } from 'astro';
import { LOCALES } from '@locale';
import { buildSitemap } from '../../../script/sitemap.mjs';
import { SITE_REGISTRY } from '@config/site';

export const GET: APIRoute = () => new Response(buildSitemap(SITE_REGISTRY.app.origin, [
  { path: '/', alternates: [...LOCALES] },
]), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
