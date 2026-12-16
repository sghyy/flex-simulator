import { tipMouthMm, ejectorRiseMm } from '../data/tipFit.ts'
import { Group, InstancedMesh, Matrix4, Mesh } from 'three'
import type { TipPlan } from '../motion/tip.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { Tip } from '../runtime/spatial.ts'
import { createGantry } from './gantry.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'root' | 'anchors' | 'installed'>
type TipView = ReturnType<typeof createTipView>
const mounted = new WeakMap<Machine['installed'], Map<Tip, TipView>>()

function views(machine: Machine) {
  let cache = mounted.get(machine.installed)
  if (!cache) {
    cache = new Map()
    mounted.set(machine.installed, cache)
  }
  return cache
}

// Model-local rest poses survive seeks, cancellation and a second animation
// built with tips already held. Never accumulate an offset on the last sample.
const restHeights = new WeakMap<Group, number>()
function ejector(machine: Machine, tool: Device) {
  const owner = machine.installed.get(tool.id)
  const part = owner?.children.find(
    (o) =>
      o.name ===
      'ejector' + (tool.part.startsWith('head') ? '96' : tool.part.startsWith('eight') ? '8' : '1'),
  ) as Group | undefined
  if (!part) throw new Error('Missing ejector mesh')
  if (!restHeights.has(part)) restHeights.set(part, part.position.y)
  const rest = restHeights.get(part)!
  return (mm: number) => {
    part.position.y = rest + mm * 0.001
    part.updateWorldMatrix(true, true)
  }
}

// Each rack may use several instancing batches, e.g. shell and filter. Reuse
// their geometry/material but preserve the exact original matrix for undo.
function createTipView(machine: Machine, tip: Tip, tool: Device, nozzle: string) {
  const rack = tip.origin.parent
  const source = machine.installed.get(rack.id)
  const owner = machine.installed.get(tool.id)
  const anchor = tipMouthMm(tool, nozzle)
  const seat = tip.origin.seatMm
  if (!source || !owner || !anchor || !seat) throw new Error('Missing tip asset')
  const node = new Group()
  node.name = 'mounted-tip.' + nozzle
  node.userData.tipId = tip.id
  node.userData.slot = tool.mount
  node.position.set(anchor[0], anchor[2], -anchor[1]).multiplyScalar(0.001)
  const index = tip.origin.index
  const inverseSeat = new Matrix4().makeTranslation(-seat[0] / 1000, -seat[2] / 1000, seat[1] / 1000)
  const hidden = new Matrix4().makeScale(0, 0, 0)
  const pieces = source.children
    .filter(
      (child): child is InstancedMesh =>
        child instanceof InstancedMesh && child.name === 'tips.' + rack.device.part,
    )
    .map((batch) => {
      if (index >= batch.count) throw new Error('Tip instance not available')
      const saved = new Matrix4()
      batch.getMatrixAt(index, saved)
      const mesh = new Mesh(batch.geometry, batch.material)
      mesh.layers.mask = batch.layers.mask
      mesh.castShadow = batch.castShadow
      mesh.receiveShadow = batch.receiveShadow
      mesh.userData.slot = tool.mount
      mesh.matrixAutoUpdate = false
      mesh.matrix.multiplyMatrices(inverseSeat, saved)
      mesh.matrixWorldNeedsUpdate = true
      mesh.name = batch.name
      node.add(mesh)
      return { batch, saved }
    })
  if (!pieces.length) throw new Error('Missing rack batches')
  let active = false
  function show(onTool: boolean) {
    if (active === onTool) return
    for (const { batch, saved } of pieces) {
      batch.setMatrixAt(index, onTool ? hidden : saved)
      batch.instanceMatrix.needsUpdate = true
    }
    if (onTool) {
      owner!.add(node)
      node.updateWorldMatrix(true, true)
    } else node.removeFromParent()
    active = onTool
  }
  const valid = (current: Machine) =>
    current.installed.get(tool.id) === owner && current.installed.get(rack.id) === source
  return { show, valid, tool, nozzle }
}

export function syncTipVisuals(machine: Machine, devices: Devices) {
  const cache = views(machine)
  for (const [tip, view] of cache) {
    const attachment = devices.spatial.attachment(tip)
    if (!view.valid(machine) || attachment?.tool !== view.tool || attachment.nozzle !== view.nozzle) {
      view.show(false)
      cache.delete(tip)
    }
  }
  for (const mount of ['left', 'right']) {
    const tool = devices.at(mount)
    if (!tool || tool.definition?.kind !== 'pipette') continue
    const held = Object.keys(tool.anchors).some((key) => devices.spatial.tipAt(tool, key))
    ejector(machine, tool)(held ? ejectorRiseMm(tool) : 0)
    for (const nozzle of Object.keys(tool.anchors)) {
      const tip = devices.spatial.tipAt(tool, nozzle)
      if (!tip || cache.has(tip)) continue
      const view = createTipView(machine, tip, tool, nozzle)
      view.show(true)
      cache.set(tip, view)
    }
  }
}

export function tipMotion(machine: Machine, plan: TipPlan) {
  const rig = createGantry(machine)
  const cache = views(machine)
  const { tip, tool, nozzle, duration } = plan
  const project = ejector(machine, tool)
  const view = cache.get(tip) ?? createTipView(machine, tip, tool, nozzle)
  if (view.nozzle !== nozzle || view.tool !== tool || !view.valid(machine))
    throw new Error('Stale tip preview')
  function sample(ms: number) {
    if (!view.valid(machine)) throw new Error('Stale tip preview')
    const frame = plan.at(ms)
    rig.apply(frame.pose)
    view.show(frame.attached)
    project(frame.ejectorMm)
  }
  function finish(ms: number, attached: boolean) {
    sample(ms)
    if (attached) cache.set(tip, view)
    else cache.delete(tip)
  }
  return {
    duration,
    sample,
    commit: () => finish(duration, plan.attach),
    reset: () => finish(0, !plan.attach),
  }
}
