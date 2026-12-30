import type { APIRoute } from 'astro';
import { buildWebManifest } from '../../lib/manifest';

export const GET: APIRoute = () => new Response(buildWebManifest(), {
  headers: { 'Content-Type': 'application/manifest+json; charset=utf-8' },
});
