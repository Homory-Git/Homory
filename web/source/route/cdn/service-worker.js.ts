import type { APIRoute } from 'astro';
import { loadCdnManifest } from '@data/loader';
import { buildServiceWorker } from '../../../script/service-worker.mjs';

export const GET: APIRoute = () => new Response(buildServiceWorker('cdn', loadCdnManifest().version), {
  headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' },
});
