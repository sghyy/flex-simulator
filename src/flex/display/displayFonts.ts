import regular from './fonts/public-sans-latin-400-normal.woff2?inline'
import semibold from './fonts/public-sans-latin-600-normal.woff2?inline'
import bold from './fonts/public-sans-latin-700-normal.woff2?inline'

// Use the same Latin weights as the device UI. Font bytes stay in the bundle,
// including when it is opened directly from disk with network access disabled.
let ready: Promise<unknown> | undefined
export function loadDisplayFonts() {
  return (ready ??= Promise.allSettled(
    [regular, semibold, bold].map(async (uri, i) => {
      const data = Uint8Array.from(atob(uri.split(',')[1]), (c) => c.charCodeAt(0))
      const face = new FontFace('Public Sans', data, { weight: ['400', '600', '700'][i] })
      document.fonts.add(await face.load())
    }),
  ))
}
