import { BufferGeometry, Vector3 } from 'three'

/**
 * The authored Flex tips revolve around local Y. Through a thin transparent
 * shaft the far inner wall makes a second silhouette. Only omit inward
 * triangles from the *draw index*. Bore sampling still sees the complete
 * glTF position and normal streams, and the opening keeps its annular lip.
 * Called once per shaft template, before the instanced racks are created.
 */
export function tipExterior(original: BufferGeometry): BufferGeometry {
  const { index } = original
  const points = original.getAttribute('position')
  if (!index || !points || original.groups.length) return original

  const retained: number[] = []
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2)
    a.fromBufferAttribute(points, ia)
    b.fromBufferAttribute(points, ib).sub(a)
    c.fromBufferAttribute(points, ic).sub(a)
    const normal = b.cross(c).normalize()
    // Use the face normal so smoothed bevel vertices do not open seams.
    if (normal.x * a.x + normal.z * a.z < -.16 * Math.hypot(a.x, a.z)) continue
    retained.push(ia, ib, ic)
  }
  if (!retained.length || retained.length === index.count) return original

  const outer = new BufferGeometry()
  outer.name = original.name
  for (const [name, attribute] of Object.entries(original.attributes)) outer.setAttribute(name, attribute)
  outer.setIndex(retained)
  outer.boundingBox = original.boundingBox?.clone() ?? null
  outer.boundingSphere = original.boundingSphere?.clone() ?? null
  return outer
}
