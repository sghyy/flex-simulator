import * as T from 'three'
import type { buildMachine } from '../flex/visual/machine'
import { project, type Snapshot } from '../bench/stock'
import { spotAt, type Room } from '../bench/layout'
import { benchOrigin } from './worktop'
import { makeBenchItems } from './benchItems'
import { planWiring } from '../bench/wiring'
import { makeBenchPower, disposeBenchPower } from './benchPower'

export function createBench(
  scene: T.Scene,
  renderer: T.WebGLRenderer,
  machine: ReturnType<typeof buildMachine>,
  instrumentOnly = false,
) {
  const items = makeBenchItems(machine, renderer)
  scene.add(items.root)
  let power: T.Group | undefined, key: string | undefined
  let peripherals = true
  function setPeripherals(visible: boolean) {
    if (peripherals === visible) return false
    peripherals = visible
    if (power) power.visible = visible
    return true
  }
  const ray = new T.Raycaster()
  ray.layers.enable(1)
  const plane = new T.Plane(new T.Vector3(0, 1, 0), -benchOrigin.y)
  const hit = new T.Vector3()
  function pick(
    room: Room,
    x: number,
    y: number,
    camera: T.Camera,
    stock: Snapshot['stock'],
    marked: boolean,
  ) {
    ray.setFromCamera(new T.Vector2(x, y), camera)
    const { placed } = project(stock, room)
    if (placed.length) {
      let node: T.Object3D | null = ray.intersectObject(items.root, true)[0]?.object ?? null
      while (node && !node.userData.benchId) node = node.parent
      if (node) return placed.find((p) => p.entry.item.id === node!.userData.benchId)?.spot.id
    }
    if (!marked || !ray.ray.intersectPlane(plane, hit)) return
    hit.sub(benchOrigin).multiplyScalar(1000)
    return spotAt(room, hit.x, hit.z)?.id
  }
  async function prepare({ state, stock }: Snapshot, room: Room) {
    // The standalone viewer never shows a workbench or its external looms.
    if (instrumentOnly) return { commit() {}, discard() {} }
    const plan = planWiring(state)
    const nextKey = room + JSON.stringify(plan)
    const { placed } = project(stock, room)
    const display = await items.prepare(
      placed.map(({ entry, spot }) => ({ ...entry.item, x: spot.x, z: spot.z })),
    )
    const next = key === nextKey ? undefined : await makeBenchPower(room, plan)
    return {
      commit() {
        display()
        if (next) {
          if (power) {
            scene.remove(power)
            disposeBenchPower(power)
          }
          power = next
          // Read the current preference at commit, even if toggled while the hub loaded.
          next.visible = peripherals
          scene.add(next)
          key = nextKey
        }
      },
      discard() {
        if (next) disposeBenchPower(next)
      },
    }
  }
  // The old loom is a single baked group. Preview the remaining connections
  // while unplugging a module without replacing the committed group.
  async function previewDisconnect(room: Room, state: Snapshot['state'], slots: string[]) {
    const others = { ...state }
    for (const slot of slots) delete others[slot]
    const preview = await makeBenchPower(room, planWiring(others))
    const original = power
    return {
      show() {
        if (original) original.visible = false
        preview.visible = peripherals
        scene.add(preview)
      },
      dispose() {
        disposeBenchPower(preview)
        if (original && power === original) original.visible = peripherals
      },
    }
  }
  return { prepare, previewDisconnect, pick, setPeripherals, thumbnail: items.thumbnail }
}
export type Bench = ReturnType<typeof createBench>
