import { Box3, type Group, Vector3, type WebGLRenderer } from 'three'
import { assetURL } from '../world/assetURL.ts'
import { catalogue } from '../bench/stock'
import { fixtures } from '../flex/runtime/assembly'
import { detachPanels } from '../flex/visual/previewDeck'
import { photograph } from '../world/benchItems'

// On the web, browsing the catalogue must never instantiate the full model.
// Both panels reuse the decoded canvas. Single-file builds render locally.
export function webThumbnails() {
  const icons = new Map<string, Promise<HTMLCanvasElement>>()
  async function decode(part: string) {
    const img = new Image()
    img.src = assetURL('cards/' + part + '.webp')
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    canvas.getContext('2d')!.drawImage(img, 0, 0)
    return canvas
  }
  function get(part: string) {
    let icon = icons.get(part)
    if (!icon) {
      icon = decode(part).catch(error => {
        icons.delete(part)
        throw error
      })
      icons.set(part, icon)
    }
    return icon
  }
  return Object.assign(get, { parallel: true })
}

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

// A web page fetches its visible cards together. Offline photographs share
// one renderer and must run one at a time.
export function showroomPreviews(
  thumbnail: ((part: string) => Promise<HTMLCanvasElement>) & { parallel?: boolean },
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
        const page = visible.filter(missing)
        if (!thumbnail.parallel) page.splice(1)
        await Promise.all(page.map(async key => {
          try {
            ready.set(key, await thumbnail(key))
          } catch {
            // Revisit this page to retry. Labels and selection stay usable.
            if (visible.includes(key)) ready.set(key, null)
          }
        }))
        loading = false
        redraw()
      })
    }
    return ready
  }
}
