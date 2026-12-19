import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Texture } from 'three'
import { createSurfaceLayers } from '../src/flex/visual/surfaceLayers.ts'
import { createMotionView } from '../src/flex/playback/motionView.ts'
import { home } from '../src/flex/motion/gantry.ts'

function permutations(items) {
  if (!items.length) return [[]]
  return items.flatMap(x => permutations(items.filter(y => y !== x)).map(p => [x, ...p]))
}

function group(parent) {
  const g = new Group()
  parent.add(g)
  return g
}

test('each combination of focus, inspection, fade and diagnostic masking is independent of application and release order', () => {
  const geometry = new BoxGeometry(), base = new MeshStandardMaterial({color:0x514e32, opacity:.75})
  const owner = new Group(), mesh = new Mesh(geometry,base)
  mesh.castShadow = true
  mesh.renderOrder = 8
  owner.add(mesh)
  const layers = createSurfaceLayers()
  const active = new Set()
  const apply = {
    focus: on => layers.highlight(on ? owner : undefined),
    inspect: on => layers.inspect(on ? [owner] : []),
    fade: on => layers.fade(on ? owner : undefined,.25),
    hide: on => layers.conceal(on ? [mesh] : undefined),
  }
  function change(name,on) {
    if (on) active.add(name)
    else active.delete(name)
    apply[name](on)
    assert.equal(layers.original(mesh),base)
    assert.equal(mesh.visible,!active.has('hide'))
    assert.equal(mesh.castShadow,!active.has('fade') && !active.has('inspect'))
    assert.equal(mesh.renderOrder,active.has('inspect') ? 1 : 8)
    assert.equal(mesh.material.color.equals(base.color),!active.has('focus'))
    assert.equal(mesh.material.opacity,(active.has('inspect') ? .2 : .75) * (active.has('fade') ? .25 : 1))
    assert.equal(mesh.material.transparent,!mesh.castShadow)
    assert.equal(mesh.material.depthWrite,mesh.castShadow)
  }
  const orders = permutations(Object.keys(apply))
  for (const set of orders) for (const clear of orders) {
    for (const name of set) change(name,true)
    for (const name of clear) change(name,false)
    assert.equal(mesh.material,base)
  }
  layers.dispose()
  base.dispose()
  geometry.dispose()
})

test('selection isolates nested shells, arrays, colored warnings, mounted tips and lamps but a handoff includes the branch', () => {
  const geometry = new BoxGeometry(), base = new MeshStandardMaterial(), pane = new MeshBasicMaterial({opacity:.3,transparent:true})
  const groupRoot = new Group(), nested = group(groupRoot), tips = group(groupRoot)
  nested.userData.instance = 'child'
  tips.name = 'replay-tips'
  const materials = [base,pane], shell = new Mesh(geometry,materials), other = new Mesh(geometry,materials)
  const excluded = new Mesh(geometry,base), liquid = new Mesh(geometry,base)
  const normal = new Mesh(geometry,base), ghost = new Mesh(geometry,base)
  const lamp = new Mesh(geometry,base)
  lamp.name = 'STATUS_LIGHT_MESH'
  normal.name = 'replay-tip-normal'
  ghost.name = 'replay-tip-ghost'
  liquid.userData.replayLiquid = true
  tips.add(normal,ghost)
  nested.add(excluded)
  groupRoot.add(shell,liquid,lamp)
  const layers = createSurfaceLayers()
  layers.highlight(groupRoot)
  layers.inspect([groupRoot])
  assert.equal(other.material,materials)
  for (const item of [excluded,normal,ghost,lamp,liquid]) assert.equal(item.material,base)
  assert.equal(shell.material[0].opacity,.2)
  assert.equal(shell.material[1].opacity,.3*.42)
  assert.notEqual(shell.material[1].color.getHex(),pane.color.getHex())
  layers.inspect([tips])
  assert.equal(ghost.material,base)
  assert.equal(normal.material.opacity,.2)
  layers.fade(groupRoot,.5)
  assert.equal(excluded.material.opacity,.5)
  assert.equal(liquid.material.opacity,.5)
  assert.equal(normal.material.opacity,.1)
  assert.equal(shell.material[1].opacity,.15)
  assert.equal(other.material[1].opacity,.3)
  layers.dispose()
  assert.equal(shell.material,materials)
  for (const item of [excluded,normal,ghost,lamp,liquid]) assert.equal(item.material,base)
  base.dispose()
  pane.dispose()
  geometry.dispose()
})

test('material variants preserve finish hooks, never own source textures, and release each transient material only once', () => {
  const geometry = new BoxGeometry(), map = new Texture(), material = new MeshStandardMaterial({map})
  material.onBeforeCompile = function finish() {}
  material.customProgramCacheKey = () => 'custom-pbr'
  const groupRoot = new Group(), part = new Mesh(geometry,material)
  groupRoot.add(part)
  const layers = createSurfaceLayers()
  let shared = 0, transient = 0
  for (const resource of [geometry,map,material]) resource.addEventListener('dispose',() => shared++)
  layers.fade(groupRoot,.5)
  const alpha = part.material
  alpha.addEventListener('dispose',() => transient++)
  for (let i=1;i<=80;i++) {
    layers.fade(groupRoot,i/100)
    assert.equal(part.material,alpha)
    assert.equal(part.material.opacity,i/100)
  }
  layers.highlight(groupRoot)
  const focus = part.material
  assert.notEqual(focus,alpha)
  assert.equal(focus.map,map)
  assert.equal(focus.onBeforeCompile,material.onBeforeCompile)
  assert.equal(focus.customProgramCacheKey(),'custom-pbr')
  focus.addEventListener('dispose',() => transient++)
  const paint = new MeshBasicMaterial()
  part.material = paint
  assert.equal(layers.original(part),paint)
  layers.dispose()
  layers.dispose()
  assert.equal(part.material,paint)
  assert.equal(transient,2)
  assert.equal(shared,0)
  layers.highlight(groupRoot)
  assert.equal(part.material,paint)
  paint.dispose()
  geometry.dispose()
  material.dispose()
  map.dispose()
})

function displayFixture() {
  const root = new Group(), carriage = group(group(root))
  const anchors = new Map([['left',group(group(carriage))],['right',group(group(carriage))],['extension',group(carriage)]])
  const tool = group(anchors.get('left')), plate = group(root), rack = group(root), holder = group(root)
  const geometry = new BoxGeometry(), shared = new MeshStandardMaterial()
  const shell = new Mesh(geometry,shared), metal = new Mesh(geometry,shared), head = new Mesh(geometry,shared)
  const magnet = group(holder), block = new Mesh(geometry,shared)
  magnet.name = 'mod-magnetic'
  magnet.add(block)
  const tray = new InstancedMesh(geometry,shared,1)
  tray.name = 'tips.shape'
  rack.add(tray)
  plate.add(shell)
  holder.add(metal)
  tool.add(head)
  const installed = new Map([['a',tool],['b',plate],['c',rack],['d',holder]])
  const layout = {
    assembly:{left:{id:'a'},D1:{id:'d'}},
    pipettes:new Map([['instrument','left']]),modules:new Map([['module','D1'],['magnet','D1']]),
    moduleParts:new Map([['module','stacker'],['magnet','magnetic']]),
    wares:new Map([['item',{instance:'b',min:[0,0,0],max:[100,70,12]}],['tray',{instance:'c'}]]),
  }
  const from = {position:[1,2,3],slot:'A1'}, to = {position:[0,0,0],parentId:'module'}
  const tip = {rack:'tray',matches:[{appearance:'normal',index:0,mouth:[5,0,0],entity:'1'}],fall:0}
  const track = {sample(ms) {
    return {
      pose:home,readers:new Map(),missing:new Map(),ejector:{},tips:ms>=4?{left:tip}:{},
      objects:new Map([['item',ms>=2?to:from],['tray',from]]),
      handoff:ms===1||ms===2?{id:'item',opacity:ms===1?.5:0,lift:3,from,to}:undefined,
      carryPreview:ms===5?{preview:{id:'item',source:[0,0,0]},wire:[1,2,3],fade:0}:undefined,
    }
  }}
  const liquidAt = ()=>({wells:new Map(),tips:{},active:{labwareId:'item'},differences:[]})
  const view = createMotionView({root,installed,anchors},layout,track,liquidAt)
  return {view,root,plate,tool,shared,shell,metal,block,head,tray,cleanup() {
    view.dispose()
    tray.dispose()
    geometry.dispose()
    shared.dispose()
  }}
}

test('file ID focus survives seeks, handoff, masking, inspection and rollback without affecting playback or descendants', () => {
  const {view,plate,root,shell,metal,shared,head,cleanup} = displayFixture()
  view.apply(0)
  assert.ok(view.highlight('item'))
  const selected = shell.material
  for (const ms of [1,2,3,5,4,2,1,0,5,0,3]) {
    view.apply(ms,true,true)
    assert.notEqual(shell.material.color.getHex(),shared.color.getHex())
    assert.equal(shell.material.opacity,ms===1?.1:.2)
    assert.equal(plate.visible,ms!==2)
    assert.equal(shell.visible,ms!==5)
    assert.equal(metal.material,shared)
    assert.equal(!!root.getObjectByName('carry-outline'),ms===5)
  }
  view.apply(3,true,false)
  assert.equal(shell.material,selected)
  assert.ok(view.highlight('module'))
  assert.equal(shell.material,shared)
  assert.notEqual(metal.material,shared)
  assert.ok(view.highlight('instrument'))
  assert.notEqual(head.material,shared)
  assert.equal(metal.material,shared)
  assert.equal(view.highlight('missing'),false)
  assert.equal(head.material,shared)
  view.highlight('item')
  view.apply(1,true,true)
  cleanup()
  assert.equal(plate.parent,root)
  assert.equal(shell.material,shared)
  assert.equal(view.highlight('item'),false)
})

test('two module IDs on the same cutout still have separate focus targets', () => {
  const {view,metal,block,shared,cleanup} = displayFixture()
  view.apply(0)
  assert.ok(view.highlight('magnet'))
  assert.notEqual(block.material,shared)
  assert.equal(metal.material,shared)
  assert.ok(view.highlight('module'))
  assert.equal(block.material,shared)
  assert.notEqual(metal.material,shared)
  assert.ok(view.highlight('d'))
  assert.equal(view.highlight('b'),false)
  assert.equal(metal.material,shared)
  view.highlight('magnet')
  cleanup()
  assert.equal(block.material,shared)
  assert.equal(metal.material,shared)
})

test('a newly mounted tip never inherits rack highlight or a previous shell inspection', () => {
  const {view,tool,tray,shared,cleanup} = displayFixture()
  view.apply(0)
  view.highlight('tray')
  assert.notEqual(tray.material,shared)
  for (const ms of [4,1,4]) {
    view.apply(ms)
    const tip = tool.getObjectByName('replay-tip-normal')
    if (ms===4) assert.equal(tip.material,shared)
    else assert.equal(tip,undefined)
  }
  view.highlight()
  assert.equal(tray.material,shared)
  cleanup()
})
