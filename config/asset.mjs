/** 稳态固定资源的唯一文件名来源：构建、校验、Service Worker 与验证脚本共用 */
export const FAVICON_FILES = [
  'favicon.ico', 'favicon.svg',
  'favicon-16.png', 'favicon-32.png', 'favicon-48.png', 'favicon-96.png',
  'favicon-180.png', 'favicon-192.png', 'favicon-512.png',
  'favicon-192-maskable.png', 'favicon-512-maskable.png',
];

/** 会从 shared/asset/source/stable 发布到 CDN 根目录的稳态文件 */
export const STABLE_ROOT_FILES = [...FAVICON_FILES, 'og-image.png', 'filling.png'];

/** HTML <head> 直引图标；maskable 图标仅出现在 app.webmanifest 与 SW 预缓存 */
export const HTML_FAVICON_FILES = FAVICON_FILES.filter((name) => !name.includes('maskable'));
