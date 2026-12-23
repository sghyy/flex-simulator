export type Locale = 'zh-CN' | 'en-US'

export function browserLocale(language: string): Locale {
  return /^zh(?:-|_|$)/i.test(language) ? 'zh-CN' : 'en-US'
}

// Keep the build default independent of later language switches and resets.
export const defaultLocale: Locale = import.meta.env?.FLEX_LANGUAGE === 'zh-CN' ? 'zh-CN' : 'en-US'
let current: Locale = defaultLocale
export const locale = () => current
export function setLocale(value: Locale) {
  current = value
}
export const t = (zh: string, en: string) => (current === 'zh-CN' ? zh : en)
