const { execFile } = require('node:child_process')
const path = require('node:path')

function validate(python, files, signal) {
  const script = path.join(__dirname,'validate_definitions.py')
  return new Promise((resolve,reject) => {
    const proc = execFile(python, ['-I','-B','-X','utf8',script], {windowsHide:true,signal}, (error,stdout)=>{
      if (error) return reject(error)
      try {
        const reasons = JSON.parse(stdout)
        if (reasons.length !== files.length) throw Error('Incomplete validation')
        resolve(files.map((file,i)=>({...file,reason:reasons[i]})))
      } catch (e) { reject(e) }
    })
    proc.stdin.on('error',reject)
    proc.stdin.end(JSON.stringify(files.map(file=>file.bytes?.toString('utf8') ?? '')))
  })
}

// Match identities reported by the bundled analyzer. Avoid guessing dependencies
// from Python source, where names can be computed, conditional or embedded.
function missingDefinitions(errors) {
  const ids = new Set()
  const add = (ns,name,version) => ids.add([ns,name,version].join('/'))
  const pending = [errors]
  while (pending.length) {
    const value = pending.pop()
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) pending.push(child)
      continue
    }
    if (typeof value !== 'string') continue
    const text = value.replace(/\s+/g,' ')
    for (const [,name,version,ns] of text.matchAll(/Labware "([^"]+)" not found with version (\d+) in namespace "([^"]+)"/gi))
      add(ns,name,version)
    for (const [,name,version,ns] of text.matchAll(/Unable to find a labware definition for "([^"]+)", version (\d+), in the (\S+) namespace/gi))
      add(ns,name,version)
    for (const [,id] of text.matchAll(/Labware definition for matching ([^/\s]+\/[^/\s]+\/\d+) not found/gi))
      ids.add(id)
    for (const [,name,ns,version] of text.matchAll(/No labware found in bundle with load name ([^,]+), namespace ([^,]+), and version (\d+|None)/gi))
      add(ns,name,version)
  }
  return [...ids].sort()
}

function identity(file) {
  const def = JSON.parse(file.bytes.toString('utf8').replace(/^\uFEFF/,''))
  const name = def?.parameters?.loadName
  const valid = text => typeof text === 'string' && text.trim() && !text.includes('/')
  if (!valid(name) || !valid(def.namespace) || !Number.isSafeInteger(def.version) || def.version < 1 ||
      ![2,3].includes(def.schemaVersion) || !def.wells || typeof def.wells !== 'object' || Array.isArray(def.wells))
    throw Error('Invalid labware definition')
  return [def.namespace,name,def.version].join('/')
}

// File bytes and paths never cross the preload bridge. One invalid selection
// must not discard the rest of a batch or replace a previous definition.
function collect(definitions, files) {
  const issues = []
  for (const file of files) {
    if (file.reason) { issues.push({name:file.name,reason:file.reason}); continue }
    let id
    try { id = identity(file) }
    catch { issues.push({name:file.name,reason:'invalid'}); continue }
    const existing = definitions.get(id)
    if (existing) issues.push({name:file.name,id,reason:existing.digest===file.digest?'duplicate':'conflict'})
    else definitions.set(id,file)
  }
  return describe(definitions,issues)
}

function describe(definitions,issues=[]) {
  return {files:Array.from(definitions, ([id,file])=>({id,name:file.name})),issues}
}
module.exports = { missingDefinitions, collect, describe, validate }
