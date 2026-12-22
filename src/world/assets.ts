import { assetURLs } from './assetURL.ts'
import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'

// The optional single-file build stores the same binary files in inert elements.
export async function unpack(element: HTMLElement) {
  const raw = atob(element.textContent ?? '')
  const data = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i)
  if (element.dataset.codec === 'deflate') {
    return new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate')),
    ).arrayBuffer()
  }
  return data.buffer
}
export async function bytes(name: string): Promise<ArrayBuffer> {
  const embedded = document.getElementById('asset-' + name)
  if (embedded) return unpack(embedded)
  const urls = assetURLs('models/local/' + name)
  const parts = await Promise.all(urls.map(async url => {
    const response = await fetch(url)
    if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
      throw new Error('无法加载场景文件 ' + name)
    return response.arrayBuffer()
  }))
  return parts.length === 1 ? parts[0] : new Blob(parts).arrayBuffer()
}

// Studio and machine materials request the same powder image concurrently.
// Share download and decode while keeping their sampler settings independent.
const decoding = new Map<string, Promise<ImageBitmap>>()
async function bitmap(name: string) {
  return createImageBitmap(new Blob([await bytes(name)]), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
    imageOrientation: 'flipY',
  })
}
export async function texture(name: string): Promise<T.Texture> {
  let image = decoding.get(name)
  if (!image) {
    image = bitmap(name).finally(() => decoding.delete(name))
    decoding.set(name, image)
  }
  const t = new T.Texture(await image)
  t.flipY = false
  t.name = name
  t.needsUpdate = true
  return t
}

export async function hdr(name: string) {
  const parsed = new HDRLoader().setDataType(T.HalfFloatType).parse(await bytes(name))
  const t = new T.DataTexture(parsed.data, parsed.width, parsed.height, T.RGBAFormat, T.HalfFloatType)
  t.colorSpace = T.LinearSRGBColorSpace
  t.flipY = true
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.name = name
  t.needsUpdate = true
  return t
}
