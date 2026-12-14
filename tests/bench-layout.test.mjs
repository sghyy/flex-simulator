import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, Raycaster, Vector3 } from 'three'
import { layouts, spotAt, spots, supplyPosition, shelfHeight } from '../src/bench/layout.ts'
import { worktopGeometry } from '../src/world/worktop.ts'

test('实验室与展厅复用点位编号，坐标随各自台面变化', () => {
  const ids = (room) => spots(room).map((place) => place.id)
  assert.deepEqual(ids('lab'), ['p1', 'p2', 'p3', 'a', 'b'])
  assert.deepEqual(ids('show'), ['p1', 'a'])
  for (const place of spots('show')) {
    const lab = spots('lab').find((other) => other.id === place.id)
    assert.equal(lab.kind, place.kind)
    assert.notEqual(lab.x, place.x)
    assert.equal(spotAt('lab', place.x, place.z), undefined)
  }
  assert.equal(spotAt('lab', -1545, 81).id, 'p1')
  assert.equal(spotAt('lab', -714, 132).id, 'b')
  assert.equal(spotAt('show', -667, -110).id, 'p1')
  assert.equal(spotAt('show', -666, 204).id, 'a')
})

for (const room of ['lab', 'show']) {
  test(room + ' 的点位四角均落在所属分区及真实台面轮廓内，点位互不重叠', () => {
    const top = new Mesh(worktopGeometry(room === 'show').rotateX(-Math.PI / 2))
    const ray = new Raycaster()
    for (const place of spots(room)) {
      const zone = layouts[room][place.kind]
      assert.deepEqual([place.w, place.h], [128, 86])
      for (const x of [place.x - place.w / 2, place.x + place.w / 2]) {
        for (const z of [place.z - place.h / 2, place.z + place.h / 2]) {
          assert.ok(Math.abs(x - zone.x) <= zone.w / 2)
          assert.ok(Math.abs(z - zone.z) <= zone.h / 2)
          assert.equal(spotAt(room, x, z), place)
          ray.set(new Vector3(x / 1000, 1, z / 1000), new Vector3(0, -1, 0))
          assert.ok(ray.intersectObject(top).length > 0)
        }
      }
      for (const other of spots(room)) {
        if (place === other) continue
        assert.ok(
          Math.abs(other.x - place.x) > (other.w + place.w) / 2 ||
            Math.abs(other.z - place.z) > (other.h + place.h) / 2,
        )
      }
    }
    top.geometry.dispose()
    top.material.dispose()
  })

  test(room + ' 只有明确开放的区域可选，空隙、预留区、塔门和无效坐标不命中', () => {
    for (const place of spots(room)) {
      assert.equal(spotAt(room, place.x, place.z), place)
      assert.equal(spotAt(room, place.x + place.w / 2 + 0.01, place.z), undefined)
      assert.equal(spotAt(room, place.x, place.z - place.h / 2 - 0.01), undefined)
    }
    for (const key of ['wide', 'power', 'cables', 'hub', 'clearance', 'expansion']) {
      const area = layouts[room][key]
      if (area) assert.equal(spotAt(room, area.x, area.z), undefined)
    }
    assert.equal(spotAt(room, NaN, 0), undefined)
    assert.equal(spotAt(room, 0, Infinity), undefined)
  })
}

for (const room of ['lab', 'show']) {
  test(room + ' 的八个电源盒位均在台面和分区内，含大号电源时仍有净空', () => {
    const show = room === 'show'
    const area = layouts[room].power ?? layouts[room].cables
    const top = new Mesh(worktopGeometry(show).rotateX(-Math.PI / 2))
    const ray = new Raycaster()
    const bounds = []
    // Include the fin overhang and feet. A thermocycler's larger case occupies B1.
    for (let i = 0; i < 8; i++) {
      const { x, z, base } = supplyPosition(room, i)
      const [length, width, height] = i === 1 ? [222, 87, 57] : [186, 78, 46]
      const w = (show ? width : length) / 2,
        d = (show ? length : width) / 2
      assert.equal(base, show && i >= 4 ? shelfHeight : 0)
      assert.ok(Math.abs(x - area.x) + w <= area.w / 2)
      assert.ok(Math.abs(z - area.z) + d <= area.h / 2)
      for (const px of [x - w, x + w])
        for (const pz of [z - d, z + d]) {
          ray.set(new Vector3(px / 1000, 1, pz / 1000), new Vector3(0, -1, 0))
          assert.ok(ray.intersectObject(top).length)
        }
      for (const other of bounds)
        assert.ok(
          Math.abs(x - other.x) > w + other.w || Math.abs(z - other.z) > d + other.d || base > other.top + 5,
        )
      bounds.push({ x, z, w, d, top: base + height })
    }
    top.geometry.dispose()
    top.material.dispose()
  })
}
