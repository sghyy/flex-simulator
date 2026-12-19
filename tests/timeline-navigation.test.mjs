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

test('numbered jumps preserve sparse groups, overlapping cue order and exact source boundaries',()=>{
  const movie=example(6)
  movie.cues[1].events=[]
  movie.cues[3].events.push({kind:'wide',at:movie.cues[5].start,label:'迟到',en:'Late'})
  const nav=navigationIndex(movie)
  for(const lane of ['commands','segments','events','differences']){
    for(const step of [0,1,2,3,4,5,6,7,100000000]){
      const rows=nav[lane].filter(row=>row.source===step-1)
      assert.deepEqual(nav.find(lane,' #0'+step+' '),rows)
      assert.deepEqual(nav.find(lane,String(step)),rows)
    }
  }
  assert.deepEqual(nav.find('events','#4').map(r=>r.kind),['mark','wide'])
  const group=nav.project(700).markers.find(g=>g.entries.some(r=>r.kind==='wide'))
  assert.deepEqual(nav.find('events','#4',group).map(r=>r.kind),['wide'])
})

test('text filters distinguish variable captions and labels with the same kind',()=>{
  const movie=example(6)
  const note=movie.cues[4].segments[1]
  note.label='过渡画面'
  note.en='Transition'
  movie.cues[2].command.params.location={slotName:'C17'}
  const nav=navigationIndex(movie)
  for(const word of ['过渡','TRANSITION','fade 过渡']){
    assert.deepEqual(nav.find('segments',word).map(e=>e.source),[4])
  }
  assert.deepEqual(nav.find('segments','渐变').map(e=>e.source),[0,1,2,3,5])
  assert.deepEqual(nav.find('segments','id-2 c17').map(e=>e.source),[2,2])
  assert.deepEqual(nav.find('commands','ID-2 C17').map(e=>e.source),[2])
})

test('incremental search recalculates after edits, numbered queries and group or lane changes',()=>{
  const movie=example(120), browser=timelineBrowser(movie)
  browser.show('commands',0)
  for(const word of ['Label','Label 1','Label 10','Label 1','Label 2','  LABEL 2  ','#1','#10','#100','not found']){
    browser.filter(word)
    const q=word.trim().toLowerCase()
    const rows=browser.index.commands.filter(r=>q.startsWith('#')?
      r.source===Number(q.slice(1))-1:r.label.toLowerCase().includes(q))
    assert.deepEqual(browser.rows,rows)
  }
  browser.filter('Label 11')
  assert.equal(browser.rows.length,11)
  browser.show('segments',0)
  assert.equal(browser.rows.length,22)
  browser.show('events',0,browser.index.project(360).markers[0])
  browser.filter('Label 11')
  assert.deepEqual(browser.rows.map(r=>r.source),[11])
  browser.close()
  browser.show('events',0)
  browser.filter('Label 11')
  assert.equal(browser.rows.length,11)
})

test('zoomed rails include both boundaries, exclude the prefix and preserve absolute timestamps',()=>{
  const movie=example(5000),nav=navigationIndex(movie)
  const from=nav.events[337].at,to=nav.events[402].at
  const overview=nav.project(346,true,from,to)
  assert.equal(overview.markers[0].fraction,0)
  assert.deepEqual(overview.markers.flatMap(m=>m.entries),nav.events.filter(e=>e.at>=from && e.at<=to))
  assert.ok(overview.ticks.every(x=>x>=4 && x<346))
  assert.notEqual(nav.project(346,true),overview)
  assert.deepEqual(nav.project(346,true,from,to),overview)
})

test('dense marker and tick projection matches a linear scan at pixel and timestamp boundaries',()=>{
  const movie=example(2700)
  const problem={code:'missing',subject:'test',detail:'无',detailEn:'None',evidence:'inferred'}
  movie.cues[10].events[0].at=movie.cues[11].start
  movie.cues[11].events[0].at=movie.cues[11].start
  movie.cues[11].events[0].differences=[problem]
  movie.cues[300].events[0].differences=[problem]
  movie.cues.at(-1).issue='end'
  const nav=navigationIndex(movie)
  const severity=['normal','pause','difference','error']
  for(const width of [1,4,17,36,71.54,104,320,746,2700,5400,10800,97200]){
    const size=Math.max(1,Math.floor(width))
    const scale=size/movie.duration
    const ticks=[], markers=[]
    for(const c of nav.commands){
      const px=c.at*scale
      if(px-(ticks.at(-1)??0)>=4 && px<size)ticks.push(px)
    }
    for(const e of nav.events){
      const px=e.at*scale
      let g=markers.at(-1)
      if(!g||px-g.fraction*size>=36){
        g={fraction:px/size,priority:'normal',entries:[]}
        markers.push(g)
      }
      g.entries.push(e)
      if(severity.indexOf(e.priority)>severity.indexOf(g.priority))g.priority=e.priority
    }
    assert.deepEqual(nav.project(width),{ticks,markers})
  }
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
