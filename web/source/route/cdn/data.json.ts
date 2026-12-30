import type { APIRoute } from 'astro';
import { loadCdnHomeData } from '@data/loader';

export const GET: APIRoute = () => new Response(JSON.stringify(loadCdnHomeData()), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
