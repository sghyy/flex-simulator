import { tipMouthMm, ejectorRiseMm } from '../data/tipFit.ts'
import { Group, InstancedMesh, Matrix4, Mesh } from 'three'
import type { TipPlan } from '../motion/tip.ts'
import type { DiscardPlan } from '../motion/preview.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { TipMatch } from '../runtime/spatial.ts'
import { createGantry } from './gantry.ts'
import type { buildMachine } from './machine.ts'

type Machine = Pick<ReturnType<typeof buildMachine>, 'root' | 'anchors' | 'installed'>
type TipView = ReturnType<typeof createTipView>
const mounted = new WeakMap<Machine['installed'], Map<Device, TipView>>()

// Vacancies outlive the mounted mesh. A moved or rebuilt rack can have new
// batches, so keep the original matrices per batch and reconcile by rack ID.
const vacancies = new WeakMap<Machine['installed'], Map<InstancedMesh, Map<number, Matrix4>>>()
const hidden = new Matrix4().makeScale(0, 0, 0)

function vacancyMap(machine: Machine) {
  let map = vacancies.get(machine.installed)
  if (!map) {
    map = new Map()
    vacancies.set(machine.installed, map)
  }
  return map
}

function conceal(machine: Machine, batch: InstancedMesh, index: number, original?: Matrix4) {
  const map = vacancyMap(machine)
  const indices = map.get(batch) ?? new Map<number, Matrix4>()
  if (indices.has(index)) return
  const matrix = original ?? new Matrix4()
  if (!original) batch.getMatrixAt(index, matrix)
  indices.set(index, matrix)
  map.set(batch, indices)
  batch.setMatrixAt(index, hidden)
  batch.instanceMatrix.needsUpdate = true
}

function restore(machine: Machine, batch: InstancedMesh, index: number) {
  const map = vacancyMap(machine)
  const indices = map.get(batch)
  const matrix = indices?.get(index)
  if (!matrix || !indices) return
  batch.setMatrixAt(index, matrix)
  batch.instanceMatrix.needsUpdate = true
  indices.delete(index)
  if (!indices.size) map.delete(batch)
}

function syncVacancies(machine: Machine, devices: Devices) {
  const missing = new Map<InstancedMesh, Set<number>>()
  for (const { rack, indices } of devices.spatial.vacancies()) {
    const source = machine.installed.get(rack.id)
    for (const batch of source?.children ?? []) {
      if (!(batch instanceof InstancedMesh) || batch.name !== 'tips.' + rack.device.part) continue
      missing.set(batch, new Set(indices))
      for (const index of indices) conceal(machine, batch, index)
    }
  }
  for (const [batch, indices] of vacancyMap(machine))
    for (const index of indices.keys()) if (!missing.get(batch)?.has(index)) restore(machine, batch, index)
}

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

// Preserve the original instance matrices. One instanced draw per shell or
// filter pass is sufficient even when all 96 meshes move to the instrument.
function createTipView(machine: Machine, tool: Device, matches: readonly TipMatch[]) {
  const rack = matches[0].tip.origin.parent
  const source = machine.installed.get(rack.id)
  const owner = machine.installed.get(tool.id)
  if (!source || !owner || matches.some((m) => m.tip.origin.parent !== rack))
    throw new Error('Missing tip asset')
  const node = new Group()
  const single = matches.length === 1
  node.name = single ? 'mounted-tip.' + matches[0].nozzle : 'mounted-tips'
  node.userData.tipIds = matches.map((m) => m.tip.id)
  if (single) node.userData.tipId = matches[0].tip.id
  node.userData.slot = tool.mount
  const moves = matches.map(({ tip, nozzle }) => {
    const [x, y, z] = tipMouthMm(tool, nozzle)
    const [sx, sy, sz] = tip.origin.seatMm!
    if (single) node.position.set(x, z, -y).multiplyScalar(0.001)
    const shift = new Matrix4().makeTranslation(-sx / 1000, -sz / 1000, sy / 1000)
    if (!single) shift.premultiply(new Matrix4().makeTranslation(x / 1000, z / 1000, -y / 1000))
    return { index: tip.origin.index, shift }
  })
  const rest = node.position.clone()
  const pieces = source.children
    .filter(
      (child): child is InstancedMesh =>
        child instanceof InstancedMesh && child.name === 'tips.' + rack.device.part,
    )
    .map((batch) => {
      const mesh = single
        ? new Mesh(batch.geometry, batch.material)
        : new InstancedMesh(batch.geometry, batch.material, matches.length)
      mesh.layers.mask = batch.layers.mask
      mesh.castShadow = batch.castShadow
      mesh.receiveShadow = batch.receiveShadow
      mesh.userData.slot = tool.mount
      mesh.matrixAutoUpdate = false
      const originals = moves.map(({ index, shift }, i) => {
        if (index >= batch.count) throw new Error('Tip instance not available')
        const saved = new Matrix4()
        batch.getMatrixAt(index, saved)
        if (!saved.determinant()) throw new Error('Missing tip instance')
        const local = new Matrix4().multiplyMatrices(shift, saved)
        if (mesh instanceof InstancedMesh) mesh.setMatrixAt(i, local)
        else mesh.matrix.copy(local)
        return { index, saved }
      })
      if (mesh instanceof InstancedMesh) mesh.computeBoundingSphere()
      mesh.matrixWorldNeedsUpdate = true
      mesh.name = batch.name
      node.add(mesh)
      return { batch, originals, mesh }
    })
  if (!pieces.length) throw new Error('Missing rack batches')
  let active = false
  function show(onTool: boolean) {
    if (active === onTool) return
    for (const { batch, originals, mesh } of pieces) {
      for (const { index, saved } of originals) batch.setMatrixAt(index, onTool ? hidden : saved)
      batch.instanceMatrix.needsUpdate = true
      if (!onTool && mesh instanceof InstancedMesh) mesh.dispose()
    }
    if (onTool) {
      owner!.add(node)
      node.updateWorldMatrix(true, true)
    } else node.removeFromParent()
    active = onTool
  }
  const members = new Map(matches.map((m) => [m.nozzle, m.tip]))
  function valid(current: Machine, group: readonly TipMatch[]) {
    return (
      current.installed.get(tool.id) === owner &&
      current.installed.get(rack.id) === source &&
      matches.length === group.length &&
      (matches === group || group.every((m) => members.get(m.nozzle) === m.tip))
    )
  }
  function fall(fallMm: number, slideMm: number, visible: boolean) {
    node.position.copy(rest)
    node.position.y -= fallMm * 0.001
    node.position.z += slideMm * 0.001
    node.visible = visible
    node.updateWorldMatrix(true, true)
  }
  function retire(discarded: boolean) {
    for (const { batch, originals } of pieces) {
      for (const { index, saved } of originals) {
        if (discarded) conceal(machine, batch, index, saved)
        else restore(machine, batch, index)
      }
    }
  }
  return { show, valid, fall, retire, project: ejector(machine, tool) }
}

export function syncTipVisuals(machine: Machine, devices: Devices) {
  const cache = views(machine)
  for (const [tool, view] of cache) {
    if (!tool.valid || !view.valid(machine, devices.spatial.heldTips(tool))) {
      view.show(false)
      view.project(0)
      cache.delete(tool)
    }
  }
  syncVacancies(machine, devices)
  for (const mount of ['left', 'right']) {
    const tool = devices.at(mount)
    if (!tool || tool.definition?.kind !== 'pipette') continue
    const held = devices.spatial.heldTips(tool)
    if (held.length && !cache.has(tool)) {
      const view = createTipView(machine, tool, held)
      view.show(true)
      cache.set(tool, view)
    }
    ejector(machine, tool)(held.length ? ejectorRiseMm(tool) : 0)
  }
}

export function tipMotion(machine: Machine, plan: Omit<TipPlan, 'commit'>) {
  const rig = createGantry(machine)
  const cache = views(machine)
  const { tool, matches, duration } = plan
  const view = cache.get(tool) ?? createTipView(machine, tool, matches)
  if (!view.valid(machine, matches)) throw new Error('Stale tip preview')
  function sample(ms: number) {
    if (!view.valid(machine, matches)) throw new Error('Stale tip preview')
    const frame = plan.at(ms)
    rig.apply(frame.pose)
    view.show(frame.attached)
    view.project(frame.ejectorMm)
  }
  function finish(ms: number, attached: boolean) {
    sample(ms)
    if (attached) cache.set(tool, view)
    else cache.delete(tool)
  }
  return {
    duration,
    sample,
    commit: () => finish(duration, plan.attach),
    reset: () => finish(0, !plan.attach),
  }
}

export function discardMotion(machine: Machine, plan: Omit<DiscardPlan, 'commit'>) {
  const rig = createGantry(machine)
  const cache = views(machine)
  const { tool, matches, duration } = plan
  const view = cache.get(tool) ?? createTipView(machine, tool, matches)
  if (!view.valid(machine, matches)) throw new Error('Stale tip preview')
  function sample(ms: number) {
    if (!view.valid(machine, matches)) throw new Error('Stale tip preview')
    const frame = plan.at(ms)
    rig.apply(frame.pose)
    view.show(true)
    view.fall(frame.fallMm, frame.slideMm, frame.visible)
    view.project(frame.ejectorMm)
  }
  return {
    duration,
    sample,
    commit() {
      sample(duration)
      view.show(false)
      view.retire(true)
      cache.delete(tool)
    },
    reset() {
      view.retire(false)
      sample(0)
      cache.set(tool, view)
    },
  }
}
