export const LOCALES = ['zh-Hans-CN', 'en-US'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'zh-Hans-CN';

export interface LocaleMeta {
  label: string;
  dir: 'ltr' | 'rtl';
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  'zh-Hans-CN': {
    label: '简体中文',
    dir: 'ltr',
  },
  'en-US': {
    label: 'English',
    dir: 'ltr',
  },
};

/**
 * 与 caddy/snippet/locale.caddy 完全同构：只读取 Accept-Language 的首个标签。
 * 不区分大小写；首个标签必须为 en 或 en-*（^en(?:[-;,]|$)）才归入 en-US，
 * en_US、english 等非规范写法回退 zh-Hans-CN，与边缘正则完全一致。
 */
export function negotiateLocale(acceptLanguage: string | undefined): Locale {
  const first = acceptLanguage?.split(',')[0]?.trim().toLowerCase() ?? '';
  return /^en(?:[-;,]|$)/.test(first) ? 'en-US' : DEFAULT_LOCALE;
}

/** 与 trailingSlash: 'always' 一致；业务反代与协商路径不加语言前缀 */
export function getLocalizedPath(locale: Locale, path: string): string {
  if (/^\/(?:api|app|set-locale)(?:\/|$)/.test(path)) return path;
  const normalized = '/' + path.replace(/^\/+|\/+$/g, '');
  return `/${locale}${normalized === '/' ? '/' : normalized + '/'}`;
}

/** 语言切换链接：交给边缘 /set-locale 落 Cookie 后再 302 */
export function setLocaleHref(locale: Locale, path: string): string {
  return `/set-locale?to=${encodeURIComponent(getLocalizedPath(locale, path))}`;
}
