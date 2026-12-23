import test from 'node:test'
import assert from 'node:assert/strict'
import { showroomFrame, configurationRows, sideSpace } from '../src/ui/showroomLayout.ts'
import { change, openingAssembly, presets } from '../src/flex/runtime/assembly.ts'

test('showroom and exported crop share the unobscured rectangle', () => {
  for (const [w,h] of [[360,740],[320,568],[568,320],[720,360],[960,600],[1920,1080],[800,1024]]) {
    const {bottom,width,height,panel} = showroomFrame(w,h)
    const rail = sideSpace(w,h)
    if(w<960 || h<560 || w<h) assert.equal(rail,0)
    else assert.ok(rail>0 && w-2*rail >= w*.59)
    assert.equal(width+(bottom?0:panel),w)
    assert.equal(height+(bottom?panel:0),h)
    assert.equal(bottom, w<690 && w<h)
    assert.ok(width>200 && height>200)
    assert.ok(width*height + (bottom?w:h)*panel === w*h)
  }
})

test('showroom checklist lists every instance once, including stacked items and shared mounts', () => {
  assert.deepEqual(configurationRows(openingAssembly()), [{part:'trash',positions:['A3']}])
  assert.deepEqual(configurationRows({left:{part:'head200'},A1:{part:'adapter'},'A1+':{part:'rack'},A2:{part:'rack'}}),
    [{part:'head200',positions:['left']},{part:'adapter',positions:['A1']},{part:'rack',positions:['A1+','A2']}])
  for (const name of Object.keys(presets)) {
    const state = change({}, {kind:'preset',name})
    const rows = configurationRows(state)
    assert.equal(new Set(rows.map(r=>r.part)).size, rows.length)
    assert.deepEqual(rows.flatMap(r=>r.positions).sort(), Object.keys(state).sort())
    for (const {part,positions} of rows) for(const pos of positions) assert.equal(state[pos].part,part)
  }
})
