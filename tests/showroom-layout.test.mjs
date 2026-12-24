import test from 'node:test'
import assert from 'node:assert/strict'
import { showroomFrame, configurationRows, sideSpace, stackLayers } from '../src/ui/showroomLayout.ts'
import { showroomSeats } from '../src/ui/showroomSeats.ts'
import { change, openingAssembly, presets, serialize } from '../src/flex/runtime/assembly.ts'

test('showroom editor and camera share the unobscured rectangle', () => {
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
    const seats = showroomSeats(state)
    assert.equal(new Set(rows.map(r=>r.part)).size, rows.length)
    assert.deepEqual(rows.flatMap(r=>r.positions).sort(), Object.keys(seats).sort())
    for (const {part,positions} of rows) for(const pos of positions) assert.equal(seats[pos],part)
  }
})

test('showroom follows compatible layers and exports each fitted seat, without a phantom layer above a lid',()=>{
  let state = {}
  const parts = ['temperature','opentrons_96_well_aluminum_block',
    'opentrons_96_wellplate_200ul_pcr_full_skirt','opentrons_tough_universal_lid']
  const seats = ['C1','C1+','C1++','C1+++']
  for (const [i,part] of parts.entries()) {
    assert.deepEqual(stackLayers(state,'C1'),seats.slice(0,i+1))
    state=change(state,{kind:'set',slot:seats[i],part})
  }
  const saved = change({}, {kind:'restore',value:serialize(state)})
  assert.deepEqual(stackLayers(saved,'C1++'),seats)
  assert.deepEqual(configurationRows(saved).map(row=>row.part),parts)
  const replaced=change(saved,{kind:'set',slot:'C1+',part:'opentrons_96_deep_well_temp_mod_adapter'})
  assert.equal(replaced.C1,saved.C1)
  assert.equal(replaced['C1++'],undefined)
  assert.equal(replaced['C1+++'],undefined)
  assert.deepEqual(stackLayers(replaced,'C1'),seats.slice(0,3))
})

test('shared footprints use the primary stack and separate extension seats',()=>{
  const state=change({},{kind:'preset',name:'full'})
  assert.deepEqual(stackLayers(state,'A1'),['B1','B1+'])
  assert.deepEqual(stackLayers(state,'A4'),['A4','A4+','A4++'])
  assert.deepEqual(stackLayers(state,'A3'),['A3'])
  assert.deepEqual(stackLayers(state,'D1'),['D1'])
})
