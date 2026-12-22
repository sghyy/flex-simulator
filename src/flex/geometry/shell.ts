import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  ShapeUtils, Vector2 } from 'three'
import type { Opening, ShapeProfile } from './shape.ts'
import { frontMarkUV, shellMaterial, type ShellFinish } from './customMark.ts'

function perimeter(left: number, front: number, right: number, back: number, r: number) {
  const points: Vector2[] = []
  for (let corner = 0; corner < 4; corner++) {
    const x = corner === 0 || corner === 3 ? right - r : left + r
    const y = corner < 2 ? back - r : front + r
    for (let i = 0; i <= 5; i++) {
      const a = (corner + i / 5) * Math.PI / 2
      points.push(new Vector2(x + r * Math.cos(a), y + r * Math.sin(a)))
    }
  }
  return points
}

function opening({ x, y, width, height, round }: Opening) {
  const rx = width / 2, ry = height / 2
  if (!round) return [
    new Vector2(x + rx, y + ry), new Vector2(x - rx, y + ry),
    new Vector2(x - rx, y - ry), new Vector2(x + rx, y - ry),
  ]
  // A multiple of four retains each of the specified X/Y extrema.
  const count = width > 12 ? 48 : 24
  return Array.from({ length: count }, (_, i) => {
    const a = i * 2 * Math.PI / count
    return new Vector2(x + Math.cos(a) * rx, y + Math.sin(a) * ry)
  })
}

/** One draw call, including a pierced top, internal walls and individual
 * floors. The contour stays in file space until vertices are written. */
export function shellGeometry({ min, max, holes }: ShapeProfile) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const [x0, y0, z0] = min, [x1, y1, z1] = max
  const clearance = holes.reduce((limit, h) => Math.min(limit, h.x - x0 - h.width / 2,
    x1 - h.x - h.width / 2, h.y - y0 - h.height / 2, y1 - h.y - h.height / 2),
    Math.min(2.4, (x1 - x0) / 8, (y1 - y0) / 8))
  const bevel = Math.min(0.45, clearance / 3, (z1 - z0) / 5)
  const edge = perimeter(x0, y0, x1, y1, clearance)
  const top = perimeter(x0 + bevel, y0 + bevel, x1 - bevel, y1 - bevel, clearance - bevel)
  const apertures = holes.map(opening)
  const ivory = new Color(0xffffff), side = new Color(0xcdcdcd), shade = new Color(0x898989)
  const lip = new Color(0xe0e0e0), floor = new Color(0xababab)
  function vertex(p: Vector2, z: number, tint: Color) {
    positions.push(p.x * .001, z * .001, -p.y * .001)
    colors.push(tint.r, tint.g, tint.b)
    return positions.length / 3 - 1
  }
  // The order of the two contours controls inward/outward normals.
  function strip(a: Vector2[], z: number, c: Color, b: Vector2[], end: number, d: Color, smooth = true) {
    if (z === end && a === b) return
    const first = positions.length / 3
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      const lo = vertex(a[i], z, c), hi = vertex(b[i], end, d)
      const next = smooth ? first + 2 * j : vertex(a[j], z, c)
      const last = smooth ? next + 1 : vertex(b[j], end, d)
      // At a flat shoulder one rectangle dimension can stay unchanged.
      // Its coincident side contributes no area.
      if (z!==end || smooth ||
          !((a[i].x===a[j].x && a[i].x===b[i].x) || (a[i].y===a[j].y && a[i].y===b[i].y)))
        indices.push(lo, next, last, lo, last, hi)
    }
  }
  function disk(points: Vector2[], z: number, color: Color, down = false) {
    const start = positions.length / 3
    for (const point of points) vertex(point, z, color)
    for (let i = 2; i < points.length; i++) {
      indices.push(start, start + i - (down ? 0 : 1), start + i - (down ? 1 : 0))
    }
  }
  const triangles = ShapeUtils.triangulateShape(top, apertures)
  for (const contour of [top, ...apertures]) for (const p of contour) vertex(p, z1, ivory)
  for (const [a, b, c] of triangles) indices.push(a, b, c)
  const outerWall = positions.length / 3
  strip(edge, z0, side, edge, z1 - bevel, ivory)
  strip(edge, z1 - bevel, ivory, top, z1, ivory)
  disk(edge, z0, side, true)
  holes.forEach(({ rim, bottom, round, rings, x, y, width, height }, i) => {
    const path = apertures[i]
    // A recessed mouth has an outer neck above its declared rim. The bore
    // below the rim uses the local depth, independent of the other openings.
    strip(path, z1, side, path, rim, lip, round)
    if (!rings) {
      strip(path, rim, lip, path, bottom, shade, round)
      disk(path, bottom, floor)
      return
    }
    let prev=path, z=rim, tint=lip
    for (const [w,h,nextZ] of rings) {
      const nextTint=lip.clone().lerp(shade,(rim-nextZ)/(rim-bottom))
      if (w===0) {
        // A single vertex closes a pointed bottom without zero-area faces.
        const apex=vertex(new Vector2(x,y),nextZ,nextTint)
        const start=apex+1
        for(const p of prev) vertex(p,z,tint)
        for(let j=0;j<prev.length;j++) indices.push(start+j,start+(j+1)%prev.length,apex)
        return
      }
      // Reuse the aperture's subdivision count throughout a taper.
      const next=path.map(p=>new Vector2(x+(p.x-x)*w/width,y+(p.y-y)*h/height))
      strip(prev,z,tint,next,nextZ,nextTint,round)
      prev=next
      z=nextZ
      tint=nextTint
    }
    disk(prev,bottom,floor)
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', frontMarkUV(positions.length / 3, outerWall, edge,
    y0, (x0 + x1) / 2, x1 - x0, z1 - bevel - z0))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** One pool per recording. Instance transforms stay on distinct groups.
 * Neither externally owned GLBs nor shared Three.js resources enter this pool. */
export function createShapePool() {
  const cache = new Map<string, BufferGeometry>()
  const paints = new Map<ShellFinish, MeshStandardMaterial>()
  function create(profile: ShapeProfile, finish: ShellFinish = 'custom') {
    let geometry = cache.get(profile.key)
    if (!geometry) {
      geometry = shellGeometry(profile)
      cache.set(profile.key, geometry)
    }
    let material = paints.get(finish)
    if (!material) paints.set(finish, material = shellMaterial(finish))
    const shell = new Mesh(geometry, material)
    shell.receiveShadow = true
    shell.layers.set(1)
    const group = new Group()
    group.userData.mouldCaster = true
    group.userData.geometryNotes = profile.notes
    group.add(shell)
    return group
  }
  function dispose() {
    for (const geometry of cache.values()) geometry.dispose()
    cache.clear()
    for (const paint of paints.values()) {
      paint.map?.dispose()
      paint.dispose()
    }
    paints.clear()
  }
  return { create, dispose }
}
