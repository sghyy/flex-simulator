const { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } = require('electron')
const { randomUUID } = require('node:crypto')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { analyze, snapshot } = require('./analysis.cjs')
const { collect, describe, validate } = require('./definitions.cjs')
const { updater } = require('./updates.cjs')
const metadata = require('./package.json')
const version = metadata.release ?? metadata.version

const home = 'flex://app/'
const web = path.join(__dirname, 'web')
const python = path.join(process.resourcesPath, 'python',
  process.platform === 'win32' ? 'python.exe' : 'bin/python3')
protocol.registerSchemesAsPrivileged([{scheme:'flex', privileges:{
  standard:true, secure:true, supportFetchAPI:true, corsEnabled:true, stream:true,
}}])

async function serve(request) {
  const url = new URL(request.url)
  if (url.host !== 'app' || request.method !== 'GET') return new Response(null,{status:403})
  const file = path.resolve(web, decodeURIComponent(url.pathname.slice(1)) || 'index.html')
  if (!file.startsWith(web + path.sep)) return new Response(null,{status:403})
  try {
    const response = await net.fetch(pathToFileURL(file).href)
    const headers = new Headers(response.headers)
    if (file.endsWith('.js')) headers.set('Content-Type','text/javascript')
    headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
    return new Response(response.body,{headers,status:response.status})
  } catch { return new Response(null,{status:404}) }
}

function start() {
  const win = new BrowserWindow({
    width:1380, height:880, minWidth:760, minHeight:540, backgroundColor:'#08111e',
    title:'Flex Simulator', autoHideMenuBar:true,
    webPreferences:{additionalArguments:['--flex-version='+version],preload:path.join(__dirname,'preload.cjs'), sandbox:true, contextIsolation:true, nodeIntegration:false},
  })
  const contents = win.webContents
  // Only the launcher owns HTML fullscreen. Keep every other permission
  // denied, including requests from subframes and foreign documents.
  contents.session.setPermissionRequestHandler((wc,permission,callback,details)=>{
    callback(permission==='fullscreen' && wc===contents && wc.getURL()===home &&
      details.isMainFrame && details.requestingUrl===home)
  })
  // F11 uses the same HTML fullscreen state as the in-app control. Suppress
  // Electron's native menu accelerator so one key cannot toggle both layers.
  contents.on('before-input-event',(_event,input)=>{
    contents.setIgnoreMenuShortcuts(input.key==='F11')
  })
  contents.setWindowOpenHandler(() => ({action:'deny'}))
  contents.on('will-frame-navigate', event => {
    if (event.url !== home) event.preventDefault()
  })
  let current
  function release() {
    current?.task?.abort()
    current = undefined
  }
  contents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) release()
  })
  contents.on('render-process-gone', release)
  async function choose(extension) {
    const {canceled,filePaths} = await dialog.showOpenDialog(win, {
      properties:['openFile'], filters:[{name:extension === 'py' ? 'Python Protocol' : 'CSV',extensions:[extension]}],
    })
    if (!canceled) return snapshot(filePaths[0], '.' + extension)
  }
  function trusted(channel, action) {
    ipcMain.handle(channel, (event,...args) => {
      if (event.sender !== contents || !event.senderFrame ||
          event.senderFrame !== contents.mainFrame || event.senderFrame.url !== home)
        throw Error('Invalid caller')
      return action(...args)
    })
  }
  // Only a hint. A moved installation or removed shortcut can be ambiguous.
  let format
  if (process.platform === 'win32') {
    format = 'exe'
    try {
      const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu',
        'Programs', 'Flex Simulator.lnk')
      if (shell.readShortcutLink(link).target.toLowerCase() === process.execPath.toLowerCase()) format = 'msi'
    } catch { /* Portable build or missing shortcut. */ }
  }
  const updates = updater(version, (url, options) => net.fetch(url, options), url => shell.openExternal(url), format)
  trusted('updates:check', updates.check)
  trusted('updates:open', updates.open)

  function handle(method, action) {
    trusted('protocol:' + method, (...args) => {
      if (method !== 'pick' && (!current || current.id !== args.shift())) throw Error('Expired import')
      return action(current,...args)
    })
  }
  handle('pick',async () => {
    const source = await choose('py')
    if (!source) return null
    release()
    const id = randomUUID()
    current = {id,source,files:new Map(),definitions:new Map()}
    return {id,name:source.name,digest:source.digest}
  })
  handle('csv',async (job,name) => {
    // A saved recording can request CSV input before this process has analyzed it.
    if (typeof name !== 'string' || !name) throw Error('Missing parameter name')
    const file = await choose('csv')
    if (!file || current !== job) return null
    job.files.set(name,file)
    return file.name
  })
  handle('definitions',async (job,remove) => {
    if (job.task) throw Error('Analysis already running')
    if (typeof remove === 'string') {
      job.definitions.delete(remove)
      return describe(job.definitions)
    }
    const {canceled,filePaths} = await dialog.showOpenDialog(win, {
      properties:['openFile','multiSelections'], filters:[{name:'Labware JSON',extensions:['json']}],
    })
    if (canceled || current !== job) return null
    const files = []
    for (const file of filePaths) {
      try { files.push(await snapshot(file,'.json')) }
      catch { files.push({name:path.basename(file)}) }
    }
    if (current !== job || job.task) return null
    const task = job.task = new AbortController()
    try {
      const checked = await validate(python,files,task.signal)
      if (current !== job) return null
      return collect(job.definitions,checked)
    } finally { job.task = null }
  })
  handle('analyze', async (job,values,names) => {
    if (job.task) throw Error('Analysis already running')
    const task = job.task = new AbortController()
    try {
      const files = new Map(names.map(name => {
        if (!job.files.has(name)) throw Error('Select a CSV file first.')
        return [name,job.files.get(name)]
      }))
      return await analyze(python,job.source,values,files,task.signal,job.definitions)
    } finally { job.task = null }
  })
  handle('release',release)
  win.on('closed', release)
  win.loadURL(home)
}

app.whenReady().then(() => {
  protocol.handle('flex',serve)
  start()
})
app.on('window-all-closed',()=>app.quit())
