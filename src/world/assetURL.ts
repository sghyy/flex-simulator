// Populated at build time. Dev servers use the same logical paths as public/.
declare const __FLEX_FILES__: Record<string, string | string[]>
export function assetURLs(key: string) {
  const files = __FLEX_FILES__[key] ?? key
  return (Array.isArray(files) ? files : [files]).map(path => import.meta.env.BASE_URL + path)
}
export function assetURL(key: string) {
  const urls = assetURLs(key)
  if (urls.length !== 1) throw Error('Expected one file for ' + key)
  return urls[0]
}
