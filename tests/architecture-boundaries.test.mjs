import assert from 'node:assert/strict'
import test from 'node:test'
import {analyze} from '../scripts/audit-architecture.mjs'

// Feed in-memory TypeScript to the production checker. No source changes or
// test-specific layer exemptions are necessary for deliberate breakages.
function scan(entries) {
  const files=new Map(Object.entries(entries).map(([path,text])=>['src/'+path+'.ts',text]))
  const report=analyze(files)
  assert.deepEqual(report.issues,[])
  return report
}
const rules=report=>report.violations.map(v=>v.rule)

test('tracks static, lazy, inline type and export edges without counting comments or strings',()=>{
  const report=scan({
    main:"import './start'; export type {T} from './types.ts'; const c=import('./lazy.js'); type N = import('./types').T",
    start:"// import './unused.ts'\nconst info=\"require('./unused.ts')\"",
    types:"export type T={n:number}",
    lazy:"export {type T} from './types'",
    unused:"export const orphan=1",
  })
  assert.deepEqual(report.counts,{files:5,edges:5,runtime:2,type:3,dynamic:1,external:0})
  assert.deepEqual(report.detached,['src/unused.ts'])
  assert.deepEqual(rules(report),[])
})

test('runtime and mixed cycles fail without double-counting runtime components',()=>{
  const mixed=scan({
    main:"import { type T, run } from './stage'; export const value=run()",
    stage:"export const run=()=>1; export type T=typeof import('./main').value",
  })
  assert.equal(mixed.cyclesIncludingTypes.length,1)
  assert.deepEqual(rules(mixed),['type-cycle'])
  const runtime=scan({
    main:"import './bridge'; import './self'",
    bridge:"export * from './shelf'",
    shelf:"void import('./main')",
    self:"import './self'",
  })
  assert.deepEqual(rules(runtime),['runtime-cycle','runtime-cycle'])
  assert.ok(runtime.cycles.some(c=>c.length===3))
  assert.ok(runtime.cycles.some(c=>c.length===1))
})

test('pure type cycles, including self loops, fail without a runtime import',()=>{
  const report=scan({
    'a':"export type {B} from './b'; export type A=string",
    'b':"import type {A} from './a'; export type B={value:A}",
    'c':"export type C=string; type Alias=import('./c').C",
  })
  assert.deepEqual(report.cycles,[])
  assert.deepEqual(rules(report),['type-cycle','type-cycle'])
  assert.deepEqual(report.violations[0].group,['src/a.ts','src/b.ts'])
})

test('queries and observers stay usable without a renderer, including via shared helpers',()=>{
  for(const entry of ['query','observers']){
    const report=scan({
      ['flex/playback/'+entry]:"export type {Target} from '../../helper'; import('../../preview')",
      'helper':"export type {Object3D as Target} from 'three'",
      'preview':"export const canvas=document.createElement('canvas')",
    })
    assert.deepEqual(rules(report).sort(),['browser-global','headless-view'])
    assert.ok(report.violations.every(v=>v.path[0]==='src/flex/playback/'+entry+'.ts'))
  }
})

test('a shared barrel cannot hide a back-reference to file decoding, including types',()=>{
  const reverse=scan({
    'flex/motion/pose':"import type { Location } from '../../common'",
    'common/index':"export type {Location} from '../flex/playback/layout'",
    'flex/playback/layout':'export type Location=object',
  })
  assert.deepEqual(rules(reverse),['reverse-playback'])
  assert.deepEqual(reverse.violations[0].path,
    ['src/flex/motion/pose.ts','src/common/index.ts','src/flex/playback/layout.ts'])
})

test('pure replay and instance sampling reject direct and indirect renderer or DOM dependencies',()=>{
  const broken=scan({
    'flex/runtime/scene':"export * from '../../helpers/project'",
    'helpers/project':"export const f=()=>document.createElement('canvas')",
    'flex/playback/query':"import('./motionView')",
    'flex/playback/motionView':"import {Mesh} from 'three'",
    'flex/playback/timeline':"import type { Vector3 } from 'three'",
    'flex/sessions/access':"const now=globalThis.window.performance.now()",
    'flex/motion/rig':"import a = require('three/addons/controls/OrbitControls.js')",
  })
  assert.equal(rules(broken).filter(k=>k==='browser-global').length,2)
  assert.equal(rules(broken).filter(k=>k==='headless-view').length,3)
  assert.ok(broken.violations.some(row=>row.file==='src/helpers/project.ts'&&row.path[0]==='src/flex/runtime/scene.ts'))
  assert.deepEqual(rules(scan({
    'flex/playback/motionView':"import {Mesh} from 'three'; import {value} from './timeline'",
    'flex/playback/timeline':"export const value='document.createElement'",
    'flex/geometry/shell':"import {ExtrudeGeometry} from 'three'",
  })),[])
})

test('inspector is allowed only as a development-guarded lazy import',()=>{
  const check=main=>rules(scan({main,'dev/inspect':'export const x=1'}))
  assert.deepEqual(check("if(import.meta.env.DEV) void import('./dev/inspect')"),[])
  assert.deepEqual(check("import './dev/inspect'"),['development-import'])
  assert.deepEqual(check("if(enabled) import('./dev/inspect')"),['development-import'])
  assert.deepEqual(check("if(import.meta.env.DEV){}else import('./dev/inspect')"),['development-import'])
})

test('decoding strategy strings belong to the adapter and the player must not require a HUD',()=>{
  const report=scan({
    'flex/playback/motion':"const manual=p.strategy==='manualMoveWithPause'",
    'flex/motion/actions':"const manual=p.strategy==='manualMoveWithoutPause'",
    'flex/playback/player':"import type {Menu} from '../../ui/hud'",
    'ui/hud':'export type Menu={}',
  })
  assert.deepEqual(rules(report),['player-ui','record-strategy'])
})

test('UI, projections and navigation use display facts, including when raw fields are destructured',()=>{
  const report=scan({
    'ui/overlay':"const v=cue.command?.params.message; const {result:r}=cue.command",
    'flex/playback/modulesView':"const item=cue.command; const offset=item['result'].offset",
    'flex/timeline/navigation':"const {command:{params:p,result:r}}=cue",
    'dev/inspect':"function f(c:AnalysisCommand) { return c.result }",
    'flex/display/history':"const status=run.result; const text=cue.command.commandType",
    'world/camera':"const result = check.result()",
    'flex/playback/semantics':"const {params:p,result:r}=cue.command",
  })
  assert.deepEqual(rules(report),Array(6).fill('presentation-payload'))
})

test('unsupported imports and syntax errors cannot silently yield a clean graph',()=>{
  const report=analyze(new Map([['src/main.ts',"import './missing'; import(folder); import.meta.glob('./**/*.ts'); const a = ;"]]))
  assert.ok(report.issues.some(x=>x.reason.includes('Cannot resolve')))
  assert.ok(report.issues.some(x=>x.reason.includes('Non-literal')))
  assert.ok(report.issues.some(x=>x.reason.includes('module glob')))
  assert.ok(report.issues.some(x=>x.reason.includes('Expression expected')))
})

test('new observers, camera previews, queries and motion consume decoded facts',()=>{
  const report=scan({
    'flex/playback/observers':"const addr=event.command['params']",
    'flex/playback/query':"const {command:input}=cue; const value=input.result",
    'dev/replayDemo':"const {params:{labwareId}}=cue.command",
    'flex/motion/controls':"const type=msg.commandType; const {params}=msg",
    'flex/playback/director':"const id=cue.command.id; const focus=frame.focus",
  })
  assert.deepEqual(rules(report).sort(),[
    'presentation-payload','presentation-payload','presentation-payload','record-command','record-payload',
  ])
})
