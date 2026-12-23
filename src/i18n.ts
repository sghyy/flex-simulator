export type Locale = 'zh-CN' | 'en-US'

export function browserLocale(language: string): Locale {
  return /^zh(?:-|_|$)/i.test(language) ? 'zh-CN' : 'en-US'
}

let current: Locale = 'en-US'
export const locale = () => current
export function setLocale(value: Locale) {
  current = value
}
export const t = (zh: string, en: string) => (current === 'zh-CN' ? zh : en)
