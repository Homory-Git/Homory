import { t } from '@localization';
import { CDN_ORIGIN, SITE_REGISTRY, resolveSiteId } from '@config/site';

export function buildWebManifest(): string {
  const site = SITE_REGISTRY[resolveSiteId(process.env.SITE)];
  return JSON.stringify({
    id: '/',
    name: t(site.titleKey, 'zh-Hans-CN'),
    short_name: 'Homory',
    description: t(site.descriptionKey, 'zh-Hans-CN'),
    lang: 'zh-Hans-CN',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: `${CDN_ORIGIN}/favicon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${CDN_ORIGIN}/favicon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${CDN_ORIGIN}/favicon-192-maskable.png`, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: `${CDN_ORIGIN}/favicon-512-maskable.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });
}
