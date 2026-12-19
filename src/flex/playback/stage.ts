import { createLayoutView } from './layoutView.ts'
import { createModuleView } from './modulesView.ts'
import { createMotionView } from './motionView.ts'
import { t } from '../../i18n.ts'
import type { Bench } from '../../world/bench.ts'
import type { Snapshot } from '../../bench/stock.ts'
import type { Room } from '../../bench/layout.ts'
import type { PlaybackMachine } from './viewTypes.ts'
import type { Recording } from './timeline.ts'

export type StageHost = {
  general?: () => import('../../settings.ts').General
  menu: Snapshot & {environment:Room;busy:boolean;message:string;zones:boolean}
  machine:PlaybackMachine
  bench:Bench
  lights(on:boolean):void
  chute(on:boolean):void
}

// Own only the temporary assembly. A failed restore keeps its retry path.
// Reading a recording never touches the user's permanent SceneController.
export function replayStage(host:StageHost,release:()=>void){
  const {menu,machine,bench}=host
  let rollback:(()=>Promise<void>)|undefined
  async function restore(){
    if(rollback){
      await rollback()
      rollback=undefined
    }else release()
  }

  async function mount(movie: Recording) {
    const { layout } = movie
    const state = layout.assembly
    const prepared = await bench.prepare({ state, stock: menu.stock }, menu.environment)
    let committed = false
    try {
      const apply = await machine.prepareAssembly(state)
      if (!apply) throw Error(t('画面已切换，请重试','Scene changed. Try again.'))
      // Install the recovery path before any live nodes can be detached.
      rollback = async () => {
        const previous = await bench.prepare(menu, menu.environment)
        try {
          const restoreMachine = await machine.prepareAssembly(menu.state)
          if (!restoreMachine) throw Error('Assembly unavailable')
          release()
          restoreMachine()
          previous.commit()
        } catch (e) {
          previous.discard()
          throw e
        }
      }
      apply()
      const layoutView = await createLayoutView(machine, layout)
      const clean = [() => layoutView.dispose()]
      try {
        const motion = createMotionView(machine, layout, movie.motion,movie.liquidAt)
        clean.unshift(() => motion.dispose())
        const mods = createModuleView(machine, layout, movie.modules, host.lights)
        clean.unshift(() => mods.dispose())
        const view = {
          apply(ms: number) {
            const prefs=host.general?.()
            motion.apply(ms,prefs?.replayDiagnostics!==false && prefs?.replaySceneHints!==false,prefs?.liquidInspection)
            mods.apply(ms)
          },
          dispose() { for (const undo of clean) undo() },
        }
        view.apply(0)
        prepared.commit()
        committed = true
        host.chute(/chute/i.test(state.D3?.part ?? ''))
        return view
      } catch (e) {
        for (const undo of clean) undo()
        throw e
      }
    } finally {
      if (!committed) prepared.discard()
    }
  }

  return {mount,restore,get occupied(){return !!rollback}}
}
