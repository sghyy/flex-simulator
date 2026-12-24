import * as T from 'three'
import { splitFixture } from '../runtime/sharedFixtures.ts'
import { doorHinges } from './door.ts'
import { fitTemperatureCaddy } from './temperatureCaddy.ts'
import { fitShakerCaddy } from './shakerMotion.ts'
import hardware from '../data/hardware.ts'

// A cutout has one carrier. A combined fixture uses its own plate, never
// several overlapping pieces of deck. Only a standalone magnet keeps a tile.
const tower = ['tower', 'side', 'sideCover']
const chute = ['chute', 'front']
const layouts: Record<string, string[]> = {
  temperature: ['temperature'],
  shaker: ['shaker'],
  magnetic: ['magnetic'],
  cycler: ['cycler'],
  reader: ['reader', 'readerLid'],
  vacuum: ['vacuum'],
  vacuumShort: ['vacuum', 'collar'],
  vacuumTall: ['vacuum', 'collarTall'],
  vacuumSpacerShort: ['vacuum', 'spacerShort'],
  vacuumSpacerTall: ['vacuum', 'spacerTall'],
  hepa: ['hepa'],
  trash: ['trash'],
  staging: ['staging'],
  stagingMagnetic: ['staging', 'magnetic'],
  stacker: ['stackPlate', ...tower],
  stackerMagnetic: ['stackPlate', 'magnetic', ...tower],
  chute: ['chutePlate', ...chute],
  chuteCovered: ['chutePlate', ...chute, 'chuteCover'],
  chuteStaging: ['stagingChutePlate', ...chute],
  chuteStagingCovered: ['stagingChutePlate', ...chute, 'chuteCover'],
  stackerChute: ['stackChutePlate', ...tower, ...chute],
  stackerChuteCovered: ['stackChutePlate', ...tower, ...chute, 'chuteCover'],
}

export function moduleFiles(part: string, _slot: string): string[] {
  return (layouts[part] ?? []).map((key) => 'mod-' + key)
}

function mm(x: number, y: number, z: number) {
  return new T.Vector3(x / 1000, z / 1000, -y / 1000)
}

const origin = (v: number[]) => mm(v[0], v[1], v[2])
const mounts: Record<string, number[]> = hardware.mounts

// Sample the recorded inspection pose once, including the five secondary
// lid transforms. No clock, mixer or running animation is kept by the scene.
function openCycler(model: T.Group) {
  const clip = T.AnimationClip.findByName(model.animations, 'R10_TC_Lid_Open')
  if (!clip) throw new Error('热循环模块缺少开盖姿态。')
  const mixer = new T.AnimationMixer(model)
  const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  mixer.setTime(clip.duration)
}

export function buildModule(part: string, slot: string, files: Map<string, T.Group>): T.Group {
  return buildPieces(moduleFiles(part, slot), slot, files)
}

function buildPieces(keys: string[], slot: string, files: Map<string, T.Group>) {
  const group = new T.Group()
  const anchor = origin(mounts[slot === 'roof' ? 'D1' : slot])
  for (const file of keys) {
    const source = files.get(file)!
    if (file === 'mod-sideCover') {
      for (const row of 'DCBA') {
        const cover = source.clone()
        cover.name = 'mod-cover-' + row
        const panel = group.getObjectByName('mod-side')!
        const seat = panel.getObjectByName('ROW_' + row + '_COVER_SEAT_ANCHOR')!
        seat.getWorldPosition(cover.position)
        group.add(cover)
      }
      continue
    }
    const copy = source.clone()
    copy.name = file
    group.add(copy)
    // Recess the painted face to the same depth as WINDOW_R_LOWER.
    // Y and Z locate the tracks, independent of the outer panel margins.
    if (file === 'mod-side') copy.position.copy(mm(665.77, -20.01, -23.72)).sub(anchor)
    if (file === 'mod-hepa') copy.position.copy(mm(232.21, 276.31, 701))
    // The rendered handle on R3 crosses the tool shaft; inset the rigid
    // handle once, equally in the stationary and animated copies.
    if (file === 'mod-reader') copy.getObjectByName('CADDY_LIFT_HANDLE')!.position.x += 0.0042
    if (file === 'mod-readerLid') copy.position.copy(origin(hardware.fixtures.reader.areas[1]))
    if (file === 'mod-collar' || file === 'mod-collarTall')
      copy.position.copy(origin(hardware.fixtures.vacuum.areas[1]))
    if (file === 'mod-spacerShort' || file === 'mod-spacerTall')
      copy.position.copy(origin(hardware.fixtures.vacuum.areas[0]))
    if (file === 'mod-cycler') openCycler(copy)
    if (file === 'mod-temperature') fitTemperatureCaddy(copy)
    if (file === 'mod-shaker') fitShakerCaddy(copy)
    if (file === 'mod-trash') {
      // R5 is modelled about the centre of the opening. The left-hand cutout
      // uses the reverse orientation, with the two captive screw axes swapped.
      const mount = copy.getObjectByName('DECK_MOUNT_ANCHOR')!
      mount.getWorldPosition(copy.position).negate()
      if (slot[1] === '1') {
        copy.rotation.y = Math.PI
        copy.position.applyQuaternion(copy.quaternion).add(mm(128, 86, 0))
      }
    }
    // The split left/right exports use a half-turn about the nominal seat.
    if (slot[1] === '3' && (file === 'mod-temperature' || file === 'mod-shaker')) {
      copy.rotation.y = Math.PI
      copy.position.copy(mm(128, 86, 0))
    }
    copy.traverse((o) => {
      if (o instanceof T.Mesh && o.material.name === 'MAT_DEBUG_MODULE_BOUNDS') o.visible = false
    })
  }
  return group
}

// A plate swap must not disturb the tower rig, its moving shuttle, or
// inventory. Only prepare the new pieces. Touch the live tree at commit.
export function prepareRefit(group: T.Group, part: string, slot: string, files: Map<string, T.Group>) {
  const outer = splitFixture(slot, group.name).outer
  if (!outer || outer !== splitFixture(slot, part).outer) return
  const before = moduleFiles(group.name, slot)
  const after = moduleFiles(part, slot)
  const removed = group.children.filter(child => before.includes(child.name) && !after.includes(child.name))
  const added = buildPieces(after.filter(file => !before.includes(file)), slot, files)
  return {
    added,
    commit() {
      for (const child of removed) group.remove(child)
      for (const child of [...added.children]) group.add(child)
    },
  }
}

export function updateFixtures(
  device: T.Group,
  cover: T.Group,
  tiles: Map<string, T.Group>,
  pieces: Record<string, string>,
  installedGroups: Map<string, T.Group>,
) {
  const cycler = pieces.B1 === 'cycler'
  cover.visible = !cycler
  for (const [slot, tile] of tiles) {
    const part = pieces[slot]
    tile.visible = !(slot === 'A1' && cycler) && (!layouts[part] || part === 'magnetic')
  }
  const stacks = Object.keys(pieces).filter((s) => layouts[pieces[s]]?.includes('tower'))
  const outlet = layouts[pieces.D3]?.includes('front') ?? false
  const top = pieces.roof === 'hepa'
  device.traverse((node) => {
    if (node.name.startsWith('TOP_TRANSPARENT_ACCESS_PANEL')) node.visible = !top
    if (node.name.startsWith('WINDOW_R_LOWER')) node.visible = !stacks.length
    if (node.name === 'FRONT_DOOR_CLEAR_PC_LOWER' || node.name === 'R12_FRONT_DOOR_PULL')
      node.visible = !outlet
  })
  for (const slot of stacks) {
    const group = installedGroups.get(slot)!
    const primary = slot === stacks[0]
    group.getObjectByName('mod-side')!.visible = primary
    for (const row of 'DCBA') {
      group.getObjectByName('mod-cover-' + row)!.visible = primary && !stacks.includes(row + '3')
    }
  }
  if (outlet) {
    updateHalfPanel(device, installedGroups.get('D3')!.getObjectByName('mod-front')!)
  }
}

// The sweep must not rewrite tile masks while an installation is staged.
export function updateHalfPanel(device: T.Group, panel: T.Object3D) {
  const { joint: hinge, rest } = doorHinges(device)
  // The R03 panel has a registered closed pose in deck space. Rotate that
  // pose around the actual lower hinge of the R6.21 door, including its offset.
  panel.quaternion.copy(hinge.quaternion)
  panel.position
    .copy(mm(142.212, -89.455, 410.755))
    .sub(rest)
    .applyQuaternion(hinge.quaternion)
    .add(hinge.position)
    .sub(origin(mounts.D3))
}
