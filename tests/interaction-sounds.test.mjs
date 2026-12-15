import assert from 'node:assert/strict'
import { test } from 'node:test'
import { footfalls, interactionSounds } from '../src/world/interactionSounds.ts'

test('脚步只随水平行程触发，停止或跳转重置步幅', () => {
  const step = footfalls()
  assert.equal(step(0.21), false)
  assert.equal(step(0.01), true)
  assert.equal(step(0.61), false)
  assert.equal(step(0.005), true)
  assert.equal(step(0.3075), false)
  assert.equal(step(0.34, true), false)
  assert.equal(step(0.005, true), true)
  for (const gap of [0, -1, 1.8, NaN]) {
    assert.equal(step(gap), false)
    assert.equal(step(0.12), false)
  }
  for (const frames of [24, 60, 144]) {
    const walk = footfalls()
    const impacts = Array.from({ length: frames * 3 }, () => walk(1.15 / frames)).filter(Boolean)
    assert.equal(impacts.length, 6)
  }
})

test('首次主动操作前和音频被禁用时，提示与动作声不会创建声音或中断交互', () => {
  const listeners = {}
  globalThis.document = { hidden: false, addEventListener: (name, run) => (listeners[name] = run) }
  let attempts = 0
  globalThis.window = {
    AudioContext: class {
      constructor() {
        attempts++
        throw new Error('not allowed')
      }
    },
  }
  try {
    const prefs = { cueSound: true, actionSounds: true, ambientSounds: true, soundVolume: 70 }
    const sounds = interactionSounds(prefs)
    sounds.sync(prefs, true)
    sounds.cue(false)
    sounds.walk(0.4)
    sounds.play('pick')
    assert.equal(attempts, 0)
    listeners.pointerdown({ isTrusted: false })
    assert.equal(attempts, 0)
    listeners.pointerdown({ isTrusted: true })
    assert.equal(attempts, 1)
    sounds.cue(true)
    sounds.play('drawerClose')
    sounds.walk(0.5)
    assert.equal(sounds.count, 0)
    delete window.AudioContext
    listeners.keydown({ isTrusted: true })
    assert.equal(attempts, 1)
  } finally {
    delete globalThis.window
    delete globalThis.document
  }
})
