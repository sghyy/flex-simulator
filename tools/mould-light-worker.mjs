// Cosine-weighted visibility and a single diffuse bounce, using geometry
// transformed into mm with +Y up. Only immutable neighbours within a
// single GLB can occlude a point, never a separate labware insert.
// R = 2.4/16 mm local AO. G = 32/64 mm occlusion. B = one Lambertian
// bounce with unit albedo into a broad overhead sky.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import assert from 'node:assert/strict'

const jobs = Math.min(12, Math.max(1, availableParallelism() - 2))
const samples = 48
const eps = 0.012
const share = (type, length) => new type(new SharedArrayBuffer(length * type.BYTES_PER_ELEMENT))
const toByte = (x) => Math.min(255, Math.max(0, Math.round(x * 255)))

// Split the longest centroid extent. Each node stores contiguous children or
// a negative first primitive. Expanded triangles cache their edge vectors.
function tree(p, indices) {
  const n = indices.length / 3
  const nodes = new Float64Array((2 * n + 1) * 10)
  const tri = share(Float64Array, 12 * n)
  const order = Uint32Array.from({ length: n }, (_, i) => i)
  const cent = new Float64Array(n * 3)
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++)
      cent[3 * i + k] =
        (p[3 * indices[3 * i] + k] + p[3 * indices[3 * i + 1] + k] + p[3 * indices[3 * i + 2] + k]) / 3
  let length = 0
  function build(lo, hi) {
    const off = length
    length += 10
    const low = [Infinity, Infinity, Infinity],
      high = [-Infinity, -Infinity, -Infinity]
    for (let k = 0; k < 3; k++) {
      nodes[off + k] = Infinity
      nodes[off + 3 + k] = -Infinity
    }
    for (let i = lo; i < hi; i++) {
      const j = 3 * order[i]
      for (let k = 0; k < 3; k++) {
        const c = cent[j + k]
        low[k] = Math.min(low[k], c)
        high[k] = Math.max(high[k], c)
        const a = p[3 * indices[j] + k],
          b = p[3 * indices[j + 1] + k],
          d = p[3 * indices[j + 2] + k]
        nodes[off + k] = Math.min(nodes[off + k], a, b, d)
        nodes[off + 3 + k] = Math.max(nodes[off + 3 + k], a, b, d)
      }
    }
    if (hi - lo < 9) {
      nodes[off + 6] = -1 - lo * 12
      nodes[off + 7] = hi * 12
      return off
    }
    let k = 0
    if (high[1] - low[1] > high[k] - low[k]) k = 1
    if (high[2] - low[2] > high[k] - low[k]) k = 2
    let a = lo,
      b = hi - 1
    const middle = (high[k] + low[k]) * 0.5
    while (a <= b) {
      if (cent[order[a] * 3 + k] < middle) {
        a++
        continue
      }
      const t = order[a]
      order[a] = order[b]
      order[b--] = t
    }
    if (a <= lo || a >= hi) a = (lo + hi) >>> 1
    nodes[off + 6] = build(lo, a)
    nodes[off + 7] = build(a, hi)
    nodes[off + 8] = k
    return off
  }
  build(0, n)
  const b = share(Float64Array, length)
  b.set(nodes.subarray(0, length))
  for (let i = 0; i < n; i++) {
    const h = 12 * i,
      j = 3 * order[i],
      a = 3 * indices[j],
      d = 3 * indices[j + 1],
      e = 3 * indices[j + 2]
    for (let k = 0; k < 3; k++) {
      tri[h + k] = p[a + k]
      tri[h + 3 + k] = p[d + k] - p[a + k]
      tri[h + 6 + k] = p[e + k] - p[a + k]
    }
    const [u, v, w, x, y, z] = tri.subarray(h + 3, h + 9)
    const nx = v * z - w * y,
      ny = w * x - u * z,
      nz = u * y - v * x,
      mag = Math.hypot(nx, ny, nz) || 1
    tri[h + 9] = nx / mag
    tri[h + 10] = ny / mag
    tri[h + 11] = nz / mag
  }
  return { b, tri }
}

function integrate({ b, tri, points, rgb, region }) {
  const stack = new Int32Array(256)
  let face = -1,
    rays = 0
  function hit(x, y, z, u, v, w, max) {
    rays++
    const ix = 1 / (u || 1e-15),
      iy = 1 / (v || 1e-15),
      iz = 1 / (w || 1e-15)
    stack[0] = 0
    let size = 1
    while (size) {
      const off = stack[--size]
      const a = (b[off] - x) * ix,
        d = (b[off + 3] - x) * ix,
        c = (b[off + 1] - y) * iy,
        e = (b[off + 4] - y) * iy,
        f = (b[off + 2] - z) * iz,
        g = (b[off + 5] - z) * iz
      if (
        Math.max(eps, Math.min(a, d), Math.min(c, e), Math.min(f, g)) >
        Math.min(max, Math.max(a, d), Math.max(c, e), Math.max(f, g))
      )
        continue
      const left = b[off + 6],
        right = b[off + 7]
      if (left >= 0) {
        const k = b[off + 8]
        const rev = (k === 0 ? u : k === 1 ? v : w) < 0
        stack[size++] = rev ? left : right
        stack[size++] = rev ? right : left
        continue
      }
      for (let j = -left - 1; j < right; j += 12) {
        const X = x - tri[j],
          Y = y - tri[j + 1],
          Z = z - tri[j + 2]
        const U = tri[j + 3],
          V = tri[j + 4],
          W = tri[j + 5],
          l = tri[j + 6],
          n = tri[j + 7],
          o = tri[j + 8]
        const h = v * o - w * n,
          i = w * l - u * o,
          k = u * n - v * l
        const det = U * h + V * i + W * k
        if (Math.abs(det) < 1e-11) continue
        const s = (X * h + Y * i + Z * k) / det
        if (s < -1e-7 || s > 1.0000001) continue
        const q = Y * W - Z * V,
          r = Z * U - X * W,
          t = X * V - Y * U
        const s2 = (u * q + v * r + w * t) / det
        if (s2 < -1e-7 || s2 + s > 1.0000001) continue
        const depth = (l * q + n * r + o * t) / det
        if (depth > eps && depth < max) {
          face = j
          max = depth
        }
      }
    }
    return max
  }
  // Hammersley cosine hemisphere estimates. A permuted ring sequence and
  // radical inverse pair decorrelate the secondary bounce from the first.
  function inverse(x, base) {
    let scale = 1 / base,
      r = 0
    while (x) {
      r += (x % base) * scale
      x = Math.floor(x / base)
      scale /= base
    }
    return r
  }
  const dirs = new Float64Array(samples * 6)
  for (let j = 0; j < samples; j++) {
    for (let k = 0; k < 2; k++) {
      const a = k ? inverse(j + 3, 5) + 0.025 : j * 0.61803398875
      const r = k ? inverse(j + 1, 3) : (j + 0.5) / samples
      const off = j * 6 + k * 3
      dirs[off] = Math.cos(2 * Math.PI * a) * Math.sqrt(r)
      dirs[off + 1] = Math.sin(2 * Math.PI * a) * Math.sqrt(r)
      dirs[off + 2] = Math.sqrt(1 - r)
    }
  }
  // Stable orthonormal frame except for a single point at -Z.
  function frame(u, v, w, q) {
    const f = w < 0 ? -1 : 1,
      a = -1 / (f + w),
      t = u * v * a
    q[0] = 1 + f * u * u * a
    q[1] = f * t
    q[2] = -f * u
    q[3] = t
    q[4] = f + v * v * a
    q[5] = -v
  }
  const T = new Float64Array(6),
    S = new Float64Array(6)
  for (let chunk; (chunk = Atomics.add(region, 0, 256)) < points.length / 6;) {
    const end = Math.min(chunk + 256, points.length / 6)
    for (let index = chunk; index < end; index++) {
      const p = 6 * index
      const u = points[p + 3],
        v = points[p + 4],
        w = points[p + 5]
      const x = points[p] + u * 0.022,
        y = points[p + 1] + v * 0.022,
        z = points[p + 2] + w * 0.022
      frame(u, v, w, T)
      let local = 0,
        far = 0,
        bounce = 0
      for (let j = 0; j < dirs.length; j += 6) {
        const r = dirs[j],
          s = dirs[j + 1],
          k = dirs[j + 2]
        const dx = T[0] * r + T[3] * s + u * k,
          dy = T[1] * r + T[4] * s + v * k,
          dz = T[2] * r + T[5] * s + w * k
        const d = hit(x, y, z, dx, dy, dz, 64)
        if (d >= 64) continue
        local += 0.37 * Math.max(0, 1 - d / 2.4) + 0.63 * Math.max(0, 1 - d / 16)
        const t = Math.max(0, (d - 32) / 32)
        const weight = 1 - t * t * (3 - 2 * t)
        far += weight
        const a = tri[face + 9],
          h = tri[face + 10],
          c = tri[face + 11]
        // Treat a mould as opaque to these geometrical rays. A backface blocks
        // visibility but does not emit diffuse energy across a thin partition.
        if (dx * a + dy * h + dz * c >= 0) continue
        frame(a, h, c, S)
        const r2 = dirs[j + 3],
          s2 = dirs[j + 4],
          k2 = dirs[j + 5]
        const ex = S[0] * r2 + S[3] * s2 + a * k2,
          ey = S[1] * r2 + S[4] * s2 + h * k2,
          ez = S[2] * r2 + S[5] * s2 + c * k2
        if (
          hit(x + dx * d + a * 0.022, y + dy * d + h * 0.022, z + dz * d + c * 0.022, ex, ey, ez, 180) === 180
        ) {
          bounce += weight * (0.25 + 0.75 * Math.max(ey, 0))
        }
      }
      rgb[index * 3] = local / samples
      rgb[index * 3 + 1] = far / samples
      rgb[index * 3 + 2] = bounce / samples
    }
  }
  return rays
}

// Narrow vertical quads may span an entire well between just two rings.
// Integrate interior quadrature samples too, and mass-lump them to nearby
// vertices. Preserve the original topology, sharp edges and cavity identity.
function quadrature({ xyz, norm, faces }) {
  const count = xyz.length / 3
  const list = []
  for (let i = 0; i < xyz.length; i += 3)
    list.push(xyz[i], xyz[i + 1], xyz[i + 2], norm[i], norm[i + 1], norm[i + 2])
  const edge = (a, b) => Math.hypot(xyz[a] - xyz[b], xyz[a + 1] - xyz[b + 1], xyz[a + 2] - xyz[b + 2])
  const links = []
  for (let j = 0; j < faces.length; j += 3) {
    const a = 3 * faces[j],
      b = 3 * faces[j + 1],
      c = 3 * faces[j + 2]
    const ab = edge(a, b),
      bc = edge(b, c),
      ca = edge(c, a)
    if (Math.max(ab, bc, ca) < 5) continue
    const s = (ab + bc + ca) * 0.5
    const area = Math.sqrt(Math.max(0, s * (s - ab) * (s - bc) * (s - ca)))
    if (area < 0.0001) continue
    for (const [i, k, l] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ]) {
      const sample = (buffer, j) => buffer[i + j] * 0.71 + buffer[k + j] * 0.145 + buffer[l + j] * 0.145
      const u = sample(norm, 0),
        v = sample(norm, 1),
        w = sample(norm, 2),
        length = Math.hypot(u, v, w)
      if (length < 0.95) continue
      links.push(i / 3, area)
      list.push(sample(xyz, 0), sample(xyz, 1), sample(xyz, 2), u / length, v / length, w / length)
    }
  }
  const points = share(Float64Array, list.length)
  points.set(list)
  return { points, links, count }
}
function aggregate(values, { links, count }) {
  const weighted = new Float64Array(count * 4)
  for (let i = 0; i < links.length; i += 2) {
    const a = 4 * links[i],
      mass = links[i + 1],
      j = 3 * (count + i / 2)
    for (let k = 0; k < 3; k++) weighted[a + k] += mass * values[j + k]
    weighted[a + 3] += mass
  }
  const result = new Uint8Array(count * 3)
  for (let i = 0; i < count; i++) {
    const w = weighted[4 * i + 3]
    for (let k = 0; k < 3; k++) {
      const value = values[3 * i + k]
      const total = w > 0 ? 0.47 * value + (0.53 * weighted[4 * i + k]) / w : value
      assert.ok(Number.isFinite(total) && total >= 0 && total <= 1.00001)
      result[i * 3 + k] = toByte(total)
    }
    assert.ok(result[i * 3] <= result[i * 3 + 1] && result[i * 3 + 2] <= result[i * 3 + 1])
  }
  return result
}

export async function bake(model) {
  const { xyz, faces } = model
  const { b, tri } = tree(xyz, faces)
  const q = quadrature(model)
  const rgb = share(Float32Array, q.points.length / 2),
    region = share(Int32Array, 1)
  const spec = { b, tri, points: q.points, rgb, region }
  // Keep tiny pieces on the calling thread. Avoid worker startup for
  // meshes with less than one batch of points per worker.
  const threads = Math.min(jobs, Math.ceil(q.points.length / (6 * 8192)))
  if (threads < 2) {
    integrate(spec)
    return aggregate(rgb, q)
  }
  const totals = await Promise.all(
    Array.from(
      { length: threads },
      () =>
        new Promise((ok, fail) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: spec, execArgv: [] })
          worker.once('message', ok)
          worker.once('error', fail)
          worker.once('exit', (n) => {
            if (n !== 0) fail(Error('worker exit ' + n))
          })
        }),
    ),
  )
  const rays = totals.reduce((a, b) => a + b, 0)
  assert.ok(rays >= (q.points.length / 6) * samples)
  const output = aggregate(rgb, q)
  return output
}

if (!isMainThread) parentPort.postMessage(integrate(workerData))
