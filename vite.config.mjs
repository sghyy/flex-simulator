import { resolve } from 'node:path'
import { inventory, publish, serveAssets } from './scripts/web-assets.mjs'

export default ({command}) => {
  const files = command === 'build' ? inventory(resolve('public')) : {}
  return {
    define: { __FLEX_FILES__: JSON.stringify(files) },
    plugins: [{
      name: 'flex-content-addressed-assets',
      apply: 'build',
      writeBundle(options) { publish(options.dir, files) },
    }, {
      name: 'flex-preview-cache',
      configurePreviewServer(server) {
        server.middlewares.use(serveAssets(resolve(server.config.root,server.config.build.outDir)))
      },
    }],
  }
}
