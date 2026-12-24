import * as T from 'three'
import { surfaces } from '../../../../data/appearance/device.json'

export type Region = keyof typeof surfaces
export function isRegion(name: string): name is Region {
  return Object.hasOwn(surfaces, name)
}

// A run addresses whole source triangles. Only boundary faces carry extra
// barycentric coordinates, so a split retains UVs, baked AO and smooth normals.
export function paintedSurface(
  source: T.BufferGeometry,
  region: Region,
  colors: Record<string, string>,
  hidden: readonly string[],
) {
  const { count, slots, runs, cuts } = surfaces[region]
  const index = source.index
  if ((index?.count ?? source.attributes.position.count) !== count)
    throw Error('Stale paint region: ' + region)
  const palette = slots.map((slot) => {
    if (hidden.includes(slot)) return null
    if (!colors[slot]) throw Error('No paint for ' + slot)
    return new T.Color(colors[slot])
  })
  const size = count + cuts.reduce((n, row) => n + 3 * (row.length / 7 - 1), 0)
  const geometry = new T.BufferGeometry()
  const attributes = Object.entries(source.attributes).map(([name, attr]) => {
    const out = new T.BufferAttribute(new Float32Array(size * attr.itemSize), attr.itemSize)
    geometry.setAttribute(name, out)
    return { attr, out }
  })
  const tint = new T.BufferAttribute(new Float32Array(size * 3), 3)
  geometry.setAttribute('color', tint)
  const powder = region === 'ink' ? null : new T.BufferAttribute(new Uint8Array(size), 1)
  if (powder) geometry.setAttribute('powderMask', powder)
  let offset = 0,
    run = 0,
    split = 0
  const ids = [0, 0, 0]
  for (let face = 0; face < count / 3; face++) {
    if (face === runs[run + 2]) run += 2
    const slot = runs[run + 1],
      cut = slot < 0 ? cuts[split++] : undefined
    for (let i = 0; i < 3; i++) ids[i] = index ? index.getX(face * 3 + i) : face * 3 + i
    for (let j = 0; j < (cut?.length ?? 1); j += 7) {
      const part = cut ? cut[j] : slot
      const color = palette[part]
      if (!color) continue
      for (let i = 0; i < 3; i++) {
        const a = cut ? cut[j + 1 + 2 * i] / 65535 : 0,
          b = cut ? cut[j + 2 + 2 * i] / 65535 : 0
        for (const { attr, out } of attributes) {
          for (let k = 0; k < attr.itemSize; k++)
            out.setComponent(
              offset,
              k,
              cut
                ? a * attr.getComponent(ids[0], k) +
                    b * attr.getComponent(ids[1], k) +
                    (1 - a - b) * attr.getComponent(ids[2], k)
                : attr.getComponent(ids[i], k),
            )
        }
        if (powder) powder.setX(offset, slots[part] === region ? 1 : 0)
        tint.setXYZ(offset++, color.r, color.g, color.b)
      }
    }
  }
  geometry.setDrawRange(0, offset)
  return geometry
}
