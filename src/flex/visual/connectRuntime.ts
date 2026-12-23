import { jointValue } from '../motion/controls.ts'
import type { ApplicationDevice } from '../../app/device.ts'
import type { Menu } from '../../ui/hud.ts'
import type { buildMachine } from './machine.ts'
import { createGantry } from './gantry.ts'
import { projectJoint } from './jointProjection.ts'
import { readerTransfer } from './readerTransfer.ts'
import { t } from '../../i18n.ts'

type Machine = ReturnType<typeof buildMachine>
export function connectRuntime(
  app: ApplicationDevice,
  machine: Machine,
  menu: Menu,
  update: () => void,
  invalidate: () => void,
  shadow: () => void,
  announce: (text: string) => void,
  setRailLights: (on: boolean) => void = () => {},
  captureDeck?: () => Promise<ImageBitmap>,
) {
  const { scene, operator } = app
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let last: number | undefined
  let tools: string | undefined
  const rig=createGantry(machine)
  let reader:ReturnType<typeof readerTransfer>|undefined
  function refresh() {
    if (scene.busy || scene.session?.kind==='manual' || scene.session?.kind==='maintenance') return
    reader=undefined
    rig.setLinked(scene.linked)
    rig.apply(scene.pose)
    const open=scene.motion.door===1
    if(open!==menu.open||machine.manual.openness!==Number(open))machine.setDoor(open)
    menu.open=open
    setRailLights(scene.railLights)
    // Only an actual instrument change acknowledges a fitting/removal.
    // Repainting a panel, undoing a preview and switching rooms are silent.
    const nextTools = (['left', 'right', 'extension'] as const)
      .map(mount => scene.assembly[mount]?.id ?? '').join('/')
    const changed = tools !== undefined && tools !== nextTools
    tools = nextTools
    machine.syncLamps?.(scene.railLights, undefined, changed ? 'confirm' : undefined, scene.revision)
    for(const item of scene.devices.all) {
      const group=machine.installed.get(item.id)
      if(!group)continue
      if(item.part==='cycler'||item.part==='reader')projectJoint(group,'lid',jointValue(item))
      // A newly installed latch has no reported state. Use the same visual
      // rest position as the first motion, including on a partial cancellation.
      if(item.part==='shaker')projectJoint(group,'latch',jointValue(item))
      if(item.part==='grip')projectJoint(group,'jaws',jointValue(item))
    }
    machine.screen.refreshModules()
  }
  let lightOnly = false
  scene.attach({
    sample(frame,item) {
      lightOnly = frame.light !== undefined
      if (!lightOnly) shadow()
      const group=item&&machine.installed.get(item.id)
      if(frame.reader && group) {
        const grip=machine.installed.get(scene.devices.at('extension')!.id)
        if(!grip)throw Error('Missing gripper')
        reader??=readerTransfer(machine,group,grip,frame.reader.plan)
        reader.sample(frame.reader.ms)
      } else if (frame.pose) rig.apply(frame.pose)
      if(frame.joint!==undefined&&group)projectJoint(group,item?.part==='cycler'?'lid':'latch',frame.joint)
      if(frame.light!==undefined){ setRailLights(frame.light); machine.syncLamps(frame.light) }
    },
    refresh(){
      menu.busy=scene.busy
      if(!scene.busy){
        last=undefined
        refresh()
      }
      machine.screen.refreshModules()
      machine.screen.refreshRunSetup()
      // A switch changes radiance only. Rebuild depth for geometry
      // changes and cancellations, never for the start of a clip.
      if (!scene.busy && !lightOnly) shadow()
      lightOnly = false
      update()
      invalidate()
    },
  })
  machine.screen.bindDisplay({
    lights:()=>scene.railLights,
    doorClosed:()=>scene.motion.door === 0,
    busy:()=>menu.busy || scene.blocked || !!menu.installation,
    home:async()=>{ await scene.home() },
    toggle:async()=>{ await scene.setLights(!scene.railLights) },
    leds:machine.setStatusLights,
    capture:captureDeck ?? (()=>Promise.reject(new Error('Camera unavailable'))),
  })
  machine.screen.setModuleControls({
    rows: app.modules,
    toggle(id) {
      if (menu.busy || menu.environment !== 'lab') return
      app.toggle(id).catch((e) => {
        if (e.name !== 'Cancelled')
          announce(t('无法执行模块动作，请检查装配', 'Check the module configuration'))
      })
    },
  })
  function tick(now:number) {
    if(!scene.busy){last=undefined;return}
    const delta=last===undefined?0:Math.max(0,now-last)
    last=now
    scene.tick(reduce.matches?Infinity:delta)
    invalidate()
  }
  return {scene,operator,tick,refresh}
}
