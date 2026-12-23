import { enableWorker } from './scripts/service-worker/build.mjs'
import { readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { inventory, publish, serveAssets } from './scripts/web-assets.mjs'

export default ({command,mode}) => {
  const dir = resolve('public/models/local')
  const sizes = Object.fromEntries(readdirSync(dir).filter(n => n.endsWith('.glb'))
    .map(n => [n.slice(0, -4), statSync(resolve(dir, n)).size]))
  const files = command === 'build' ? inventory(resolve('public')) : {}
  return {
    build: {rollupOptions:{output:{inlineDynamicImports:mode === 'offline' || mode === 'review'}}},
    define: {
      __FLEX_FILES__: JSON.stringify(files),
      __FLEX_MODEL_SIZES__: JSON.stringify(sizes),
    },
    plugins: [{
      name: 'flex-content-addressed-assets',
      apply: 'build',
      writeBundle(options) {
        publish(options.dir, files)
        if (mode === 'production') enableWorker(options.dir, files)
      },
    }, {
      name: 'flex-preview-cache',
      configurePreviewServer(server) {
        server.middlewares.use(serveAssets(resolve(server.config.root,server.config.build.outDir)))
      },
    }],
  }
}
