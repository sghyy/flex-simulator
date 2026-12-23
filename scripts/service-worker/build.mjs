import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const source = name => readFileSync(new URL(name, import.meta.url), 'utf8')

export function workerSource(paths) {
  const files = JSON.stringify([...new Set(paths)].sort())
  const worker = source('worker.js')
  const release = createHash('sha256').update(files).update(worker).digest('hex').slice(0, 20)
  const script = `const RELEASE = "${release}"\nconst FILES = ${files}\n${worker}`
  return { release, script }
}

export function enableWorker(root, files) {
  const index = join(root, 'index.html')
  const html = readFileSync(index, 'utf8')
  const module = html.match(/<script\b[^>]*\bsrc="([^"]*\/assets\/[\w.-]+\.js)"[^>]*>\s*<\/script>/)
  const cover = html.match(/url\(([^)]*\/models\/local\/gallery-cover\.[a-f0-9]+\.webp)\)/)
  if (!module || !cover) throw Error('Expected a production entry and gallery cover')
  const entry = module[1]
  // Include lazy scene and library chunks in retention, without prefetching.
  const chunks = readdirSync(join(root,'assets')).filter(file => file.endsWith('.js') || file.endsWith('.webp')).map(file => 'assets/' + file)
  const { release, script } = workerSource([...Object.values(files).flat(), ...chunks])
  const bootstrap = `<script type="module">
const {entry, cover, release} = ${JSON.stringify({entry,cover:cover[1],release})}
${source('start.js')}</script>`
  writeFileSync(join(root, 'sw.js'), script)
  writeFileSync(index, html.replace(module[0], () => bootstrap).replace(cover[0], 'var(--flex-cover, none)'))
}
