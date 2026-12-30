import { DEFAULT_LOCALE, LOCALES, getLocalizedPath } from '../../shared/config/source/locale.ts';

/**
 * 站点共用的紧凑单行 sitemap 构造。
 * @param {string} origin 站点规范 origin
 * @param {{ path: string, alternates?: string[] }[]} entries path 相对 locale 根
 */
export function buildSitemap(origin, entries) {
  const urls = entries.map(({ path, alternates }) => {
    const alternatesList = alternates ?? [...LOCALES];
    if (alternatesList.length === 0) throw new Error(`sitemap entry has no alternates: ${path}`);
    const links = alternatesList
      .map((locale) => `<xhtml:link rel="alternate" hreflang="${locale}" href="${origin}${getLocalizedPath(locale, path)}"/>`)
      .join('');
    const defaultLocale = alternatesList.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : alternatesList[0];
    const xDefault = `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}${getLocalizedPath(defaultLocale, path)}"/>`;
    const loc = `${origin}${getLocalizedPath(defaultLocale, path)}`;
    return `<url><loc>${loc}</loc>${links}${xDefault}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`;
}
