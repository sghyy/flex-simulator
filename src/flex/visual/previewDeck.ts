import { Group, type Object3D } from 'three'
import type { Installation } from '../runtime/install.ts'
import { updateFixtures, moduleFiles } from './modules.ts'

// These are visual masks over the committed scene. The host still owns every
// original instance until the entire exchange can be committed in one edit.
export function previewContext(flow: Installation, index: number) {
  const leg = flow.legs[index]
  const future = new Set(
    flow.legs
      .slice(index + 1)
      .filter((l) => l.action === 'remove')
      .map((l) => l.slot),
  )
  const displaced = flow.removed.filter((slot) => !future.has(slot))
  if (!leg.accessoryOnly) displaced.push(...flow.retained)
  const opened = new Set(flow.legs.slice(0, index).flatMap((l) => l.shared ?? []))
  const blockOnly = !!leg.accessoryOnly && leg.part.endsWith('Magnetic')
  const sharedFiles =
    leg.accessoryOnly && !blockOnly
      ? moduleFiles(leg.part, leg.slot).filter(
          (file) => !/^mod-(?:magnetic|chuteCover|collar|spacer|front|side)/.test(file),
        )
      : []
  const keepWindow =
    leg.part.startsWith('stacker') &&
    flow.action === 'replace' &&
    flow.part.startsWith('stacker') &&
    flow.legs[0].part.startsWith('stacker')
  const keepFront =
    /chute/i.test(leg.part) &&
    flow.action === 'replace' &&
    /chute/i.test(flow.part) &&
    /chute/i.test(flow.legs[0].part)
  return { displaced, opened, shared: leg.shared ?? [], sharedFiles, keepWindow, keepFront, blockOnly }
}
export type PreviewContext = ReturnType<typeof previewContext>

// Reparent the window pieces before sampling. Their transforms belong to the
// enclosure, not the moving tower, carrier, or waste chute.
export function detachPanels(module: Group) {
  const panels = new Group()
  panels.name = 'Install.Panels'
  for (const child of [...module.children]) {
    if (/^mod-(?:front|side|cover-[A-D])$/.test(child.name)) panels.add(child)
  }
  return panels
}

export function mountPreview(
  root: Group,
  tiles: Map<string, Group>,
  installed: Map<string, Group>,
  slot: string,
  part: string,
  panels: Group,
  context?: PreviewContext,
) {
  const device = root.getObjectByName('device') as Group
  const cover = root.getObjectByName('cover') as Group
  const hidden = new Map<Object3D, boolean>()
  const groups = new Map<string, Group>()
  const pieces: Record<string, string> = {}
  for (const group of installed.values()) {
    const key = group.userData.slot as string
    if (key === slot || context?.displaced.includes(key)) {
      // The block sits directly on the fitted plate. On removal mask only
      // the original block. The actual tower, window and payload stay put.
      if (context?.blockOnly && key === slot) {
        const block = group.getObjectByName('mod-magnetic')
        if (block) {
          hidden.set(block, block.visible)
          block.visible = false
        }
        continue
      }
      // A fourth-column object stays in place while only the adjacent
      // accessory changes. Hide the old carrier meshes without detaching it.
      if (context?.sharedFiles.length && key === slot) {
        for (const child of group.children) {
          if (child.userData.instance) continue
          hidden.set(child, child.visible)
          child.visible = false
        }
      } else {
        hidden.set(group, group.visible)
        group.visible = false
      }
    } else if (!key.includes('+') && !key.endsWith('4')) {
      groups.set(key, group)
      pieces[key] = group.name
    }
  }
  const side = panels.getObjectByName('mod-side')
  const tower =
    !context?.keepWindow && !!side && !Object.values(pieces).some((p) => p.startsWith('stacker'))
  const hasPanel = panels.children.length > 0
  const blocked = new Set(context?.opened)
  if (part !== 'magnetic') blocked.add(slot)
  if (part === 'cycler') blocked.add('A1')
  let mounted: string | null | undefined
  function position(time: number) {
    if (context?.blockOnly) return
    // A shared side window does not imply the front chute panel is shared,
    // or vice versa. Show only the retained opening between two plates.
    const seated = time >= 2.02
    let fixture: string | null = null
    if (hasPanel) {
      if (seated || (context?.keepWindow && context.keepFront)) fixture = part
      else if (context?.keepWindow) fixture = 'stacker'
      else if (context?.keepFront) fixture = 'chute'
    }
    if (mounted !== fixture) {
      mounted = fixture
      panels.visible = !!fixture
      panels.position.x = 0
      if (fixture) {
        for (const child of panels.children)
          child.visible =
            seated || !!(child.name === 'mod-front' ? context?.keepFront : context?.keepWindow)
        pieces[slot] = fixture
        groups.set(slot, panels)
      } else {
        delete pieces[slot]
        groups.delete(slot)
      }
      updateFixtures(device, cover, tiles, pieces, groups)
      for (const key of blocked) tiles.get(key)!.visible = false
      if (part === 'cycler') cover.visible = false
    }
    if (tower && side && seated) {
      const u = Math.min(1, Math.max(0, (time - 2.02) / 0.65))
      panels.position.x = 0.044 * (1 - u * u * (3 - 2 * u))
      // Front door and external side window use independent anchors.
      const front = panels.getObjectByName('mod-front')
      if (front) {
        if (front.userData.windowX === undefined) front.userData.windowX = front.position.x
        front.position.x = front.userData.windowX - panels.position.x
      }
    }
  }
  return {
    position,
    release() {
      for (const [group, visible] of hidden) group.visible = visible
    },
  }
}
