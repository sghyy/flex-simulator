import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildModule } from '../src/flex/visual/modules.ts'
import { prepareInstallMotion } from '../src/flex/visual/installMotion.ts'
import { hexDriver } from '../src/flex/visual/installProps.ts'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b)

test('刀尖原点、六角对边和刀具比例与场景米制单位一致', () => {
  const driver = hexDriver()
  driver.updateMatrixWorld(true)
  const bit = new Box3().setFromObject(driver.children[0])
  const bounds = new Box3().setFromObject(driver, true)
  near(bounds.min.y, 0)
  near(bounds.max.y, 0.179)
  near(bit.max.z - bit.min.z, 0.0025)
  near(bit.max.x - bit.min.x, 0.005 / Math.sqrt(3))
})

// Optional real geometry checks. Ignore only textures so this can exercise
// the production transforms in Node without a canvas or a rendering camera.
const file = (id) => new URL('../public/models/local/' + id + '.glb', import.meta.url)
const ids = ['col1', 'col3', 'mod-temperature']
const skip = ids.every((id) => existsSync(file(id))) ? false : '需要本地甲板和温控模块 GLB'
async function load(id) {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const data = await readFile(file(id))
  return (await loader.parseAsync(new Uint8Array(data).buffer, '')).scene
}

test('两列温控模块快进、反向与逐帧姿态一致，退刀、接线和撤销不依赖镜头', { skip }, async () => {
  const [left, right, source] = await Promise.all(ids.map(load))
  for (const slot of ['C1', 'C3']) {
    const tile = (slot === 'C1' ? left : right).clone()
    const module = buildModule('temperature', slot, new Map([['mod-temperature', source]]))
    let stage
    const mount = (group) => {
      assert.equal(stage, undefined)
      stage = group
      return () => {
        stage = null
      }
    }
    const machine = {
      async installPreview() {
        return { tile, module, mount }
      },
    }
    const motion = await prepareInstallMotion(machine, slot)
    const get = (key) => stage.getObjectByName(key)
    const pos = (key) => get(key).getWorldPosition(new Vector3())
    const snapshot = () => {
      const matrices = []
      stage.traverseVisible((part) => {
        if (part.isMesh) matrices.push([part.name, ...part.matrixWorld.elements, part.material.opacity])
      })
      return matrices
    }
    assert.equal(stage, undefined)
    motion.sample('tighten', 1)
    assert.ok(module.visible && !tile.visible)
    assert.ok(get('CADDY_DECK_SOCKET_HEADS_R12').visible)
    const end = snapshot()
    motion.sample('loosen', 0)
    assert.ok(tile.visible && !module.visible)
    const start = snapshot()
    const path = ['loosen', 'lift', 'align', 'connect', 'seat', 'tighten']
    for (const step of path) {
      for (let i = 0; i <= 80; i++) {
        motion.sample(step, i / 80)
        if (step === 'loosen' || step === 'tighten') {
          const driver = get('Install.HexDriver')
          const tip = pos(driver.name)
          if (!driver.visible || tip.y > 0.0001) continue
          const screw = ['DECK_INSTALL_SCREW_LEFT', 'DECK_INSTALL_SCREW_RIGHT'].find(
            (key) => Math.abs(pos(key).x - tip.x) < 1e-6,
          )
          assert.ok(screw)
          near(tip.z, pos(screw).z)
          const depth = pos(screw).y - tip.y
          assert.ok(depth < 0.0036)
          if (depth > 0.00145) near(driver.rotation.y, get(screw).rotation.y)
        }
        if (step !== 'connect' && step !== 'seat') continue
        // An inclined tray and its connected plugs overlap in their world
        // AABBs. Compare the actual vertices in the moving carrier frame.
        const inverse = get('mod-temperature').matrixWorld.clone().invert()
        function localBox(group) {
          const box = new Box3()
          const point = new Vector3()
          group.traverse((node) => {
            if (!node.isMesh) return
            const matrix = inverse.clone().multiply(node.matrixWorld)
            const xyz = node.geometry.getAttribute('position')
            for (let k = 0; k < xyz.count; k++)
              box.expandByPoint(point.fromBufferAttribute(xyz, k).applyMatrix4(matrix))
          })
          return box
        }
        const tray = localBox(get('CADDY_BASE_TRAY_MESH'))
        for (const key of ['Install.USB-B', 'Install.DIN']) {
          const plug = get(key)
          if (!plug.visible) continue
          const body = localBox(plug.children[0])
          assert.ok(!tray.intersectsBox(body))
          const gap = Math.max(body.min.y - tray.max.y, tray.min.y - body.max.y, tray.min.x - body.max.x)
          assert.ok(gap > 0.006)
          // Sample the lead through the height of the deck's outside lip.
          const cable = plug.children[1]
          const points = cable.geometry.getAttribute('position')
          const p = new Vector3()
          for (let k = 0; k < points.count; k++) {
            p.fromBufferAttribute(points, k).applyMatrix4(cable.matrixWorld)
            if (p.y < 0.001 && p.y > -0.015) assert.ok(slot === 'C1' ? p.x > -0.092 : p.x < 0.22)
          }
        }
      }
    }
    assert.deepEqual(snapshot(), end)
    for (const step of path.reverse()) motion.sample(step, 0)
    assert.deepEqual(snapshot(), start)
    motion.sample('connect', 0.7)
    motion.dispose()
    motion.dispose()
    motion.sample('tighten', 1)
    assert.equal(stage, null)
  }
})
