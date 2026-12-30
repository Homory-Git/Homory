import type { APIRoute } from 'astro';
import { loadAppCatalog } from '@data/loader';

export const GET: APIRoute = () => new Response(JSON.stringify(loadAppCatalog()), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
