import assert from 'node:assert/strict'
import test from 'node:test'
import {Box3,BoxGeometry,Group,Mesh,MeshBasicMaterial,Vector3} from 'three'
import {obstruction,preview,shotSelector,shotSize} from '../src/world/replayFraming.ts'
import {labelLayout} from '../src/world/replayLabel.ts'
import {actionTitle} from '../src/flex/playback/actionTitle.ts'
import {navigationIndex} from '../src/flex/timeline/navigation.ts'
import {equipmentBounds} from '../src/flex/visual/target.ts'

test('preview samples in playback direction and respects stops, loop ends, seek previews and speed',()=>{
  const times=[]
  const action={actor:'tool',step:3}
  let next=action
  const query={
    getCurrentAction:()=>next,getHardwareId:()=>undefined,durationMs:5000,
    spaceAt:t=>{times.push(t);return {getAnchor:()=>[t,10,20],ids:()=>[]}},
  }
  const f={action,query,timeMs:2000,playing:true,speed:1}
  function sample(extra){
    times.length=0
    const points=preview({...f,...extra},p=>p)
    assert.ok(points.every((s,i)=>s.points[0].x===times[i]*.001))
    return times
  }
  assert.deepEqual(sample({}),[2228,2570])
  assert.deepEqual(sample({speed:8}),[2440,3100])
  const loop={start:1800,end:2300}
  assert.deepEqual(sample({loop,reversed:true}),[1920,1800])
  assert.deepEqual(sample({loop}),[2120,2300])
  assert.deepEqual(sample({loop,previewEnd:2100}),[2040,2100])
  assert.deepEqual(sample({playing:false}),[])
  for(next of [{...action,pause:true},{...action,step:5},{...action,actor:'other'},{...action,issue:'error'}])
    assert.deepEqual(sample({}),[])
})

test('a predicted obstruction can steer in advance but angle changes have a minimum hold',()=>{
  const base=new Vector3(.24,.27,.3),origin=new Vector3()
  const points=[new Vector3(.24,.05,-.25)]
  const clear={points,boxes:[]}
  const blocked={points,boxes:[new Box3(new Vector3(.21,.06,-.06),new Vector3(.28,.16,.01))]}
  const selector=shotSelector()
  for (const time of [0,100,200]) selector.choose(time,base,origin,clear,[blocked,blocked],false)
  assert.equal(selector.angle,'front')
  selector.choose(300,base,origin,clear,[blocked,blocked],false)
  assert.equal(selector.angle,'high')
  const overhead={points,boxes:[new Box3(new Vector3(.21,.18,-.06),new Vector3(.28,.32,.01))]}
  for (const time of [400,900,2000,2100,2300]) selector.choose(time,base,origin,overhead,[],false)
  assert.equal(selector.angle,'high')
  selector.choose(2400,base,origin,overhead,[],false)
  assert.equal(selector.angle,'front')
  const enclosing=new Box3().setFromCenterAndSize(points[0],new Vector3(.2,.2,.2))
  assert.equal(obstruction(base,{points,boxes:[enclosing]}),0)
})

test('equipment proxies use world transforms, ignore transparent and invisible parts and small trim',()=>{
  const group=new Group()
  group.position.set(1,2,3)
  group.name='reader'
  for (const flag of ['solid','hidden','glass','trim']) {
    const m=new Mesh(new BoxGeometry(.2,flag==='trim'?.01:.25,.12),new MeshBasicMaterial({transparent:flag==='glass'}))
    m.visible=flag!=='hidden'
    group.add(m)
  }
  const boxes=equipmentBounds(new Map([['id',group]]))
  assert.equal(boxes.length,1)
  assert.ok(boxes[0].getCenter(new Vector3()).equals(group.position))
})

test('a caption clears the second endpoint of a wide action',()=>{
  const base=labelLayout(1280,800,640,350,4)
  const avoid={x:base.left+120,y:base.upper+90}
  const next=labelLayout(1280,800,640,350,4,avoid)
  assert.ok(next.upper+next.h<avoid.y || next.upper>avoid.y)
})

test('one headline for a positioning pair, with original numbered commands retained',()=>{
  const first={kind:'moveToWell',actor:'x',subject:'part',well:'A',step:1,label:'移动',en:'Move'}
  const second={...first,kind:'pickUpTip',step:2,label:'取枪头',en:'Pick up tip'}
  const query={getAction:n=>[first,second][n-1]}
  const title=actionTitle(query,first)
  assert.deepEqual(title,{first:1,last:2,label:'取枪头',en:'Pick up tip'})
  assert.deepEqual(actionTitle(query,second),title)
  for (const change of [{actor:'y'},{subject:'y'},{well:'B'},{message:'Note'},{issue:'Error'},{pause:true},{conditional:true}]) {
    const q={getAction:()=>({...second,...change})}
    assert.equal(actionTitle(q,first).last,1)
  }
  const cues=[first,second].map((a,i)=>({start:i,end:i+1,command:{commandType:a.kind,params:{},result:{}}}))
  const nav=navigationIndex({cues,duration:2})
  assert.deepEqual(nav.commands.map(c=>c.en),['Move to well','Pick up tip'])
  assert.deepEqual(nav.commands.map(c=>c.kind),['moveToWell','pickUpTip'])
})

test('shot continuity spans approach, contact, short travel and a wait without chasing every phase',()=>{
  const size=shotSize()
  const at=(kind,t,span=.12,warning=false)=>size({
    action:{route:kind==='wait'?'clock':'motion'}, phase:{kind},
  },t,span,warning)
  assert.equal(at('xy',0,.25),'medium')
  assert.equal(at('xy',600,.25),'wide')
  assert.equal(at('down',800),'detail')
  assert.equal(at('seat',950),'detail')
  assert.equal(at('up',1000),'detail')
  assert.equal(at('xy',1800),'detail')
  assert.equal(at('hold',1920),'detail')
  assert.equal(at('wait',19000),'detail')
  assert.equal(at('seat',19100,.12,true),'alert')
  assert.equal(at('seat',19120),'detail')
  assert.equal(at('xy',19200,.4),'detail')
  assert.equal(at('xy',21700,.4),'wide')
})
