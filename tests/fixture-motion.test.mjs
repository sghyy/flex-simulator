import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, DoubleSide, Group, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hardware from '../src/flex/data/hardware.ts'
import { fixtures } from '../src/flex/runtime/assembly.ts'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { fixtureMotion } from '../src/flex/visual/fixtureMotion.ts'
import { detachPanels } from '../src/flex/visual/previewDeck.ts'
import { hexDriver } from '../src/flex/visual/installProps.ts'

const parts = [
  'reader',
  'stacker',
  'stackerMagnetic',
  'stackerChute',
  'stackerChuteCovered',
  'staging',
  'stagingMagnetic',
  'trash',
  'chute',
  'chuteCovered',
  'chuteStaging',
  'chuteStagingCovered',
  'vacuum',
  'vacuumShort',
  'vacuumTall',
  'vacuumSpacerShort',
  'vacuumSpacerTall',
]
const assets = new Set(['device', 'col1', 'col3', ...parts.flatMap((part) => moduleFiles(part, 'A3'))])
const url = (name) => new URL('../public/models/local/' + name + '.glb', import.meta.url)
const check = {
  skip: [...assets].every((name) => existsSync(url(name))) ? false : '需要本地模块与甲板模型',
}
const files = new Map()
async function load() {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  for (const name of assets) {
    if (files.has(name)) continue
    const data = await readFile(url(name))
    const { scene } = await loader.parseAsync(new Uint8Array(data).buffer, '')
    files.set(name, scene)
  }
}

const pos = (n) => n.getWorldPosition(new Vector3())
const bounds = (n) => new Box3().setFromObject(n, true)
const near = (actual, expected, epsilon = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < epsilon, actual + ' != ' + expected)
function setup(part, slot, sharedFiles = []) {
  const module = buildModule(part, slot, files)
  const panels = detachPanels(module)
  const preview = new Group()
  const tile = files.get('col' + slot[1]).clone()
  const tool = hexDriver()
  preview.add(module, panels, tile, tool)
  preview.updateMatrixWorld(true)
  const fixed = []
  module.traverse((o) => fixed.push([o, o.visible, o.matrixWorld.clone(), o.material]))
  const play = fixtureMotion(
    { preview, tile, tool, module, slot, paints: new Set(), geometry: new Set(), sharedFiles },
    part,
  )
  function sample(step, t) {
    play(step, t)
    preview.updateMatrixWorld(true)
  }
  function seated() {
    assert.ok(!tile.visible && !tool.visible)
    for (const [n, visible, matrix, material] of fixed) {
      assert.equal(n.visible, visible, n.name)
      assert.equal(n.material, material, n.name)
      matrix.elements.forEach((element, i) => near(n.matrixWorld.elements[i], element))
    }
  }
  return { get: (id) => preview.getObjectByName(id), preview, tool, tile, module, panels, sample, seated }
}

test('全部扩展固定件的各允许位置在跳过、倒放和来回采样后与原静态模型一致', check, async () => {
  await load()
  for (const part of parts)
    for (const slot of fixtures[part].slots) {
      const { sample, seated, tile, tool, module, preview } = setup(part, slot)
      sample('tighten', 1)
      seated()
      for (const step of ['tighten', 'seat', 'connect', 'align', 'lift', 'loosen']) {
        sample(step, 0.52)
        assert.ok(preview.children.every((o) => o.matrixWorld.elements.every(Number.isFinite)))
      }
      sample('loosen', 0)
      assert.ok(tile.visible && !tool.visible)
      assert.ok(module.children.every((n) => !n.visible))
      sample('align', 0)
      assert.ok(!tile.visible && !tool.visible)
      assert.ok(module.children.every((n) => !n.visible))
      sample('seat', 0.26)
      sample('tighten', 0.68)
      sample('tighten', 1)
      seated()
    }
})

test('读板盖光源接点对位、左右进刀避开提耳和装盖后移到侧座', check, async () => {
  await load()
  const { sample, get, preview, tool } = setup('reader', 'C3')
  const left = preview.children.find((o) => o.name === 'DECK_INSTALL_SCREW_LEFT')
  const handle = get('CADDY_HANDLE_MESH')
  const shaft = tool.children[0]
  const lid = get('mod-readerLid')
  sample('connect', 1)
  near(
    pos(get('LID_SEATING_ORIGIN_ANCHOR')).distanceTo(pos(get('READER_LID_SEATED_ORIGIN_ANCHOR'))),
    0,
    1e-5,
  )
  for (let side = 1; side <= 2; side++) {
    const contacts = bounds(get('CONNECTOR_' + side + '_CONTACTS_MESH'))
    for (let i = 1; i <= 4; i++) {
      const tip = bounds(get('LID_RECEIVER_' + side + '_CONTACT_' + i + '_MESH')).getCenter(new Vector3())
      assert.ok(tip.x >= contacts.min.x && tip.x <= contacts.max.x)
      assert.ok(tip.z >= contacts.min.z && tip.z <= contacts.max.z)
    }
  }
  for (const [time, side] of [
    [0.12, 'RIGHT'],
    [0.46, 'LEFT'],
  ]) {
    sample('tighten', time)
    const axis = pos(get('READER_' + side + '_FRAME_MOUNT_ANCHOR'))
    assert.ok(tool.visible)
    near(pos(tool).x, axis.x)
    near(pos(tool).z, axis.z)
  }
  for (let i = 0; i <= 100; i++) {
    sample('tighten', i / 100)
    if (left.visible) assert.ok(!bounds(left).intersectsBox(bounds(handle)))
    if (tool.visible) {
      assert.ok(!bounds(shaft).intersectsBox(bounds(handle)))
      assert.ok(!bounds(shaft).intersectsBox(bounds(lid)))
    }
  }
  near(pos(get('LID_SEATING_ORIGIN_ANCHOR')).distanceTo(pos(get('LID_DOCK_ORIGIN_ANCHOR'))), 0, 1e-5)
})

test('四行堆栈分别通过对应侧窗，避让导销，四处防脱螺钉对中后还原托盘', check, async () => {
  await load()
  for (const row of 'ABCD') {
    const { sample, get, tool } = setup('stacker', row + '3')
    const panel = get('mod-side')
    panel.traverse((n) => {
      if (n.isMesh) n.material.side = DoubleSide
    })
    const track = get('TRACK_ASSEMBLY')
    const carriage = get('SHUTTLE_X_CARRIAGE')
    const foot = get('SUPPORT_FOOT_1_MESH')
    const front = get('FRONT_STACKER_SUPPORT_ANCHOR')
    sample('connect', 0)
    assert.ok(bounds(track).min.x > bounds(panel).max.x)
    sample('connect', 0.84)
    const swept = bounds(track)
    assert.ok(swept.min.x < bounds(panel).min.x)
    assert.ok(swept.min.y > bounds(get('FRONT_STACKER_ALIGNMENT_PIN_MESH')).max.y)
    for (const y of [swept.min.y, swept.max.y])
      for (const z of [swept.min.z, swept.max.z]) {
        const ray = new Raycaster(new Vector3(0.31, y, z), new Vector3(1, 0, 0))
        assert.equal(ray.intersectObject(panel).length, 0)
      }
    sample('seat', 1)
    near(bounds(foot).min.y, -0.153)
    near(pos(get('ADAPTER_LOCATING_BORE_1_ANCHOR')).distanceTo(pos(front)), 0)
    near(pos(get('ADAPTER_LOCATING_BORE_2_ANCHOR')).distanceTo(pos(get('REAR_STACKER_SUPPORT_ANCHOR'))), 0)
    for (const [i, id] of [1, 2, 4, 3].entries()) {
      sample('tighten', ((i + 0.4) * 0.83) / 4)
      const axis = pos(get('TRACK_CAPTIVE_' + id + '_BORE_AXIS_ANCHOR'))
      assert.ok(tool.visible)
      near(pos(tool).x, axis.x)
      near(pos(tool).z, axis.z)
      assert.ok(!bounds(tool).intersectsBox(bounds(carriage)))
      near(pos(carriage).x, pos(get('SHUTTLE_STOWED_DATUM_ANCHOR')).x)
    }
    sample('tighten', 1)
    near(pos(carriage).x, pos(get('SHUTTLE_HOME_DATUM_ANCHOR')).x)
  }
})

test('仅更换盖板、围框、磁力块时保持底座和塔体静止', check, async () => {
  await load()
  for (const [part, item] of [
    ['stackerChuteCovered', 'chuteCover'],
    ['chuteStagingCovered', 'chuteCover'],
    ['vacuumTall', 'collarTall'],
    ['stagingMagnetic', 'magnetic'],
    ['stackerMagnetic', 'magnetic'],
  ]) {
    const slot = part === 'vacuumTall' ? 'A3' : 'D3'
    const files = moduleFiles(part, slot).filter((id) => id !== 'mod-' + item)
    const { sample, seated, tool, tile, module, get } = setup(part, slot, files)
    const accessory = get('mod-' + item)
    const fixed = module.children.filter((n) => n !== accessory).map((n) => [n, n.matrixWorld.clone()])
    sample('align', 0)
    assert.ok(!accessory.visible)
    for (const step of ['align', 'seat'])
      for (const t of [0, 0.35, 0.8, 1]) {
        sample(step, t)
        for (const [n, rest] of fixed) assert.ok(n.visible && rest.equals(n.matrixWorld))
        assert.ok(!tile.visible && !tool.visible)
      }
    seated()
  }
})

test('废料槽沿台前进场，废料桶先固定环框再从开口放入桶身', check, async () => {
  await load()
  const chute = setup('chuteCovered', 'D3')
  for (let i = 0; i <= 40; i++) {
    chute.sample('tighten', 0.57 + (0.43 * i) / 40)
    const back = chute.get('OUTLET_REAR_WALL_MESH')
    assert.ok(bounds(back).min.z > 0.1)
  }
  const bin = setup('trash', 'A1')
  const body = bin.get('LIFT_OUT_BIN_BODY')
  bin.sample('tighten', 0.45)
  assert.ok(!body.visible && bin.get('TRASH_FRAME_DECK_RING').visible)
  bin.sample('tighten', 0.64)
  assert.ok(body.visible && bounds(body).min.y > 0)
  bin.sample('tighten', 1)
  near(bounds(body).min.y, -0.133)
})

test('堆栈与主机共用烤漆，四孔金属侧板、斜面灯和短支脚保持安装基准', check, async () => {
  await load()
  const read = async (key) => {
    const bytes = await readFile(url(key))
    return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  }
  const device = await read('device')
  for (const key of ['mod-tower', 'mod-side', 'mod-sideCover']) {
    const token = key === 'mod-tower' ? 'MAT_FLEX_PAINT_SILVER' : 'MAT_FLEX_PAINT_BLACK'
    const asset = await read(key)
    assert.deepEqual(asset.materials.find((m) => m.name === token), device.materials.find((m) => m.name === token))
    const group = files.get(key)
    group.updateMatrixWorld(true)
    const coating = key === 'mod-tower'
      ? /^(TOWER_(LOWER_SIDE|OUTER_SERVICE|INBOARD_LOWER)|HOPPER_(BACK_PANEL|OUTER_SIDE|TOP_CAP)|LOADING_DOOR_FRAME)/
      : /^(LOWER_OPAQUE_INTERFACE|METAL_PANEL_|ACCESS_COVER_)/
    let painted = 0
    group.traverse((o) => {
      if (!o.isMesh || !coating.test(o.name)) return
      assert.equal(o.material.name, token, o.name)
      assert.equal(o.material.transparent, false)
      painted++
    })
    assert.equal(painted, key === 'mod-tower' ? 9 : key === 'mod-side' ? 3 : 2)
  }
  const panel = files.get('mod-side')
  for (const row of 'ABCD') {
    const seat = pos(panel.getObjectByName('ROW_' + row + '_COVER_SEAT_ANCHOR'))
    const ray = new Raycaster(seat.clone().setX(0.02), new Vector3(-1, 0, 0))
    assert.equal(ray.intersectObject(panel).length, 0)
    ray.ray.origin.y = 0.24
    assert.equal(ray.intersectObject(panel)[0].object.material.name, 'MAT_FLEX_PAINT_BLACK')
  }
  const get = (name) => files.get('mod-tower').getObjectByName(name)
  const base = bounds(get('TOWER_BOTTOM_MESH')).min.y
  for (let i = 1; i <= 4; i++) {
    const foot = bounds(get('SUPPORT_FOOT_' + i + '_MESH'))
    const stem = bounds(get('R12_STACKER_FOOT_STEM_' + i))
    near(foot.min.y, -0.153)
    near(base - foot.min.y, 0.013)
    assert.ok(stem.min.y <= foot.max.y && stem.max.y >= base)
  }
  const porch = get('LED_PORCH_MESH')
  const lens = get('STATUS_LIGHT_MESH')
  near(porch.rotation.z, -14 * Math.PI / 180)
  // Sample the face itself at both edges and the centre, independently of the lens.
  for (const z of [-0.092, -0.043, 0.006]) {
    const top = (x) => new Raycaster(new Vector3(x, 0.15, z), new Vector3(0, -1, 0))
      .intersectObject(porch)[0].point.y
    near(top(0.506) - top(0.532), 0.026 * Math.tan(14 * Math.PI / 180), 1e-6)
  }
  near(lens.rotation.z, porch.rotation.z)
  near(porch.worldToLocal(pos(lens)).y * porch.scale.y, 0.004725)
  near(lens.worldToLocal(pos(get('STATUS_LED_CENTER_ANCHOR'))).y, 0.000225)
})

test('四排堆栈侧板沿用原亚克力下窗的四周留缝与外表面深度', check, async () => {
  await load()
  const device = files.get('device')
  const window = bounds(device.getObjectByName('WINDOW_R_LOWER'))
  const upper = bounds(device.getObjectByName('WINDOW_R_UPPER'))
  const frame = device.getObjectByName('FLEX_BODY_MESH')
  for (const row of 'ABCD') {
    const slot = row + '3'
    const module = buildModule('stacker', slot, files)
    const [x, y, z] = hardware.mounts[slot]
    module.position.set(x, z, -y).multiplyScalar(0.001)
    module.updateMatrixWorld(true)
    const panel = bounds(module.getObjectByName('mod-side'))
    for (const axis of ['y', 'z']) {
      near(panel.min[axis], window.min[axis])
      near(panel.max[axis], window.max[axis])
    }
    const face = bounds(module.getObjectByName('METAL_PANEL_OUTER_PANE_MESH'))
    near(face.max.x, window.max.x)
    // The reinforcement belongs behind the outer sheet. Leave the outer
    // screw heads exposed and seat every cover directly against the sheet.
    near(panel.max.x, face.max.x)
    assert.ok(bounds(module.getObjectByName('LOWER_OPAQUE_INTERFACE_MESH')).max.x < face.max.x)
    for (const cover of 'ABCD') near(pos(module.getObjectByName('mod-cover-' + cover)).x, face.max.x)
    const front = bounds(module.getObjectByName('mod-cover-D'))
    const screw = bounds(module.getObjectByName('FRAME_FRONT_LOWER_SCREW_MESH'))
    assert.ok(screw.min.z > front.max.z)
    assert.ok(upper.min.y - panel.max.y > 0.0015)
    for (const dir of [new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -1)]) {
      const ray = new Raycaster(new Vector3(0.6662, 0.105, -0.225), dir)
      const body = ray.intersectObject(frame)[0].point
      assert.ok(body.distanceTo(panel.clampPoint(body, new Vector3())) > 0.001)
    }
  }
})
