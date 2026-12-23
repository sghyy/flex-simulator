import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameMeter } from '../src/ui/frameMeter.ts'

test('the FPS display counts submitted frames, separates idle intervals and stops when hidden', t => {
  const node = { hidden: true, textContent: '' }
  const meter = frameMeter(node)
  t.after(meter.reset)
  meter.sample(100, true)
  assert.equal(node.hidden, false)
  assert.equal(node.textContent, '— FPS')
  for (let i=1; i<=25; i++) meter.sample(100+i*20, true)
  assert.equal(node.textContent, '50 FPS  ·  20.0 ms')
  meter.sample(4500, true)
  assert.equal(node.textContent, '— FPS')
  for (let i=1; i<=15; i++) meter.sample(4500+i*1000/30, true)
  assert.equal(node.textContent, '30 FPS  ·  33.3 ms')
  meter.sample(6000,false)
  assert.equal(node.hidden,true)
})
test('details stay available on an idle scene and disappear when disabled', t => {
  const node={hidden:true,textContent:''}
  const meter=frameMeter(node)
  t.after(meter.reset)
  const describe=()=> '\nHigh · 1920 × 1080\n123 tris · 12 draws'
  meter.sample(10,true,describe)
  assert.equal(node.textContent,'— FPS'+describe())
  meter.sample(510,true,describe)
  assert.match(node.textContent,/12 draws$/)
  meter.sample(1510,false)
  assert.equal(node.textContent,'— FPS')
})
