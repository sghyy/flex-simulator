import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deckPosition, hardwareChoices, resolveDeckEdit, reviewRemoval } from '../src/flex/display/deck.ts'
import { partLabel, reviewItems } from '../src/flex/display/deckReview.ts'
import { change, deck, hardware, presets, serialize, wares, tips } from '../src/flex/runtime/assembly.ts'
import { installParts, animateDeckEdit } from '../src/flex/runtime/install.ts'

const preset = (name) => change({}, { kind: 'preset', name })
const set = (state, slot, part) => change(state, { kind: 'set', slot, part })
function planDeckEdit(state, position, action, part) {
  return animateDeckEdit(resolveDeckEdit(state, position, action, part))
}
const choices = (state, slot) => hardwareChoices(state, slot).map((c) => c.part)
function commit(s, flow, port = 6) {
  if (flow.skip().step === 'choose') {
    assert.ok(flow.choose(port))
    flow.skip()
  }
  return change(s, flow.finish(s))
}
const add = (s, slot, part, port) => commit(s, planDeckEdit(s, slot, 'install', part), port)
const remove = (s, slot) => commit(s, planDeckEdit(s, slot, 'remove', reviewRemoval(s, slot).part))

test('机载选择独立给出最终底座，播放与跳过只执行相同结果', () => {
  for (const [current, position, action, selected, after] of [
    ['stacker', 'C3', 'install', 'magnetic', 'stackerMagnetic'],
    ['stackerMagnetic', 'C3', 'remove', 'magnetic', 'stacker'],
    ['stackerMagnetic', 'C4', 'remove', 'stacker', 'magnetic'],
    ['staging', 'D3', 'install', 'chuteCovered', 'chuteStagingCovered'],
    ['stackerChuteCovered', 'D4', 'remove', 'stacker', 'chute'],
    ['stackerChuteCovered', 'D3', 'remove', 'chuteCovered', 'stacker'],
    ['temperature', 'C1', 'remove', 'temperature', null],
  ]) {
    const root = position.replace('4', '3')
    const state = set({}, root, current)
    const edit = resolveDeckEdit(state, position, action, selected)
    assert.deepEqual(edit, { state, position, action, part: selected, root, after })
    assert.equal(state[root].part, current)
    const stepped = animateDeckEdit(edit)
    let remaining = 1000
    while (stepped.pose().step !== 'done' && --remaining) stepped.advance(80)
    assert.ok(remaining)
    const played = change(state, stepped.finish(state))
    const skipped = commit(state, animateDeckEdit(edit))
    for (const result of [played, skipped]) {
      assert.equal(result[root]?.part ?? null, after)
      if (after?.startsWith('stacker')) assert.equal(result[root].id, state[root].id)
    }
    assert.deepEqual(played[root]?.usbPort, skipped[root]?.usbPort)
    assert.equal(state[root].part, current)
  }
})

test('每个预设中只有可用空位允许添加，已装格不能直接替换，不能传入组合件绕过菜单', () => {
  for (const name of Object.keys(presets)) {
    const s = preset(name)
    for (const slot of deck) {
      const allowed = choices(s, slot)
      const info = deckPosition(s, slot)
      if (info.blocked || info.fixture) assert.deepEqual(allowed, [])
      for (const part of installParts) {
        const run = () => planDeckEdit(s, slot, 'install', part)
        if (!allowed.includes(part)) assert.throws(run)
        else {
          const flow = run()
          const after = commit(s, flow, flow.ports[0])
          assert.equal(deckPosition(after, slot).fixture, part)
          for (const k of Object.keys(s)) if (k !== flow.slot) assert.deepEqual(after[k], s[k])
        }
      }
      const review = reviewRemoval(s, slot)
      if (review) {
        assert.equal(review.part, info.fixture)
        const next = remove(s, slot)
        assert.ok(!deckPosition(next, slot).fixture)
        for (const k of review.removed) assert.ok(!next[k])
        for (const k of review.retained) assert.equal(next[k], s[k])
      }
    }
  }
})

test('普通模块必须先卸到标准甲板，重新安装单独选择 USB，既有耗材不可被加号覆盖', () => {
  const first = add({}, 'C1', 'temperature', 3)
  assert.throws(() => planDeckEdit(first, 'C1', 'install', 'shaker'))
  assert.throws(() => planDeckEdit(first, 'C1', 'replace', 'shaker'))
  const flow = planDeckEdit(first, 'C1', 'remove', 'temperature')
  assert.equal(flow.legs.length, 1)
  assert.deepEqual(flow.legs[0].shared, [])
  const normal = commit(first, flow)
  assert.deepEqual(normal, {})
  const second = add(normal, 'C1', 'shaker', 3)
  assert.notEqual(second.C1.id, first.C1.id)
  assert.equal(second.C1.usbPort, 3)
  for (const slot of ['B1', 'C2', 'D1', 'D3', 'D4']) assert.deepEqual(choices(preset('showcase'), slot), [])
  assert.deepEqual(choices(preset('full'), 'A3'), [])
})

test('确认页提供中英文硬件和附属件名称，区分围框高度及废料槽盖', () => {
  for (const lang of ['zh-CN', 'en-US']) {
    for (const part of [...hardware, ...tips, ...wares.keys(), 'adapter', 'rack', 'covered', 'lid']) {
      const title = partLabel(part, lang)
      assert.ok(title && part !== title, part)
      if (lang === 'en-US') assert.doesNotMatch(title, /[\u4e00-\u9fff]/)
    }
    assert.notEqual(partLabel('vacuumShort', lang), partLabel('vacuumTall', lang))
    assert.notEqual(partLabel('stackerChuteCovered', lang), partLabel('stackerChute', lang))
  }
})

test('第三、四列按独立位置选择，第四列附加磁力块时底板、实例、接线及耗材不变', () => {
  for (const row of 'ABCD') {
    const left = row + '3',
      right = row + '4'
    assert.deepEqual(choices({}, right), ['staging', 'stacker'])
    assert.ok(!choices({}, left).includes('stacker'))
    for (const tower of ['staging', 'stacker']) {
      const s = set(add({}, right, tower), right, 'rack')
      assert.deepEqual(choices(s, left), row === 'D' ? ['magnetic', 'chute', 'chuteCovered'] : ['magnetic'])
      assert.deepEqual(choices(s, right), [])
      const fit = planDeckEdit(s, left, 'install', 'magnetic')
      assert.equal(fit.legs.length, 1)
      assert.ok(fit.legs[0].accessoryOnly)
      assert.equal(fit.pose().step, 'align')
      assert.equal(fit.advance(1201).step, 'seat')
      assert.deepEqual(fit.ports, [])
      const next = commit(s, fit)
      assert.equal(next[left].id, s[left].id)
      assert.equal(next[left].usbPort, s[left].usbPort)
      assert.equal(next[right], s[right])
      assert.equal(next[left].part, tower + 'Magnetic')
      const detach = planDeckEdit(next, left, 'remove', 'magnetic')
      assert.equal(detach.pose().step, 'seat')
      assert.deepEqual(commit(next, detach), s)
      const keepMag = remove(next, right)
      assert.equal(keepMag[left].part, 'magnetic')
      assert.equal(keepMag[right], undefined)
      assert.deepEqual(choices(keepMag, right), ['staging', 'stacker'])
      assert.equal(add(keepMag, right, tower)[left].part, tower + 'Magnetic')
    }
    for (const part of ['temperature', 'shaker', 'reader', 'trash'])
      assert.deepEqual(choices(set({}, left, part), right), [])
  }
})
test('D3 废料槽与 D4 组合按侧移除，拆第四列回无盖，单独带盖时不开放 D4', () => {
  for (const outer of ['stacker', 'staging']) {
    const base = add({}, 'D4', outer)
    for (const inner of ['chute', 'chuteCovered']) {
      const combined = add(base, 'D3', inner)
      assert.equal(combined.D3.id, base.D3.id)
      assert.deepEqual(choices(combined, 'D3'), [])
      assert.deepEqual(choices(combined, 'D4'), [])
      assert.deepEqual(remove(combined, 'D3'), base)
      const clean = remove(combined, 'D4')
      assert.equal(clean.D3.part, 'chute')
      assert.equal(clean.D3.usbPort, undefined)
      assert.equal(add(clean, 'D4', outer).D3.part, outer === 'stacker' ? 'stackerChute' : 'chuteStaging')
      const lines = reviewItems(reviewRemoval(combined, 'D4'), combined, 'zh-CN')
      assert.equal(
        lines.some((i) => i.label === '废料槽盖' && !i.keep),
        inner === 'chuteCovered',
      )
      assert.equal(lines.at(-1).label, '废料槽')
      assert.ok(lines.at(-1).keep)
    }
  }
  assert.deepEqual(choices(add({}, 'D3', 'chuteCovered'), 'D4'), [])
})
test('双位模块、邻位净空和占用耗材都不能借安装命令挤掉', () => {
  for (const [slot, other, part] of [
    ['B1', 'A1', 'cycler'],
    ['A1', 'B1', 'cycler'],
    ['A3', 'B3', 'vacuum'],
  ]) {
    const occupied = set({}, other, 'temperature')
    assert.ok(!choices(occupied, slot).includes(part))
    assert.ok(choices(occupied, slot).includes('magnetic'))
    const both = add({}, slot, part)
    assert.deepEqual(choices(both, other), [])
    assert.deepEqual(choices(both, slot), [])
    assert.deepEqual(remove(both, part === 'cycler' ? 'B1' : 'A3'), {})
  }
  assert.ok(!choices({}, 'B3').includes('vacuum'))
  assert.ok(!choices(add({}, 'B4', 'stacker'), 'A3').includes('vacuum'))
  assert.deepEqual(choices(add({}, 'A3', 'vacuum'), 'B4'), [])
  assert.deepEqual(choices(set(add({}, 'C4', 'stacker'), 'C3+', 'rack'), 'C3'), [])
})
test('堆栈仅首座选择右侧 USB，右侧已满则隐藏首座，已接 Hub 不再占口', () => {
  let s = {}
  for (const [i, row] of [...'ABCD'].entries()) s = add(s, row + '1', 'temperature', i + 5)
  assert.deepEqual(choices(s, 'A4'), ['staging'])
  const released = remove(s, 'C1')
  const flow = planDeckEdit(released, 'B4', 'install', 'stacker')
  assert.deepEqual(flow.ports, [7])
  assert.equal(flow.skip().step, 'choose')
  assert.equal(flow.choose(1), false)
  const withHub = commit(released, flow, 7)
  const full = add(withHub, 'A4', 'stacker')
  assert.equal(full.A3.usbPort, 7)
  assert.equal(remove(full, 'A4').B3.usbPort, 7)
})

test('温控模块读回实际选择的 USB 口，拆下后能够再次安装', () => {
  const state = change(
    {},
    { kind: 'install', slot: 'C1', item: { id: 'screen-example', part: 'temperature', usbPort: 6 } },
  )
  const restored = change({}, { kind: 'restore', value: serialize(state) })
  const cell = deckPosition(restored, 'C1')
  assert.equal(reviewRemoval(restored, 'C1').part, 'temperature')
  assert.equal(cell.port, 6)
  const cleared = set(restored, 'C1', null)
  assert.ok(choices(cleared, 'C1').includes('temperature'))
  assert.equal(deckPosition(cleared, 'C1').port, undefined)
})
