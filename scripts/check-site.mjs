import { appendFileSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const target = process.argv[2]
assert.ok(target === 'pages' || target === 'cloudbase')
const base = target === 'pages' ? '/flex-simulator/' : '/'
const language = target === 'pages' ? 'en-US' : 'zh-CN'
const root = 'dist'
const html = readFileSync(join(root, 'index.html'), 'utf8')
assert.ok(html.includes(`<html lang="${language}">`), 'Unexpected default language')
assert.doesNotMatch(html, /%FLEX_\w+%/)
const files = JSON.parse(readFileSync(join(root, 'asset-map.json'), 'utf8'))
const entry = html.match(/"entry":"([^"]+)"/)?.[1]
assert.ok(entry?.startsWith(base + 'assets/'), 'Invalid site entry URL')
const js = readFileSync(join(root,entry.slice(base.length)), 'utf8')
if (base !== '/') assert.ok(js.includes(base), 'Runtime asset base is missing')
assert.ok(html.includes(base + files['models/local/gallery-cover.webp']), 'Invalid cover URL')
const views = ['lab','replay','lab-2','lab-3','replay-2','replay-3','show-2','show-3-en-US','show-3-zh-CN']
for (const view of views) {
  const url = files['models/local/studio-'+view+'.webp']
  assert.ok(url && /\.[a-f0-9]{20}\.webp$/.test(url), 'Missing versioned scene image '+view)
}
const assets = Object.values(files).flat()
const worker = readFileSync(join(root,'sw.js'), 'utf8')
assert.ok(html.includes("register('./sw.js?v='"))
assert.ok(worker.includes(entry.slice(base.length)) && assets.every(path=>worker.includes(path)))
for (const path of assets) assert.ok(statSync(join(root,path)).size, path)
for (const path of ['Flex-MIT.txt', 'Flex-Models.txt', 'Three-MIT.txt','Public-Sans-OFL.txt','WebXR-generic-hand-MIT.txt',
  'opentrons-data/LICENSE','opentrons-data/NOTICE'])
  assert.ok(statSync(join(root,'licenses',path)).size, path)
assert.ok(!readdirSync(root).some(n => /^Flex-.*\.html$/.test(n)))
console.log('Verified', target, language, 'entry, cover, licenses and',assets.length,'asset paths')
const {version} = JSON.parse(readFileSync('package.json','utf8'))
assert.ok(html.split(/\s+/).includes('v'+version), 'Incorrect launcher version')
const release = html.match(/"release":"([a-f0-9]{20})"/)?.[1]
assert.ok(release && worker.includes('const RELEASE = "' + release + '"'), 'Worker fingerprint mismatch')
console.log(target,version,release)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'release='+release+'\n')
