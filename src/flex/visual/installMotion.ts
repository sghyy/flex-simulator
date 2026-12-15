import * as T from 'three'
import type { InstallPart, MotionStep } from '../runtime/install.ts'
import type { buildMachine } from './machine.ts'
import { hexDriver, modulePlug } from './installProps.ts'
import { fadeGroup, fasteners, node, stage, type MotionKit } from './installationKit.ts'
import { shakerPose } from './shakerMotion.ts'
import type { PreviewContext } from './previewDeck.ts'
import { fixtureMotion } from './fixtureMotion.ts'
import { deckHands } from './deckHands.ts'
import { cyclerMotion } from './cyclerMotion.ts'

const smooth = T.MathUtils.smoothstep
const hoverMm = 130

function own(group: T.Group, { geometry, paints }: Pick<MotionKit, 'geometry' | 'paints'>) {
  group.traverse((part) => {
    if (part instanceof T.Mesh) {
      geometry.add(part.geometry)
      paints.add(part.material)
    }
  })
}

// Coordinates in the GLB's left-hand section (mm). Lift the inboard end
// above the adjacent covered rack, feed the exhaust into the opening, slide
// under the rail and finally roll the frame down onto both screw seats.
function carrierPose(time: number) {
  const t = time - stage.seat
  const sweep = smooth(t, 0.33, 0.65)
  const angle = T.MathUtils.degToRad(40) * smooth(t, 0, 0.25) * (1 - smooth(t, 0.65, 1))
  const sin = Math.sin(angle)
  // As the carrier levels out, bound the sideways travel by the clearance
  // at the outer tip of the duct and bring the tray through the inner rail.
  const limit =
    49.75 * sin + 197 * (1 - Math.cos(angle)) - Math.min(1.15, T.MathUtils.radToDeg(angle) * 0.5)
  const offset = T.MathUtils.lerp(58 * smooth(t, 0.08, 0.22), -Math.min(23, 69 * sin, limit), sweep)
  const hover = hoverMm + 28 * (1 - smooth(time, 2, 2.94))
  const approach = hover + 35 * smooth(t, 0, 0.15) - 30 * smooth(t, 0.19, 0.34)
  const pivot = 102 * sin + 4.5 * Math.min(1, angle / T.MathUtils.degToRad(6))
  return { angle, offset, elevation: T.MathUtils.lerp(approach, pivot, sweep) }
}

function caddyMotion(kit: MotionKit, model: 'temperature' | 'shaker') {
  const { tile, module, tool, preview, paints } = kit
  const carrier = node(module, 'mod-' + model)
  const seated = [node(carrier, 'CADDY_DECK_SOCKET_HEADS_R12')]
  // The shaker export splits the two installed screws into separate nodes.
  if (model === 'shaker') seated.push(node(carrier, 'CADDY_DECK_SCREW_POSX_OPTIONAL'))
  const samplePose = model === 'shaker' ? shakerPose : carrierPose
  const data = modulePlug(false, model),
    power = modulePlug(true, model)
  own(data.root, kit)
  own(power.root, kit)
  const screws = fasteners(tile, preview, tool, paints)
  const oldPlate = fadeGroup(tile, paints)
  const newModule = fadeGroup(module, paints)
  const lines = new T.Group()
  lines.position.copy(carrier.position)
  lines.quaternion.copy(carrier.quaternion)
  lines.add(data.root, power.root)
  preview.add(lines)

  return (step: MotionStep, progress: number) => {
    const time = stage[step] + T.MathUtils.clamp(progress, 0, 1)
    tile.position.y = 0.092 * smooth(time, 1, 1.94)
    oldPlate(1 - smooth(time, 1.56, 1.93))
    // The unchanged cable frame doubles as the seat origin. Its half-turn
    // for column 3 mirrors the entire trajectory, including both plugs.
    const pose = samplePose(time)
    carrier.position.set(pose.offset / 1000, pose.elevation / 1000, 0).applyQuaternion(lines.quaternion)
    carrier.position.add(lines.position)
    carrier.quaternion.copy(lines.quaternion)
    carrier.rotateZ(pose.angle)
    newModule(smooth(time, 2.04, 2.49))
    data.sample(smooth(time, 3.01, 3.56), pose)
    power.sample(smooth(time, 3.43, 3.99), pose)
    // Substitute the two animated screws from the old plate until the tool leaves.
    for (const screw of seated) screw.visible = time === 6
    screws(time === 6 ? 1 : Math.min(time, 6 - time, 1))
  }
}

// The passive block has its own two-stage path. No socket, sacrificial
// plate or tool exists in the preview, even when sampled backwards.
function magneticMotion(module: T.Group, paints: Set<T.Material>) {
  const fade = fadeGroup(module, paints)
  return (step: MotionStep, progress: number) => {
    const arrival = step === 'align' ? progress : 1
    const seat = step === 'seat' ? progress : 0
    fade(smooth(arrival, 0.02, 0.43))
    // Leave the final part of the stroke for the gloved hands to unload
    // and release. The reverse stroke acquires both grips before lifting.
    module.position.y = 0.036 * (1 - smooth(arrival, 0.05, 0.95)) + 0.09 * (1 - smooth(seat, 0, 0.79))
  }
}

export async function prepareInstallMotion(
  machine: Pick<ReturnType<typeof buildMachine>, 'installPreview'>,
  slot: string,
  part: InstallPart = 'temperature',
  context?: PreviewContext,
) {
  // The block GLB has the same local origin on the plain and fitted plates.
  // Reuse its passive path without cloning a tower or preparing a driver.
  const model = context?.blockOnly ? 'magnetic' : part
  const { tile, module, rearTile, cover, prepare, mount, panels, position } = await machine.installPreview(
    slot,
    model,
    context,
  )
  const preview = new T.Group()
  preview.name = 'Install.' + slot
  preview.add(module)
  if (panels) preview.add(panels)
  const paints = new Set<T.Material>()
  const geometry = new Set<T.BufferGeometry>()
  let unmount: (() => void) | undefined
  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    unmount?.()
    for (const item of geometry) item.dispose()
    for (const item of paints) item.dispose()
  }
  try {
    let move: (step: MotionStep, progress: number) => void
    let tool: T.Group | undefined
    if (model === 'magnetic') move = magneticMotion(module, paints)
    else {
      tool = hexDriver()
      const kit = {
        preview,
        tile,
        rearTile,
        cover,
        module,
        tool,
        slot,
        paints,
        geometry,
        shared: context?.shared,
        sharedFiles: context?.sharedFiles,
      }
      preview.add(tile, tool)
      if (rearTile) preview.add(rearTile)
      if (cover) preview.add(cover)
      own(tool, kit)
      if (part === 'cycler') move = cyclerMotion(kit)
      else if (part === 'shaker' || part === 'temperature') move = caddyMotion(kit, part)
      else move = fixtureMotion(kit, part)
    }
    await prepare?.(preview)
    const plugs = ['Install.USB-B', 'Install.DIN'].flatMap(
      (name) => preview.getObjectByName(name)?.children.slice(0, 1) ?? [],
    )
    const plates = [tile, rearTile, cover].flatMap((o, i) =>
      o && !(i < 2 && model === 'cycler' && context?.shared?.includes(i === 0 ? 'B1' : 'A1')) ? [o] : [],
    )
    const hands = deckHands(module, tile, tool, model, context?.sharedFiles ?? [], plugs, plates)
    return {
      hands,
      incoming() {
        if (disposed || unmount) return
        // Only the local staging graph is sampled. No fixture, visibility
        // mask, installed instance or assembly changes before mount().
        const progress = model.startsWith('stacker') && !context?.sharedFiles?.length ? 0.21 : 0.5
        move('align', progress)
        preview.updateMatrixWorld(true)
        return hands({ leg: 0, step: 'align', motion: 'align', progress, insertion: 0 }, false)
      },
      sample(step: MotionStep, progress: number) {
        if (disposed) return
        unmount ??= mount(preview)
        position?.(stage[step] + progress)
        move(step, T.MathUtils.clamp(progress, 0, 1))
        preview.updateMatrixWorld(true)
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
