import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { DEFAULT_LOCALE, LOCALES } from '@locale';
import { buildSitemap } from '../../../script/sitemap.mjs';
import { SITE_REGISTRY } from '@config/site';

export const GET: APIRoute = async () => {
  const docs = await getCollection('apiDocument');
  const paths = [...new Set(
    docs
      .filter((doc) => doc.data.locale === DEFAULT_LOCALE)
      .map((doc) => {
        const namespace = doc.id.replace(new RegExp(`/?index\\.${DEFAULT_LOCALE}$`), '').replace(/\/+$/, '');
        return namespace ? `/${namespace}/` : '/';
      }),
  )].sort();
  return new Response(buildSitemap(SITE_REGISTRY.api.origin, paths.map((path) => ({ path, alternates: [...LOCALES] }))), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
