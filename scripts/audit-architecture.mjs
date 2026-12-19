// Source-only architecture checks. Uses the installed TypeScript compiler,
// never imports or executes the modules under review.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,posix,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import ts from 'typescript'


// The same checks apply to production, development and test-only TS in src.
// Headless entries are checked through their whole graph, including barrels
// and type imports. Standalone mesh builders in geometry are presentation.
const lower = /^src\/flex\/(?:(?:motion|runtime|sessions|geometry)\/|timeline\/clip\.)/
const pure = /^src\/flex\/(?:(?:motion|runtime|sessions|timeline)\/|playback\/(?:timeline|query|observers?|clock|report|presentation|semantics|source|layout|motion|modules)\.)/
const view = /^src\/(?:ui\/|world\/|dev\/|flex\/(?:visual\/|display\/|timeline\/navigation\.|playback\/(?:[^/]*View|player|carryPreview|presentation|query|director|observers?|hooks|overlay)\.))/
const render = /^(?:three(?:\/|$)|src\/(?:dev|ui|world|graphics|flex\/(?:visual|display))\/|src\/flex\/playback\/(?:[^/]*View|player|viewTypes|carryPreview)\.)/
const globals = new Set(['window','document','navigator','localStorage','sessionStorage',
  'requestAnimationFrame','cancelAnimationFrame','WebGLRenderingContext','WebGL2RenderingContext'])
const transferStrategies = new Set(['usingGripper','manualMoveWithPause','manualMoveWithoutPause'])

function property(node){
  if(ts.isIdentifier(node)||ts.isStringLiteralLike(node))return node.text
  if(ts.isComputedPropertyName(node)&&ts.isStringLiteralLike(node.expression))return node.expression.text
}
function read(node){
  if(ts.isPropertyAccessExpression(node))return {key:node.name.text,owner:node.expression}
  if(ts.isElementAccessExpression(node)&&ts.isStringLiteralLike(node.argumentExpression))
    return {key:node.argumentExpression.text,owner:node.expression}
  if(ts.isBindingElement(node)&&ts.isObjectBindingPattern(node.parent)){
    const decl=node.parent.parent
    return {key:property(node.propertyName??node.name),owner:decl.initializer??decl.propertyName??decl.name}
  }
}

function uses(node,name,report,commands){
  if(ts.isIdentifier(node)&&globals.has(node.text)&&node.parent.name!==node)
    report('browser-global',node,node.text)
  if(ts.isStringLiteralLike(node)&&name.startsWith('src/flex/motion/')&&transferStrategies.has(node.text))
    report('record-strategy',node,node.text)
  const access=read(node)
  if(access?.owner&&property(access.owner)==='globalThis'&&globals.has(access.key))
    report('browser-global',node,access.key)
  if(lower.test(name)&&access?.key==='commandType')report('record-command',node,access.key)
  if(!view.test(name)&&!lower.test(name))return
  if(node.name&&ts.isIdentifier(node.name)){
    const assigned=node.initializer&&read(node.initializer)
    const type=node.type
    if(assigned?.key==='command'||access?.key==='command'||
        (type&&ts.isTypeReferenceNode(type)&&type.typeName.getText()==='AnalysisCommand'))
      commands.add(node.name.text)
  }
  if(!access)return
  // "result" also occurs in search caches and unrelated page state. Restrict
  // it to command references, including direct destructuring and optional chains.
  const {owner,key}=access
  const receiver=owner&&read(owner)?.key || (owner&&property(owner))
  if(key==='params'||(key==='result'&&commands.has(receiver)))
    report(lower.test(name)?'record-payload':'presentation-payload',node,key)
}

// Production code may load the inspector only through a DEV-only lazy edge.
function developmentGuard(node){
  for(let n=node;n.parent;n=n.parent){
    const p=n.parent
    if((ts.isIfStatement(p)&&p.thenStatement===n)||(ts.isConditionalExpression(p)&&p.whenTrue===n)){
      if(p.expression?.getText()==='import.meta.env.DEV'||p.condition?.getText()==='import.meta.env.DEV')return true
    }
    if(ts.isBinaryExpression(p)&&p.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken&&
        p.right===n&&p.left.getText()==='import.meta.env.DEV')return true
  }
  return false
}


const extensions=['.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs']
function resolvePath(from,specifier,files){
  if(!specifier.startsWith('.')&&!specifier.startsWith('/'))return specifier
  const normalized=specifier.split(/[?#]/)[0]
  const base=posix.normalize(normalized.startsWith('/')?normalized.slice(1):posix.join(posix.dirname(from),normalized))
  if(files.has(base))return base
  const stem=base.replace(/\.[cm]?jsx?$/,'')
  for(const ext of extensions){
    if(files.has(stem+ext))return stem+ext
    if(files.has(stem+'/index'+ext))return stem+'/index'+ext
  }
  return base
}

function scanFile(files,name,text){
  const source=ts.createSourceFile(name,text,ts.ScriptTarget.Latest,true)
  const lineOf=node=>source.getLineAndCharacterOfPosition(node.getStart(source)).line+1
  const imports=[],issues=[],findings=[]
  const commands=new Set(['command','cmd','record','step','raw','action'])
  const report=(rule,node,value)=>findings.push({rule,file:name,line:lineOf(node),value})
  for(const error of source.parseDiagnostics)issues.push({file:name,reason:ts.flattenDiagnosticMessageText(error.messageText,' ')})
  function add(origin,literal,kind,form){
    if(!literal||!ts.isStringLiteralLike(literal)){
      issues.push({file:name,line:lineOf(origin),reason:'Non-literal module path'})
      return
    }
    const path=literal.text
    const to=resolvePath(name,path,files)
    if((path.startsWith('.')||path.startsWith('/'))&&!files.has(to)&&(!posix.extname(to)||/\.[cm]?[jt]sx?$/.test(to))){
      issues.push({file:name,line:lineOf(origin),reason:'Cannot resolve '+path})
    }
    if(!name.startsWith('src/dev/')&&to.startsWith('src/dev/')&&kind!=='type'&&
        (form!=='dynamic'||!developmentGuard(origin)))report('development-import',origin,path)
    imports.push({from:name,line:lineOf(origin),to,kind,form})
  }
  function visit(node){
    uses(node,name,report,commands)
    if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node)){
      if(node.moduleSpecifier){
        const incoming=ts.isImportDeclaration(node)
        const clause=incoming?node.importClause:node
        const list=incoming?clause?.namedBindings:node.exportClause
        const onlyTypes=clause?.isTypeOnly||(!clause?.name&&list?.elements?.length&&list.elements.every(e=>e.isTypeOnly))
        add(node,node.moduleSpecifier,onlyTypes?'type':'runtime',incoming?'import':'export')
      }
    }else if(ts.isImportEqualsDeclaration(node)&&ts.isExternalModuleReference(node.moduleReference)){
      add(node,node.moduleReference.expression,node.isTypeOnly?'type':'runtime','require')
    }else if(ts.isImportTypeNode(node)){
      add(node,node.argument.literal,'type','inline')
    }else if(ts.isCallExpression(node)){
      if(node.expression.kind===ts.SyntaxKind.ImportKeyword)add(node,node.arguments[0],'runtime','dynamic')
      if(ts.isIdentifier(node.expression)&&node.expression.text==='require')add(node,node.arguments[0],'runtime','require')
      if(ts.isPropertyAccessExpression(node.expression)&&node.expression.name.text==='glob'&&
         node.expression.expression.getText()==='import.meta')
        issues.push({file:name,line:lineOf(node),reason:'Unexpanded module glob'})
    }
    ts.forEachChild(node,visit)
  }
  visit(source)
  return {imports,issues,findings,meta:{name,lines:source.getLineAndCharacterOfPosition(source.getEnd()).line+1,sha256:createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex')}}
}

function graph(files,edges){
  const adj=new Map(Array.from(files.keys(),key=>[key,new Set()]))
  for(const {from,to} of edges)if(files.has(to))adj.get(from).add(to)
  return adj
}

function components(adj){
  const expanded=new Map(),low=new Map(),stack=[],pending=new Set(),result=[]
  function visit(name){
    const index=expanded.size
    expanded.set(name,index)
    low.set(name,index)
    pending.add(name)
    stack.push(name)
    for(const to of adj.get(name)){
      if(!expanded.has(to)){
        visit(to)
        low.set(name,Math.min(low.get(name),low.get(to)))
      }else if(pending.has(to))low.set(name,Math.min(low.get(name),expanded.get(to)))
    }
    if(index!==low.get(name))return
    const group=[]
    do {
      const item=stack.pop()
      pending.delete(item)
      group.push(item)
    }while(group.at(-1)!==name)
    if(group.length>1||adj.get(name).has(name))result.push(group.sort())
  }
  for(const name of adj.keys())if(!expanded.has(name))visit(name)
  return result
}

function reachable(adj,entry) {
  const visited=new Set([entry])
  for(const name of visited)for(const to of adj.get(name)??[])visited.add(to)
  return visited
}

export function analyze(files){
  const edges=[],issues=[],findings=[],sources=[]
  for(const name of [...files.keys()].sort()){
    const unit=scanFile(files,name,files.get(name))
    edges.push(...unit.imports)
    issues.push(...unit.issues)
    sources.push(unit.meta)
    findings.push(...unit.findings)
  }
  const runtime=edges.filter(e=>e.kind==='runtime')
  const runtimeGraph=graph(files,runtime)
  const allGraph=graph(files,edges)
  const cycles=components(runtimeGraph),cyclesIncludingTypes=components(allGraph)
  const used=reachable(allGraph,'src/main.ts')
  const detached=files.has('src/main.ts')?[...allGraph.keys()].filter(name=>!used.has(name)).sort():[]
  return {
    counts:{files:files.size,edges:edges.length,runtime:runtime.length,type:edges.length-runtime.length,
      dynamic:edges.filter(e=>e.form==='dynamic').length,external:edges.filter(e=>!files.has(e.to)).length},
    violations:boundaries(allGraph,edges,cycles,cyclesIncludingTypes,findings),
    issues,cycles,cyclesIncludingTypes,detached,sources,edges
  }
}


// Find one shortest witness path for each forbidden dependency.
function pathsFrom(adj,match){
  const paths=new Map()
  for(const file of adj.keys())if(match.test(file))paths.set(file,[file])
  for(const [file,path] of paths)for(const next of adj.get(file)){
    if(!paths.has(next))paths.set(next,[...path,next])
  }
  return paths
}
function boundaries(adj,edges,cycles,cyclesIncludingTypes,findings){
  const headless=pathsFrom(adj,pure)
  const low=pathsFrom(adj,lower)
  const errors=[]
  for(const group of cycles)errors.push({rule:'runtime-cycle',group})
  // Adding type edges may introduce a cycle or merge existing components.
  // Report the sorted group once when the runtime graph already contains it.
  const runtimeGroups=new Set(cycles.map(group=>group.join('\0')))
  for(const group of cyclesIncludingTypes){
    if(!runtimeGroups.has(group.join('\0')))errors.push({rule:'type-cycle',group})
  }
  for(const {from,line,to} of edges){
    function fail(rule,paths){
      errors.push({rule,file:from,line,path:[...(paths?.get(from)??[from]),to]})
    }
    if(low.has(from)&&to.startsWith('src/flex/playback/')&&!from.startsWith('src/flex/playback/'))
      fail('reverse-playback',low)
    if(headless.has(from)&&render.test(to)&&!render.test(from))fail('headless-view',headless)
    if(from.startsWith('src/flex/playback/')&&to.startsWith('src/ui/'))fail('player-ui')
  }
  for(const row of findings){
    if(row.rule==='browser-global'){
      if(!headless.has(row.file))continue
      errors.push({...row,path:headless.get(row.file)})
    }else errors.push(row)
  }
  return errors
}

function snapshot(ref) {
  const git=(args,options={})=>execFileSync('git',args,{...options,maxBuffer:64*1024*1024})
  const revision=git(['rev-parse','--verify','--end-of-options',ref+'^{commit}']).toString().trim()
  const names=git(['ls-tree','-r','-z','--name-only',revision,'src']).toString().split('\0').filter(x=>extensions.includes(posix.extname(x)))
  if(!names.includes('src/main.ts'))throw Error('No src/main.ts at '+revision)
  const data=git(['cat-file','--batch'],{input:names.map(name=>revision+':'+name+'\n').join('')})
  const files=new Map()
  let start=0
  for(const name of names) {
    const at=data.indexOf(10,start)
    const size=Number(data.toString('utf8',start,at).split(' ')[2])
    if(!(size>=0))throw Error('Cannot read '+name)
    files.set(name,data.toString('utf8',at+1,at+1+size))
    start=at+size+2
  }
  return {revision,files}
}

export function workspace(){
  const files=new Map()
  for(const path of ts.sys.readDirectory('src',extensions)){
    files.set(path.replaceAll('\\','/'),readFileSync(path,'utf8'))
  }
  if(!files.has('src/main.ts'))throw Error('Run the audit at the repository root')
  return files
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values:{ref,out}}=parseArgs({options:{ref:{type:'string'},out:{type:'string'}}})
  const {files,revision}=ref?snapshot(ref):{files:workspace()}
  const report={revision,...analyze(files)}
  if(out){
    mkdirSync(dirname(out),{recursive:true})
    writeFileSync(out,JSON.stringify(report,null,2)+'\n')
  }
  const {counts,cycles,cyclesIncludingTypes,detached,issues,violations}=report
  console.log({...counts,cycles:cycles.length,cyclesIncludingTypes:cyclesIncludingTypes.length,detached})
  for(const item of [...issues,...violations])console.error(JSON.stringify(item))
  if(issues.length||violations.length)process.exitCode=1
}
