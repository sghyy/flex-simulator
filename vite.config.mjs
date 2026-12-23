import { enableWorker } from './scripts/service-worker/build.mjs'
import { copyFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { inventory, publish, serveAssets } from './scripts/web-assets.mjs'

export default ({command,mode}) => {
  const cloudbase = mode === 'cloudbase'
  // Vite uses these constants in both the initial HTML and the application.
  const text = (zh, en) => JSON.stringify(cloudbase ? zh : en)
  const dir = resolve('public/models/local')
  const sizes = Object.fromEntries(readdirSync(dir).filter(n => n.endsWith('.glb'))
    .map(n => [n.slice(0, -4), statSync(resolve(dir, n)).size]))
  const files = command === 'build' ? inventory(resolve('public')) : {}
  return {
    build: {rollupOptions:{output:{inlineDynamicImports:mode === 'offline' || mode === 'review'}}},
    define: {
      'import.meta.env.FLEX_LANGUAGE': text('zh-CN', 'en-US'),
      'import.meta.env.FLEX_TITLE': text('三维模拟器', '3D simulator'),
      'import.meta.env.FLEX_VIEW': text('Flex 三维预览', 'Flex 3D view'),
      'import.meta.env.FLEX_PREPARING': text('正在准备场景…', 'Preparing the scene…'),
      'import.meta.env.FLEX_PROGRESS': text('场景准备进度', 'Scene loading progress'),
      'import.meta.env.FLEX_RETRY': text('重新加载', 'Reload'),
      'import.meta.env.FLEX_NOSCRIPT': text('请启用 JavaScript 并重新加载此页面。', 'Enable JavaScript and reload this page.'),
      'import.meta.env.FLEX_CONTROLS': text('场景操作', 'Scene controls'),
      __FLEX_FILES__: JSON.stringify(files),
      __FLEX_MODEL_SIZES__: JSON.stringify(sizes),
    },
    plugins: [{
      name: 'flex-content-addressed-assets',
      transformIndexHtml(html) {
        // Desktop uses a strict CSP. Bind retry from the trusted module instead.
        if (mode === 'desktop') return html.replace(' onclick="location.reload()"', '')
      },
      apply: 'build',
      writeBundle(options) {
        copyFileSync('LICENSE', resolve(options.dir, 'licenses/Flex-MIT.txt'))
        publish(options.dir, files)
        if (mode === 'production' || cloudbase) enableWorker(options.dir, files)
      },
    }, {
      name: 'flex-preview-cache',
      configurePreviewServer(server) {
        server.middlewares.use(serveAssets(resolve(server.config.root,server.config.build.outDir)))
      },
    }],
  }
}
