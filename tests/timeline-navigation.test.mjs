import assert from 'node:assert/strict'
import test from 'node:test'
import { PlaybackClock } from '../src/flex/playback/clock.ts'
import { navigationIndex, timelineBrowser } from '../src/flex/timeline/navigation.ts'

function example(count) {
  const cues=Array.from({length:count},(_,i)=>{
    const start=i*275.125, end=start+275.125
    return {
      start,end,pause:i===10,
      command:{id:'id-'+i,index:i,commandType:i===10?'pause':'comment',params:{message:'Label '+i},result:{}},
      segments:[
        {start,end:start+12,kind:'hold',label:'定格',en:'Hold'},
        {start:start+12,end,kind:'fade',label:'渐变',en:'Fade'},
      ],
      events:[{at:start+12,kind:'mark',label:'标记',en:'Marker'}],
    }
  })
  return {duration:cues.at(-1).end,cues}
}

test('long recordings keep every source, segment and event in a bounded overview',()=>{
  const recording=example(5000)
  const nav=navigationIndex(recording)
  for (const width of [310,712,390,446]) {
    const rail=nav.project(width)
    assert.equal(nav.project(width),rail)
    assert.ok(rail.ticks.length<=width/4)
    assert.ok(rail.markers.length<=width/36+1)
    assert.deepEqual(rail.markers.flatMap(m=>m.entries),nav.events)
    assert.deepEqual(rail.markers.flatMap(m=>m.entries.map(e=>e.source)),recording.cues.map(c=>c.command.index))
    assert.equal(rail.markers[0].priority,'pause')
  }
  assert.equal(nav.find('commands','#1024')[0].source,1023)
  assert.equal(nav.find('commands','Pause')[0].source,10)
  assert.equal(nav.find('commands','等待继续').length,0)
  assert.equal(nav.find('commands','ID-4999')[0].source,4999)
  assert.equal(nav.find('events','标记').length,5000)
  assert.equal(nav.find('segments','渐变').length,5000)
  assert.equal(nav.find('segments','fade').length,5000)
  assert.equal(nav.find('segments','#3').length,2)
  assert.equal(nav.find('events','#__proto__').length,0)
})

test('opening a cluster or filtering a virtual window never changes time',()=>{
  const movie=example(2000)
  const clock=new PlaybackClock(movie), browser=timelineBrowser(movie)
  const t=movie.cues[548].start
  clock.seek(t)
  browser.show('commands',t)
  assert.equal(browser.visible(5)[2].source,548)
  browser.scroll(3000)
  assert.equal(browser.visible(7).at(-1).source,1999)
  browser.scroll(-4000)
  assert.equal(browser.visible(8)[0].source,0)
  const group=browser.index.project(330).markers[3]
  browser.show('events',t,group)
  assert.ok(group.entries.length>100)
  assert.deepEqual(browser.visible(3),group.entries.slice(0,3))
  browser.filter('#'+(group.entries[25].source+1))
  assert.deepEqual(browser.visible(2),[group.entries[25]])
  browser.filter('absent')
  assert.deepEqual(browser.visible(10),[])
  browser.close()
  browser.show('segments',t)
  assert.equal(browser.group,undefined)
  assert.equal(browser.query,'')
  assert.equal(browser.rows.length,4000)
  assert.equal(clock.time,t)
  assert.equal(clock.playing,false)
})

test('seek, hover and exact sub-segment jumps agree at boundaries and stop at a failed cue',()=>{
  const movie=example(26)
  movie.cues.push({start:movie.duration,end:movie.duration,issue:'stop',command:{commandType:'unknown',params:{},result:{}}})
  const clock=new PlaybackClock(movie), nav=navigationIndex(movie)
  for(const [i,cue] of movie.cues.entries()) {
    assert.equal(clock.indexAt(cue.start),i)
    assert.equal(clock.indexAt(cue.start-0.0001),Math.max(0,i-1))
    clock.seek(cue.start)
    assert.equal(clock.index,i)
    if(cue.issue)continue
    const next=nav.adjacent('segments',cue.start,1)
    assert.equal(next.at,cue.start+12)
    assert.equal(nav.active(next.at-0.0001).kind,'hold')
    assert.equal(nav.active(next.at),next)
    assert.equal(nav.adjacent('segments',next.at,-1).at,cue.start)
  }
  assert.equal(nav.events.at(-1).priority,'error')
  assert.equal(nav.project(320).markers.at(-1).priority,'error')
  assert.equal(clock.cue.issue,'stop')
  assert.equal(nav.active(movie.duration),undefined)
})
