import {replayQuery} from '../src/flex/playback/query.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { timelineBrowser } from '../src/flex/timeline/navigation.ts'
import { PlaybackClock } from '../src/flex/playback/clock.ts'
import { playbackOverlay } from '../src/ui/playbackPanel.ts'
import { setLocale } from '../src/i18n.ts'

// Timeline metadata only. No renderer, device or source program.
const stamp=412.06451
const annotation=(subject,evidence)=>({
  kind:'attach',at:stamp,label:'转挂',en:'Attach',
  differences:[{subject,evidence,code:'source.missing',detail:'没有来源',detailEn:'No source'}],
})
function fixture() {
  const cues=Array.from({length:3},(_,i)=>({
    start:300*i,end:300*(i+1),pause:false,events:[],
    command:{commandType:'test',id:'id-'+i,index:i,params:{},result:{}},
  }))
  cues[1].events=[annotation('sample-a','recorded'),annotation('sample-b','inferred')]
  return {title:'Fixture',duration:900,count:cues.length,cues,layout:{approximated:[],wares:new Map()},modules:{summary:()=>''}}
}

test('a difference groups at its exact phase, preserves other markers and leaves the clock running',()=>{
  const movie=fixture()
  movie.cues[1].events.push({...annotation('sample-c','recorded'),kind:'release',label:'松开',en:'Release'})
  movie.cues[1].events.push({kind:'other',at:stamp+1,label:'其他',en:'Other'})
  const copy=structuredClone(movie.cues)
  const clock=new PlaybackClock(movie), browser=timelineBrowser(movie)
  const {index}=browser
  assert.equal(index.events.length,3)
  assert.equal(index.events[2].priority,'normal')
  assert.equal(index.differences.length,2)
  assert.equal(index.project(340).markers[0].priority,'difference')
  for(const term of ['#2','source.missing','没有来源','No source','ID-1'])
    assert.equal(index.find('differences',term).length,2)
  assert.equal(index.find('differences','SAMPLE-B').length,1)
  const group=index.details(index.differences[0])
  assert.deepEqual(group.entries.map(e=>e.detail.subject),['sample-a','sample-b'])
  clock.play()
  clock.tick(10)
  browser.show('differences',0,group)
  browser.filter('inferred')
  assert.equal(browser.rows.length,1)
  assert.equal(browser.rows[0].at,stamp)
  clock.tick(610)
  assert.equal(clock.time,600)
  assert.equal(clock.playing,true)
  for(const ms of [900,stamp,stamp-1,0,stamp]) {
    clock.seek(ms)
    assert.equal(index.differences.length,2)
  }
  assert.deepEqual(movie.cues,copy)
  movie.cues[2].issue='stop'
  const rail=timelineBrowser(movie).index.project(1)
  assert.equal(rail.markers[0].priority,'error')
})

test('an alert in a dense group opens at the affected action without dropping earlier rows',()=>{
  const movie=fixture()
  movie.cues[0].events=Array.from({length:100},(_,i)=>({at:i,kind:'note',label:'标记',en:'Mark'}))
  const browser=timelineBrowser(movie)
  const [group]=browser.index.project(50).markers
  browser.show('events',0,group)
  assert.equal(browser.rows.length,101)
  assert.equal(browser.visible(3).at(-1).at,stamp)
  browser.scroll(-500)
  assert.equal(browser.visible(3)[0].at,0)
  browser.filter('sample-a')
  assert.equal(browser.rows.length,1)
  assert.equal(browser.rows[0].differences.length,2)
})

// Exercise the same HUD callbacks used for pointer, touch and accessible
// buttons. Collect hit targets only, without rendering or capturing images.
function controls(width,height) {
  const movie=fixture()
  const clock=new PlaybackClock(movie),browser=timelineBrowser(movie)
  const player={
    current:{query:replayQuery(movie,()=>clock.time,browser.index),clock,browser,movie},
    browse(lane,group) { if (lane) browser.show(lane,clock.time,group); else browser.close() },
    jump(at,dismiss) { clock.pause(); clock.seek(at); if (dismiss) browser.close() },
    scroll(n) { browser.scroll(n) },
  }
  function click(prefix) {
    const targets=[]
    playbackOverlay(player,{environment:'show'}, {},width,height,{
      box(){},surfaceBox(){},text(){},
      add(title,x,y,w,h,act){ targets.push({title,x,y,w,h,act}) },
    })
    const hit=targets.find(b=>b.title.startsWith(prefix))
    assert.ok(hit,'Missing '+prefix+' in '+targets.map(b=>b.title))
    assert.ok(hit.x>=0 && hit.y>=0 && hit.x+hit.w<=width && hit.y+hit.h<=height)
    const x=hit.x+hit.w/2, y=hit.y+hit.h/2
    assert.equal(targets.find(t=>x>=t.x && y>=t.y && x<t.x+t.w && y<t.y+t.h),hit)
    hit.act()
  }
  return {click,clock,browser}
}

for(const [width,height] of [[1440,900],[390,844],[844,390],[640,320]]) {
  test('timeline difference details, filters and exact jump at '+width+'×'+height,()=>{
    const {click,clock,browser}=controls(width,height)
    setLocale('zh-CN')
    click('查看差异 · 转挂')
    assert.equal(browser.rows.length,2)
    click('全部差异')
    assert.equal(browser.rows.length,1)
    click('关键事件')
    setLocale('en-US')
    click('Differences')
    click('Show differences #2')
    assert.equal(clock.time,0)
    assert.equal(browser.rows.length,2)
    browser.filter('sample-b')
    click('Jump to #2 · Inferred · sample-b · No source')
    assert.equal(clock.time,stamp)
    assert.equal(browser.open,width===1440)
    setLocale('zh-CN')
  })
}
