import type { APIRoute } from 'astro';
import { loadPortalCatalog } from '@data/loader';

export const GET: APIRoute = () => new Response(JSON.stringify(loadPortalCatalog()), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
