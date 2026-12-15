import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { Box3, Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { create, fixtures } from '../src/flex/runtime/assembly.ts'
import { installParts, planInstall } from '../src/flex/runtime/install.ts'
import { manualAction } from '../src/flex/visual/manualAction.ts'
import { prepareInstallMotion } from '../src/flex/visual/installMotion.ts'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { detachPanels } from '../src/flex/visual/previewDeck.ts'
import { temporaryChute, toolMotion } from '../src/flex/visual/toolMotion.ts'
import { createProbeKit } from '../src/flex/visual/probeMotion.ts'
import { partsTransfer } from '../src/world/partsTransfer.ts'
import { manualSequence } from '../src/manualSequence.ts'
import { benchOrigin } from '../src/world/worktop.ts'
import { deckStation, handStation } from '../src/world/workPositions.ts'
import { handRig } from '../src/world/handRig.ts'
import { armClearance } from '../src/world/armClearance.ts'
import { bodyFrame, clearShoulders, restArm } from '../src/world/operatorBody.ts'
import { gripHand, leanToContacts, manualGrip } from '../src/world/handContact.ts'
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }

const loader = new GLTFLoader().register(() => ({
  name: 'NO_TEXTURES',
  loadTexture: () => Promise.resolve(null),
}))
const files = new Map()
async function asset(name) {
  if (!files.has(name)) {
    const data = await readFile(new URL('../public/models/local/' + name + '.glb', import.meta.url))
    const gltf = await loader.parseAsync(new Uint8Array(data).buffer, '')
    gltf.scene.name = name
    gltf.scene.animations = gltf.animations
    files.set(name, gltf.scene)
  }
  return files.get(name).clone()
}

function contacts(frame) {
  const { grips } = frame
  assert.equal(grips.length, 2)
  const lead = grips.find((g) => g.role === 'lead')
  const brace = grips.find((g) => g.role === 'brace')
  assert.ok(lead && brace && lead.side === -brace.side)
  for (const { point, axis, weight, phase } of grips) {
    assert.ok(weight >= 0 && weight <= 1 && Number.isFinite(point.length()))
    assert.ok(Math.abs(axis.length() - 1) < 1e-6)
    assert.ok(['approach', 'contact', 'release'].includes(phase))
  }
  if (lead.weight === 1 && brace.weight === 1)
    assert.ok(lead.point.distanceTo(brace.point) > 0.066, 'separate hands')
  return { lead, brace }
}

async function preview(part, slot) {
  for (const key of moduleFiles(part, slot)) await asset(key)
  const module = buildModule(part, slot, files)
  const panels = detachPanels(module)
  const tile = await asset('col' + slot[1])
  const root = new Group()
  const rearTile = part === 'cycler' ? await asset('col1') : undefined
  const cover = part === 'cycler' ? await asset('cover') : undefined
  if (cover) {
    cover.name = 'Install.AccessPanel'
    cover.position.z = 0.214
    rearTile.position.z = -0.107
  }
  const mount = (o) => {
    root.add(o)
    return () => o.removeFromParent()
  }
  const motion = await prepareInstallMotion({
    installPreview: () => ({ module, panels, tile, rearTile, cover, mount }),
  }, slot, part)
  const incoming = motion.incoming()
  assert.equal(root.children.length, 0, 'staging does not mount')
  assert.ok(incoming?.payload?.visible, part)
  assert.ok(incoming.grips.every((g) => g.weight === 1))
  return { motion, incoming, root }
}

test('Existing deck assets retain identity, support and hand-off windows in both directions', async () => {
  for (const part of installParts) {
    const first = fixtures[part].slots[0]
    const slots = ['temperature', 'shaker', 'trash'].includes(part) ? [first, 'A3'] : [first]
    for (const slot of slots) {
      const { motion, incoming, root } = await preview(part, slot)
      const expected = new Set()
      for (const remove of [false, true]) {
        const flow = planInstall(remove ? { [slot]: create(part) } : {}, slot, remove ? 'remove' : 'install', part)
        const payloads = new Map()
        const outgoing = new Set()
        let strokes = 0
        let plugs = 0
        for (let p = flow.pose(); !['done', 'choose'].includes(p.step); p = flow.advance(1000 / 60)) {
          if (p.step === 'plug') continue
          motion.sample(p.motion, p.progress)
          const f = motion.hands(p, remove)
          if (!f) continue
          const { lead, brace } = contacts(f)
          if (lead.weight === 1 && lead.style === 'driver') {
            assert.equal(brace.weight, 1)
            strokes++
          }
          if (lead.style === 'plug') {
            assert.equal(brace.weight, 1)
            if (part !== 'cycler') assert.equal(lead.side, slot.endsWith('1') ? -1 : 1)
            plugs++
          }
          if (!f.payload) continue
          const node = f.payload
          assert.ok(node.visible && f.marker)
          if (node === incoming.payload && ['temperature', 'cycler'].includes(part)) {
            for (const g of f.grips) {
              assert.equal(g.style, 'bar')
              const local = node.worldToLocal(g.point.clone())
              assert.ok(Math.abs(local.y - (part === 'temperature' ? 0.029 : 0.0215)) < 1e-6)
            }
          }
          if (payloads.has(f.marker.id)) assert.equal(payloads.get(f.marker.id), node)
          payloads.set(f.marker.id, node)
          if (f.marker.kind === 'remove') {
            if (f.departing) outgoing.delete(node)
            else outgoing.add(node)
          }
        }
        assert.equal(outgoing.size, 0, part + ' every removed payload has a bench hand-off')
        assert.equal(strokes > 0, part !== 'magnetic')
        assert.equal(plugs > 0, ['temperature', 'shaker', 'cycler'].includes(part))
        assert.ok([...payloads.values()].includes(incoming.payload), 'same pre-staged carrier ' + part)
        if (!remove) {
          for (const node of payloads.values()) expected.add(node)
          assert.equal(expected.size, payloads.size)
          const extras = moduleFiles(part, slot).filter((key) => !/^mod-(front|side|sideCover)$/.test(key))
          const old = part === 'magnetic' ? 0 : part === 'cycler' ? 3 : 1
          assert.equal(expected.size, old + extras.length + Number(part === 'trash'), part)
        } else {
          for (const node of payloads.values()) expected.delete(node)
          assert.equal(expected.size, 0, part)
        }
      }
      motion.dispose()
      assert.equal(root.children.length, 0)
    }
  }
})

function visibleBox(node) {
  node.updateWorldMatrix(true, true)
  const box = new Box3()
  node.traverseVisible((child) => {
    if (!child.isMesh) return
    const g = child.isInstancedMesh ? child : child.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    box.union(g.boundingBox.clone().applyMatrix4(child.matrixWorld))
  })
  return box
}

function serviceBench() {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  camera.position.set(0.2, 0.517, 0.43)
  const manual = manualAction(() => {}, () => new Vector3(), () => {})
  const guide = { observe: () => 180 }
  const transfer = partsTransfer(scene, camera, benchOrigin, manual, guide, () => {})
  const pieces = () => scene.children[0]?.children.filter((child) => !child.name.includes('cradle')) ?? []
  return { scene, manual, transfer, pieces, guide, camera }
}

test('Full GLB removal and fitting sequences reserve all simultaneous bench locations', async () => {
  const errors = []
  for (const part of installParts) {
    const slot = fixtures[part].slots[0]
    for (const remove of [false, true]) {
      const { motion, incoming, root } = await preview(part, slot)
      const [x, y, z] = hardware.mounts[slot]
      root.position.set(x, z, -y).multiplyScalar(0.001)
      root.updateMatrixWorld(true)
      const { scene, manual, transfer, pieces } = serviceBench()
      const flow = planInstall(remove ? { [slot]: create(part) } : {}, slot, remove ? 'remove' : 'install', part)
      const moved = new Set()
      const sizes = (g) => visibleBox(g).getSize(new Vector3()).toArray().map((v) => Math.round(v * 1000)).join('x')
      if (!remove) {
        transfer.prepare(incoming)
        if (transfer.count !== 1) errors.push(part + ' incoming ' + sizes(incoming.payload))
      }
      const prepared = pieces()[0]
      for (let p = flow.pose(); !['done', 'choose'].includes(p.step); p = flow.advance(48)) {
        if (p.step === 'plug') continue
        motion.sample(p.motion, p.progress)
        const f = motion.hands(p, remove)
        transfer.mask()
        if (!f?.payload || moved.has(f.payload) || (!f.departing && f.marker.kind !== 'place')) continue
        const node = f.payload
        moved.add(node)
        const start = node.getWorldPosition(new Vector3())
        const prompts = []
        const wait = (cue, _station, resume) => { prompts.push(cue.kind); resume() }
        const ok = transfer.move(f, deckStation(slot, part), wait)
        if (!ok) {
          errors.push([part, remove ? 'remove' : 'install', f.marker.id, sizes(node), 'used', ...pieces().map(sizes)].join(' '))
          continue
        }
        assert.equal(node.visible, false)
        const copy = !remove && node === incoming.payload ? prepared : pieces().at(-1)
        assert.equal(copy?.name, node.name)
        let elapsed = 0
        while (transfer.moving) {
          transfer.tick(32)
          elapsed += 32
          assert.ok(elapsed < 5000)
          if (transfer.moving) {
            assert.equal(node.visible, false)
            assert.equal(manual.grips.length, 2)
            const delta = manual.grips[0].point.clone().sub(f.grips[0].point)
            const second = manual.grips[1].point.clone().sub(f.grips[1].point)
            assert.ok(delta.distanceTo(second) < 1e-7)
            assert.ok(copy.getWorldPosition(new Vector3()).sub(start).distanceTo(delta) < 1e-7)
          }
        }
        assert.deepEqual(prompts, f.departing ? ['place'] : ['take', 'place'])
        assert.equal(node.visible, !f.departing)
        assert.equal(pieces().length, transfer.count)
        const boxes = pieces().map(visibleBox)
        for (const [i, box] of boxes.entries()) {
          assert.ok(box.min.y >= benchOrigin.y)
          for (const other of boxes.slice(i + 1)) assert.ok(!box.intersectsBox(other), part)
        }
      }
      transfer.clear()
      motion.dispose()
      assert.equal(transfer.count, 0)
      assert.equal(scene.children.length, 0)
      assert.equal(root.children.length, 0)
    }
  }
  assert.deepEqual(errors, [])
})

test('Cancellation from pick, mid-carry or place clears prompts, supports and every preview', async () => {
  for (const part of installParts) {
    const slot = fixtures[part].slots[0]
    for (const stop of ['pick', 'carry', 'place']) {
      const { motion, incoming, root } = await preview(part, slot)
      const { scene, manual, transfer, guide } = serviceBench()
      manual.setDoor(true)
      const sequence = manualSequence(manual, guide, () => {}, () => {}, () => true, () => false, transfer)
      sequence.begin(false)
      transfer.prepare(incoming)
      const progress = part.startsWith('stacker') ? 0.21 : 0.5
      motion.sample('align', progress)
      const frame = motion.hands({ leg: 0, motion: 'align', progress }, false)
      sequence.show(frame, deckStation(slot, part))
      for (let i = 0; i < 30 && !manual.prompt; i++) sequence.held(32)
      assert.equal(manual.prompt?.kind, 'take')
      if (stop !== 'pick') {
        assert.ok(manual.activate())
        for (let i = 0; i < 14; i++) sequence.held(32)
        assert.ok(transfer.moving && !frame.payload.visible)
        if (stop === 'place') {
          for (let i = 0; i < 60 && !manual.prompt; i++) sequence.held(32)
          assert.equal(manual.prompt?.kind, 'place')
        }
      }
      sequence.finish()
      motion.dispose()
      assert.ok(!manual.prompt && !manual.activate() && !manual.grips.length)
      assert.ok(!transfer.moving && !transfer.tick(60))
      assert.equal(transfer.count, 0)
      assert.equal(scene.children.length, 0)
      assert.equal(root.children.length, 0)
    }
  }
})

test('Narrow instruments, gripper and wide heads keep the same brace while the driver changes sockets', () => {
  for (const part of ['single50', 'single1000', 'eight50', 'eight1000', 'head200', 'head1000', 'grip']) {
    for (const remove of [false, true]) {
      const object = new Group()
      object.rotation.y = -0.11
      const motion = toolMotion(object, part, remove)
      let origin
      let previous
      let priorBrace
      let handoff = false
      for (let t = 0; t < motion.duration; t += 1000 / 60) {
        motion.sample(t)
        const f = motion.hands(t)
        const { lead, brace } = contacts(f)
        // Borrowing / parking the driver clears the hands while the
        // instrument is supported by its mount. Neither side of that
        // transition may reinstate a fully planted brace in one frame.
        if (priorBrace) {
          assert.ok(Math.abs(priorBrace.weight - brace.weight) < 0.15)
          if (priorBrace.carrying !== !!f.payload) {
            assert.ok(priorBrace.weight < 0.03 && brace.weight < 0.03)
            assert.ok(lead.weight < 0.03)
          }
        }
        priorBrace = { weight: brace.weight, carrying: !!f.payload }
        const local = object.worldToLocal(brace.point.clone())
        origin ??= local
        assert.ok(local.distanceTo(origin) < 1e-7)
        if (f.payload) {
          assert.equal(f.payload, object)
          assert.equal(f.marker.kind, remove ? 'remove' : 'place')
          handoff ||= !!f.departing
        }
        if (lead.style === 'driver' && lead.weight === 1) {
          if (previous) assert.ok(previous.distanceTo(lead.point) < 0.018, part + ' wrist transfer')
          previous = lead.point
        }
      }
      assert.ok(previous)
      assert.equal(handoff, remove)
      motion.dispose()
    }
  }
})

test('One loan per stroke group, asynchronous parking, no late callback after cancellation', async () => {
  const manual = manualAction(() => {}, () => new Vector3(), () => {})
  const transferred = (operation) => new Promise((resolve) => assert.ok(operation(resolve)))
  manual.borrow = async () => {}
  manual.park = async () => {}
  await transferred(manual.borrowTool)
  assert.ok(manual.borrowed)
  assert.equal(manual.borrowTool(() => {}), false)
  await transferred(manual.parkTool)
  assert.ok(!manual.borrowed)
  await transferred(manual.borrowTool)
  let resume, signal, completed = false
  manual.park = (s) => new Promise((resolve) => { signal = s; resume = resolve })
  assert.equal(manual.parkTool(() => { completed = true }), true)
  await Promise.resolve()
  manual.releaseTool()
  assert.ok(signal.aborted)
  resume()
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(!completed && !manual.borrowed && !manual.borrowing)
})

test('Temporary chute and cover travel together, return to the original fixture and survive cancellation', async () => {
  const module = new Group()
  const chute = await asset('mod-chute')
  const lid = await asset('mod-chuteCover')
  module.add(chute, lid)
  const kit = temporaryChute(module)
  const take = kit.motion(false)
  take.sample(take.duration - 140)
  const removed = take.hands(take.duration - 140)
  contacts(removed)
  assert.ok(removed.departing)
  assert.ok(!chute.visible && !lid.visible)
  assert.equal(removed.payload.children.length, 2)
  take.sample(take.duration)
  assert.ok(!removed.payload.visible)
  const put = kit.motion(true)
  put.sample(140)
  const returned = put.hands(140)
  assert.equal(returned.payload, removed.payload)
  assert.equal(returned.marker.kind, 'place')
  put.sample(put.duration)
  assert.ok(chute.visible && lid.visible)
  take.sample(300)
  kit.restore()
  assert.ok(chute.visible && lid.visible)
  assert.deepEqual(module.children, [chute, lid])
})

test('Pinch and steady the fixed housing during probe fitting, jaw pin exchange and return', async () => {
  for (const part of ['single50', 'eight1000', 'head200', 'grip']) {
    const root = new Group()
    const tool = await asset(part)
    const mount = part === 'grip' ? 'extension' : 'left'
    tool.userData.slot = mount
    tool.position.set(0.1, 0.51, -0.11)
    root.add(tool)
    if (part === 'grip') {
      tool.add(await asset('zLift'))
      for (const [key, z] of [['jawLeft', 0.103825], ['jawRight', 0.044825]]) {
        const jaw = await asset(key)
        jaw.position.set(0.0195, -0.1833, z)
        tool.add(jaw)
      }
    } else {
      root.add(await asset('device'))
      tool.add(await asset(part === 'head200' ? 'ejector96' : part === 'eight1000' ? 'ejector8' : 'ejector1'))
    }
    const kit = createProbeKit({ root, installed: new Map([['tool', tool]]) }, {})
    for (const action of part === 'grip' ? ['frontPin', 'rearPin', 'storePin'] : ['attachProbe', 'removeProbe']) {
      const motion = kit.motion(action, mount, part)
      let steady = false
      for (let ms = 0; ms < motion.duration; ms += 1000 / 60) {
        motion.sample(ms)
        const { lead, brace } = contacts(motion.hands(ms))
        assert.equal(lead.style, 'pinch')
        assert.equal(lead.side, 1)
        // The operator turns between the pillar and nozzle at the prompt.
        // The brace must be free on both sides of the mid-stroke pause.
        if (part !== 'grip' && Math.abs(ms / motion.duration - 0.57) < 0.008)
          assert.equal(brace.weight, 0)
        steady ||= lead.weight === 1 && brace.weight === 1
      }
      assert.ok(steady)
      motion.sample(motion.duration)
    }
    kit.dispose()
  }
})

test('a loaded turn applies one pose to both grips and the visible GLB, then freezes at the prompt', async () => {
  const effort = []
  for (const [part, kind] of [['stacker', 'light'], ['magnetic', 'regular'], ['temperature', 'heavy'], ['cycler', 'large']]) {
    const slot = fixtures[part].slots[0]
    const { motion, incoming } = await preview(part, slot)
    const { camera, transfer, manual, guide, pieces } = serviceBench()
    guide.observe = () => 960
    const source = incoming.payload
    const local = incoming.grips.map(g => source.worldToLocal(g.point.clone()))
    const axis = incoming.grips.map(g => g.axis.clone().transformDirection(source.matrixWorld.clone().invert()))
    let peak = 0
    for (const leaving of [false, true]) {
      const frame = leaving ? { ...incoming, departing: true, marker: { ...incoming.marker, kind: 'remove' } } : incoming
      let next
      const wait = (cue, _, resume) => {
        if (cue.kind === 'take') resume()
        else next = resume
      }
      camera.rotation.y = 0
      assert.ok(transfer.move(frame, deckStation(slot, part), wait))
      const copy = pieces()[0]
      const initial = copy.position.clone()
      const phases = new Set()
      let steps = 0, rotation = 0
      const tick = () => {
        assert.ok(++steps < 300)
        transfer.tick(20)
        const state = transfer.state
        if (!state) return
        phases.add(state.phase)
        assert.equal(state.kind, kind)
        peak = Math.max(peak, state.load)
        if (state.phase === 'carry') {
          camera.rotation.y += 0.014
          camera.position.x += 0.008
        }
        transfer.syncPose(undefined, 0.008 * steps)
        const { lead, brace } = contacts({ grips: manual.grips })
        assert.ok(brace.weight >= lead.weight)
        if (state.phase === 'grasp') assert.deepEqual(copy.position, initial)
        if (state.phase === 'release') assert.equal(state.load, 0)
        if (state.load > 0) assert.equal(lead.phase, 'contact')
        copy.updateWorldMatrix(true, false)
        rotation = Math.max(rotation, copy.quaternion.angleTo(source.quaternion))
        for (const [i, g] of manual.grips.entries()) {
          assert.ok(local[i].clone().applyMatrix4(copy.matrixWorld).distanceTo(g.point) < 1e-7)
          assert.ok(axis[i].clone().transformDirection(copy.matrixWorld).distanceTo(g.axis) < 1e-7)
        }
      }
      while (transfer.moving) tick()
      assert.ok(rotation > 0.3)
      assert.equal(transfer.state.phase, 'wait')
      const still = copy.matrixWorld.clone()
      transfer.syncPose(-0.7, 23)
      copy.updateWorldMatrix(true, false)
      assert.deepEqual(copy.matrixWorld, still)
      next()
      while (transfer.moving) tick()
      assert.ok(phases.has('lift') && phases.has('carry') && phases.has('lower') && phases.has('settle'))
      assert.equal(phases.has('grasp'), !leaving)
      assert.equal(phases.has('release'), leaving)
      assert.equal(transfer.state, undefined)
      assert.equal(source.visible, !leaving)
      assert.ok(copy.quaternion.angleTo(source.quaternion) < 1e-6)
    }
    effort.push(peak)
    transfer.clear()
    motion.dispose()
  }
  assert.ok(effort.every((v, i) => v > (effort[i - 1] ?? 0) && v <= 1))
})

test('the guided C3 magnetic block stops before release and both gloves clear the installed tower and plate', async () => {
  const hands = await Promise.all(['left', 'right'].map(async (side) => {
    const bytes = await readFile(new URL('../src/world/hands/' + side + '.glb', import.meta.url))
    return handRig((await loader.parseAsync(new Uint8Array(bytes).buffer, '')).scene, side)
  }))
  for (const key of moduleFiles('stacker', 'C3')) await asset(key)
  const neighbour = buildModule('stacker', 'C3', files)
  const { motion, root } = await preview('magnetic', 'C3')
  const [x, y, z] = hardware.mounts.C3
  root.position.set(x, z, -y).multiplyScalar(0.001)
  root.add(neighbour)
  root.updateMatrixWorld(true)
  const env = { open: true, bin: true, mounted: new Map([['C3', neighbour]]) }
  for (const height of [0.347, 0.517, 0.797]) {
    const solver = armClearance()
    for (let frame = 0; frame <= 90; frame++) {
      const progress = frame / 90
      motion.sample('seat', progress)
      const f = motion.hands({ leg: 0, motion: 'seat', progress }, false)
      const { eye, target } = handStation(f.marker, height, 'deckRight')
      // Recorded horizontal body direction, with the head looking a little further right.
      const body = bodyFrame(eye, target.sub(eye).normalize(), -0.297, height)
      clearShoulders(body, env)
      const targets = f.grips.map(({ side, point, axis, style, twist, weight, phase }, i) => {
        const t = restArm(body, side, env)
        if (phase === 'release') assert.ok(Math.abs(f.marker.point.y - 0.043) < 1e-6)
        gripHand(manualGrip(body, side, point, axis, style, twist, weight), t)
        t.contactPhase = phase
        hands[i].pose(t.pointing, t.grip, t.pinch, false, t)
        return t
      })
      leanToContacts(body, targets)
      const { report } = solver.sample(body, targets, hands, env, frame * 1000 / 60, false)
      for (const arm of report.arms) {
        if (arm.weight < 0.999) continue
        assert.ok(arm.driftMm < 0.1 && arm.depthMm < 1, JSON.stringify({ height, frame, arm }))
      }
    }
  }
  motion.dispose()
})
