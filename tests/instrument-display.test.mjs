import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInstrumentFlow } from '../src/flex/display/instrumentFlow.ts'

test('a configuration change during preparation invalidates an old 96-channel swap', async () => {
  const { flow, state, trace, go } = setup({ initial: { left: { part: 'single50', id: 'old' } } })
  flow.begin('right', 'attach')
  flow.choose(true)
  await go('choose')
  state.left = { part: 'eight1000', id: 'changed' }
  await go('before')
  assert.equal(flow.step, null)
  assert.deepEqual(trace, ['end', 'close'])
  assert.equal(state.left.id, 'changed')
})

test('gripper calibration backtracking uses the pin already in place', async () => {
  const { flow, trace, go } = setup({ initial: { extension: { part: 'grip', id: 'g' } } })
  flow.begin('extension', 'calibrate')
  await go('before', 'frontPin', 'rearPin')
  flow.back()
  await go('rearPin')
  flow.back()
  flow.back()
  await new Promise((done) => setImmediate(done))
  await go('frontPin', 'rearPin', 'storePin', 'calibrated')
  assert.deepEqual(
    trace.slice(0, -2).map((a) => a.split('@')[0]),
    [
      'front',
      'frontPin',
      'calibrateFront',
      'rearPin',
      'calibrateRear',
      'calibrateRear',
      'storePin',
      'frontPin',
      'calibrateFront',
      'rearPin',
      'calibrateRear',
      'storePin',
      'home',
    ],
  )
})

test('back after scanning C2 restores the chute and probe without remounting', async () => {
  const { flow, trace, go } = setup({ initial: { D3: { part: 'chute', id: 'c' } }, part: 'head1000' })
  flow.begin('left', 'attach')
  flow.choose(true)
  await go('choose', 'before', 'carriage', 'plate', 'mount', 'attached', 'probe', 'removeChute')
  flow.back()
  await new Promise((done) => setImmediate(done))
  assert.deepEqual(trace.slice(-2), ['removeProbe@left', 'returnChute@left'])
  await go('probe', 'removeChute', 'removeProbe', 'returnChute', 'calibrated')
  assert.equal(trace.filter((v) => v === 'attach96@left').length, 1)
})

test('A run reservation blocks all instrument wizard entry points, then releases them', () => {
  let reserved = true
  const { flow, trace } = setup({ canStart: () => !reserved })
  for (const mode of ['attach', 'detach', 'calibrate']) {
    flow.begin('left', mode)
    assert.equal(flow.step, null)
  }
  assert.deepEqual(trace, [])
  reserved = false
  flow.begin('left', 'attach')
  assert.equal(flow.step, 'choose')
})

function setup({ part = 'single50', initial = {}, effect, canStart } = {}) {
  const state = { ...initial }
  const trace = []
  const flow = createInstrumentFlow(
    {
      canStart,
      assembly: () => state,
      async play(action, mount) {
        trace.push(action + '@' + mount)
        if (effect) await effect(action, mount)
        if (action === 'attach' || action === 'attach96') {
          state[mount] = { part, id: 'sim' }
          return part
        }
        if (action === 'detach') delete state[mount]
        return null
      },
      end: () => trace.push('end'),
    },
    () => {},
    () => trace.push('close'),
  )
  async function go(...steps) {
    for (const page of steps) {
      assert.equal(flow.step, page)
      flow.advance()
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
  return { flow, trace, state, go }
}

test('empty mounts combine single and eight channels, await motion, and skip real calibration results', async () => {
  for (const part of ['single50', 'single1000', 'eight50', 'eight1000']) {
    const { flow, trace, state, go } = setup({ part })
    flow.begin('right', 'attach')
    await go('choose', 'before', 'mount', 'attached', 'probe', 'removeProbe', 'calibrated')
    assert.deepEqual(state, { right: { part, id: 'sim' } })
    assert.deepEqual(trace, [
      'front@right',
      'attach@right',
      'check@right',
      'attachProbe@right',
      'calibrate@right',
      'removeProbe@right',
      'home@right',
      'end',
      'close',
    ])
    assert.equal(flow.step, null)
    trace.length = 0
    flow.begin('right', 'calibrate')
    await go('before', 'probe', 'removeProbe', 'calibrated')
    assert.deepEqual(trace, [
      'front@right',
      'attachProbe@right',
      'calibrate@right',
      'removeProbe@right',
      'home@right',
      'end',
      'close',
    ])
    trace.length = 0
    flow.begin('right', 'detach')
    await go('before', 'detach', 'detached')
    assert.deepEqual(trace, ['front@right', 'detach@right', 'home@right', 'end', 'close'])
    assert.deepEqual(state, {})
  }
})

test('96-channel from either mount releases only a pre-existing instrument and restores every chute variant', async () => {
  for (const side of ['left', 'right']) {
    for (const fixture of [
      null,
      'chute',
      'chuteCovered',
      'chuteStaging',
      'chuteStagingCovered',
      'stackerChute',
      'stackerChuteCovered',
    ]) {
      const previous = side === 'left' ? 'right' : 'left'
      const initial = { [previous]: { part: 'eight1000', id: 'old' } }
      if (fixture) initial.D3 = { part: fixture, id: 'f' }
      const { flow, trace, state, go } = setup({ part: 'head1000', initial })
      flow.begin(side, 'attach')
      flow.choose(true)
      const calibration = [
        'probe',
        ...(fixture ? ['removeChute'] : []),
        'removeProbe',
        ...(fixture ? ['returnChute'] : []),
        'calibrated',
      ]
      const checks = [
        'attachProbe@left',
        ...(fixture ? ['removeChute@left'] : []),
        'calibrate@left',
        'removeProbe@left',
        ...(fixture ? ['returnChute@left'] : []),
        'home@left',
        'end',
        'close',
      ]
      await go(
        'choose',
        'before',
        'detach',
        'cleared',
        'carriage',
        'plate',
        'mount',
        'attached',
        ...calibration,
      )
      assert.deepEqual(trace, [
        'front@' + previous,
        'detach@' + previous,
        'front96@left',
        'unlockCarriage@left',
        'fitPlate@left',
        'attach96@left',
        'check@left',
        ...checks,
      ])
      assert.equal(state.left.part, 'head1000')
      assert.equal(state.right, undefined)
      assert.equal(state.D3, initial.D3)
      trace.length = 0
      flow.begin('left', 'calibrate')
      await go('before', ...calibration)
      assert.deepEqual(trace, ['lower96@left', ...checks])
      trace.length = 0
      flow.begin('left', 'detach')
      await go('before', 'detach', 'takePlate', 'lock', 'detached')
      assert.deepEqual(trace, [
        'lower96@left',
        'detach@left',
        'removePlate@left',
        'lockCarriage@left',
        'home@left',
        'end',
        'close',
      ])
      assert.equal(state.left, undefined)
    }
  }
})

test('gripper uses two distinct calibration passes and stores its own pin', async () => {
  const { flow, trace, go } = setup({ part: 'grip' })
  for (const mode of ['attach', 'calibrate', 'detach']) {
    trace.length = 0
    flow.begin('extension', mode)
    const prefix = mode === 'attach' ? ['mount', 'attached'] : []
    const pages =
      mode === 'detach'
        ? ['detach', 'detached']
        : [...prefix, 'frontPin', 'rearPin', 'storePin', 'calibrated']
    await go('before', ...pages)
    const expected =
      mode === 'detach'
        ? ['detach']
        : [
            ...(mode === 'attach' ? ['attach', 'check'] : []),
            'frontPin',
            'calibrateFront',
            'rearPin',
            'calibrateRear',
            'storePin',
          ]
    assert.deepEqual(trace, [
      ...['front', ...expected, 'home'].map((action) => action + '@extension'),
      'end',
      'close',
    ])
  }
})

test('busy pages block repeated input, AbortError resets and other failures retry only the failed motion', async () => {
  let resolve
  let fail = true
  const { flow, go, trace } = setup({
    effect: async (action) => {
      if (action === 'front')
        await new Promise((done) => {
          resolve = done
        })
      if (action === 'calibrate' && fail) {
        fail = false
        throw Error('probe unseated')
      }
      if (action === 'removeProbe') throw new DOMException('cancelled', 'AbortError')
    },
  })
  flow.begin('left', 'calibrate')
  flow.advance()
  flow.advance()
  assert.equal(flow.step, 'busy:front')
  assert.equal(flow.requestExit(), true)
  assert.equal(flow.step, 'busy:front')
  resolve()
  await new Promise((done) => setImmediate(done))
  await go('probe')
  assert.equal(flow.current.error, 'probe unseated')
  await go('error', 'removeProbe')
  assert.equal(flow.step, null)
  assert.deepEqual(trace, [
    'front@left',
    'attachProbe@left',
    'calibrate@left',
    'calibrate@left',
    'removeProbe@left',
    'end',
    'close',
  ])
})

test('back from 96 installation restores the carriage and exit after recognition keeps hardware', async () => {
  const { flow, go, trace, state } = setup({ part: 'head200' })
  flow.begin('right', 'attach')
  flow.choose(true)
  await go('choose', 'before', 'carriage', 'plate')
  flow.back()
  await new Promise((done) => setImmediate(done))
  assert.deepEqual(trace, [
    'front96@left',
    'unlockCarriage@left',
    'fitPlate@left',
    'removePlate@left',
    'lockCarriage@left',
    'home@left',
  ])
  await go('before', 'carriage', 'plate', 'mount')
  assert.equal(flow.requestExit(), true)
  assert.equal(flow.step, 'exit')
  flow.requestExit()
  assert.equal(flow.step, 'attached')
  flow.requestExit()
  await go('exit')
  assert.deepEqual(trace.slice(-5), ['attach96@left', 'check@left', 'home@left', 'end', 'close'])
  assert.deepEqual(state, { left: { part: 'head200', id: 'sim' } })
  assert.equal(flow.requestExit(), false)
})
