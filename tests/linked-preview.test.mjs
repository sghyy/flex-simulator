import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Vector3 } from 'three'
import { change } from '../src/flex/runtime/assembly.ts'
import { planInstall } from '../src/flex/runtime/install.ts'
import { prepareInstallMotion } from '../src/flex/visual/installMotion.ts'
import { mountPreview, previewContext } from '../src/flex/visual/previewDeck.ts'

function node(name, parent) {
  const group = new Group()
  group.name = name
  parent?.add(group)
  return group
}

function scene() {
  const root = new Group()
  const device = node('device', root)
  node('R12_ROOF_HINGE_MOVING_LEAVES', device)
  node('R12_MIDDLE_HINGE_LOWER_LEAVES', device)
  node('cover', root)
  const side = node('WINDOW_R_LOWER', device)
  const front = node('FRONT_DOOR_CLEAR_PC_LOWER', device)
  const tile = node('col3', root)
  tile.visible = false
  return { root, tile, side, front, tiles: new Map([['D3', tile]]) }
}

const plan = (from, to) =>
  planInstall(change({}, { kind: 'set', slot: 'D3', part: from }), 'D3', 'replace', to)

test('在已装堆栈或拓展板上装拆磁力块，整段只预览磁力块并保留原第四列', async () => {
  for (const base of ['stacker', 'staging']) {
    for (const removing of [false, true]) {
      const pair = [base, base + 'Magnetic']
      const [from, to] = removing ? pair.reverse() : pair
      const flow = plan(from, to)
      const { root, tiles, side, tile } = scene()
      side.visible = base !== 'stacker'
      const fixture = node(from, root)
      fixture.userData.slot = 'D3'
      const carrier = node(base === 'stacker' ? 'mod-tower' : 'mod-staging', fixture)
      const original = removing ? node('mod-magnetic', fixture) : undefined
      const rack = node('rack', fixture)
      rack.userData = { slot: 'D4', instance: 'rack' }
      const installed = new Map([
        ['parent', fixture],
        ['rack', rack],
      ])
      const machine = {
        async installPreview(slot, part, context) {
          assert.equal(part, 'magnetic')
          const module = node('mod-magnetic')
          const panels = new Group()
          const mask = mountPreview(root, tiles, installed, slot, part, panels, context)
          return {
            module,
            panels,
            tile: tile.clone(),
            position: mask.position,
            mount(preview) {
              root.add(preview)
              return mask.release
            },
          }
        },
      }
      assert.equal(flow.legs.length, 1)
      const motion = await prepareInstallMotion(machine, 'D3', flow.legs[0].part, previewContext(flow, 0))
      for (const step of ['align', 'seat']) {
        for (const progress of [0, 0.04, 0.4, 1]) {
          motion.sample(step, progress)
          assert.ok(fixture.visible && carrier.visible && rack.visible)
          assert.equal(original?.visible, removing ? false : undefined)
          assert.equal(side.visible, base !== 'stacker')
          assert.ok(!tile.visible)
          const preview = root.getObjectByName('Install.D3')
          assert.equal(preview.getObjectByName('Install.HexDriver'), undefined)
          assert.equal(preview.getObjectByName('col3'), undefined)
        }
      }
      motion.dispose()
      if (original) assert.ok(original.visible)
    }
  }
})

test('堆栈与废料槽的共用底板交接时，前窗和侧窗分别保留，倒放与跳帧均不漂移', () => {
  for (const remain of ['stacker', 'chute']) {
    for (const flow of [plan(remain, 'stackerChute'), plan('stackerChute', remain)]) {
      const { root, tiles, tile, side, front } = scene()
      const panels = node('Install.Panels', root)
      const window = node('mod-side', panels)
      const door = node('mod-front', panels)
      for (const row of 'ABCD') node('mod-cover-' + row, panels)
      const i = flow.legs.findIndex((leg) => leg.part === 'stackerChute')
      const mask = mountPreview(
        root,
        tiles,
        new Map(),
        'D3',
        'stackerChute',
        panels,
        previewContext(flow, i),
      )
      const fixed = remain === 'chute' ? door : window
      const position = () => fixed.getWorldPosition(new Vector3())
      mask.position(6)
      const origin = position()
      for (const time of [2.15, 2, 2.3, 6, 2.01, 2.02]) {
        mask.position(time)
        assert.equal(window.visible, remain === 'stacker' || time >= 2.02)
        assert.equal(door.visible, remain === 'chute' || time >= 2.02)
        assert.equal(side.visible, !window.visible)
        assert.equal(front.visible, !door.visible)
        assert.ok(panels.visible && !tile.visible)
        assert.ok(position().distanceTo(origin) < 1e-10)
      }
      mask.release()
    }
  }
})
