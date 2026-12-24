import { fitInventory, stackerRig } from './stacker.ts'
import { hopperProfile } from '../runtime/hopper.ts'
import type { InstrumentPart } from '../runtime/instruments'
import { detachPanels, mountPreview, type PreviewContext } from './previewDeck'
import type { InstallPart } from '../runtime/install.ts'
import { canPrefetch, idleLimit, idleModels, modelPrefetch, selectionLimit } from '../../world/modelPrefetch.ts'
import { assetURL } from '../../world/assetURL.ts'
import { bytes, unpack } from '../../world/assets'
import { createDeckLight } from './mouldProjection.ts'
import { mouldSurfaces } from './mouldSurfaces.ts'
import { attachMouldLight, type MouldAtlas } from './mouldKey.ts'
import { createScreenSurface } from './screenSurface.ts'
import { sharedHub } from '../../world/powerModels'
import { hexDriver, modulePlug } from './installProps'
import { prewarmHardware } from './prewarm'
import { accessoryOcclusion, loadOcclusion } from './occlusion'
import { glazing, loadFinishes, microFinish } from './finishes'
import { labwareAsset, labwareModel } from '../geometry/labwareLibrary.ts'
import { applyLabwareFinish } from './labwareFinish.ts'
import { batchMould, mountMould } from './labwareMesh.ts'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { Screen } from '../display/screen.ts'
import hw from '../data/hardware.ts'
import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import registration from '../../../data/visual/registration.json' with { type: 'json' }
import { buildModule, moduleFiles, prepareRefit, updateFixtures, updateHalfPanel } from './modules'
import { manualAction } from './manualAction'
import { doorPoses } from './door'
import { createLampProjection } from './lampProjection.ts'
import {
  deck,
  type Assembly,
  labels,
  hardware,
  parentOf,
  base,
  localMm,
  tips,
  wares,
} from '../runtime/assembly'
declare const __FLEX_MODEL_SIZES__: Record<string, number>
export { labels }
const parts: Record<string, string[]> = {
  single50: ['single50', 'ejector1'],
  single1000: ['single1000', 'ejector1'],
  eight50: ['eight50', 'ejector8'],
  eight1000: ['eight1000', 'ejector8'],
  head200: ['head200', 'bridge96', 'ejector96', 'racks96'],
  head1000: ['head1000', 'bridge96', 'ejector96', 'racks96'],
  grip: ['grip', 'zLift', 'jawLeft', 'jawRight'],
  rack: ['rack'],
  covered: ['rack', 'lid'],
  adapter: ['adapter'],
  lid: ['lid'],
}
function filesFor(part: string, slot: string): string[] {
  const ware = labwareModel(part)
  if (ware) return ware.files
  return parts[part] ?? moduleFiles(part, slot)
}
const isModule = (p: string) => hardware.includes(p) || p === 'hepa'
const tools = ['left', 'right', 'extension']
export function isTool(key: string) {
  return tools.includes(key)
}
export function slotName(key: string) {
  return (
    ({ left: '左安装位', right: '右安装位', extension: '夹爪位', roof: '机顶' } as Record<string, string>)[
      key
    ] ?? base(key)
  )
}
const mm = ([x, y, z]: number[]) => new T.Vector3(x * 0.001, z * 0.001, -y * 0.001)
export const positionOf = (slot: string) => mm((hw.mounts as Record<string, number[]>)[slot])

// These transforms belong to the split, Y-up R6.21 models. The GLB root is D1.
export function buildMachine(
  invalidate: () => void,
  prepare: ((candidate: T.Group) => Promise<void>) | undefined,
  screen: Screen,
) {
  const root = new T.Group()
  root.name = 'Flex'
  const surface = createScreenSurface(screen, invalidate)
  const glass = (opacity: number, color: number, roughness: number) =>
    new T.MeshStandardMaterial({
      transparent: true,
      opacity,
      color,
      roughness,
      metalness: 0,
      envMapIntensity: 1.0,
      side: T.FrontSide,
      depthWrite: false,
    })
  const windowMat = glazing(),
    edgeMat = glazing(true)
  const spring = glass(0.76, 0x287da8, 0.27)
  const stop = glass(0.27, 0xc3d1d4, 0.15)
  let door: ReturnType<typeof doorPoses>
  let pull: T.Object3D
  const gripCentre = new T.Vector3()
  function doorPoint() {
    if (!pull) return new T.Vector3()
    if (!pull.visible) {
      // The R03 half panel replaces the original handle. Use the centre
      // of the remaining lower edge, in the new panel's own local frame.
      const strip = root.getObjectByName('BOTTOM_LEFT_PROTECTIVE_STRIP_MESH')
      if (strip) return new T.Box3().setFromObject(strip).getCenter(new T.Vector3())
    }
    return pull.localToWorld(gripCentre.clone())
  }
  const manual = manualAction(
    (amount) => {
      door(amount)
      updatePanel()
    },
    doorPoint,
    invalidate,
  )
  const coverMat = glass(0.052, 0xb3c8d2, 0.06)
  const lamps = createLampProjection(invalidate)
  const finishControls = microFinish()
  const deckLight = createDeckLight()
  const illuminate = mouldSurfaces(deckLight)
  let atlas: Promise<MouldAtlas | undefined> | undefined
  function mouldLight() {
    // The appearance atlas must never block playback on a failed download.
    return atlas ??= bytes('mould-light.bin')
      .then(buffer => JSON.parse(new TextDecoder().decode(buffer)) as MouldAtlas)
      .catch(error => {
        console.warn('耗材遮蔽数据暂不可用，保留基础光照。', error)
        return undefined
      })
  }
  const surfaces = loadFinishes(finishControls)
  const baked = loadOcclusion()
  let extra: ReturnType<typeof accessoryOcclusion> | undefined
  async function finish(group: T.Group, key: string) {
    const assign = await surfaces
    group.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const mat = o.material as T.MeshStandardMaterial
      const name = mat.name
      // The deck and cabinet hide these meshes from the table reflection.
      // Keep the top cover, windows and external tower on the reflected layer.
      if (
        /^(?:ware-|tip-|mod-|head|rack|adapter|lid|bridge96|ejector96)/.test(key) &&
        !/^mod-(?:tower|side|hepa|front)/.test(key)
      )
        o.layers.set(1)
      // Fallback for other transmissive parts without a polymer recipe.
      if (
        mat instanceof T.MeshPhysicalMaterial &&
        mat.transmission > 0 &&
        /^(?:ware-|tip-|mod-hepa)/.test(key)
      ) {
        const t = mat.transmission
        mat.transmission = 0
        if (t > 0.25) {
          mat.transparent = true
          mat.opacity = 1 - 0.77 * t
          mat.side = T.FrontSide
        }
        mat.roughness = Math.max(mat.roughness, 0.24)
      }
      o.castShadow = !mat.transparent
      o.receiveShadow = true
      if (name.includes('TOUCHSCREEN_DISPLAY_SLOT')) {
        surface.attach(o)
      } else if (name.includes('TOUCHSCREEN_CLEAR_GLASS')) {
        o.material = coverMat
        o.renderOrder = 4
        o.userData.pass = true
      } else if (
        (key === 'mod-front' && name === 'MAT_FLEX_SCREEN_R06') ||
        /MAT_FLEX_(VIEW_PC|FRONT_PMMA)/.test(name)
      ) {
        o.material = name.includes('EDGE') ? edgeMat : windowMat
        o.userData.pass = true
        o.renderOrder = 2
      } else if (name === 'R125_DECK_CLIP_BLUE' || name === 'R125_DECK_CLIP_CLEAR') {
        // Small clear clips do not warrant a second render of all opaque geometry.
        o.material = name.endsWith('BLUE') ? spring : stop
      } else if (!lamps.bind(mat)) {
        assign(o, key)
      }
      if (o.material.transparent) {
        o.castShadow = o.receiveShadow = false
        o.material.depthWrite = false
        if (!o.renderOrder) o.renderOrder = 1
      }
    })
  }
  const loader = new GLTFLoader()
  const pool = new Map<string, Promise<T.Group>>()
  // Load the geometry and atlas once. Variant clones only swap the tray and printed label.
  const rackPaints = new Map<string, Map<string, T.Material>>()
  async function prepareRack(file: GLTF) {
    const ext = 'KHR_materials_variants'
    const variants = file.parser.json.extensions[ext].variants as { name: string }[]
    const tasks: Promise<void>[] = []
    file.scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const mappings = o.userData.gltfExtensions?.[ext]?.mappings
      if (!mappings) return
      const paintIndex = new Map<string, T.Material>()
      o.userData.variant = o.uuid
      rackPaints.set(o.uuid, paintIndex)
      for (const row of mappings) {
        tasks.push(
          file.parser.getDependency('material', row.material).then((mat: T.Material) => {
            for (const id of row.variants) paintIndex.set(variants[id].name, mat)
          }),
        )
      }
    })
    await Promise.all(tasks)
    // Finish each variant exactly once, with the same baked UVs as the base.
    const assign = await surfaces
    file.scene.traverse((o) => {
      if (!(o instanceof T.Mesh) || !o.userData.variant) return
      const source = o.material
      const colors = rackPaints.get(o.userData.variant)!
      for (const mat of new Set(colors.values())) {
        if (mat instanceof T.MeshStandardMaterial) {
          mat.aoMap = source.aoMap
          mat.aoMapIntensity = source.aoMapIntensity
        }
        o.material = mat
        assign(o, 'rack')
      }
      o.material = colors.get('plain-200ul') ?? source
    })
  }
  function fillRack(group: T.Group, tips: T.Group, variant: string) {
    group.traverse((o) => {
      if (o instanceof T.Mesh && o.userData.variant)
        o.material = rackPaints.get(o.userData.variant)?.get(variant) ?? o.material
    })
    tips.updateMatrixWorld(true)
    tips.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const batch = new T.InstancedMesh(o.geometry, o.material, hw.seatsMm.length)
      batch.name = 'tips.' + variant
      batch.renderOrder = o.renderOrder
      batch.layers.set(1)
      batch.receiveShadow = true
      batch.castShadow = false
      hw.seatsMm.forEach((seat, i) =>
        batch.setMatrixAt(i, new T.Matrix4().makeTranslation(mm(seat)).multiply(o.matrixWorld)),
      )
      batch.computeBoundingSphere()
      group.add(batch)
    })
  }
  const modelURL = (key: string) => assetURL('models/local/' + key + '.glb')
  const queue = modelPrefetch(__FLEX_MODEL_SIZES__, async (key, signal) => {
    const response = await fetch(modelURL(key), { signal, priority: 'low' })
    if (!response.ok) throw Error('Preview download failed')
    const data = await response.arrayBuffer()
    const header = new DataView(data)
    if (data.byteLength < 12 || header.getUint32(0, true) !== 0x46546c67 ||
        header.getUint32(8, true) !== data.byteLength)
      throw Error('Invalid GLB')
    return data
  }, key => pool.has(key))
  function online() {
    const { connection } = navigator as Navigator & { connection?: Parameters<typeof canPrefetch>[0] }
    return !document.hidden && navigator.onLine && canPrefetch(connection) &&
      !document.getElementById('asset-device')
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let interacted = false
  function scheduleIdle(quiet: () => boolean) {
    const allowed = () => !interacted && online() && quiet()
    if (!allowed()) return
    const run = () => {
      if (allowed()) void queue.start(idleModels, idleLimit, allowed)
    }
    setTimeout(() => {
      if ('requestIdleCallback' in window) window.requestIdleCallback(run)
      else run()
    }, 4000)
  }
  function hint(part?: string | null, slot?: string, current?: () => boolean) {
    interacted = true
    clearTimeout(timer)
    if (!part || !slot || !online()) {
      queue.cancel()
      return
    }
    const keys = filesFor(part, slot)
    queue.retain(keys)
    timer = setTimeout(() => {
      const allowed = () => online() && !!current?.()
      if (allowed()) void queue.start(keys, selectionLimit, allowed)
    }, 180)
  }
  function download(key: string, progress?: (e: ProgressEvent) => void) {
    const demand = () => loader.loadAsync(modelURL(key), progress)
    const pending = queue.take(key)
    return pending ? pending.then(data => data ? loader.parseAsync(data, '') : demand()) : demand()
  }
  function load(key: string, progress?: (e: ProgressEvent) => void) {
    let entry = pool.get(key)
    if (!entry) {
      const embedded = document.getElementById('asset-' + key)
      const source = embedded
        ? unpack(embedded).then((data) => loader.parseAsync(data, ''))
        : download(key, progress)
      entry = source
        .then(async (file) => {
          const asset = labwareAsset(key)
          // Grey master meshes have their own surface regions and no legacy
          // AO atlas. Retain authored rack variants and adapter hardware.
          if (asset && key !== 'rack' && key !== 'adapter') {
            const atlas = await mouldLight()
            if (atlas) {
              try { attachMouldLight(file.scene, asset, atlas) }
              catch (error) { console.warn('忽略损坏的耗材光照记录', asset, error) }
            }
            applyLabwareFinish(file.scene, asset, finishControls.polymer, illuminate)
            batchMould(file.scene)
            file.scene.name = key
            return file.scene
          }
          await finish(file.scene, key)
          if (key === 'mod-cycler') deckLight.bind(file.scene)
          ;(await baked)(key, file)
          if (/^(?:mod-|head|bridge96|racks96|ejector96)/.test(key)) {
            extra ??= accessoryOcclusion().catch((e) => {
              extra = undefined
              throw e
            })
            ;(await extra)(key, file)
          }
          if (key === 'rack') {
            await prepareRack(file)
            file.scene.userData.mouldCaster = true
          }
          file.scene.animations = file.animations
          file.scene.userData.assetKey = key
          file.scene.name = key
          return file.scene
        })
        .catch((err) => {
          pool.delete(key)
          throw new Error('未能加载模型 ' + key + '，请检查本地模型包。', { cause: err })
        })
      pool.set(key, entry)
    }
    return entry
  }
  // Keep the programs for transient tools and fades alive between installations.
  // Like the GLB pool these belong to the single machine, never its instance map.
  let props: T.Group | undefined
  const fades = new Set<T.Material>()
  function prewarm(
    warm: (candidate: T.Group) => Promise<void>,
    progress: (done: number, total: number) => void,
    limited: boolean,
  ) {
    for (const paint of fades) paint.dispose()
    fades.clear()
    const keys = [
      ...Object.values(parts).flat(),
      ...[...hardware, 'hepa'].flatMap((part) => moduleFiles(part, '')),
      'mod-hub',
      'col1',
      'col2',
      'col3',
      'cover',
      'install-tools',
    ]
    return prewarmHardware(
      keys,
      async (key) => {
        if (key === 'mod-hub') return sharedHub()
        if (key !== 'install-tools') return load(key)
        props ??= new T.Group().add(hexDriver(), modulePlug(true).root, modulePlug(false).root)
        return props
      },
      warm,
      progress,
      limited,
      fades,
    )
  }
  const tiles = new Map<string, T.Group>()
  const anchors = new Map<string, T.Group>()
  const installed = new Map<string, T.Group>()
  const targets: T.Mesh[] = []
  const tileGeo = new T.BoxGeometry(0.127, 0.008, 0.0855)
  const pointGeo = new T.BoxGeometry(0.048, 0.23, 0.071)
  const markerMaterial = new T.MeshBasicMaterial({
    color: 0x00a8ad,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
  })
  const edgeMaterial = new T.LineBasicMaterial({
    color: 0x25d4da,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  })
  const useAnchor = (slot: string, parent: T.Group, origin: T.Vector3) => {
    const g = new T.Group()
    g.name = slot
    g.position.copy(origin)
    parent.add(g)
    anchors.set(slot, g)
    const marker = new T.Mesh(isTool(slot) ? pointGeo : tileGeo, markerMaterial)
    marker.renderOrder = 6
    marker.name = 'pick.' + slot
    if (isTool(slot)) marker.position.set(0, slot === 'extension' ? -0.065 : -0.11, 0.035)
    else marker.position.set(0.064, 0.006, -0.043)
    const line = new T.LineSegments(new T.EdgesGeometry(marker.geometry), edgeMaterial)
    line.renderOrder = 7
    marker.add(line)
    marker.userData.slot = slot
    marker.userData.target = true
    marker.visible = false
    g.add(marker)
    targets.push(marker)
    return g
  }
  function highlight(slot?: string) {
    for (const mesh of targets)
      mesh.visible = !!slot && base(slot) === mesh.userData.slot && mesh.userData.enabled !== false
    invalidate()
  }
  async function init(progress: (e: ProgressEvent) => void) {
    const [models] = await Promise.all([
      Promise.all(
        ['device', 'gantry', 'carriage', 'leftLift', 'rightLift', 'col1', 'col2', 'col3', 'cover'].map(
          (k) => load(k, k === 'device' ? progress : undefined),
        ),
      ),
      surfaces,
      baked,
    ])
    const [device, gantry, carriage, left, right, c1, c2, c3, cover] = models
    root.add(device, cover, gantry)
    door = doorPoses(device)
    door(false)
    pull = device.getObjectByName('R12_FRONT_DOOR_PULL')!
    if (pull) pull.worldToLocal(new T.Box3().setFromObject(pull).getCenter(gripCentre))
    gantry.position.copy(positionOf('gantry'))
    gantry.add(carriage)
    carriage.position.copy(positionOf('carriage'))
    carriage.add(left, right)
    useAnchor('left', left, positionOf('left'))
    useAnchor('right', right, positionOf('right'))
    useAnchor('extension', carriage, positionOf('extension'))
    const roof = new T.Group()
    root.add(roof)
    anchors.set('roof', roof)
    for (const row of 'ABCD') useAnchor(row + '4', root, positionOf(row + '3'))
    for (const slot of deck.filter((s) => !s.endsWith('4'))) {
      const a = useAnchor(slot, root, positionOf(slot))
      const tile = [c1, c2, c3][Number(slot[1]) - 1].clone()
      tile.traverse((o) => {
        o.userData.slot = slot
      })
      tiles.set(slot, tile)
      a.add(tile)
    }
    deckLight.bind(root)
    surface.point(0, 0) // Verify the display mesh during initial loading.
    root.updateMatrixWorld(true)
  }

  function assemble(part: string, slot: string, files: Map<string, T.Group>) {
    if (isModule(part)) return buildModule(part, slot, files)
    const ware = labwareModel(part)
    // The eight Flex tip racks retain a mutable per-seat InstancedMesh and
    // the original printed KHR_materials_variants tray labels.
    if (ware && ware.category !== 'tipRack') return mountMould(ware, files)
    const g = new T.Group()
    for (const key of filesFor(part, slot)) {
      const model = files.get(key)!
      if (key.startsWith('tip-')) {
        fillRack(g, model, key.slice('tip-'.length))
        continue
      }
      const copy = model.clone()
      if (registration.grip.parts.includes(key)) {
        const grip = geometry.parts.grip
        copy.position.copy(mm(grip.anchors.jawCenter)).add(mm(registration.grip.jawCenterCorrectionMm))
        copy.position.z += (key === 'jawLeft' ? 1 : -1) * grip.joints.jaws.rangeMm[0] / 2000
      }
      if (key === 'lid' && part === 'covered') copy.position.copy(mm(hw.lidMm))
      g.add(copy)
    }
    return g
  }

  // Detached previews borrow geometry, textures and finishes from the same
  // pool as the installed device. They never enter its instance map.
  async function showroomPiece(part: string, slot: string) {
    const files = new Map<string, T.Group>()
    await Promise.all(filesFor(part, slot).map(async (key) => files.set(key, await load(key))))
    return assemble(part, slot, files)
  }
  // Loose items use the same finished meshes and rack variants as the deck,
  // without entering its instance map or inheriting a slot transform.
  async function piece(part: string) {
    if (part !== 'rack' && part !== 'covered' && !tips.includes(part) && !wares.get(part)?.parents.deck)
      throw new Error('Unsupported loose item: ' + part)
    return showroomPiece(part, '')
  }
  // The staged instrument has identical origins, finishes and articulations.
  // Shared GLB resources stay owned by the pool, never by the animation.
  async function instrumentPreview(part: InstrumentPart | 'bridge96') {
    if (part === 'bridge96') return (await load(part)).clone()
    const clone = await showroomPiece(part, '')
    clone.name = 'Install.' + part
    if (prepare) await prepare(clone)
    return clone
  }
  let request = 0
  let refreshFixtures = () => {}
  let updatePanel = () => {}
  // Refit ordinary tiles while tall loose obstacles are set aside during
  // service, including when a tool commit has refreshed the fixture maps.
  const serviceTiles = new Set<string>()
  function serviceClearance(slots: string[]) {
    serviceTiles.clear()
    for (const slot of slots) serviceTiles.add(slot)
    refreshFixtures()
  }

  // Keep staged parts out of the installed map. A pending load or shader
  // compilation must never hide the real deck, even when cancelled.
  let activePreview: ReturnType<typeof mountPreview> | undefined
  async function installPreview(slot: string, part: InstallPart, context?: PreviewContext) {
    const anchor = anchors.get(slot)
    const tile = tiles.get(slot)
    if (!anchor || !tile) throw new Error('Missing deck mount: ' + slot)
    const files = new Map<string, T.Group>()
    await Promise.all(moduleFiles(part, slot).map(async (key) => files.set(key, await load(key))))
    const module = buildModule(part, slot, files)
    const panels = detachPanels(module)
    const rearTile = part === 'cycler' ? tiles.get('A1')!.clone() : undefined
    const cover = part === 'cycler' ? (root.getObjectByName('cover') as T.Group).clone() : undefined
    const old = tile.clone()
    old.visible = true
    if (rearTile && cover) {
      rearTile.position.add(positionOf('A1')).sub(positionOf(slot))
      cover.position.sub(positionOf(slot))
      cover.name = 'Install.AccessPanel'
      rearTile.visible = cover.visible = true
    }
    return {
      tile: old,
      module,
      rearTile,
      cover,
      panels,
      prepare,
      position(time: number) {
        activePreview?.position(time)
      },
      mount(group: T.Group) {
        if (activePreview) throw new Error('A deck preview is already active')
        activePreview = mountPreview(root, tiles, installed, slot, part, panels, context)
        anchor.add(group)
        return () => {
          group.removeFromParent()
          activePreview?.release()
          activePreview = undefined
          refreshFixtures()
          invalidate()
        }
      },
    }
  }
  const hoppers = new WeakMap<T.Group, { key:string; rig:ReturnType<typeof stackerRig>; project?:(progress:number)=>void }>()
  async function prepareAssembly(next: Assembly, refit = false) {
    const id = ++request
    const order = Object.keys(next).sort((a, b) => a.length - b.length || a.localeCompare(b))
    const needed = new Set(order.flatMap(slot => {
      const {part,inventory} = next[slot]!
      const list = filesFor(part,slot)
      if (!inventory) return list
      return [...list,...filesFor(inventory.part,slot),...(hopperProfile(inventory).covered ? ['lid'] : [])]
    }))
    const files = new Map<string, T.Group>()
    try {
      await Promise.all([...needed].map(async (key) => files.set(key, await load(key))))
    } catch (error) {
      if (id !== request) return false
      throw error
    }
    if (id !== request) return false
    const refits: NonNullable<ReturnType<typeof prepareRefit>>[] = []
    const projected = new Map<string, T.Group>()
    const keep = new Set<T.Group>()
    const pieces: Record<string, string> = {}
    const ids = new Set<string>()
    const placements = new Map<string, { holder: T.Group; position: T.Vector3 }>()
    for (const slot of order) {
      const item = next[slot]!
      // Resolve every mount before modifying the installed tree. A missing
      // anchor or invalid child placement must leave all old meshes attached.
      const parent = parentOf(slot)
      const holder = parent ? projected.get(parent) : anchors.get(slot)
      if (!holder || ids.has(item.id)) throw new Error('Invalid Flex placement at ' + slot)
      ids.add(item.id)
      const position = mm(localMm(next, slot))
      if (![position.x, position.y, position.z].every(Number.isFinite))
        throw new Error('Invalid Flex position at ' + slot)
      placements.set(slot, { holder, position })
      const old = installed.get(item.id)
      const stock = item.inventory
      const key = stock ? stock.part+'@'+stock.version+'x'+stock.count : ''
      const sameMount = old && (hoppers.get(old)?.key ?? '') === key &&
        (!isModule(item.part) || old.userData.slot === slot)
      const patch = refit && sameMount && old.name !== item.part
        ? prepareRefit(old, item.part, slot, files) : undefined
      if (patch) refits.push(patch)
      const g = sameMount && (old.name === item.part || patch) ? old : assemble(item.part, slot, files)
      if (g !== old && item.part.startsWith('stacker')) {
        const rig = stackerRig(g)
        let project
        if (stock) {
          const unit = assemble(stock.part,slot,files)
          if (hopperProfile(stock).covered) {
            const lid = assemble('lid',slot,files)
            lid.position.copy(mm(hw.lidMm))
            unit.add(lid)
          }
          project = fitInventory(g,stock,unit,rig)
        }
        hoppers.set(g,{key,rig,project})
      }
      if (!parentOf(slot)) pieces[slot] = item.part
      projected.set(slot, g)
      keep.add(g)
    }
    // Compile new materials against the live lighting before touching the
    // current tree. A reused assembly must stay attached until commit.
    if (prepare) {
      const candidate = new T.Group()
      for (const g of projected.values()) if (!g.parent) candidate.add(g)
      for (const patch of refits) if (patch.added.children.length) candidate.add(patch.added)
      if (candidate.children.length) {
        try {
          await prepare(candidate)
        } catch (error) {
          if (id !== request) return false
          throw error
        } finally {
          candidate.clear()
        }
        if (id !== request) return false
      }
    }
    let used = false
    return () => {
      if (used || id !== request) throw new Error('Stale model preparation')
      used = true
      // All files and groups are ready. Detach child seats first so a move cannot
      // dispose another instance or carry an old descendant into the new layout.
      for (const g of installed.values()) g.removeFromParent()
      for (const g of installed.values())
        if (!keep.has(g))
          g.traverse((o) => {
            if (o instanceof T.InstancedMesh) o.dispose()
          })
      installed.clear()
      for (const patch of refits) patch.commit()
      for (const [slot, g] of projected) {
        const item = next[slot]!
        g.name = item.part
        g.userData.instance = item.id
        const { holder, position } = placements.get(slot)!
        g.position.copy(position)
        g.traverse((o) => {
          o.userData.slot = slot
        })
        holder.add(g)
        installed.set(item.id, g)
      }
      const panel = projected.get('D3')?.getObjectByName('mod-front')
      updatePanel = () => {
        if (panel) updateHalfPanel(root.getObjectByName('device') as T.Group, panel)
      }
      refreshFixtures = () => {
        updateFixtures(
          root.getObjectByName('device') as T.Group,
          root.getObjectByName('cover') as T.Group,
          tiles,
          pieces,
          projected,
        )
        for (const slot of serviceTiles) {
          const tile = tiles.get(slot)
          if (tile) tile.visible = true
        }
      }
      refreshFixtures()
      for (const m of targets)
        if (m.userData.slot.endsWith('4')) {
          const p = pieces[m.userData.slot[0] + '3']
          m.userData.empty = !next[m.userData.slot]
          m.userData.enabled = !!p && /staging|stacker/i.test(p)
          m.position
            .copy(mm(p?.startsWith('stacker') ? hw.fixtures.stacker.areas[0] : hw.fixtures.staging.areas[1]))
            .add(new T.Vector3(0.064, 0.006, -0.043))
        }
      root.updateMatrixWorld(true)
      invalidate()
    }
  }
  async function apply(next: Assembly) {
    const project = await prepareAssembly(next)
    if (!project) return false
    project()
    return true
  }
  function shown(o: T.Object3D): boolean {
    return o.visible && (!o.parent || shown(o.parent))
  }
  // Invisible selection volumes only stand in for empty sockets; normal picking honors occlusion.
  const ray = new T.Raycaster()
  ray.layers.enable(1)
  function pick(x: number, y: number, camera: T.Camera, editing: boolean):
    | { screen: true; x: number; y: number; slot?: never }
    | { slot: string; screen?: never }
    | null {
    camera.updateMatrixWorld()
    ray.setFromCamera(new T.Vector2(x, y), camera)
    const real = ray
      .intersectObject(root, true)
      .find(
        (h) =>
          h.object instanceof T.Mesh &&
          shown(h.object) &&
          !h.object.userData.pass &&
          !h.object.userData.target &&
          !h.object.name.endsWith('_helper'),
      )
    if (real?.object.userData.screen && real.uv) return surface.hit(real.uv)
    const hit = real?.object.userData.slot as string | undefined
    if (hit) {
      if (/^[A-D]3$/.test(hit)) {
        const fourth = targets.find(
          (t) => t.userData.slot === hit[0] + '4' && t.userData.enabled && t.userData.empty,
        )
        if (fourth) {
          const cross = ray.intersectObject(fourth, false)[0]
          if (cross && cross.distance <= real!.distance + 0.003) return { slot: hit[0] + '4' }
        }
      }
      return { slot: hit }
    }
    if (editing) {
      const slotHit = ray.intersectObjects(
        targets.filter((o) => o.userData.enabled !== false),
        false,
      )[0]
      if (slotHit && (!real || slotHit.distance < real.distance + 0.003))
        return { slot: slotHit.object.userData.slot as string }
    }
    return null
  }
  return {
    root,
    projectLabware: deckLight.update,
    configureFinish: finishControls.configure,
    polymerDetail: finishControls.polymer,
    setStatusLights: lamps.setStatusLights,
    syncLamps: lamps.sync,
    setEntranceLight: lamps.setEntranceLight,
    lampBrightness: lamps.brightness,
    get cabinLights() { return lamps.rails },
    prewarm,
    hint,
    scheduleIdle,
    hopper(id:string) {
      const g = installed.get(id)
      return g && hoppers.get(g)
    },
    showroomPiece,
    piece,
    installPreview,
    instrumentPreview,
    serviceClearance,
    screen,
    screenPoint: surface.point,
    // Called only after ordinary picking missed the visible glass.
    // Intersect the display plane even if the casing obscures it.
    blockedDisplay(x: number, y: number, camera: T.Camera) {
      camera.updateMatrixWorld()
      ray.setFromCamera(new T.Vector2(x, y), camera)
      return surface.behindCasing(ray.ray)
    },
    init,
    apply,
    prepareAssembly,
    highlight,
    pick,
    manual,
    setDoor: manual.setDoor,
    cancel() {
      request++
    },
    anchors,
    installed,
    inspect(slot: string, state: Assembly) {
      const k = base(slot)
      if (k === 'roof') return [new T.Vector3(0.24, 0.7, -0.24), new T.Vector3(-0.63, 0.9, 1.43)] as const
      if (isTool(k)) {
        const center = anchors.get(k)!.getWorldPosition(new T.Vector3())
        center.add(new T.Vector3(0, k === 'extension' ? -0.09 : -0.13, 0.02))
        return [center, new T.Vector3(-0.17, 0.012, 0.63)] as const
      }
      const seat = state[slot] ? installed.get(state[slot]!.id) : undefined
      const target = (seat ?? anchors.get(k)!).getWorldPosition(new T.Vector3())
      target.add(new T.Vector3(0.064, 0.04, -0.043))
      if (!seat && k.endsWith('4'))
        target.add(
          mm(
            state[k[0] + '3']?.part.startsWith('stacker')
              ? hw.fixtures.stacker.areas[0]
              : hw.fixtures.staging.areas[1],
          ),
        )
      if (state[slot]?.part === 'cycler') target.z -= 0.049
      const side = k.endsWith('4') ? -0.09 : k[1] === '1' ? 0.059 : -0.055
      return [target, new T.Vector3(side, 0.306, 0.152)] as const
    },
  }
}
