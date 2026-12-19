import assert from 'node:assert/strict'
import test from 'node:test'
import { movePhase } from '../src/flex/display/protocolDeck.ts'
import { deckFrame } from '../src/flex/display/deckMap.ts'

test('LCD handoff fades, pulses at both seats and loops independently of the device',()=>{
  const at=waitedMs=>movePhase({from:'D2',to:'A3',waitedMs,still:false})
  assert.equal(at(0).opacity,0)
  assert.deepEqual(at(2000),{opacity:1,distance:0,flash:1})
  assert.ok(Math.abs(at(3500).distance-.5)<1e-12)
  assert.deepEqual(at(5000),{opacity:1,distance:1,flash:1})
  assert.deepEqual(at(6250),at(13250))
  assert.equal(at(7000).opacity,0)
})

test('off-deck endpoints omit the invisible pulse, reduced motion stays on the visible seat',()=>{
  const at=(from,to,waitedMs,still=false)=>movePhase({from,to,waitedMs,still})
  assert.equal(at('offDeck','A1',0).flash,0)
  assert.equal(at('A1','offDeck',5000).flash,0)
  assert.ok(Math.abs(at('offDeck','A1',1500).distance-.5)<1e-12)
  assert.ok(Math.abs(at('A1','offDeck',3500).distance-.5)<1e-12)
  assert.deepEqual(at('A1','offDeck',700),at('A1','offDeck',5700))
  assert.deepEqual(at('offDeck','A1',700,true),{opacity:1,distance:1,flash:1})
  assert.deepEqual(at('A1','offDeck',5750,true),{opacity:1,distance:0,flash:1})
})

test('OT-3 LCD drawing and hit targets retain one origin in normal, expanded and compact views',()=>{
  for(const [x,y,w,h] of [[0,124,1024,455],[40,122,944,444],[502,152,458,304]]){
    for(const wide of [true,false]){
      const {left,bottom,scale}=deckFrame(x,y,w,h,wide)
      const width=(854.995+(wide?220:0))*scale,height=581.74*scale
      assert.ok(width<=w+1e-6 && height<=h+1e-6)
      assert.ok(Math.abs(left-204.31*scale+width/2-x-w/2)<1e-6)
      assert.ok(Math.abs(bottom+76.59*scale-height/2-y-h/2)<1e-6)
    }
  }
})
