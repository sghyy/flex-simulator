// Quantise in three-dimensional visibility space with a per-mould palette.
// Weighted Lloyd iterations are evaluated on unique triples, independently
// of worker scheduling. Deflate the entire mould to retain repeating runs.
import { readFileSync } from 'node:fs'
import { deflateSync, inflateSync } from 'node:zlib'
import assert from 'node:assert/strict'

function quantize(rgb, levels) {
  const counts = new Map()
  const colors = new Uint32Array(rgb.length / 3)
  for (let i = 0; i < colors.length; i++) {
    const key = (rgb[3 * i] << 16) | (rgb[3 * i + 1] << 8) | rgb[3 * i + 2]
    colors[i] = key
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const keys = [...counts.keys()]
  const size = Math.min(levels, keys.length)
  const center = new Float64Array(size * 3)
  const sums = new Float64Array(size * 4)
  const assigned = new Uint8Array(keys.length)
  // Split by long (then short) visibility for deterministic initial centers.
  keys.sort((a, b) => ((a >> 8) & 255) - ((b >> 8) & 255) || a - b)
  for (let j = 0; j < size; j++) {
    const k = keys[Math.floor((j * keys.length) / size)]
    center[3 * j] = k >> 16
    center[3 * j + 1] = (k >> 8) & 255
    center[3 * j + 2] = k & 255
  }
  for (let n = 0; n < 10; n++) {
    sums.fill(0)
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i],
        r = k >> 16,
        g = (k >> 8) & 255,
        b = k & 255
      let cost = Infinity,
        slot = 0
      for (let j = 0; j < size; j++) {
        const dr = r - center[3 * j],
          dg = g - center[3 * j + 1],
          db = b - center[3 * j + 2]
        const d = dr * dr + dg * dg + db * db
        if (d < cost) {
          cost = d
          slot = j
        }
      }
      assigned[i] = slot
      const t = slot * 4,
        w = counts.get(k)
      sums[t] += r * w
      sums[t + 1] += g * w
      sums[t + 2] += b * w
      sums[t + 3] += w
    }
    for (let j = 0; j < size; j++) {
      if (sums[4 * j + 3]) for (let c = 0; c < 3; c++) center[3 * j + c] = sums[4 * j + c] / sums[4 * j + 3]
    }
  }
  keys.forEach((k, i) => counts.set(k, assigned[i]))
  const indices = Uint8Array.from(colors, (k) => counts.get(k))
  const palette = Buffer.alloc(768)
  palette.set(center.map(Math.round))
  return { indices, palette }
}

export function pack(records, sources) {
  const assets = {}
  const levels = 128
  const err = new Float64Array(3)
  let total = 0
  for (const { id, name, meshes } of records) {
    const rgb = readFileSync(name)
    const { indices, palette } = quantize(rgb, levels)
    const parts = {}
    const unique = new Map()
    let end = 768
    const buffer = Buffer.alloc(768 + indices.length)
    palette.copy(buffer)
    for (const { key, count, offset } of meshes) {
      const bytes = indices.subarray(offset, offset + count)
      const signature = Buffer.from(bytes).toString('base64')
      if (!unique.has(signature)) {
        unique.set(signature, end - 768)
        buffer.set(bytes, end)
        end += count
      }
      const at = unique.get(signature)
      if (Object.hasOwn(parts, key)) assert.equal(parts[key], at, 'Mould key collision in ' + id)
      parts[key] = at
      for (let j = 0; j < count; j++)
        for (let c = 0; c < 3; c++) {
          const d = rgb[3 * (j + offset) + c] - palette[3 * buffer[768 + at + j] + c]
          err[c] += d * d
        }
      total += count
    }
    const zip = deflateSync(buffer.subarray(0, end), { level: 9 })
    assert.deepEqual(inflateSync(zip), buffer.subarray(0, end))
    assets[id] = { parts, data: zip.toString('base64') }
  }
  const bytes = JSON.stringify({ version: 1, assets, sources })
  console.log(
    'levels',
    levels,
    'bytes',
    bytes.length,
    'RMSE per channel',
    Array.from(err, (e) => Math.sqrt(e / total).toFixed(2)),
  )
  return { version: 1, assets, sources }
}
