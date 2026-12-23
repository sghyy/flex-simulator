import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setLocale } from '../src/i18n.ts'
import { actionCue, resolveCue, edgeArrow, cueHistory } from '../src/ui/interactionCue.ts'
import { Vector3 } from 'three'

setLocale('zh-CN')

const cue = (params = {}) =>
  resolveCue({
    installation: undefined,
    step: null,
    moving: false,
    readable: false,
    captured: false,
    mobile: false,
    ...params,
  })
const waiting = { instrument: 'attach', mount: 'left', phase: 'waiting' }
const usb = { slot: 'D1', stage: 'choose', bank: 1, ports: [2, 6, 8] }

test('物件提示引用实际目标位置，受阻时使用失败反馈样式', () => {
  const point = new Vector3(1, 2, 3)
  const p = { key: 'drawer', title: '取工具', detail: '打开抽屉。', point }
  const normal = actionCue(p)
  assert.equal(normal.kind, 'action')
  assert.equal(normal.control, 'tap')
  assert.equal(normal.point, point)
  const failed = actionCue({ ...p, blocked: true, quiet: true })
  assert.equal(failed.kind, 'blocked')
  assert.equal(failed.control, undefined)
  assert.equal(failed.key, normal.key)
  assert.equal(failed.detail, p.detail)
})

test('空闲、准备和自动动作不要求用户操作', () => {
  assert.equal(cue(), undefined)
  for (const step of ['busy:front', 'firmware', 'unknown']) assert.equal(cue({ step }), undefined)
  for (const phase of ['moving', 'preparing', 'saving'])
    assert.equal(cue({ installation: { ...waiting, phase }, step: 'before' }), undefined)
  for (const stage of ['plug', 'tighten', 'connect', 'done'])
    assert.equal(cue({ installation: { ...usb, stage } }), undefined)
})

test('远距离、辅助走位、微调与再次点按均属同一个触屏目标', () => {
  const far = cue({ notice: 'far' })
  assert.equal(far.kind, 'blocked')
  assert.equal(far.target, 'screen')
  const shifting = cue({ notice: 'adjust', moving: true })
  assert.match(shifting.detail, /停稳/)
  const ready = cue({ notice: 'far', readable: true, mobile: true })
  assert.equal(ready.control, 'tap')
  assert.match(ready.detail, /轻点/)
  const captured = cue({ notice: 'ready', captured: true })
  assert.match(captured.detail, /白点/)
  assert.equal(new Set([far.key, shifting.key, ready.key, captured.key]).size, 1)
})

test('明确的遮挡失败优先于可读性', () => {
  const blocked = cue({ notice: 'blocked', readable: true })
  assert.equal(blocked.kind, 'blocked')
  assert.equal(blocked.control, 'walk')
  assert.match(blocked.detail, /正面/)
})

test('锁定的引导站位不会要求操作者手动走位', () => {
  const blocked = cue({ installation: waiting, step: 'probe', notice: 'blocked' })
  assert.equal(blocked.control, 'tap')
  assert.match(blocked.detail, /下方按钮/)
})

test('向导回到机前时才出现底部返回按钮指引，移动后切换到机载屏', () => {
  const session = { installation: waiting, step: 'probe' }
  const back = cue(session)
  assert.match(back.detail, /下方/)
  assert.equal(cue({ ...session, moving: true }), undefined)
  const returned = cue({ ...session, readable: true })
  assert.match(returned.title, /探针/)
  assert.doesNotMatch(returned.detail, /下方/)
  assert.equal(returned.key, back.key)
  assert.equal(cue({ ...session, notice: 'ready' }).key, returned.key)
  assert.equal(cue({ ...session, step: 'exit', notice: 'ready', readable: true }).key, 'wizard:exit')
  assert.equal(cue({ ...session, step: 'error', readable: true }).kind, 'blocked')
})

test('量程选择使用外层选择器，无需指向触摸屏', () => {
  const select = cue({ installation: { ...waiting, phase: 'select' }, step: 'busy:attach' })
  assert.match(select.detail, /量程/)
  assert.equal(select.target, undefined)
})

test('USB 提示只指向当前侧空闲物理接口，切换侧不重复播音', () => {
  const right = cue({ installation: usb })
  const left = cue({ installation: { ...usb, bank: -1 } })
  assert.equal(right.target, 6)
  assert.equal(left.target, 2)
  assert.equal(right.key, left.key)
  const other = cue({ installation: { ...usb, ports: [1, 4] } })
  assert.equal(other.target, undefined)
  assert.match(other.detail, /另一侧/)
  const none = cue({ installation: { ...usb, ports: [] } })
  assert.equal(none.kind, 'blocked')
  assert.equal(none.target, undefined)
})

test('改变外层语言更新文案，不改变步骤及其坐标', () => {
  const before = cue({ installation: usb })
  setLocale('en-US')
  try {
    const after = cue({ installation: usb })
    assert.equal(before.key, after.key)
    assert.equal(before.target, after.target)
    assert.notEqual(before.title, after.title)
    assert.match(after.title, /USB/)
    assert.match(cue({ notice: 'blocked' }).detail, /front/)
  } finally {
    setLocale('zh-CN')
  }
})

test('同一向导返回、重绘和重复点击都不重放，下一次向导可再次提示', () => {
  const history = cueHistory()
  assert.equal(history.first('wizard:before'), true)
  assert.equal(history.first('wizard:before'), false)
  assert.equal(history.first('wizard:exit'), true)
  assert.equal(history.first('wizard:before'), false)
  history.reset()
  assert.equal(history.first('wizard:before'), true)
})

test('视锥内不显示箭头，视锥外使用安全边距，相机后方不会左右反转', () => {
  const arrow = (x, y, w = 1) => edgeArrow(x, y, w, 1000, 600, { side: 28, top: 72, bottom: 136 })
  assert.equal(arrow(0, 0), undefined)
  assert.equal(arrow(1, 1), undefined)
  assert.equal(arrow(2, 0).x, 972)
  assert.equal(arrow(-2, 0).x, 28)
  assert.equal(arrow(0, 2).y, 72)
  assert.equal(arrow(0, -2).y, 464)
  assert.equal(arrow(-0.5, 0, -1).x, 28)
  assert.equal(arrow(0.5, 0, -1).x, 972)
  assert.equal(arrow(0, 0, -1).x, 972)
  assert.ok(Number.isFinite(arrow(0, 0, -1).angle))
})
