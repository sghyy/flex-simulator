import { HeaterShakerContext, type Flex } from '../flex/api/flex.ts'
import { change, type Assembly } from '../flex/runtime/assembly.ts'
import { hardwareRequirements } from '../flex/runtime/runSetup.ts'
import { t } from '../i18n.ts'

// Opt-in review build only. A fixed local scene exercises the same public
// TypeScript calls, session, state and meshes as the rest of the simulator.
const plateName = 'nest_96_wellplate_2ml_deep'
type Stage = [string, string, () => Promise<unknown>]
export function reviewAssembly(channels: 1 | 8 | 96 = 1) {
  let state: Assembly = {}
  const layouts: Record<number, Record<string, string>> = {
    8: { left: 'eight50', C2: 'filter-50ul' },
    96: { left: 'head200', C2: 'adapter', 'C2+': 'plain-200ul' },
    1: {
      extension: 'grip',
      left: 'single50',
      B3: 'reader',
      D1: plateName,
      C2: 'plain-50ul',
      C1: 'shaker',
      'C1+': 'opentrons_96_deep_well_adapter',
    },
  }
  for (const [slot, part] of Object.entries(layouts[channels]))
    state = change(state, { kind: 'set', slot, part })
  return state
}

export async function reviewSequence(flex: Flex) {
  const result = await flex.prepareRun(hardwareRequirements(flex.assembly))
  if (!result.ready) throw new Error('Review layout missing')
  const { session } = result
  const ctx = session.start()
  try {
    const tool = await ctx.load_instrument({instrument_name: flex.pipettes.left!.model, mount: 'left'})
    if (tool.channels === 96 || tool.channels === 8) {
      const full = tool.channels === 96
      const rack = full ? await ctx.load_labware({load_name: 'plain-200ul', location: 'C2+'}) : await ctx.load_labware({load_name: 'filter-50ul', location: 'C2'})
      const wells = rack.wells_by_name()
      const stages: Stage[] = [
        [
          full ? '整板挂载 · 96 枚' : '整列挂载 · 8 枚',
          full ? 'Attach 96 tips' : 'Attach 8 tips',
          () => tool.pick_up_tip({location: wells.A1}),
        ],
        ['整组原位归还', 'Return group', () => tool.return_tip()],
      ]
      if (!full)
        stages.push(
          ['部分挂载 · 4 枚', 'Attach four tips', () => tool.pick_up_tip({ location: wells.D6, layout: 'H1toE1' })],
          ['部分原位归还', 'Return four tips', () => tool.return_tip()],
        )
      return { session, stages }
    }
    const reader = await ctx.load_module({module_name: 'absorbanceReaderV1', location: 'B3'})
    const shaker = await ctx.load_module({module_name: 'heaterShakerModuleV1', location: 'C1'})
    const plate = await ctx.load_labware({load_name: plateName, location: 'D1'})
    const rack = await ctx.load_labware({load_name: 'plain-50ul', location: 'C2'})
    const stages: Stage[] = [
      ['读板仪合盖', 'Return reader lid', () => reader.close_lid()],
      ['读板仪取盖', 'Park reader lid', () => reader.open_lid()],
      ['夹爪搬运', 'Carry plate', () => ctx.move_labware({labware: plate, new_location: 'D2', use_gripper: true})],
      ['原位放回', 'Return plate', () => ctx.move_labware({labware: plate, new_location: 'D1', use_gripper: true})],
      ['单枚挂载', 'Attach one tip mesh', () => tool.pick_up_tip({location: rack.wells_by_name().A1})],
      ['原位归还', 'Return tip mesh', () => tool.return_tip()],
      ['打开锁扣', 'Open latch', () => shaker.open_labware_latch()],
      ['合上锁扣', 'Close latch', () => shaker.close_labware_latch()],
      ['平台振荡', 'Platform orbit', () => shaker.set_and_wait_for_shake_speed({ rpm: 500 })],
      ['平台复位', 'Stop platform', () => shaker.deactivate_shaker()],
      ['关闭舱灯', 'Chamber lights off', () => ctx.set_rail_lights({on: false})],
      ['开启舱灯', 'Chamber lights on', () => ctx.set_rail_lights({on: true})],
    ]
    return { session, stages }
  } catch (error) {
    session.stop()
    throw error
  }
}

export async function enableReview(flex: Flex, announce: (message: string) => void) {
  const { engine } = flex
  const { session, stages } = await reviewSequence(flex)
  const previousSpeed = engine.clock.speed
  let index = 0
  let playing = false
  const label = () => index + 1 + ' / ' + stages.length + '   ' + t(stages[index][0], stages[index][1])
  const prompt = () => announce('Enter   ' + label())
  function leave() {
    window.removeEventListener('keydown', handle, true)
    engine.clock.speed = previousSpeed
    if (!session.done) session.stop()
    // Continuous effects outlive individual commands. On exit remove only
    // the temporary display effects started by this fixed review scene.
    const shaker = flex.engine.devices.at('C1')
    void (async () => {
      if (shaker instanceof HeaterShakerContext && shaker.current_speed)
        await shaker.deactivate_shaker()
      if (!engine.railLights) await flex.createProtocolContext().set_rail_lights({on: true})
    })().catch((error) => announce(error.name))
  }
  async function advance() {
    if (playing || session.status !== 'running') return
    playing = true
    announce(label())
    try {
      await stages[index][2]()
      if (session.done) return
      index++
      if (index < stages.length) prompt()
      else {
        await session.finish()
        leave()
        announce(t('审阅完成 · 刷新页面可重播', 'Review complete · Reload to replay'))
      }
    } catch (error) {
      if (session.failure?.name === 'RunStopped') return
      leave()
      announce(error instanceof Error ? error.name : 'Review failed')
    } finally {
      playing = false
    }
  }
  function handle(event: KeyboardEvent) {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !['Enter', 'Space', 'Period', 'BracketRight', 'BracketLeft', 'Escape'].includes(event.code)
    )
      return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.repeat && event.code !== 'Period') return
    switch (event.code) {
      case 'Enter':
        void advance()
        break
      case 'Space':
        if (session.status === 'paused') session.resume()
        else if (playing || flex.engine.devices.at('C1')?.state.shakeSpeedRpm) session.pause()
        else return prompt()
        announce(session.status === 'paused' ? t('已暂停 · 按句点单步', 'Paused · Period to step') : label())
        break
      case 'Period':
        if (engine.busy && session.status === 'paused') {
          engine.step(1000 / 30)
          if (!engine.busy) session.resume()
        }
        break
      case 'BracketRight':
        if (session.status === 'paused') session.resume()
        session.skip()
        break
      case 'BracketLeft':
        engine.clock.speed = engine.clock.speed === 1 ? 0.25 : 1
        announce(label() + '   ' + engine.clock.speed + '×')
        break
      case 'Escape':
        leave()
        announce(t('已退出审阅', 'Review stopped'))
    }
  }
  window.addEventListener('keydown', handle, true)
  prompt()
}
