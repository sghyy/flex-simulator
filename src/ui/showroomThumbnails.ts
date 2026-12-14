import { Box3, type Group, Vector3, type WebGLRenderer } from 'three'
import { catalogue } from '../bench/stock'
import { fixtures } from '../flex/runtime/assembly'
import { detachPanels } from '../flex/visual/previewDeck'
import { photograph } from '../world/benchItems'

// Capture detached meshes from the current model pack. No second renderer,
// permanent preview scene, or additional model bundle is needed.
export function createShowroomThumbnails(
  renderer: WebGLRenderer,
  showroomPiece: (part: string, slot: string) => Promise<Group>,
  benchThumbnail: (part: string) => Promise<HTMLCanvasElement>,
) {
  const icons = new Map<string, Promise<HTMLCanvasElement>>()

  async function render(part: string) {
    const slot = part === 'hepa' ? 'roof' : (fixtures[part]?.slots[0] ?? '')
    const piece = await showroomPiece(part, slot)
    // Enclosure panels belong to the machine and dwarf their paired hardware.
    detachPanels(piece)
    const instrument = /^(single|eight|head|grip)/.test(part)
    if (instrument) piece.rotateZ(-Math.PI / 4.5)
    const box = new Box3().setFromObject(piece, true)
    const centre = box.getCenter(new Vector3())
    piece.position.set(-centre.x, -box.min.y, -centre.z)
    // Look up under instruments to reveal nozzles and jaws. Look down on
    // the deck hardware to show the carrier, wells and mounting surface.
    const eye = instrument ? new Vector3(-0.85, -0.12, 1) : new Vector3(0.54, 0.66, 1)
    return photograph(renderer, piece, box, eye)
  }

  return (part: string) => {
    if (catalogue.some((key) => part === key)) return benchThumbnail(part)
    let icon = icons.get(part)
    if (!icon) {
      icon = render(part).catch((error) => {
        icons.delete(part)
        throw error
      })
      icons.set(part, icon)
    }
    return icon
  }
}

// Let the HUD draw immediately. Generate one missing image at a time, taking
// the next request from the latest page rather than draining stale pages.
export function showroomPreviews(
  thumbnail: (part: string) => Promise<HTMLCanvasElement>,
  redraw: () => void,
) {
  const ready = new Map<string, HTMLCanvasElement | null>()
  const missing = (key: string) => !ready.has(key)
  let loading = false
  let visible: string[] = []
  return (keys: string[]) => {
    for (const key of visible) if (ready.get(key) === null && !keys.includes(key)) ready.delete(key)
    visible = keys
    if (!loading && keys.some(missing)) {
      loading = true
      requestAnimationFrame(async () => {
        const next = visible.find(missing)
        try {
          if (next) ready.set(next, await thumbnail(next))
        } catch {
          // The label remains usable. Revisit this page to retry a failed photograph.
          if (next && visible.includes(next)) ready.set(next, null)
        } finally {
          loading = false
          redraw()
        }
      })
    }
    return ready
  }
}
