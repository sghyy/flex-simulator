import * as T from 'three'
import { layouts, supplyPosition, type Room } from '../bench/layout'
import type { WiringPlan } from '../bench/wiring'
import hw from '../flex/data/hardware.json' with { type: 'json' }
import { benchOrigin } from './worktop'
import { makePendant } from './pendant'
import { dressing, sharedHub, type XYZ } from './powerModels'

// Visual dressing in worktop millimetres. The fixed paths are art direction,
// not measured cable lengths or instructions for installing hardware.
type Kit = ReturnType<typeof dressing>
const mount = (slot: string) => (hw.mounts as Record<string, number[]>)[slot]

// Route cross-bank data leads around the back wall, clear of the deck. Reserve
// one lane per host socket. Coordinates are presentation paths in bench space.
function rearLane(side: number, usb: number, tail: XYZ): XYZ[] {
  const z = -376 - 7 * (usb + (side === 1 ? 4 : 0))
  return [
    [-side * 463, 29, z + 4],
    [-side * 392, 14, z],
    [-side * 195, 12, z],
    [0, 12, z],
    [side * 195, 12, z],
    [side * 393, 17, z],
    [side * 471, 34, z],
    [side * (520 + usb * 8), 76 + usb * 10, -360],
    [side * (525 + usb * 8), tail[1] - 32, -321],
    [side * (503 + usb * 3), tail[1], -308],
    tail,
  ]
}

// Orient the hub's S-bank toward the towers. Positions from the R4 GLB, not
// material names (several earlier connector meshes are empty in that file).
async function towers(root: T.Group, room: Room, plan: WiringPlan, kit: Kit) {
  const model = (await sharedHub()).clone()
  const { hub } = layouts[room]
  model.rotation.y = Math.PI / 2
  model.position.set(hub.x + 50, 0, hub.z + (room === 'lab' ? 145 : 98))
  kit.footprint(model.position.x - 51, model.position.z - 75, 50, 75)
  model.updateMatrix()
  root.add(model)
  const anchor = (name: string): XYZ =>
    model.getObjectByName(name)!.position.clone().applyMatrix4(model.matrix).toArray()
  if (room === 'lab') makePendant(root, anchor('HUB_AUX_IN_PORT_ANCHOR'))
  const { plug, cable } = kit
  const forward: XYZ = [0, 0, -1],
    side: XYZ = [1, 0, 0]
  for (const { slot, row: i, port } of plan.stacks) {
    const out = plug('s', anchor('S' + port + '_POWER_DATA_PORT_ANCHOR'), side)
    const sz = 254 - mount(slot)[1] - 12
    const tower = plug('s', [627.5, 43, sz], side)
    const rail = 688 + i * 13
    cable('dc', 3.6, [
      out,
      [out[0] + 43, 14, out[2]],
      [421, 5, out[2] + 2],
      [497, 5, -465 - i * 14],
      [570 + 6 * i, 5, -427 - i * 13],
      [rail - 24, 5, -334 - i * 16],
      [rail, 5, -252],
      [rail + 2, 11, sz - 70],
      [rail - 4, 36, sz - 15],
      tower,
    ])
  }
  const ac = plug('iec', anchor('HUB_IEC_INLET_ANCHOR'), forward)
  const usb = plug('usb', anchor('HUB_USB_B_PORT_ANCHOR'), forward)
  const aux = plug('aux', anchor('HUB_AUX_OUT_PORT_ANCHOR'), forward)
  cable('ac', 3.9, [
    ac,
    [ac[0] - 10, 20, ac[2] - 25],
    [ac[0] - 75, 6, ac[2] - 33],
    [66, 6, -675],
    [39, 12, -667],
    [38, 5, -656],
  ])
  const host = plug('aux', [153.2, 325.1, -334], [0, -1, 0])
  cable('dc', 2.9, [
    aux,
    [aux[0] - 15, 52, aux[2] - 42],
    [aux[0] - 98, 26, aux[2] - 38],
    [hub.x - 75, 14, -567],
    [hub.x - 78, 38, -451],
    [140, 119, -407],
    [153.2, 246, -365],
    host,
  ])
  const tail = kit.sideUSB(plan.hubSign ?? 1, plan.hubUSB!)
  const toHost: XYZ[] =
    plan.hubSign === -1
      ? [[490, 32, -412], ...rearLane(-1, plan.hubUSB!, tail)]
      : [[539, 66, -388], [545, tail[1] - 29, -346], [508, tail[1], -310], tail]
  cable('data', 2.2, [
    usb,
    [usb[0] + 14, 72, usb[2] - 32],
    [usb[0] + 83, 22, usb[2] - 17],
    [hub.x + 136, 22, -517],
    [454, 29, -434],
    ...toHost,
  ])
}

function hostPower(room: Room, { plug, feed, cable }: Kit) {
  const show = room === 'show'
  const host = plug('iec', [-295.8, 330.6, -334.3], [0, -1, 0])
  const x = show ? -474 : -389,
    z = show ? -517 : -655
  feed(x, z)
  cable('ac', 3.9, [
    host,
    [-296, 254, -335],
    [-304, 143, -386],
    [show ? -382 : -321, 56, -410],
    [show ? -447 : -350, 25, -439],
    [x + 5, 10, z + 41],
    [x, 15, z + 15],
    [x, 4, z],
  ])
}

// Each bank has a separate feed. On the exhibition podium the second bank
// sits on a shelf and descends behind the first bank, leaving the centre clear.
function supplies(room: Room, plan: WiringPlan, kit: Kit) {
  const show = room === 'show'
  const { powered } = plan
  const { cable, supply, feed } = kit
  const outlets = new Map<number, XYZ[]>()
  const lab = layouts.lab.power!
  const rear = layouts.show.cables
  const feedX = rear.x + 20,
    feedZ = rear.z - 199
  if (show && powered.length) {
    if (powered.some((m) => m.sign === 1)) kit.shelf()
    feed(feedX, feedZ)
  }
  const feeds = new Set<number>()
  for (const { row, supply: socket, part, sign } of powered) {
    const { x, z, base } = supplyPosition(room, socket)
    const { ac, dc } = supply(x, z, base, show, part === 'cycler')
    const route: XYZ[] = [dc]
    if (show) {
      // Fold both tiers into a common grommet in two rows. The outer
      // pair travels around the inner pair without leaving the round top.
      const inletX = feedX + (row - 1.5) * 10
      const inletZ = feedZ + sign * 7
      const lane = inletZ + (row === 0 || row === 3 ? -12 : 13)
      cable('ac', 3.5, [
        ac,
        [x, base + 19, ac[2] - 14],
        [x * 0.85 + inletX * 0.15, base * 0.84 + 9, lane + 21],
        [x * 0.44 + inletX * 0.56, base * 0.59 + 6, lane],
        [x * 0.09 + inletX * 0.91, base * 0.25 + 13, inletZ],
        [inletX, 4, inletZ],
      ])
      const turn = -427 + (sign < 0 ? row : 3 - row) * 10
      route.push(
        [dc[0], base + 19, dc[2] + 14],
        [dc[0] + sign * 21, base * 0.72 + 9, turn - 6],
        [dc[0] + sign * 51, base * 0.55 + 6, turn],
      )
      if (sign === 1) route.push([45, 21, turn], [160, 6, turn], [302, 6, turn])
    } else {
      const fx = x - 186,
        fz = lab.z - 174
      const lane = fx + 12 - row * 8
      if (!feeds.has(sign)) {
        feed(fx, fz)
        feeds.add(sign)
      }
      cable('ac', 3.5, [
        ac,
        [ac[0] - 14, 17, z],
        [lane + 8, 7, z - 10],
        [lane, 5, z - 26],
        [lane, 6, fz + 33],
        [lane, 14, fz + 14],
        [lane, 4, fz],
      ])
      if (sign === -1) {
        // The left bank runs forward along the central gap and around the
        // nearer edge. Nested bends keep the four runs in the same order.
        const laneX = lab.x + 11 - row * 8
        const laneZ = lab.z + 235 + row * 9
        route.push(
          [dc[0] + 12, 16, dc[2]],
          [laneX, 6, dc[2] + 19],
          [laneX, 5, laneZ - 28],
          [laneX + 18, 5, laneZ],
          [-1002, 5, laneZ],
          [-777, 5, -289 + row * 10],
          [-636, 5, -383 + row * 10],
        )
      } else {
        const laneZ = -427 + row * 10
        route.push(
          [dc[0] + 28, 15, dc[2]],
          [dc[0] + 93, 5, dc[2]],
          [-696, 5, laneZ],
          [-596, 5, laneZ],
          [-90, 5, laneZ],
          [267, 5, laneZ],
        )
      }
    }
    outlets.set(socket, route)
  }
  return outlets
}

function modules(room: Room, plan: WiringPlan, kit: Kit) {
  const { plug, cable } = kit
  const outlets = supplies(room, plan, kit)
  const guides = new Set<number>()
  for (const item of [...plan.powered, ...plan.readers]) {
    const { slot, part, row, sign, usb } = item
    if (!guides.has(sign)) {
      kit.guide(sign)
      guides.add(sign)
    }
    const tail = kit.sideUSB(item.usbSign ?? sign, usb)
    const channel = -324 + row * 11
    const run = sign * (357 + row * 8)
    const [mx, my] = mount(slot)
    let data: XYZ
    if (part === 'reader') {
      data = [mx + 40, 96, 254 - my - 38]
    } else {
      const right = sign === 1
      // The third column turns through 180 degrees about the plate centre.
      const local = (u: number, y: number, v: number): XYZ => [
        mx - 232 + (right ? 128 - u : u),
        153 + y,
        254 - my - (right ? 86 - v : v),
      ]
      const thermal = part === 'temperature'
      const cycler = part === 'cycler'
      const inlet = cycler
        ? local(-52, -57.3, 132)
        : thermal
          ? local(-62, -50.3, 14.6)
          : local(-16, -24.6, 12.8)
      const port = cycler
        ? local(-42, -53.9, 160)
        : thermal
          ? local(-63, -50.2, 73.7)
          : local(-16, -25.2, 69.8)
      const end = plug('din', inlet, [sign, 0, 0])
      data = plug('usb', port, [sign, 0, 0])
      const y = 61 - row * 4
      // The raised bank fans out in reverse order behind the machine.
      const upper = right && room === 'show'
      const lane = upper ? 3 - row : row
      const bendX = right ? 417 : room === 'lab' ? -561 : -457
      const bendZ = right || room === 'show' ? -427 + lane * 10 : -378 + lane * 10
      cable('dc', 3.1, [
        ...outlets.get(item.supply)!,
        [bendX, 13, bendZ],
        [sign * (524 - lane * 11), 41, channel - 21],
        [sign * 481, 79, channel],
        [sign * 437, 86, channel],
        [sign * 410, 84, channel],
        [run, y, -269],
        [run, y - 7, end[2] - 32],
        [end[0] + sign * 30, end[1] - 12, end[2]],
        end,
      ])
    }
    const toHost: XYZ[] = item.usbSign
      ? [[sign * (507 + 5 * row), 74 + row * 3, -339 + row * 5], ...rearLane(item.usbSign, usb, tail)]
      : [[sign * (525 - row * 11), 124, channel], [sign * (506 - row * 6), tail[1] - 5, -308], tail]
    cable('data', 2.2, [
      data,
      [data[0] + sign * 33, data[1] - 9, data[2]],
      [run + sign * 11, 80 - row * 4, data[2] - 28],
      [run + sign * 11, 77 - row * 4, -248],
      [sign * 410, 94, channel],
      [sign * 437, 96, channel],
      [sign * 479, 100, channel],
      ...toHost,
    ])
  }
}

export async function makeBenchPower(room: Room, plan: WiringPlan): Promise<T.Group> {
  const root = new T.Group()
  root.name = 'Workbench power'
  root.position.copy(benchOrigin)
  root.scale.setScalar(0.001)
  root.userData.wiring = plan
  const kit = dressing()
  if (plan.stacks.length) {
    await towers(root, room, plan, kit)
    kit.feed(38, -656)
  }
  hostPower(room, kit)
  modules(room, plan, kit)
  kit.bake(root)
  return root
}

export function disposeBenchPower(group: T.Group) {
  // Keep the shared hub geometries, textures and materials cached for re-use.
  for (const node of group.children)
    if (node.userData.owned) {
      node.traverse((item) => {
        if (item instanceof T.Mesh) {
          item.geometry.dispose()
          item.material.dispose()
        }
      })
    }
  group.removeFromParent()
}
