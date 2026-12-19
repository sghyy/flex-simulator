import { AxesHelper, Box3, Box3Helper, BufferAttribute, BufferGeometry, Group, Line,
  LineBasicMaterial, Vector3, type Object3D } from 'three'

// The helpers stay outside the machine: they cannot influence its own raycasts
// or bounds. A trail records observed positions only, never seeks the player.
export function inspectionHelpers(scene: Object3D) {
  const group = new Group()
  group.name = 'motion-inspector-overlay'
  const bounds = new Box3()
  const box = new Box3Helper(bounds, 0xffc46e)
  const axes = new AxesHelper(.05)
  const coords = new BufferAttribute(new Float32Array(3 * 512),3)
  const trail = new Line(new BufferGeometry().setAttribute('position',coords),
    new LineBasicMaterial({ color: 0x53ffdc }))
  trail.frustumCulled = false
  for (const object of [axes, box, trail]) {
    for (const paint of Array.isArray(object.material) ? object.material : [object.material]) {
      paint.depthTest = false
      paint.depthWrite = false
      paint.transparent = true
      paint.toneMapped = false
    }
    object.renderOrder = 10000
    object.visible = false
  }
  group.add(axes,box,trail)
  scene.add(group)
  let count = 0, last = -1
  let previous: Object3D | undefined
  const point = new Vector3()
  const prior = new Vector3()
  function update(target: Object3D | undefined, ms: number, axis: boolean, bbox: boolean, path: boolean) {
    axes.visible = !!target && axis
    box.visible = !!target && bbox
    trail.visible = !!target && path
    if (!path || target !== previous || ms < last) count = 0
    last = ms
    previous = target
    if (!target) return
    if (axis) {
      target.getWorldPosition(axes.position)
      target.getWorldQuaternion(axes.quaternion)
    }
    if (bbox || path) bounds.setFromObject(target)
    if (!path || bounds.isEmpty()) return
    bounds.getCenter(point)
    if (!count || point.distanceToSquared(prior) > 1e-12) {
      if (count === coords.count) {
        coords.array.copyWithin(0,3)
        count--
      }
      coords.setXYZ(count++,point.x,point.y,point.z)
      coords.needsUpdate = true
      prior.copy(point)
    }
    trail.geometry.setDrawRange(0,count)
  }
  return {
    update,
    dispose() {
      group.removeFromParent()
      axes.dispose()
      box.dispose()
      trail.geometry.dispose()
      trail.material.dispose()
    },
  }
}
