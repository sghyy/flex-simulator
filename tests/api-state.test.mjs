import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Flex, Parameters, API_VERSION, Liquid, LiquidClass, TransferProperties, MultiDispenseProperties,
  LiquidHandlingPropertyByVolume, TipPosition, Clearances, DelayProperties, MixProperties,
  TouchTipProperties, BlowoutProperties, NozzleLayout, requireMember,
} from '../src/flex/api/flex.ts'
import { reviewAssembly } from './fixtures/reviewAssembly.mjs'
import { change } from '../src/flex/runtime/assembly.ts'
import { Annotations } from '../src/flex/simulation/annotations.ts'

test('public metadata and session logging respect scopes, pending groups and cleanup', async () => {
  const f = new Flex()
  const values = new Parameters({view:'overview'})
  const {session} = await f.prepareRun({positions:{}},'verify',f.assembly,values)
  await session.run(async ctx => {
    assert.equal(ctx.params,values)
    assert.equal(ctx.robot.api_version,API_VERSION)
    assert.equal(ctx.api_version.major,2)
    assert.deepEqual(ctx.bundled_data,{})
    assert.deepEqual(ctx.robot.build_axis_map({axis_map:{x:0,Y:0}}),{X:0,Y:0})
    assert.throws(() => ctx.robot.build_axis_map({axis_map:{q:0}}))
    assert.throws(() => ctx.robot.build_axis_map({axis_map:{x:0,X:1}}))
    assert.throws(() => ctx.max_speeds, {name:'UnsupportedAPIError'})
    assert.throws(() => ctx.fixed_trash, {name:'UnsupportedAPIError'})
    const unused = await ctx.group_steps({name:'Unused'})
    unused.return()
    for (const _ of await ctx.group_steps({name:'Preview'})) {
      await ctx.comment({msg:'Check'})
      break
    }
    await ctx.set_rail_lights({on:false})
    assert.deepEqual(ctx.commands(),['Preview / Check','setRailLights'])
    await ctx.cleanup()
    await ctx.set_rail_lights({on:true})
    assert.equal(ctx.commands().length,2)
    await ctx.clear_commands()
    const group = await ctx.create_and_start_step_group({name:'Light'})
    await ctx.comment({msg:'Done'})
    await group.end_group()
    await assert.rejects(group.end_group(),{name:'GroupAlreadyEnded'})
    assert.deepEqual(ctx.commands(),['Light / Done'])
    const csv = await ctx.create_csv({filename:'review',columns:1})
    await csv.write_row({row:['ok']})
    await assert.rejects(ctx.create_csv({filename:'review',columns:1}))
    assert.equal(csv.contents,'ok\r\n')
  })
  await assert.rejects(session.context.define_liquid({name:'expired'}),{name:'RunClosed'})
})

test('disposal references use installed fixture identity and fixed local offsets', async () => {
  const f = new Flex(change({}, {kind:'preset', name:'full'}))
  const ctx = f.createProtocolContext()
  const slot = Object.keys(f.assembly).find(s => f.assembly[s]?.part === 'trash')
  const bin = await ctx.load_trash_bin({location:slot})
  assert.equal(bin,await ctx.load_trash_bin({location:slot}))
  assert.equal(bin.area_name, 'movableTrash' + slot)
  assert.equal(bin.height,40)
  assert.deepEqual(bin.top({x:2}).top({y:1}).offset,{x:0,y:1,z:0})
  const other = new Flex()
  assert.equal(bin.belongsTo(other.engine.devices),false)
  f.engine.reconcile({})
  assert.throws(() => bin.top(),{name:'DetachedFixture'})
  await assert.rejects(ctx.load_waste_chute())
  f.engine.reconcile(change({}, {kind:'set',slot:'D3',part:'chuteCovered'}))
  const chute = await ctx.load_waste_chute()
  assert.equal(chute.location,'D3')
  assert.equal(chute.height,124.5)
  assert.equal(chute.area_name,'1ChannelWasteChute')
  assert.throws(() => chute.top({y:Infinity}))
  assert.equal(chute.top({z:3}).offset.z,3)
})

test('instrument settings are isolated and invalid layout changes are atomic', async () => {
  const f = new Flex(reviewAssembly(8))
  const ctx = f.createProtocolContext()
  const tool = await ctx.load_instrument({instrument_name:f.pipettes.left.model})
  const rack = await ctx.load_labware({load_name:'filter-50ul',location:'C2'})
  assert.equal(tool.type,'multi')
  const speed = tool.default_speed
  assert.throws(() => { tool.default_speed = 0 })
  assert.equal(tool.default_speed,speed)
  tool.default_speed = speed / 2
  assert.equal(tool.default_speed,speed/2)
  assert.equal(tool.hw_pipette.max_volume,tool.max_volume)
  await tool.configure_nozzle_layout({style:NozzleLayout.SINGLE,start:'A1',tip_racks:[rack]})
  tool.starting_tip = rack.wells()[0]
  assert.equal(tool.active_channels,1)
  await rack.set_empty()
  await tool.reset_tipracks()
  assert.ok(rack.next_tip())
  assert.equal(tool.starting_tip,null)
  tool.starting_tip = rack.wells()[0]
  await assert.rejects(tool.configure_nozzle_layout({style:'ROW',start:'invalid'}))
  assert.equal(tool.starting_tip,rack.wells()[0])
  assert.throws(() => { tool.tip_racks = [rack,rack] })
  assert.equal(tool.current_volume,0)
  await tool.configure_nozzle_layout({style:NozzleLayout.ALL})
  assert.equal(tool.active_channels,8)
  assert.equal(tool.starting_tip,null)
  assert.throws(() => tool.trash_container)
  assert.throws(() => requireMember('RobotContext.hardware'))
})

test('virtual labels are identity based, with no measurements inferred for unknown wells', async () => {
  const f = new Flex(reviewAssembly(1))
  const ctx = f.createProtocolContext()
  const tool = await ctx.load_instrument({instrument_name:f.pipettes.left.model})
  const plate = await ctx.load_labware_by_name({load_name:f.engine.devices.spatial.labware('D1').load_name,location:'D1'})
  const well = plate.wells()[0]
  assert.throws(() => new Liquid({name:'',display_color:'bad'}))
  await assert.rejects(tool.detect_liquid_presence({well}),{name:'LiquidHeightUnknownError'})
  await plate.load_empty({wells:[well]})
  assert.equal(await tool.detect_liquid_presence({well}),false)
  await assert.rejects(tool.require_liquid_presence({well}),{name:'NoVirtualLiquid'})
  const label = await ctx.define_liquid({name:'Blue',display_color:'#369'})
  await well.load_liquid({liquid:label,volume:1})
  await tool.require_liquid_presence({well})
  await assert.rejects(tool.aspirate({location:well}),{name:'TipNotAttached'})
  assert.equal(well.current_liquid_volume(),1)
  assert.equal(tool.current_volume,0)
  await assert.rejects(tool.dispense({location:well,rate:2}), {name:'UnsupportedVirtualOption'})
  await assert.rejects(tool.air_gap({height:1}))
  await assert.rejects(tool.blow_out({flow_rate:1}))
  await assert.rejects(tool.prepare_to_aspirate(),{name:'TipNotAttached'})
  assert.equal(f.engine.history.length,0)
})

test('a delayed counter edit cannot overwrite a newer annotation', async () => {
  const f = new Flex(reviewAssembly(1))
  const target = f.pipettes.left
  const labels = new Annotations()
  const well = f.engine.devices.spatial.labware('D1').wells()[0]
  const label = new Liquid({name:'Marker'})
  await well.load_liquid({liquid:label,volume:2})
  const pending = labels.plan('aspirate',target,'test',1,well)
  assert.equal(labels.contents(target,'test'),undefined)
  await well.load_liquid({liquid:label,volume:1})
  assert.throws(pending.commit,{name:'StaleAnnotation'})
  const operation = labels.plan('aspirate',target,'test',1,well)
  operation.commit()
  assert.equal(labels.contents(target,'test').contents.volume,1)
  assert.equal(labels.contents(target,'other'),undefined)
  assert.equal(well.current_liquid_volume(),0)
  labels.remove(target)
  assert.equal(labels.contents(target,'test'),undefined)
})

test('interpolation, reset and failed value edits do not mutate previous snapshots', async () => {
  const curve = new LiquidHandlingPropertyByVolume([[4,8],[0,0]])
  const first = curve.as_dict()
  assert.equal(curve.get_for_volume({volume:2}),4)
  assert.equal(curve.get_for_volume({volume:6}),8)
  await curve.set_for_volume({volume:4,value:6})
  await curve.delete_for_volume({volume:0})
  assert.deepEqual(curve.as_list_of_tuples(),[[4,6]])
  assert.equal(first[4],8)
  await assert.rejects(curve.delete_for_volume({volume:0}))
  await assert.rejects(curve.set_for_all_volumes({value:NaN}))
  assert.equal(curve.get_for_volume({volume:0}),6)
  await curve.clear_values()
  assert.throws(() => curve.get_for_volume({volume:0}))
  await curve.set_for_all_volumes({value:3})
  assert.equal(curve.get_for_volume({volume:0}),3)
  await curve.reset_values()
  assert.deepEqual(curve.as_dict(),first)
})

test('virtual metadata serializes detached values and validates object-specific setters', async () => {
  const t = new TransferProperties(new MultiDispenseProperties())
  const k = {pipette:'test',tip_rack:'display'}
  const l = await LiquidClass.create_from({name:'label',display_name:'Label',by_pipette_setting:{test:{display:t}}})
  assert.equal(l.display_name,'Label')
  assert.equal(l.name,'label')
  assert.equal(l.get_for(k),t)
  assert.throws(() => l.get_for({...k,pipette:'other'}))
  await l.update_for({...k,transfer_properties:new TransferProperties()})
  assert.notEqual(l.get_for(k),t)
  const pos = new TipPosition()
  pos.offset = [0,0,0]
  pos.position_reference = 'well-center'
  assert.throws(() => { pos.position_reference = 'unknown' })
  assert.throws(() => { pos.offset = [0] })
  const point = pos.as_shared_data_model()
  assert.ok(Object.isFrozen(point.offset))
  t.aspirate.aspirate_position = pos
  t.aspirate.pre_wet = false
  t.aspirate.submerge.start_position = pos
  for (const leg of [t.aspirate,t.dispense,t.multi_dispense]) {
    leg.retract.end_position = pos
    assert.equal(leg.retract.air_gap_by_volume.as_list_of_tuples().length,0)
    assert.ok(leg.retract.touch_tip instanceof TouchTipProperties)
    assert.deepEqual(leg.as_shared_data_model().retract.endPosition,point)
  }
  for (const leg of [t.dispense,t.multi_dispense]) {
    leg.dispense_position = pos
    assert.deepEqual(leg.as_shared_data_model().dispensePosition,point)
  }
  assert.ok(t.dispense.mix instanceof MixProperties)
  assert.ok(t.aspirate.mix instanceof MixProperties)
  assert.ok(t.dispense.retract.blowout instanceof BlowoutProperties)
  assert.equal(t.dispense.push_out_by_volume.as_list_of_tuples().length,0)
  assert.equal(t.multi_dispense.conditioning_by_volume.as_list_of_tuples().length,0)
  assert.equal(t.multi_dispense.disposal_by_volume.as_list_of_tuples().length,0)
  const props = [new DelayProperties(),new MixProperties(),new TouchTipProperties(),new BlowoutProperties()]
  for (const item of props) {
    item.enabled = true
    assert.equal(item.as_shared_data_model().enable,true)
    assert.throws(() => { item.enabled = 1 })
  }
  const [delay,mix,touch,blow] = props
  assert.throws(() => { delay.duration = -1 })
  assert.throws(() => { mix.repetitions = 1.5 })
  assert.throws(() => { mix.volume = NaN })
  assert.throws(() => { touch.mm_from_edge = -1 })
  assert.throws(() => { touch.speed = 0 })
  assert.throws(() => { touch.z_offset = Infinity })
  blow.blowout_position = point
  assert.deepEqual(blow.blowout_position.as_shared_data_model(),point)
  assert.throws(() => { blow.flow_rate = -1 })
  assert.throws(() => { blow.location = 'unknown' })
  const clearance = new Clearances(0,0)
  clearance.aspirate = clearance.dispense = 0
  assert.equal(clearance.aspirate,clearance.dispense)
})

test('definitions are checked before attachment and a partial lid stack cannot be bound', async () => {
  const f = new Flex(change({}, {kind:'preset', name:'vacuum'}))
  const ctx = f.createProtocolContext()
  const adapter = f.engine.devices.spatial.labware('D2')
  const child = adapter.child
  function definition(ware) {
    const [xDimension,yDimension,zDimension] = ware.sizeMm
    const wells = Object.fromEntries(ware.wells().map(w => [w.well_name,{
      x:w.localMm[0], y:w.localMm[1], z:w.localMm[2], depth:w.depth, diameter:w.diameter,
      totalLiquidVolume:w.max_volume,xDimension:w.length,yDimension:w.width,
    }]))
    return {namespace:ware.namespace,version:ware.version,parameters:ware.parameters,
      dimensions:{xDimension,yDimension,zDimension},wells}
  }
  const def = definition(adapter)
  await assert.rejects(ctx.load_adapter_from_definition({adapter_def:{...def,version:-1},location:'D2'}))
  assert.deepEqual(ctx.loaded_labwares,{})
  assert.equal(await ctx.load_adapter_from_definition({adapter_def:def,location:'D2'}),adapter)
  const data = definition(child)
  data.wells.A1.x++
  await assert.rejects(adapter.load_labware_from_definition({definition:data}),{name:'DefinitionMismatch'})
  assert.equal(await adapter.load_labware_from_definition({definition:definition(child)}),child)
  const lid = {load_name:child.child.load_name,quantity:1}
  assert.equal(await child.load_lid_stack(lid),child.child)
  assert.equal(await ctx.load_lid_stack({...lid,location:child}),child.child)
  await assert.rejects(ctx.load_lid_stack({...lid,location:child,quantity:2}))
})

test('closing an out-of-order group iterator reports its error synchronously and releases its scope',async () => {
  const ctx = new Flex().createProtocolContext()
  const outer = await ctx.group_steps({name:'Outer'})
  outer.next()
  const inner = await ctx.create_and_start_step_group({name:'Inner'})
  assert.throws(() => outer.return(),{name:'GroupOrder'})
  await inner.end_group()
  await ctx.comment({msg:'Independent'})
  assert.deepEqual(ctx.commands(),['Independent'])
})

test('visual counters are isolated across runs and pending updates cannot outlive their owner', () => {
  const labels = new Annotations()
  const device = {valid:true, definition:{nominalCapacityUl:1}}
  const view = ware => ware
  const edit = () => labels.plan('prepareToAspirate',device,'marker')
  const read = () => labels.contents(device,'marker')
  edit().commit()
  const live = read()
  labels.attach('first',view)
  assert.equal(read(),undefined)
  const old = edit()
  edit().commit()
  assert.throws(() => old.commit(),{name:'StaleAnnotation'})
  const expired = edit()
  labels.release('first')
  assert.equal(read(),live)
  labels.attach('second',view)
  labels.release('first')
  assert.equal(read(),undefined)
  assert.throws(() => expired.commit(),{name:'StaleAnnotation'})
  labels.remove(device)
  labels.release('second')
  assert.equal(read(),undefined)
})
