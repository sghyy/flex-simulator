import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

// Large opaque responses can exceed a private browser cache's per-entry
// limit. Keep each deflated atlas fragment below 2 MiB, in original order.
const fragmentSize = 2 * 1024 * 1024
function hashed(key, bytes) {
  const ext = extname(key)
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 20)
  return key.slice(0, -ext.length) + '.' + id + ext
}

// The app still asks for logical names. Fingerprint only published copies so
// loaders, offline element IDs and the editable source library stay aligned.
export function inventory(root) {
  const files = {}
  for (const dir of ['models/local', 'cards']) {
    if (!existsSync(join(root, dir))) continue
    for (const file of readdirSync(join(root, dir)).sort()) {
      const key = dir + '/' + file
      const bytes = readFileSync(join(root, key))
      if (file === 'occlusion.bin' && bytes.length > fragmentSize) {
        files[key] = []
        for (let offset = 0; offset < bytes.length; offset += fragmentSize) {
          files[key].push(hashed(key, bytes.subarray(offset, offset + fragmentSize)))
        }
      } else files[key] = hashed(key, bytes)
    }
  }
  return files
}

// Vite resolves public CSS URLs after transformIndexHtml. Patch the final
// document so its cover uses the same fingerprint as every other resource.
export function rewriteCover(root, files) {
  const file = join(root, 'index.html')
  const key = 'models/local/gallery-cover.webp'
  const html = readFileSync(file, 'utf8').replaceAll('/' + key, '/' + files[key])
  if (!files[key] || !html.includes(files[key])) throw Error('Missing gallery cover')
  writeFileSync(file, html)
}

export function publish(root, files) {
  if (existsSync(join(root, 'index.html'))) rewriteCover(root, files)
  for (const [key, name] of Object.entries(files)) {
    const source = join(root, key)
    if (Array.isArray(name)) {
      const data = readFileSync(source)
      name.forEach((part, i) => writeFileSync(join(root, part),
        data.subarray(i * fragmentSize, (i + 1) * fragmentSize)))
      unlinkSync(source)
    } else renameSync(source, join(root, name))
  }
  writeFileSync(join(root, 'asset-map.json'), JSON.stringify(files))
}

const types = { '.glb':'model/gltf-binary', '.png':'image/png', '.webp':'image/webp',
  '.bin':'application/octet-stream', '.hdr':'application/octet-stream', '.js':'text/javascript; charset=utf-8' }

function paths(root) {
  const map = JSON.parse(readFileSync(join(root, 'asset-map.json'), 'utf8'))
  return [...new Set(Object.values(map).flat()), ...readdirSync(join(root, 'assets')).filter(n=>n.endsWith('.js')).map(n=>'assets/'+n)]
}

// Static hosts can send the identity file unchanged, or negotiate prebuilt
// representations. Do not recompress opaque archives and small WebP images.
export function compress(root) {
  const totals = { identity:0, gzip:0, br:0, files:0 }
  for (const name of paths(root)) {
    const path = join(root, name)
    const raw = readFileSync(path)
    totals.files++
    totals.identity += raw.length
    const skip = /\.(webp|png)$/.test(name) || raw.length < 1024
    const gz = skip ? raw : gzipSync(raw, { level:6 })
    const br = skip ? raw : brotliCompressSync(raw, { params:{[constants.BROTLI_PARAM_QUALITY]:5} })
    const useful = buf => buf.length < raw.length * .98
    if (useful(gz)) writeFileSync(path + '.gz', gz)
    if (useful(br)) writeFileSync(path + '.br', br)
    totals.gzip += useful(gz) ? gz.length : raw.length
    totals.br += useful(br) ? br.length : useful(gz) ? gz.length : raw.length
  }
  return totals
}

function choose(header, variants) {
  const weights = new Map()
  for (const item of header.toLowerCase().split(',')) {
    const [coding, q] = item.trim().split(/\s*;\s*q=/)
    weights.set(coding, q === undefined ? 1 : Number(q))
  }
  const weight = type => weights.get(type) ?? (type === 'identity'
    ? weights.get('*') === 0 ? 0 : 1
    : weights.get('*') ?? 0)
  const best = variants.filter(v=>weight(v.type)>0)
  return best.sort((a,b)=>weight(b.type)-weight(a.type) || a.size-b.size)[0]
}

// Resolve only the exact build inventory. Non-asset requests stay with Vite.
export function serveAssets(root) {
  const routes = new Map()
  for (const name of paths(root)) {
    const variants = []
    for (const [type,suffix] of [['br','.br'],['gzip','.gz'],['identity','']]) {
      const file = join(root, name + suffix)
      if (existsSync(file)) variants.push({type,file,size:statSync(file).size})
    }
    routes.set('/'+name, variants)
  }
  return (req,res,next) => {
    const url = req.url.split('?')[0]
    const variants = routes.get(url)
    if (!variants || !['GET','HEAD'].includes(req.method)) {
      res.setHeader('Cache-Control','no-cache')
      return next()
    }
    res.setHeader('Vary','Accept-Encoding')
    const hit = choose(req.headers['accept-encoding'] ?? '', variants)
    if (!hit) { res.writeHead(406); res.end(); return }
    res.setHeader('Cache-Control','public, max-age=31536000, immutable')
    res.setHeader('Content-Type',types[extname(url)] ?? 'application/octet-stream')
    res.setHeader('Content-Length',hit.size)
    if (hit.type !== 'identity') res.setHeader('Content-Encoding',hit.type)
    if (req.method === 'HEAD') { res.end(); return }
    pipeline(createReadStream(hit.file),res,()=>{})
  }
}
