// Populated at build time. Dev servers use the same logical paths as public/.
declare const __FLEX_FILES__: Record<string, string>
export function assetURL(key: string) {
  return import.meta.env.BASE_URL + (__FLEX_FILES__[key] ?? key)
}
