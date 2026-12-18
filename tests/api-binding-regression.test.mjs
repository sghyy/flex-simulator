import assert from 'node:assert/strict'
import test from 'node:test'
import { createDevice } from '../src/app/device.ts'
import { CSVParameter, Flex, ParameterContext } from '../src/flex/api/flex.ts'
import { change } from '../src/flex/runtime/assembly.ts'
import { hardwareRequirements } from '../src/flex/runtime/runSetup.ts'

const fixture = (name = 'full') => change({}, { kind: 'preset', name })
const run = async flex => (await flex.prepareRun(hardwareRequirements(flex.assembly))).session
const lookup = (flex, slot) => ({ location: slot, load_name: flex.engine.devices.spatial.labware(slot).load_name })

test('a second run sees installed objects but not another run’s labels, annotations or preferences', async () => {
  const flex = new Flex(fixture())
  const first = await run(flex)
  const ctx = first.start()
  const plate = await ctx.load_labware({ ...lookup(flex, 'C2'), label: 'Session' })
  const rack = await ctx.load_labware(lookup(flex, 'A2'))
  const well = plate.wells()[0]
  const options = { instrument_name: flex.pipettes.left.model, mount: 'left' }
  const tool = await ctx.load_instrument({ ...options, tip_racks: [rack], liquid_presence_detection: true })
  await plate.load_empty({ wells: [well] })
  assert.equal(plate, await ctx.load_labware(lookup(flex, 'C2')))
  assert.equal(plate.name, 'Session')
  assert.equal(well.has_tracked_liquid(), true)
  assert.deepEqual(tool.tip_racks, [rack])
  assert.equal(tool.liquid_presence_detection, true)
  assert.equal(flex.pipettes.left.liquid_presence_detection, false)
  assert.equal(flex.pipettes.left.tip_racks.length, 0)
  assert.equal(plate.physical.name, plate.load_name)
  assert.equal(well.physical.has_tracked_liquid(), false)
  assert.equal(ctx.deck.__getitem__({ key: 'C2' }), plate)
  assert.equal(rack.wells()[0].tip, rack.physical.wells()[0].tip)
  await assert.rejects(rack.set_empty(), { name: 'DeviceBusy' })
  await first.finish()
  assert.equal(plate.valid, false)
  assert.equal(plate.physical.valid, true)
  assert.equal(well.valid, false)
  assert.equal(tool.valid, false)
  assert.equal(ctx.deck.__getitem__({ key: 'C2' }), null)
  await assert.rejects(plate.load_empty({ wells: [well] }))
  await assert.rejects(rack.set_empty())
  assert.throws(() => { tool.tip_racks = [] })
  await (await run(flex)).run(async next => {
    const fresh = await next.load_labware(lookup(flex, 'C2'))
    const other = await next.load_instrument(options)
    assert.notEqual(fresh, plate)
    assert.equal(fresh.physical, plate.physical)
    assert.equal(fresh.name, fresh.load_name)
    assert.equal(fresh.wells()[0].has_tracked_liquid(), false)
    assert.equal(other.liquid_presence_detection, false)
    assert.deepEqual(other.tip_racks, [])
    assert.throws(() => { other.tip_racks = [rack] })
  })
})

test('shared deck sites, adapter children and lids validate before registering any run identity', async () => {
  const flex = new Flex(fixture('vacuum'))
  const session = await run(flex)
  const context = session.start()
  const physical = flex.engine.devices.spatial.labware('D2')
  const lookupChild = {
    location: 'D2',
    adapter: physical.load_name,
    load_name: physical.child.load_name,
    lid: physical.child.child.load_name,
  }
  await assert.rejects(context.load_labware({ ...lookupChild, lid_version: -1 }))
  assert.equal(session.bindings.length, 0)
  assert.deepEqual(context.loaded_labwares, {})
  const child = await context.load_labware(lookupChild)
  assert.equal(session.bindings.length, 3)
  const parent = context.deck.__getitem__({ key: 'D2' })
  assert.equal(parent, child.parent)
  assert.equal(parent.child, child)
  assert.equal(child.child, context.loaded_labwares['D2++'])
  assert.equal(child, await parent.load_labware({ name: child.load_name }))
  session.stop()
  assert.equal(parent.valid, false)
  await assert.rejects(parent.load_labware({ name: child.load_name }))
  const second = new Flex(fixture())
  await (await run(second)).run(async ctx => {
    const preview = await ctx.load_labware({ ...lookup(second, 'A3+'), location: 'A3' })
    assert.equal(preview, ctx.deck.__getitem__({ key: 'A3' }))
    assert.equal(preview, ctx.loaded_labwares.A3)
    assert.equal(preview.parent, 'A3')
    assert.equal(preview.mount, 'A3+')
  })
})

test('location cache rejects foreign objects and expires after edits, even if a slot is restored', async () => {
  const original = fixture()
  const flex = new Flex(original)
  const context = flex.createProtocolContext()
  const plate = await context.load_labware(lookup(flex, 'C2'))
  const marker = plate.wells()[0].center()
  context.location_cache = marker
  const other = new Flex(original).engine.devices.spatial.labware('C2')
  assert.throws(() => { context.location_cache = other.wells()[0].center() }, { name: 'InvalidLocation' })
  assert.equal(context.location_cache, marker)
  flex.engine.reconcile({})
  flex.engine.reconcile(original)
  assert.equal(context.location_cache, null)
  assert.throws(() => { context.location_cache = marker }, { name: 'InvalidLocation' })
  assert.equal(context.deck.__getitem__({ key: 'C2' }), null)
})

test('operator UI reads the shared device and cannot bypass a run lease', async () => {
  const app = createDevice(fixture())
  const session = await run(app.flex)
  const open = app.modules().find(row => row.part === 'cycler')
  const ctx = session.start()
  const module = await ctx.load_module({ module_name: 'thermocyclerModuleV2' })
  assert.equal(ctx.deck.__getitem__({ key: 'A1' }), module)
  assert.ok(app.modules().every(row => row.busy))
  await assert.rejects(app.toggle(open.id), { name: 'DeviceBusy' })
  assert.deepEqual(session.history, [])
  assert.equal(app.modules().find(row => row.id === open.id).open, open.open)
  session.stop()
  assert.ok(app.modules().every(row => !row.busy))
  await app.toggle(open.id)
  assert.equal(app.modules().find(row => row.id === open.id).open, !open.open)
})

test('runtime parameter overrides are atomic and exported snapshots remain independent', async () => {
  const params = new ParameterContext()
  await params.add_bool({ display_name: 'Preview', variable_name: 'preview', default: false })
  await params.add_str({
    display_name: 'Title', variable_name: 'title', default: 'Initial',
    choices: [{ display_name: 'Initial', value: 'Initial' }, { display_name: 'Other', value: 'Other' }],
  })
  await params.add_csv_file({ display_name: 'Labels', variable_name: 'labels' })
  await assert.rejects(params.set_parameters({ parameter_overrides: { preview: true, missing: 0 } }))
  const snapshot = await params.export_parameters_for_protocol()
  assert.equal(snapshot.get('preview'), false)
  assert.equal(snapshot.get('labels').file_opened, false)
  await params.set_parameters({ parameter_overrides: { preview: true } })
  const csv = new CSVParameter('title,caption\r\n"One, Two","A ""quoted"" name"')
  await params.initialize_csv_files({ run_time_param_file_overrides: { labels: csv } })
  const api = new Flex().createProtocolContext(await params.export_parameters_for_protocol())
  assert.equal(api.params.get('preview'), true)
  assert.equal(snapshot.get('preview'), false)
  assert.deepEqual(api.params.get('labels').parse_as_csv()[1], ['One, Two', 'A "quoted" name'])
  assert.throws(() => { snapshot.get_all().title = 'Changed' }, TypeError)
})
