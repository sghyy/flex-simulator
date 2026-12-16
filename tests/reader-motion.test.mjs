import assert from 'node:assert/strict'
import test from 'node:test'
import registration from '../data/kinematics/reader-lid.json' with { type: 'json' }
import { measureReaderLid } from '../scripts/reader-lid-anchors.mjs'
import { planReaderTransfer } from '../src/flex/motion/readerTransfer.ts'
import { jawCenterMm, jawPose } from '../src/flex/motion/gripper.ts'
import { home } from '../src/flex/motion/gantry.ts'

test('R03 contact data agrees with the GLB and independent device-space home reference', async () => {
  assert.deepEqual(await measureReaderLid(), registration)
  const xyz = jawCenterMm(home)
  assert.deepEqual(
    xyz.map((n) => Number(n.toFixed(4))),
    [581.25, 406.725, 164.025],
  )
  assert.deepEqual(jawPose(xyz), home)
})

test('reader lid stages and custody are deterministic for arbitrary sampling, all mounts and both head types', () => {
  for (const slot of ['A3', 'B3', 'C3', 'D3'])
    for (const opening of [false, true])
      for (const head of [false, true]) {
        const plan = planReaderTransfer(slot, opening, 92, head)
        assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.stages))
        const first = plan.at(-1),
          final = plan.at(Infinity)
        assert.equal(first.jawWidthMm, 92)
        assert.equal(first.phase, 'preclose')
        const approach = plan.at(plan.stages[0].endMs)
        assert.equal(approach.phase, 'approach')
        assert.equal(approach.jawWidthMm, 60)
        assert.deepEqual(approach.pose, first.pose)
        assert.equal(final.jawWidthMm, 60)
        assert.deepEqual(first.pose, home)
        assert.equal(final.phase, 'rest')
        assert.deepEqual(final.pose, plan.end)
        assert.deepEqual([plan.end.left, plan.end.right, plan.end.extension], [0, 0, 0])
        const drop = registration.markers.GRIPPER_DROP_CENTER_ANCHOR
        for (const i of [0, 1])
          assert.ok(Math.abs(jawCenterMm(plan.end)[i] - final.lidMm[i] - drop[i]) < 1e-8)
        for (const stage of plan.stages.filter((s) => s.hold === 'destination')) {
          const { x, y } = plan.at(stage.startMs).pose
          assert.deepEqual([x, y], [plan.end.x, plan.end.y])
        }
        assert.equal(first.parent, opening ? 'seat' : 'dock')
        assert.equal(final.parent, opening ? 'dock' : 'seat')
        assert.ok(Math.abs(final.lidMm[0] - first.lidMm[0] - (opening ? 161.075 : -161.075)) < 1e-9)
        let end = 0
        for (const stage of plan.stages) {
          assert.equal(stage.startMs, end)
          end = stage.endMs
          const a = plan.at(stage.startMs)
          const b = plan.at(stage.startMs - 1e-6)
          assert.equal(a.phase, stage.phase)
          assert.equal(stage.hold, a.hold)
          assert.ok(Math.abs(a.jawWidthMm - b.jawWidthMm) < 1e-7)
          assert.ok(Math.hypot(...a.lidMm.map((n, i) => n - b.lidMm[i])) < 1e-7)
        }
        assert.equal(end, plan.duration)
        for (const frameMs of [1000 / 30, 1000 / 60, 1000 / 120, 19.41]) {
          let previous = first
          for (let t = 0; t < end; t += frameMs) {
            const f = plan.at(t)
            if (f.hold === 'carried') {
              assert.equal(f.parent, 'extension')
              assert.ok(Math.abs(f.jawWidthMm - 85.9) < 1e-6)
              const jaw = jawCenterMm(f.pose)
              for (let i = 0; i < 3; i++)
                assert.ok(
                  Math.abs(jaw[i] - f.lidMm[i] - registration.markers.GRIPPER_PICKUP_CENTER_ANCHOR[i]) < 1e-8,
                )
            }
            assert.ok((f.lidMm[0] - previous.lidMm[0]) * (opening ? 1 : -1) >= -1e-7)
            previous = f
          }
          assert.deepEqual(plan.at(end + frameMs), final)
        }
        // A caller changing a returned record cannot perturb the next sample.
        const sample = plan.at(0)
        sample.lidMm[0] = 888
        sample.pose.extension = -3
        assert.deepEqual(plan.at(0), first)
        assert.throws(() => plan.at(NaN), RangeError)
      }
})

test('malformed virtual lid targets fail before rendering', () => {
  assert.throws(() => planReaderTransfer('C4', true, 60, false), RangeError)
  for (const initial of [-Infinity, NaN, 0, 59, 93, Infinity]) {
    assert.throws(() => planReaderTransfer('C3', true, initial, false), RangeError)
  }
  for (const offset of [{ x: NaN }, { y: Infinity }, { left: -1 }, { right: -1 }, { extension: -1 }])
    assert.throws(() => planReaderTransfer('C3', true, 60, false, { ...home, ...offset }), RangeError)
})
