// The app supplies files, not Python source expressions. Interpretation,
// parameter definitions and validation belong to the official analyzer.
const { spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { missingDefinitions } = require('./definitions.cjs')
const os = require('node:os')

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
async function snapshot(file, extension) {
  if (path.extname(file).toLowerCase() !== extension || !(await fs.stat(file)).isFile())
    throw Error('Select a ' + extension + ' file.')
  const bytes = await fs.readFile(file)
  return { name: path.basename(file), bytes, digest: hash(bytes) }
}

function run(python, args, cwd, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const proc = spawn(python, ['-I', '-B', '-X', 'utf8', '-m', 'opentrons.cli', 'analyze', ...args], {
      cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, HOME: cwd, USERPROFILE: cwd, TMP: cwd, TEMP: cwd, TMPDIR: cwd },
    })
    let tail = ''
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', text => { tail = (tail + text).slice(-2048) })
    const cancel = () => proc.kill('SIGKILL')
    signal.addEventListener('abort', cancel, {once:true})
    proc.once('error', reject)
    proc.once('close', code => {
      signal.removeEventListener('abort', cancel)
      if (signal.aborted) reject(signal.reason)
      else if (code !== 0) reject(Error(tail.trim() || 'Analyzer exited with code ' + code))
      else resolve()
    })
  })
}

async function analyze(python, source, values, files, signal, definitions = new Map()) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'flex-analysis-'))
  try {
    const input = path.join(dir, source.name)
    const output = path.join(dir, 'analysis.json')
    await fs.writeFile(input, source.bytes)
    const paths = Object.create(null)
    let index = 0
    for (const [key, file] of files) {
      const folder = path.join(dir, String(index++))
      await fs.mkdir(folder)
      paths[key] = path.join(folder, file.name)
      await fs.writeFile(paths[key], file.bytes)
    }
    const args = ['--json-output=' + output]
    if (Object.keys(values).length) args.push('--rtp-values=' + JSON.stringify(values))
    if (files.size) args.push('--rtp-files=' + JSON.stringify(paths))
    // The official CLI accepts additional input files beside the main file.
    // Unique basenames keep two definitions named alike from colliding.
    const extras = []
    for (const file of definitions.values()) {
      const dest = path.join(dir, 'definition-' + extras.length + '.json')
      await fs.writeFile(dest, file.bytes)
      extras.push(dest)
    }
    try { await run(python, [...args, input, ...extras], dir, signal) }
    catch (error) {
      signal.throwIfAborted()
      const missing = missingDefinitions(error.message)
      if (missing.length) return {missing,detail:error.message}
      throw error
    }
    signal.throwIfAborted()
    const result = JSON.parse(await fs.readFile(output, 'utf8'))
    if (!['ok','parameter-value-required'].includes(result.result)) {
      const missing = missingDefinitions(result.errors)
      const detail = (result.errors ?? []).map(error=>{
        const text = error?.detail || error?.message || error?.errorType || error
        return typeof text === 'string' ? text : JSON.stringify(text)
      }).join('\n') || 'Protocol analysis failed.'
      if (missing.length) return {missing,detail}
      throw Error(detail)
    }
    if (!['OT-3 Standard','Flex','OT-3'].includes(result.robotType))
      throw Error('Only Flex protocols are supported.')
    const parameters = result.runTimeParameters ?? []
    // Ignore generated UUIDs and analysis dates when matching a saved variant.
    const identity = [source.digest, parameters.map(p => [
      p.variableName, p.value, files.get(p.variableName)?.digest,
    ])]
    if (definitions.size) identity.push(Array.from(definitions, ([id,file]) => [id,file.digest]).sort())
    const key = hash(JSON.stringify(identity))
    return { result, key }
  } finally {
    await fs.rm(dir, {recursive:true, force:true, maxRetries:3})
  }
}
module.exports = { analyze, snapshot }
