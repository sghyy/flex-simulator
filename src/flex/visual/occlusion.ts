import * as T from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { bytes } from '../../world/assets'

type Layout = [offset: number, vertices: number, inputVertices: number, indices: number]
type Header = { size: [number, number]; meshes: Record<string, Record<string, Layout>> }

// The atlas introduces seams. Reindex the original attributes without changing
// triangle order, vertex values, normals, labels, or the UVs sampled by the GLB.
function unwrap(source: T.BufferGeometry, data: ArrayBuffer, start: number, layout: Layout, uv: string) {
  const [offset, vertices, inputVertices, count] = layout
  const original = source.getIndex()
  if (!original || original.count !== count || source.getAttribute('position').count !== inputVertices)
    throw new Error('遮蔽图与模型版本不匹配，请更新本地模型包。')
  const coords = new Uint16Array(data, start + offset, 2 * vertices)
  const indices = new Uint16Array(data, start + offset + coords.byteLength, count)
  const remap = new Uint32Array(vertices)
  for (let i = 0; i < count; ++i) remap[indices[i]] = original.array[i]

  const geometry = new T.BufferGeometry()
  geometry.name = source.name
  geometry.boundingBox = source.boundingBox
  geometry.boundingSphere = source.boundingSphere
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  for (const [name, attr] of Object.entries(source.attributes)) {
    const size = attr.itemSize
    const stride = attr instanceof T.InterleavedBufferAttribute ? attr.data.stride : size
    const base = attr instanceof T.InterleavedBufferAttribute ? attr.offset : 0
    const result = new (attr.array.constructor as T.TypedArrayConstructor)(vertices * size)
    for (let i = 0; i < vertices; ++i) {
      const from = remap[i] * stride + base
      for (let j = 0; j < size; ++j) result[i * size + j] = attr.array[from + j]
    }
    // Some R6.21 meshes have unused authoring UV channels. Keep their data as well.
    geometry.setAttribute(
      name === uv ? 'source_' + name : name,
      new T.BufferAttribute(result, size, attr.normalized),
    )
  }
  geometry.setAttribute(uv, new T.BufferAttribute(coords, 2, true))
  return geometry
}

export async function loadOcclusion(): Promise<(key: string, file: GLTF) => void> {
  const compressed = await bytes('occlusion.bin')
  const data = await new Response(
    new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer()
  const view = new DataView(data)
  if (view.getUint32(0) !== 0x414f3031) throw new Error('无法识别场景遮蔽图')
  const start = 8 + view.getUint32(4, true)
  const header: Header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, start - 8)))
  const [width, height] = header.size
  const pixels = new Uint8Array(data, data.byteLength - width * height)
  const texture = new T.DataTexture(pixels, width, height, T.RedFormat)
  texture.name = 'Flex / baked ambient visibility'
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  texture.channel = 3
  // Gripper markings already sample TEXCOORD_3. Both views share the same texture source.
  const gripper = texture.clone()
  gripper.channel = 1

  return (key, file) => {
    const table = header.meshes[key]
    if (!table) return
    const map = ['grip', 'jawLeft', 'jawRight', 'zLift'].includes(key) ? gripper : texture
    const uv = 'uv' + map.channel
    const remapped = new Map<string, T.BufferGeometry>()
    const unbaked: T.Mesh[] = []
    file.scene.traverse((obj) => {
      if (!(obj instanceof T.Mesh) || !(obj.material instanceof T.MeshStandardMaterial)) return
      const ref = file.parser.associations.get(obj)
      const id = ref?.meshes + ':' + ref?.primitives
      const layout = table[id]
      if (!layout) {
        unbaked.push(obj)
        return
      }
      let geometry = remapped.get(id)
      if (!geometry) {
        geometry = unwrap(obj.geometry, data, start, layout, uv)
        remapped.set(id, geometry)
      }
      obj.geometry = geometry
      obj.material.aoMap = map
      obj.material.aoMapIntensity = 0.95
    })
    // The moving door hardware shares a few paints with the fixed shell.
    // Sample the white atlas gutter so no static shadow follows these pieces.
    for (const obj of unbaked) {
      if (!(obj.material instanceof T.MeshStandardMaterial) || obj.material.aoMap !== map) continue
      const geo = obj.geometry
      if (geo.hasAttribute(uv)) geo.setAttribute('source_' + uv, geo.getAttribute(uv))
      geo.setAttribute(
        uv,
        new T.BufferAttribute(new Uint16Array(geo.getAttribute('position').count * 2), 2, true),
      )
    }
  }
}

// A compact visibility ramp for rigid accessory geometry. The scalar is
// interpolated across the triangle and affects indirect light only.
export async function accessoryOcclusion() {
  const packed = await bytes('equipment.bin')
  const buf = await new Response(
    new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer()
  const view = new DataView(buf)
  if (view.getUint32(0) !== 0x46564131) throw new Error('无法识别配件遮蔽数据')
  const length = view.getUint32(4, true)
  const data: Record<string, Record<string, [number, number]>> = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buf, 8, length)),
  )
  const ramp = new T.DataTexture(
    Uint8Array.from({ length: 256 }, (_, i) => i),
    256,
    1,
    T.RedFormat,
  )
  ramp.channel = 3
  ramp.name = 'Flex / accessories / indirect visibility'
  ramp.magFilter = ramp.minFilter = T.LinearFilter
  ramp.needsUpdate = true
  return (key: string, file: GLTF) => {
    const table = data[key]
    if (!table) return
    const fallback: T.BufferGeometry[] = []
    file.scene.traverse((o) => {
      if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial) || o.material.transparent)
        return
      const ref = file.parser.associations.get(o)
      const spec = table[ref?.meshes + ':' + ref?.primitives]
      const g = o.geometry as T.BufferGeometry
      if (!spec) {
        fallback.push(g)
        return
      }
      if (o.material.aoMap && o.material.aoMap !== ramp) return
      const [offset, count] = spec
      if (g.getAttribute('position').count !== count) throw new Error('配件遮蔽数据与网格不匹配 ' + key)
      const samples = new Uint8Array(buf, 8 + length + offset, count)
      const uv = new Uint8Array(count * 2)
      for (let i = 0; i < count; i++) {
        uv[2 * i] = samples[i]
        uv[2 * i + 1] = 128
      }
      if (g.hasAttribute('uv3')) g.setAttribute('source_uv3', g.getAttribute('uv3'))
      g.setAttribute('uv3', new T.BufferAttribute(uv, 2, true))
      o.material.aoMap = ramp
      o.material.aoMapIntensity = 0.66
    })
    for (const g of fallback)
      if (!g.hasAttribute('uv3'))
        g.setAttribute(
          'uv3',
          new T.BufferAttribute(new Uint8Array(2 * g.getAttribute('position').count).fill(255), 2, true),
        )
  }
}
