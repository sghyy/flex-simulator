import {replayQuery} from '../src/flex/playback/query.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPreferences } from '../src/settings.ts'
import { setLocale } from '../src/i18n.ts'
import { timelineBrowser } from '../src/flex/timeline/navigation.ts'
import { PlaybackClock } from '../src/flex/playback/clock.ts'
import { playbackOverlay } from '../src/ui/playbackPanel.ts'

const defaults = { replayDiagnostics:true, replaySceneHints:true, replayMarkers:true, liquidInspection:false }
function preferences() {
  const cache=new Map()
  const store={getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v)}
  const caps={hdr:true,samples:[2,4],maxSize:8192,nativeSamples:4,maxAnisotropy:16,limited:false}
  return createPreferences('web',caps,{width:1280,height:800,dpr:1},()=>{},()=>{},'zh-CN',()=>store)
}
test('old settings acquire display defaults and malformed display fields are rejected atomically',()=>{
  const p=preferences()
  const old=JSON.parse(p.exportJSON())
  for(const key of Object.keys(defaults))delete old.settings.general[key]
  const flipped=Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,!v]))
  p.setGeneral(flipped)
  p.save()
  p.importJSON(JSON.stringify(old))
  for(const [key,value] of Object.entries(defaults)){
    assert.equal(p.getSettings().general[key],value)
    assert.throws(()=>p.setGeneral({[key]:1}))
    assert.equal(p.getSettings().general[key],value)
  }
  assert.ok(p.load())
  for(const [key,value] of Object.entries(flipped))assert.equal(p.getSettings().general[key],value)
})

// Presentation metadata only. Each timing interval has a different UI role.
function movieFixture(){
  const cues=['fake','aspirateInPlace','note','note'].map((commandType,i)=>({
    command:{commandType,index:i,params:{},result:{}},start:i*1000,end:i*1000+1000,
    pause:i===2,issue:i===3?'fixture stop':undefined,events:[],
  }))
  function event(kind,at,code,severity){
    return {kind,at,label:'标注',en:'Notice',differences:[{
      code,severity,subject:'preview',evidence:'inferred',detail:'仅作示意',detailEn:'Illustration',
    }]}
  }
  cues[0].events.push(event('attach',123,'tip-extra','warning'))
  cues[1].events.push(event('diagnostic',1211.75,'liquid-shortage','info'))
  cues[1].stroke={start:1200,end:1800,estimated:true}
  cues[1].segments=[{kind:'demo',label:'动作段',en:'Example segment',start:1200,end:1800}]
  cues[2].events.push(event('diagnostic',2000,'carry.placement','error'))
  return {title:'Preview',count:4,duration:4000,cues,layout:{approximated:[],wares:new Map()},modules:{summary:()=>''}}
}
test('masking does not erase timing boundaries, pauses, failures or report evidence',()=>{
  const movie=movieFixture(), snapshot=structuredClone(movie.cues)
  const browser=timelineBrowser(movie),{index}=browser
  const rail=index.project(640)
  const hidden=index.project(640,false)
  assert.strictEqual(index.project(640,false),hidden)
  assert.deepEqual(hidden.ticks,rail.ticks)
  assert.deepEqual(hidden.markers.map(m=>m.priority),['normal','pause','error'])
  assert.equal(hidden.markers[0].entries[0].kind,'attach')
  browser.setMarkers(false)
  browser.show('events',0)
  browser.filter('preview')
  assert.equal(browser.rows.length,0)
  browser.show('commands',0)
  browser.filter('#2')
  assert.equal(browser.rows[0].priority,'normal')
  assert.equal(index.differences.length,3)
  assert.deepEqual(index.project(640),rail)
  assert.deepEqual(movie.cues,snapshot)
})
test('localized names, detailed reasons and category filters retain exact fractional timestamps',()=>{
  const browser=timelineBrowser(movieFixture())
  const {index}=browser
  assert.equal(index.find('segments','原位吸液').length,1)
  assert.equal(index.find('segments','Example').length,1)
  for(const q of ['code:liquid-shortage','severity:info']) {
    const rows=index.find('differences',q)
    assert.equal(rows.length,1)
    assert.equal(rows[0].at,1211.75)
    assert.equal(index.find('differences',q,index.details(rows[0])).length,1)
  }
  browser.show('differences',0)
  browser.cycleCategory()
  assert.equal(browser.category,'tips')
  assert.equal(browser.rows.length,1)
  browser.filter('原位')
  assert.equal(browser.rows.length,0)
  browser.cycleCategory()
  assert.equal(browser.category,'liquid')
  assert.equal(browser.rows[0].at,1211.75)
  browser.show('segments',0)
  assert.equal(browser.category,'all')
})

for(const [width,height] of [[1440,900],[390,844],[844,390],[640,320]]) {
  test('paused replay toggles and estimated stroke progress at '+width+'×'+height,()=>{
    setLocale('en-US')
    const prefs=preferences()
    const movie=movieFixture(), clock=new PlaybackClock(movie), browser=timelineBrowser(movie)
    clock.seek(1500)
    const player={
      current:{query:replayQuery(movie,()=>clock.time,browser.index),movie,clock,browser},
      browse(lane,group){if(lane)browser.show(lane,clock.time,group);else browser.close()},
      refreshDisplay(){}, scroll(n){browser.scroll(n)},
    }
    function draw(){
      const buttons=[],captions=[]
      playbackOverlay(player,{environment:'show'},{},width,height,{
        box(){},surfaceBox(){},text(label){captions.push(label)},
        add(label,x,y,w,h,act){buttons.push({label,x,y,w,h,act})},
      },prefs)
      assert.ok(captions.some(t=>t.startsWith('≈50%')))
      assert.equal(clock.time,1500)
      assert.equal(clock.playing,false)
      return buttons
    }
    function use(label){
      const buttons=draw(),b=buttons.find(t=>t.label===label)
      assert.ok(b,label)
      const x=b.x+b.w/2,y=b.y+b.h/2
      assert.ok(b.x>=0 && b.y>=0 && b.x+b.w<=width && b.y+b.h<=height)
      assert.deepEqual(buttons.filter(t=>x>=t.x&&x<t.x+t.w&&y>=t.y&&y<t.y+t.h),[b])
      b.act()
    }
    use('Replay options')
    use('Timeline markers · Disable')
    use('Diagnostics · Disable')
    use('Liquid inspection · Enable')
    assert.equal(prefs.getSettings().general.liquidInspection,true)
    assert.ok(!draw().some(b=>/^(Timeline markers|Scene hints|Show differences)/.test(b.label)))
    use('Diagnostics · Enable')
    use('Timeline markers · Enable')
    use('Replay options')
    use('Timeline')
    use('Differences')
    use('Cycle category · All types')
    assert.equal(browser.rows.length,1)
    assert.equal(browser.category,'tips')
  })
}
