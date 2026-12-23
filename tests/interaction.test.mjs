import test from 'node:test'
import assert from 'node:assert/strict'
import { displayedAssembly, interaction } from '../src/ui/interaction.ts'

const idle = { environment: 'show', state: { D3: 'saved' }, wizard: false }
const recording = { movie: { layout: { assembly: { D3: 'recording' } } } }
const replay = { ...idle, busy: true, playback: { active: true, current: recording } }

test('room input follows the observation, assembly follows the recording', () => {
  assert.equal(interaction(idle).canConfigure, true)
  assert.equal(displayedAssembly(idle), idle.state)
  for (const environment of ['show','lab']) {
    const s = { ...replay, environment }
    const access = interaction(s)
    assert.equal(access.activity, 'replay')
    assert.equal(access.observation, environment==='show'?'orbit':'operator')
    assert.equal(access.canSwitchRoom, true)
    assert.equal(access.canUseScreen, true)
    assert.equal(access.canCapture, environment==='lab')
    assert.equal(access.canConfigure, false)
    assert.equal(displayedAssembly(s), recording.movie.layout.assembly)
    assert.equal(s.state, idle.state)
    for (const extra of [{ switching:true }, {director:{active:true}},
      {playback:{...s.playback,loading:true}}, {playback:{active:true}},
      {playback:{catalog:{}}}, {playback:{...s.playback,controlsVisible:true}}]) {
      const locked = interaction({...s,...extra})
      for (const key of ['canSwitchRoom','canCapture','canUseScreen','canConfigure','canAim'])
        assert.equal(locked[key],false,key)
    }
  }
})

test('unfinished installations and pending edits retain their room', () => {
  for (const extra of [{ installation:{} }, { wizard:true }, {busy:true}]) {
    const access=interaction({...idle,...extra})
    assert.equal(access.canSwitchRoom,false)
    assert.equal(access.canConfigure,false)
  }
})

test('launcher sessions have one role even with presentation controls hidden', () => {
  for (const mode of ['show','lab','replay']) {
    const state = { ...idle, mode, environment: mode==='lab'?'lab':'show' }
    const access = interaction(state)
    assert.equal(access.canSwitchRoom,false)
    assert.equal(access.canConfigure,mode==='show')
    assert.equal(access.canUseScreen,mode==='lab')
    assert.equal(interaction({...state,playback:replay.playback}).canSwitchRoom,false)
  }
})
