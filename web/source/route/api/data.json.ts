import type { APIRoute } from 'astro';
import { loadNamespaceIndex } from '@data/loader';

export const GET: APIRoute = () => new Response(JSON.stringify(loadNamespaceIndex()), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
