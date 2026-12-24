import * as T from 'three'
import { aaw } from '../../../appearance/aaw'
import { plates, printAnchors, type Pipette } from './bindings'

// Vector approximation for the showroom study. No external font or network dependency.
function monogram(c: CanvasRenderingContext2D) {
  c.save()
  const m = new Path2D(
    'M3 46 L3 6 Q3 0 11 1 C24 2 38 25 50 25 C62 25 75 3 89 1 Q97 -1 97 7 L97 46 Q97 51 91 50 L84 48 Q80 47 80 43 L80 29 Q80 25 76 28 C68 34 59 42 50 42 C41 42 30 34 23 28 Q20 26 20 30 L20 45 Q20 49 16 49 L8 51 Q3 51 3 46 Z',
  )
  c.clip(m)
  c.fillStyle = '#004591'
  c.fillRect(0, 0, 100, 54)
  for (const [color, d] of [
    ['#009CDD', 'M-5 -2 L30 -1 Q26 4 17 10 Q12 13 7 9 L-5 4 Z'],
    ['#0073C6', 'M-2 6 Q13 12 13 18 Q12 27 3 33 L-2 30 Z'],
    ['#05B6D8', 'M-2 35 Q19 28 23 40 L23 58 L-2 58 Z'],
    ['#0074C1', 'M16 16 Q29 0 40 1 L53 18 Q47 31 36 33 Q29 32 16 23 Q12 20 16 16 Z'],
    ['#00B3DA', 'M48 17 L73 6 L76 19 Q75 24 62 29 Q52 32 46 27 Z'],
    ['#0065B6', 'M27 38 Q38 30 47 32 L64 32 L66 50 L27 50 Z'],
    ['#009ACE', 'M76 -2 L103 -2 L103 11 Q95 17 83 15 Q76 14 76 -2 Z'],
    ['#006DB8', 'M100 16 L104 46 Q92 39 82 40 Q75 33 83 21 Q87 16 100 16 Z'],
    ['#00A9D7', 'M72 48 Q89 34 102 48 L104 55 L74 55 Z'],
  ]) {
    c.fillStyle = color
    c.fill(new Path2D(d))
  }
  c.restore()
}
function texture(canvas: HTMLCanvasElement) {
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}

export function plate(key: Pipette) {
  const [channels, volume] = plates[key]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const c = canvas.getContext('2d')!
  c.fillStyle = aaw.colors.plate
  c.fillRect(0, 0, 512, 512)
  c.save()
  c.translate(110, 38)
  c.scale(2.92, 2.92)
  monogram(c)
  c.restore()
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.font = 'bold 106px Arial'
  c.fillText(volume + ' µL', 256, 322, 466)
  c.font = 'bold 62px Arial'
  c.fillText(channels + '-Channel', 256, 424, 441)
  const map = texture(canvas)
  map.flipY = false
  return map
}
const artists: Record<(typeof aaw.prints)[keyof typeof aaw.prints], (c: CanvasRenderingContext2D) => void> = {
  monogram(c) {
    c.scale(1.08, 1.08)
    monogram(c)
  },
  millipore(c) {
    c.fillStyle = '#003654'
    c.font = 'bold 25px Arial'
    c.fillText('Millipore', 1, 23, 116)
    c.font = 'bold 8px Arial'
    c.fillText('®', 109, 11)
  },
  workstation(c) {
    c.fillStyle = '#003e87'
    c.textAlign = 'right'
    c.font = 'bold 16.8px Arial'
    c.fillText('AAW™ Automated Assay Workstation', 296, 19, 292)
  },
  powered(c) {
    c.fillStyle = '#003e87'
    c.textAlign = 'right'
    c.font = 'bold 8px Arial'
    c.fillText('POWERED BY', 103, 9)
    c.font = 'bold 21px Arial'
    c.fillText('opentrons', 103, 26, 103)
  },
}

export function markings() {
  const base = new T.Group(),
    pane = new T.Group()
  base.name = 'AAW base lettering'
  pane.name = 'AAW acrylic print'
  const prints = Object.entries(aaw.prints).map(([anchor, key]) => {
    const [surface, x, y, z, w, h] = printAnchors[anchor as keyof typeof printAnchors]
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * 7)
    canvas.height = Math.round(h * 7)
    const c = canvas.getContext('2d')!
    c.scale(canvas.width / w, canvas.height / h)
    artists[key](c)
    const map = texture(canvas)
    // Cutout ink writes depth only inside glyphs. No transparent rectangle
    // sorting against the glazing. Printing reads in reverse from inside.
    const material = new T.MeshStandardMaterial({
      map,
      alphaTest: 0.35,
      alphaToCoverage: true,
      side: surface === 'pane' ? T.DoubleSide : T.FrontSide,
      roughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    const mesh = new T.Mesh(new T.PlaneGeometry(w / 1000, h / 1000), material)
    mesh.position.set(x * 0.001, y * 0.001, z * 0.001)
    mesh.name = 'AAW ' + key
    mesh.raycast = () => {}
    if (surface === 'pane') pane.add(mesh)
    else base.add(mesh)
    return () => {
      map.dispose()
      material.dispose()
      mesh.geometry.dispose()
    }
  })
  function detach() {
    base.removeFromParent()
    pane.removeFromParent()
  }
  return {
    attach(device: T.Object3D) {
      const window = device.getObjectByName('FRONT_DOOR_CLEAR_PC_LOWER')
      if (!window) throw Error('Missing lower acrylic panel')
      window.add(pane)
      device.add(base)
    },
    detach,
    dispose() {
      detach()
      prints.forEach((release) => release())
    },
  }
}
