import {replayQuery} from '../src/flex/playback/query.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRecording} from '../src/flex/playback/timeline.ts'
import {navigationIndex} from '../src/flex/timeline/navigation.ts'
import {replayReport} from '../src/flex/playback/report.ts'
import {playbackOverlay} from '../src/ui/playbackPanel.ts'
import {setLocale} from '../src/i18n.ts'
import {PlaybackClock} from '../src/flex/playback/clock.ts'

const note={commandType:'comment',status:'succeeded',params:{message:'private body'}}
const file={commands:[note,{commandType:'calibration/calibrateModule',result:{}},
  {commandType:'pause',result:{}},{commandType:'unrecognized',result:{}},note]}
const movie=makeRecording(file)
const index=navigationIndex(movie)
const report=replayReport(movie,index)
test('report counts the playable prefix only and never exports raw source commands',()=>{
  assert.equal(report.playable,3)
  assert.equal(report.unvisited,1)
  assert.equal(report.stop.step,4)
  assert.equal(report.pauses,1)
  assert.equal(report.markers,1)
  assert.equal(report.stop.atMs,movie.duration)
  assert.equal(report.types.length,3)
  assert.equal(report.timing.state,3)
  assert.ok(!JSON.stringify(report).includes('private body'))
  assert.throws(()=>makeRecording(report))
  assert.deepEqual(replayReport(movie,index),report)
})

test('exact route, timing and name filters do not poison free text or step caches',()=>{
  const rows=q=>index.find('commands',q).map(r=>r.source)
  assert.deepEqual(rows('mode:marker'),[1])
  assert.deepEqual(rows('type:PAUSE'),[2])
  assert.deepEqual(rows('timing:state'),[0,1,2])
  assert.deepEqual(rows('type:unrecognized'),[3])
  assert.deepEqual(rows('#1'),[0])
  assert.deepEqual(rows('private'),[0])
  assert.deepEqual(rows('type:unknown'),[])
  assert.deepEqual(rows('Private Body'),[0])
})

test('grouped events keep their local timestamp, subject and actual detail count',()=>{
  const event={at:10,kind:'attach',differences:[{subject:'display-id',code:'one'},{subject:'display-b',code:'two'}]}
  const augmented={...movie,cues:[{...movie.cues[0],events:[event]},...movie.cues.slice(1)]}
  const result=replayReport(augmented,navigationIndex(augmented))
  assert.equal(result.differences.length,1)
  assert.equal(result.differenceItems,2)
  assert.equal(result.differences[0].atMs,10)
  assert.equal(result.differences[0].details[1].subject,'display-b')
})

for(const [width,height] of [[1440,900],[390,844],[844,390],[640,320],[320,568]]){
  test('report controls stay reachable without covering playback targets '+width+'x'+height,()=>{
    setLocale('zh-CN')
    const buttons=[]
    const clock=new PlaybackClock(movie)
    const player={current:{query:replayQuery(movie,()=>clock.time,index),movie,clock,browser:{index,open:false}},report,
      jump:at=>clock.seek(at)}
    playbackOverlay(player,{environment:'show',index:0},{},width,height,{
      surfaceBox(){},box(){},text(){},add(title,x,y,w,h,act){buttons.push({title,x,y,w,h,act})}
    })
    for (const key of ['导出回放报告','关闭报告','查看仅终点记录','查看仅事件记录','定位停止步骤']){
      const hit=buttons.find(row=>row.title===key)
      assert.ok(hit && hit.x>=0 && hit.y>=0 && hit.x+hit.w<=width && hit.y+hit.h<=height,key)
      const x=hit.x+hit.w/2,y=hit.y+hit.h/2
      assert.deepEqual(buttons.filter(b=>x>=b.x && x<b.x+b.w && y>=b.y && y<b.y+b.h).map(b=>b.title),[key])
      if(key==='定位停止步骤')hit.act()
    }
    assert.equal(clock.time,report.stop.atMs)
  })
}
