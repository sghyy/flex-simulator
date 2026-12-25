// Offline display regression only. Never write patched recordings. Use the
// original manifest, a deterministic edit descriptor and a seed to reproduce.
// node --experimental-strip-types scripts/audit-damage.mjs --manifest <file>
//   [--out <directory>] [--python <pinned-python> --source <10.1.0-source>]
import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {PlaybackClock} from '../src/flex/playback/clock.ts'
import {makeRecording} from '../src/flex/playback/timeline.ts'

const defaultSeed=0x01510001
const sample='b9f573716936bf7d8a816d8f05297ea0dcc26323e84feef5fc341a79fdcb48b0'
const lids='90ff65dc72232724e3cec5cca5e67143102c628dcc085fdeb0b9976cf6a0f8f5'
const hash=raw=>createHash('sha256').update(raw).digest('hex')
const parse=raw=>JSON.parse(raw.toString().replace(/^\uFEFF/,''))
const fail=msg=>{throw Error(msg)}

function load(manifest){
  const seen=new Set()
  return parse(readFileSync(manifest)).cases.map(row=>{
    const bytes=readFileSync(resolve(dirname(manifest),row.file))
    if(hash(bytes)!==row.sha256||seen.has(row.sha256))fail('Invalid or repeated manifest digest: '+row.name)
    seen.add(row.sha256)
    const raw=parse(bytes)
    const data=[raw,raw.data,raw.analysis].find(d=>Array.isArray(d?.commands))
    if(!data||data.commands.length!==row.steps)fail('Manifest step mismatch: '+row.name)
    return {name:row.name,sha256:row.sha256,stop:row.stop?.step,data}
  })
}

// Keep mutations isolated from both the originals and the surrounding source
// index. Paths are internal constants, never supplied by imported JSON.
export function altered(original,{path,op,value}){
  const copy=structuredClone(original)
  const parent=path.slice(0,-1).reduce((node,k)=>node[k],copy), k=path.at(-1)
  if(op==='swap')[parent[k],parent[value]]=[parent[value],parent[k]]
  else if(op==='remove')parent.splice(k,1)
  else if(op==='omit'){
    if(!Object.hasOwn(parent,k))fail('No field to delete: '+path.join('.'))
    delete parent[k]
  }else if(op==='replace')parent[k]=value
  else fail('Unknown edit')
  return copy
}

const edit=(category,expected,path,value,op=value===undefined?'omit':'replace')=>
  ({category,expected,path,value,op})
const field=(code,n,key,value,expected=n)=>edit(code,expected,['commands',n-1,...key.split('.')],value)

function targeted({sha256,data}){
  // Also use a CLI file whose original *whole* serialization validates.
  // Removing a movement leaves legal rows but contradicts the next source.
  if(sha256===lids)return [
    edit('missing-transfer',9,['commands',8],undefined,'remove'),
    field('missing-strategy',9,'params.strategy'),
    field('omit-optional-offset',9,'params.pickUpOffset',undefined,'complete'),
  ]
  if(sha256!==sample)return []
  const id=data.commands[28].params.labwareId
  const departed=data.commands[442].params.labwareId
  return [
    field('missing-strategy',29,'params.strategy'),
    field('missing-labware-id',29,'params.labwareId'),
    field('missing-destination',29,'params.newLocation'),
    field('invalid-strategy',29,'params.strategy','unrecognized'),
    field('invalid-location',29,'params.newLocation',{}),
    field('invalid-offset',29,'params.dropOffset',{x:'Infinity',y:0,z:0}),
    field('cycle',29,'params.newLocation',{labwareId:id}),
    field('missing-parent',29,'params.newLocation',{labwareId:'absent'}),
    field('occupied-slot',29,'params.newLocation',{slotName:'D2'}),
    field('duplicate-object',21,'result.labwareId',id),
    field('missing-object',29,'params.labwareId','absent'),
    field('unknown-declaration',22,'params.labwareId','absent'),
    field('unknown-well-owner',116,'params.labwareId','absent'),
    field('off-deck-object',445,'params.labwareId',departed),
    field('off-deck-gripper',459,'params.strategy','usingGripper'),
    field('invalid-status',29,'status','failed'),
    field('unknown-command',29,'commandType','unrecognized'),
    edit('missing-object-body',29,['commands',28],null),
    // A deleted movement is observable only when a remaining record
    // contradicts its source. Original #31 then becomes the new #30.
    edit('missing-transfer',30,['commands',28],undefined,'remove'),
    edit('missing-declaration',21,['commands',19],undefined,'remove'),
    edit('swapped-transfer',29,['commands',28],30,'swap'),
    edit('unrelated-comment','complete',['commands',27],undefined,'remove'),
    field('manual-return',459,'params.strategy','manualMoveWithoutPause','complete'),
  ]
}

function candidates({data,stop}){
  const rows=[
    edit('missing-commands','reject',['commands']),
    edit('empty-commands','reject',['commands'],[]),
    edit('invalid-list','reject',['commands'],{}),
    edit('failed-analysis','reject',['result'],'not-ok'),
  ]
  const same=stop??'complete'
  for(const k of ['metadata','files','commandAnnotations','createdAt','config','commandPreconditions'])
    if(Object.hasOwn(data,k))rows.push(edit('omit-file-annotation',same,[k]))
  for(const [i,c] of data.commands.entries()){
    const n=i+1
    if(stop&&n>=stop)break
    rows.push(edit('missing-object-body',n,['commands',i],null),
      field('invalid-status',n,'status','failed'),field('unknown-command',n,'commandType','unrecognized'),
      field('missing-command-type',n,'commandType'))
    for(const k of ['commandAnnotationIds','notes','createdAt','startedAt','completedAt'])
      if(Object.hasOwn(c,k))rows.push(field('omit-annotation',n,k,undefined,same))
    if(c.commandType==='moveLabware'){
      for(const k of ['strategy','labwareId','newLocation'])
        rows.push(field('omit-transfer-field',n,'params.'+k))
      for(const k of ['pickUpOffset','dropOffset'])
        if(Object.hasOwn(c.params,k))rows.push(field('omit-optional-offset',n,'params.'+k,undefined,same))
      rows.push(field('missing-object',n,'params.labwareId','absent'),
        field('missing-parent',n,'params.newLocation',{labwareId:'absent'}),
        field('invalid-strategy',n,'params.strategy','unrecognized'),
        field('invalid-location',n,'params.newLocation',{}),
        field('invalid-offset',n,'params.dropOffset',{x:'Infinity',y:0,z:0}))
    }
    if(c.commandType==='waitForDuration'){
      for(const value of [undefined,-1,'not-a-duration',null])
        rows.push(field('invalid-duration',n,'params.seconds',value))
    }
    if(c.commandType==='comment'&&!stop&&data.commands.length>1)
      rows.push(edit('unrelated-comment','complete',['commands',i],undefined,'remove'))
  }
  return rows
}

export function variants(originals,count=540,seed=defaultSeed){
  if(!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)
    fail('Expected a positive count and a 32-bit seed')
  let state=seed
  const next=n=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(state/4294967296*n)}
  function shuffle(rows){
    for(let n=rows.length;n>1;n--){
      const i=next(n)
      ;[rows[i],rows[n-1]]=[rows[n-1],rows[i]]
    }
    return rows
  }
  const out=[],pools=[],transfers=[],seen=new Set()
  const key=(sha,row)=>JSON.stringify([sha,row.path,row.op,row.value])
  for(const source of originals){
    const sha=source.sha256
    for(const row of targeted(source)){
      seen.add(key(sha,row))
      out.push({...row,sha256:sha,group:'directed'})
    }
    const rows=candidates(source).filter(row=>!seen.has(key(sha,row)))
    const movement=rows.filter(r=>r.path[0]==='commands'&&r.path[2]==='params'&&
      source.data.commands[r.path[1]].commandType==='moveLabware')
    if(movement.length)transfers.push({sha,rows:shuffle(movement)})
    const groups=new Map()
    for(const row of rows){
      if(!groups.has(row.category))groups.set(row.category,[])
      groups.get(row.category).push(row)
    }
    // Stratify by file and failure category. The two longest files must
    // not dominate random coverage simply by containing more commands.
    const byKind=[...groups.values()].map(shuffle)
    const ordered=[]
    while(ordered.length<rows.length)for(const group of shuffle(byKind))if(group.length)ordered.push(group.pop())
    pools.push({sha,rows:ordered.reverse()})
  }
  function take(sources,wanted){
    let taken=0
    while(taken<wanted){
      const last=taken
      for(const pool of shuffle(sources)){
        if(taken===wanted)break
        while(pool.rows.length){
          const row=pool.rows.pop()
          const k=key(pool.sha,row)
          if(seen.has(k))continue
          seen.add(k)
          out.push({...row,sha256:pool.sha,group:'random'})
          taken++
          break
        }
      }
      if(last===taken)break
    }
    return taken
  }
  // Reserve a quarter for movement fields, then sample across all inputs.
  const remaining=count-take(transfers,Math.floor(count/4))
  if(take(pools,remaining)<remaining)fail('Too few distinct mutations for the requested count')
  return out.map((row,i)=>({...row,id:'edit-'+String(i+1).padStart(4,'0')}))
}

// The end of a rejected cue must be the last playable boundary. Seeking
// through or back to it cannot materialize a later event or command.
export function observe(data){
  let movie
  try{
    movie=makeRecording(data)
  }catch(error){
    if(error?.constructor!==Error)throw error
    const reason=error.message
    return {outcome:/^#1\b/.test(reason)?1:'reject',reason,played:0}
  }
  const last=movie.cues.at(-1)
  const outcome=last.issue?last.command.index+1:'complete'
  if(movie.finish && (last.issue||movie.finish.start!==last.end||movie.finish.end<last.end||
    Object.values(movie.motion.sample(movie.duration).pose).some(x=>x!==0)))fail('Invalid post-run home')
  if(!Number.isFinite(movie.duration)||movie.duration!==(movie.finish?.end??last.end)||
    (last.issue && (last.start!==last.end||last.events?.length||last.segments?.length))||
    movie.cues.length!==(last.issue?outcome:data.commands.length))fail('Invalid prefix boundary')
  const clock=new PlaybackClock(movie)
  clock.seek(movie.duration+1)
  if(clock.time!==movie.duration||clock.index!==movie.cues.length-1)fail('Seek went beyond prefix')
  const read=()=>{
    const {pose,objects}=movie.motion.sample(clock.time)
    if(!Object.values(pose).every(Number.isFinite)||
      [...objects.values()].some(o=>!o.position.every(Number.isFinite)))fail('Invalid end pose')
    return JSON.stringify([pose,[...objects].map(([id,o])=>[id,o.parentId,o.slot,o.position,o.offDeck])])
  }
  const end=read()
  clock.seek(0)
  read()
  clock.seek(movie.duration)
  if(end!==read())fail('Prefix changed after rewind')
  return {outcome,reason:last.issue,played:movie.cues.length-Number(!!last.issue)}
}

function streamValidator(python,source){
  const script=fileURLToPath(new URL('../tools/upstream/replay_validation.py',import.meta.url))
  const proc=spawn(python,['-B','-X','utf8',script,'--source',source],{stdio:['pipe','pipe','inherit']})
  let failure
  proc.stdin.on('error',error=>{failure??=error})
  const done=once(proc,'close').catch(error=>{failure??=error})
  let text=''
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data',chunk=>{text+=chunk})
  return {
    async send(id,sha256,data){
      if(failure)throw failure
      const line=JSON.stringify({id,sha256,json:JSON.stringify(data)})+'\n'
      if(!proc.stdin.write(line)){
        await Promise.race([once(proc.stdin,'drain'),done])
        if(failure)throw failure
      }
    },
    async close(){
      proc.stdin.end()
      const result=await done
      if(failure)throw failure
      const [code]=result
      if(code!==0)fail('Official validation did not finish: '+code)
      const [env,...reports]=text.trim().split(/\r?\n/).map(line=>JSON.parse(line))
      return {...env,reports}
    },
  }
}

const tally=(rows,key)=>{
  const values={}
  for(const row of rows){
    const label=key(row)
    values[label]=(values[label]??0)+1
  }
  return values
}

export async function auditDamage({manifest,count=540,seed=defaultSeed,python,source}){
  if(!manifest)fail('Missing --manifest')
  if(Boolean(python)!==Boolean(source))fail('Use --python and --source together')
  const files=load(manifest)
  const edits=variants(files,count,seed)
  const input=new Map(files.map(f=>[f.sha256,f.data]))
  const baseline=files.map(({name,sha256,stop})=>({name,sha256,id:'original',expected:stop??'complete'}))
  const rows=[...baseline,...edits]
  const validator=python?streamValidator(python,source):undefined
  let official
  try{
    for(const row of rows){
      const original=input.get(row.sha256)
      const data=row.id==='original'?original:altered(original,row)
      await validator?.send(row.id,row.sha256,data)
      try{Object.assign(row,observe(data))}
      catch(e){row.outcome='exception';row.reason=String(e)}
    }
  }finally{official=await validator?.close()}
  if(official){
    if(rows.length!==official.reports.length)fail('Incomplete adapter report')
    for(const [i,entry] of official.reports.entries()){
      const row=rows[i]
      if(row.sha256!==entry.sha256||row.id!==entry.id)fail('Mismatched validation row')
      row.official={model:entry.model,valid:entry.file.valid,commandValid:entry.commands?.valid??null,
        errors:entry.file.errors,newErrors:row.id==='original'?undefined:entry.file.newErrors}
    }
  }
  const failures=rows.filter(row=>row.outcome!==row.expected)
  const summary={
    seed,files:files.length,mutatedFiles:new Set(edits.map(row=>row.sha256)).size,
    directed:edits.length-count,random:count,mutations:edits.length,
    categories:tally(edits,r=>r.category),
    outcomes:tally(edits,r=>typeof r.outcome==='number'?'stop':r.outcome),
    stoppedAtFirst:edits.filter(r=>r.outcome===1).length,
    failures:failures.length,
  }
  if(official)summary.official={
    baseline:tally(baseline,r=>r.official.model+(r.official.valid?'.valid':'.invalid')),
    baselineCommands:tally(baseline,r=>String(r.official.commandValid)),
    variants:tally(edits,r=>r.official.newErrors?'additionalErrors':r.official.valid?'valid':'preexistingErrors'),
    validButStopped:edits.filter(r=>r.official.valid&&typeof r.outcome==='number').length,
  }
  return {summary,baseline,edits,failures,official}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values:{manifest,out,python,source,count,seed}}=parseArgs({options:{
    manifest:{type:'string'},out:{type:'string'},python:{type:'string'},source:{type:'string'},
    count:{type:'string'},seed:{type:'string'},
  }})
  const {official,...report}=await auditDamage({manifest,python,source,count:Number(count??540),seed:Number(seed??defaultSeed)})
  if(out){
    mkdirSync(out,{recursive:true})
    const save=(name,data)=>writeFileSync(resolve(out,name),JSON.stringify(data,null,2)+'\n')
    save('damage.json',report)
    if(official)save('official.json',official)
  }
  console.log(report.summary)
  if(report.failures.length){
    console.error(report.failures.slice(0,4))
    process.exitCode=1
  }
}
