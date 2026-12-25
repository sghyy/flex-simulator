// Offline evaluation only. Inputs contain elapsed times, not device commands.
// Never fit a model or change a playback duration from the validation set.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import baseline from '../src/flex/baseline.json' with {type:'json'}

function summarize(errors){
  const absolute=errors.map(Math.abs).sort((a,b)=>a-b)
  const mean=values=>values.reduce((a,b)=>a+b,0)/values.length
  const quantile=q=>absolute[Math.ceil(q*absolute.length)-1]
  return {n:errors.length,biasMs:mean(errors),maeMs:mean(absolute),p50Ms:quantile(.5),p95Ms:quantile(.95)}
}

export function compareTiming(movie,reference){
  assert.equal(reference.robotSoftware,baseline.robotSoftwareVersion,'Check robot software version')
  assert.equal(reference.sourceCommit,baseline.sourceCommit,'Check source revision')
  assert.equal(reference.steps.length,movie.count,'Expected one elapsed interval for every command')
  assert.ok(movie.finish,'Only complete normal runs are comparable')
  assert.equal(reference.excludesOperatorTime,true,'Remove operator pauses before comparison')
  const byType=new Map(),errors=[]
  let maxDriftMs=0,actual=0
  function elapsed(ms){
    assert.ok(Number.isFinite(ms)&&ms>=0,'Invalid elapsed time')
    return ms
  }
  for(const [i,c] of movie.cues.entries()){
    const row=reference.steps[i]
    assert.equal(row.id,c.command.id,'Command ID mismatch at step '+(i+1))
    assert.equal(row.type,c.command.commandType,'Command type mismatch at step '+(i+1))
    const ms=elapsed(row.ms)
    actual+=ms
    const error=c.cost.end-c.cost.start-ms
    errors.push(error)
    const group=byType.get(row.type)??[]
    group.push(error)
    byType.set(row.type,group)
    maxDriftMs=Math.max(maxDriftMs,Math.abs(c.cost.end-actual))
  }
  const finishErrorMs=movie.estimate.finishMs-elapsed(reference.finishMs)
  const totalErrorMs=movie.estimate.duration-actual-reference.finishMs
  return {complete:movie.estimate.complete,unresolved:movie.estimate.unresolved,
    commandErrorMs:movie.estimate.commandMs-actual,finishErrorMs,totalErrorMs,
    maxDriftMs:Math.max(maxDriftMs,Math.abs(totalErrorMs)),
    steps:summarize(errors),byType:Object.fromEntries(Array.from(byType,([k,v])=>[k,summarize(v)]))}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const read=path=>JSON.parse(readFileSync(path,'utf8'))
  const [analysis,reference]=process.argv.slice(2)
  assert.ok(analysis&&reference,'Expected analysis and de-identified timing reference paths')
  console.log(JSON.stringify(compareTiming(makeRecording(read(analysis)),read(reference)),null,2))
}
