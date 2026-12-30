import { LOCALES, DEFAULT_LOCALE, type Locale } from '@locale';

/** 取值失败直接抛错：返回空串会静默产出空白 UI 与空 href */
export function pickLocalized(
  value: Partial<Record<Locale, string>> | undefined,
  locale: Locale,
  key: string,
): string {
  const chain = [...new Set([locale, DEFAULT_LOCALE, ...LOCALES])];
  for (const l of chain) {
    const text = value?.[l];
    if (text) return text;
  }
  throw new Error(`缺少多语文本：${key}（locale=${locale}）`);
}
