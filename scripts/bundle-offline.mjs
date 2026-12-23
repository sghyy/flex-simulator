// The regular offline bundle uses the same production entry as the website.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { deflateSync } from 'node:zlib'

const dist = resolve(import.meta.dirname, '../dist')
const review = process.argv.includes('--review')
const { robotSoftwareVersion } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/flex/baseline.json'), 'utf8'))
const files = JSON.parse(readFileSync(resolve(dist, 'asset-map.json'), 'utf8'))
function model(name) {
  const entry = files['models/local/' + name]
  const read = path => readFileSync(resolve(dist, path))
  return Array.isArray(entry) ? Buffer.concat(entry.map(read)) : read(entry)
}
const text = (file) => readFileSync(resolve(dist, file), 'utf8')
const models = Object.keys(files).filter(key => key.startsWith('models/local/')).map(key => key.split('/').pop())
  .filter((name) => name.endsWith('.glb'))
  .sort()
const scene = [
  'gallery.hdr',
  'gallery.webp',
  'lab-room.webp',
  'lab-room.bin',
  'lab.hdr',
  'show-light.hdr',
  'lab-light.hdr',
  'finish-powder.png',
  'finish-satin.png',
  'occlusion.bin',
  'equipment.bin',
  'mould-light.bin',
]

function asset(file) {
  const bytes = model(file)
  if (!bytes.length) throw new Error('Empty asset: ' + file)
  const id = file.replace(/\.glb$/, '')
  if (!/^[\w.-]+$/.test(id)) throw new Error('Invalid asset ID: ' + file)
  if (file.endsWith('.glb')) {
    if (
      bytes.toString('ascii', 0, 4) !== 'glTF' ||
      bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length ||
      bytes.toString('ascii', 16, 20) !== 'JSON'
    )
      throw new Error('Invalid GLB: ' + file)
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
    for (const item of [...(json.buffers ?? []), ...(json.images ?? [])]) {
      if (item.uri && !item.uri.startsWith('data:')) throw new Error('External GLB resource: ' + file)
    }
  }
  const data = deflateSync(bytes).toString('base64')
  return `<script id="asset-${id}" type="application/octet-stream" data-codec="deflate">${data}</script>`
}

// A lazy chunk or an external stylesheet would break when the HTML is copied alone.
let html = text('index.html')
const entry = /<script\b[^>]*\bsrc="\/?(assets\/[\w.-]+\.js)"[^>]*>\s*<\/script>/
const match = entry.exec(html)
if (!match || readdirSync(resolve(dist, 'assets')).some((name) => !/\.(gz|br)$/.test(name) && 'assets/' + name !== match[1])) {
  throw new Error('Expected one self-contained JS bundle in dist/assets')
}
const js = text(match[1]).replace(/<\/script/gi, (tag) => '<\\/' + tag.slice(2))
const cover = model('gallery-cover.webp').toString('base64')
const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src blob: data:',
  'connect-src blob: data:',
  'worker-src blob:',
].join('; ')
html = html
  .replace(entry, '')
  .replace('<html lang="en-US"', review ? '<html data-review="first-person" lang="en-US"' : '<html lang="en-US"')
  .replace(
    '<meta charset="UTF-8" />',
    (tag) => tag + `\n    <meta http-equiv="Content-Security-Policy" content="${policy}">`,
  )
  .replace('/' + files['models/local/gallery-cover.webp'], 'data:image/webp;base64,' + cover)
  .replace(/<link\s+rel="icon"\s+href="data:[^"]+"\s*\/?>/, '')
if (
  !html.includes(policy) ||
  !html.includes('</body>') ||
  /<(?:link|script|img|iframe|source|video|audio)\b|@import\b|url\(\s*(?!["']?data:)/i.test(html)
) {
  throw new Error('Check the offline HTML template for external resources')
}

const notices = ['Flex-MIT.txt', 'Flex-Models.txt', 'Three-MIT.txt', 'Public-Sans-OFL.txt', 'WebXR-generic-hand-MIT.txt',
  'opentrons-data/LICENSE', 'opentrons-data/NOTICE'].map(
  (name) => '<!-- ' + name + '\n' + text('licenses/' + name).replaceAll('--', '- -') + '\n-->',
)
const layouts = {
  empty: {},
  occupied: { left: 'eight1000', extension: 'grip', D3: 'chuteCovered' },
  dual: { left: 'head200', extension: 'grip', D3: 'stackerChuteCovered' },
}
if (!review && /review-layout-|data-review=|\bflexDebug\b/.test(html + js))
  throw new Error('Review or debugging entry found in production bundle')
const presets = Object.entries(review ? layouts : {}).map(([key, positions]) => {
  const layout = JSON.stringify({ format: 'flex-static/1', software: robotSoftwareVersion, positions })
  return `<script id="review-layout-${key}" type="application/json">${layout}</script>`
})
if (!models.includes('device.glb') || !models.includes('gantry.glb')) {
  throw new Error('Missing Flex models in dist/models/local')
}
const result = [
  html.slice(0, html.lastIndexOf('</body>')),
  ...notices,
  ...models.map(asset),
  ...scene.map(asset),
  ...presets,
  '<script type="module">' + js + '</script>',
  '</body></html>',
]
const output = resolve(dist, review ? 'Flex-Review.html' : 'Flex-Simulator.html')
writeFileSync(output, result.join('\n'))
console.log('Offline HTML:', output, '(' + models.length + ' GLBs)')
