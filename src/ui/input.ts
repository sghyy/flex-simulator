import { showroomSelection, type ShowroomEdit } from './showroomSeats'
import { appearanceId, appearances, type AppearanceId } from '../appearance/catalog'
import { inFullscreen } from './fullscreen.ts'
import { displayedAssembly, interaction } from './interaction.ts'
import {
  project,
  transact,
  saveSnapshot,
  restoreSnapshot,
  type Snapshot,
  type StockCommand,
} from '../bench/stock'
import type { Bench } from '../world/bench'
import type { Tray } from './benchTypes'
import type { PerspectiveCamera } from 'three'
import { benchCamera, type viewController } from '../world/camera'
import type { buildMachine } from '../flex/visual/machine'
import {
  type Assembly,
  type Change,
  presets,
  options,
  primary,
  reservedBy,
  parentOf,
  destination,
} from '../flex/runtime/assembly'
import type { Command, Menu } from './hudTypes'
import type { makeHud } from './hud'
import type { OperatorGuide } from '../world/installationCamera'
import type { Handwork } from '../world/handwork'
import type { OperatorHands } from '../world/operatorHands'
import type { MouseLook } from './mouseLook'
import { locale, t } from '../i18n'
import { runSetupControls } from './runSetup'
import { glassGesture } from './glassGesture'
import { sceneMessage, outOfReach, screenReady, screenBlocked, screenAdjust } from './sceneText'

type Machine = ReturnType<typeof buildMachine>
type View = ReturnType<typeof viewController>
type Hud = ReturnType<typeof makeHud>

export function commands(
  s: Menu,
  machine: Machine,
  view: View,
  update: () => void,
  prepareRoom: (environment: Menu['environment']) => Promise<() => void>,
  shadow: () => void,
  allowSettings: boolean,
  bench: Bench,
  guide: OperatorGuide,
  mouse: MouseLook,
  captureOnImmersion: () => boolean,
  handwork: () => Handwork | undefined,
  runtime: ReturnType<typeof import('../flex/visual/connectRuntime').connectRuntime>,
  enterRoom: () => Promise<void>,
  paint?: (id: AppearanceId) => void,
): Command {
  const hint = document.getElementById('hint')!
  let timer: number
  function announce(message: string) {
    clearTimeout(timer)
    s.message = message
    hint.textContent = sceneMessage(message)
    timer = window.setTimeout(() => {
      s.message = ''
      update()
    }, 2300)
    update()
  }
  let ticket = 0
  let restoring = false
  const { scene: device } = runtime
  function cancel() {
    // A menu dismissal is never a request to stop a run or resume a paused one.
    if (s.playback?.active || restoring) return
    if (device.busy) device.cancel()
    if (s.busy) {
      ticket++
      machine.cancel()
    }
    s.tray = null
    if (s.pending) machine.hint()
    s.pending = undefined
    s.group = undefined
    s.page = 0
    s.moving = s.busy = false
    s.message = ''
  }
  type LayoutChange =
    | ({ kind: 'showroom' } & ShowroomEdit)
    | { kind: 'runSetup'; initial: Assembly; next: Assembly }
    | { kind: 'resumeLab'; value: string }
  let priorSetup: Snapshot | undefined
  const history: Snapshot[] = []
  const future: Snapshot[] = []
  const storage = 'flex-simulator.10.1.0.layout'
  const remember = (arr: Snapshot[], state: Snapshot) => {
    arr.push(state)
    if (arr.length > 32) arr.shift()
  }
  function snapshot(): Snapshot {
    return { state: s.state, stock: s.stock, appearance: s.appearance ?? 'flex' }
  }
  type PaintChange = { kind: 'appearance'; id: AppearanceId }
  function record(previous: Snapshot, result: Snapshot, command: object | 'undo' | 'redo') {
    s.appearance = result.appearance ?? 'flex'
    if (command === 'undo') {
      history.pop()
      remember(future, previous)
    } else {
      remember(history, previous)
      if (command === 'redo') future.pop()
      else future.length = 0
    }
    s.canUndo = !!history.length
    s.canRedo = !!future.length
  }
  async function apply(command: PaintChange | Change | 'undo' | 'redo' | StockCommand | LayoutChange, guided = false) {
    // A wizard may commit its own final edit through the same transaction as
    // undo, quick setup and stock changes. Nothing else bypasses its lock.
    if (s.busy || s.switching || s.playback?.active || device.busy || s.state !== device.assembly) return
    if (s.installation) {
      if (!guided || typeof command === 'string' || !('expected' in command) || command.expected !== s.state) return
    } else if (device.blocked || (guided && typeof command !== 'string' && 'expected' in command)) return
    if (
      !guided &&
      s.environment === 'lab' &&
      typeof command !== 'string' &&
      ['set', 'move', 'preset', 'install', 'replace', 'restore', 'sample'].includes(command.kind)
    )
      return
    const id = ++ticket
    let edit: ReturnType<typeof runtime.operator.prepare> | undefined
    let prepared: Awaited<ReturnType<Bench['prepare']>> | undefined
    try {
      const previous = snapshot()
      const revision = device.revision
      let result: Snapshot | undefined
      let validated = false
      if (command === 'undo' || command === 'redo') result = (command === 'undo' ? history : future).at(-1)
      else if (command.kind === 'appearance') {
        if (s.mode !== 'show' || !paint) return
        result = { ...previous, appearance: appearanceId(command.id) }
      } else if (command.kind === 'runSetup' || command.kind === 'showroom') {
        if (command.kind === 'showroom' && s.mode !== 'show') return
        if (previous.state !== command.initial) return
        result = { ...previous, state: command.next }
      } else if (command.kind === 'restore' || command.kind === 'resumeLab') result = restoreSnapshot(command.value)
      else if (
        command.kind === 'inventory' ||
        command.kind === 'set' ||
        command.kind === 'move' ||
        command.kind === 'preset' ||
        command.kind === 'install' ||
        command.kind === 'replace'
      ) {
        result = { ...previous, state: device.prepare(command) }
        validated = true
      } else result = { ...previous, ...transact(previous, s.environment, command) }
      if (!result) return
      // Pure appearance edits (including undo/redo) don't rebuild hardware or move the camera.
      if (result.state === previous.state && result.stock === previous.stock) {
        const nextId = result.appearance ?? 'flex'
        if (nextId === previous.appearance) return
        paint?.(nextId)
        record(previous, result, command)
        shadow()
        update()
        return true
      }
      if (typeof command !== 'string' && command.kind === 'appearance') return
      const next = result.state
      if (!validated && next !== previous.state) device.validateAssembly(next)
      // Idle fixture edits have no wizard. They must acquire an ordinary
      // configuration lease. An expired wizard above cannot take this route.
      edit = runtime.operator.prepare(next, guided && !!s.installation)
      s.busy = true
      machine.screen.refreshRunSetup()
      update()
      prepared = await bench.prepare(result, s.environment)
      if (id !== ticket || s.playback?.active || device.busy || device.revision !== revision ||
          s.state !== previous.state || s.stock !== previous.stock) return
      const projectModel = next !== previous.state ? await machine.prepareAssembly(next, s.mode === 'show') : undefined
      if (projectModel === false || id !== ticket || s.state !== previous.state || s.stock !== previous.stock) return
      edit.check()
      // The lease stays held across projection and rollback. Publish state
      // and advance history only once both visual commits have succeeded.
      let benchChanged = false
      try {
        projectModel?.()
        benchChanged = true
        prepared.commit()
        prepared = undefined
        paint?.(result.appearance ?? 'flex')
        edit.commit()
      } catch (error) {
        restoring = true
        try {
          if (projectModel && !(await machine.apply(previous.state))) throw new Error('Stale projection')
          if (benchChanged) (await bench.prepare(previous, s.environment)).commit()
          paint?.(previous.appearance ?? 'flex')
          runtime.refresh()
        } catch {
          throw new Error(t('画面恢复失败，请重新加载', 'Unable to restore the scene. Reload to continue.'))
        } finally {
          restoring = false
        }
        throw error
      }
      s.state = device.assembly
      s.stock = result.stock
      record(previous, result, command)
      priorSetup = typeof command !== 'string' && command.kind === 'runSetup' ? previous : undefined
      runtime.refresh()
      machine.screen.refreshDeck()
      machine.screen.refreshInstruments()
      let message = '配置已更新'
      if (typeof command === 'string') message = command === 'undo' ? '已撤销' : '已重做'
      else if (command.kind === 'showroom') s.selected = command.selected
      else if (command.kind === 'move') {
        s.selected = primary(command.to, previous.state[command.from]!.part)
        message = '已移动到所选空位'
      } else if (command.kind === 'preset') {
        s.selected = s.selected ? 'left' : null
        message = command.name === 'empty' ? '已恢复空载' : '已载入' + presets[command.name]
      } else if (command.kind === 'set' && !guided) {
        s.selected = command.part
          ? primary(command.slot, command.part)
          : (parentOf(command.slot) ?? command.slot)
        if (!command.part) message = '部件已移除'
        else if (s.mode === 'show') {
          // Advance only after the projection and the assembly have committed.
          // A retained child is already fitted, so keep its support selected.
          const above = s.selected + '+'
          if (!command.part.startsWith('stacker') && !next[above] && options(above, next).length) s.selected = above
        }
      } else if (command.kind === 'restore' || command.kind === 'resumeLab') {
        const requested = JSON.parse(command.value).appearance
        message = requested !== undefined && (typeof requested?.id !== 'string' || !Object.hasOwn(appearances, requested.id))
          ? t('未知涂装，已使用 Flex 原色', 'Unknown finish. Using the original Flex finish.')
          : '已恢复保存的配置'
      } else if (command.kind === 'runSetup') s.selected = null
      else if (command.kind !== 'install' && command.kind !== 'set' && command.kind !== 'replace')
        message = {
          inventory: t('已更新堆栈库存','Stacker inventory updated'),
          sample: '已载入工作台示例',
          supply: '已放到工作台',
          take: '已从工作台装入',
          retrieve: '已从甲板取回',
          return: '已退回部件库',
          first: '已调整交接顺序',
        }[command.kind]
      if (s.selected && s.mode === 'show') s.selected = showroomSelection(next, s.selected)
      else if (s.selected) {
        while (parentOf(s.selected) && !options(s.selected, next).length) s.selected = parentOf(s.selected)!
        s.selected = reservedBy(next, s.selected) ?? s.selected
      }
      cancel()
      shadow()
      if (!guided) announce(message)
      return true
    } catch (e) {
      if (id !== ticket) return
      s.busy = false
      if (e instanceof Error && e.name === 'ReaderLidClosed')
        announce(t('请先在实验室打开读板仪上盖', 'Open the reader lid in the lab first'))
      else announce(e instanceof Error ? e.message : '配置未更新，请重试')
    } finally {
      edit?.close()
      prepared?.discard()
      if (id === ticket) {
        if (s.busy) {
          s.busy = false
          update()
        }
        machine.screen.refreshProtocol()
        if (s.settingsPage === 'compare') update()
      }
    }
  }
  const canUndoSetup = () => !!priorSetup && history.at(-1) === priorSetup
  const undoSetup = async () => canUndoSetup() && (await apply('undo')) === true
  const setup = runSetupControls(device, {
    replace: async(initial,next)=>(await apply({kind:'runSetup',initial,next}))===true,
    language: locale,
    refresh: () => {
      if (s.settingsPage === 'compare') update()
    },
    saved: () => localStorage.getItem(storage),
    canUndo: canUndoSetup,
    undo: undoSetup,
  })

  function file(action: 'save' | 'load' | 'export' | 'import') {
    if (s.mode === 'lab') {
      if ((action !== 'load' && action !== 'save') || !s.playback?.canOpen()) return
    } else if (s.environment !== 'show') return
    if (s.busy || s.switching ||
        (s.playback?.active && (action === 'load' || action === 'import'))) return
    try {
      if (action === 'save') {
        localStorage.setItem(storage, saveSnapshot(snapshot()))
        announce('已保存到此浏览器')
        return
      }
      if (action === 'load') {
        const value = localStorage.getItem(storage)
        if (!value) {
          announce('此浏览器尚无保存的配置')
          return
        }
        void apply({ kind: s.mode === 'lab' ? 'resumeLab' : 'restore', value })
        return
      }
      if (action === 'export') {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([saveSnapshot(snapshot())], { type: 'application/json' }))
        a.download = 'Flex-10.1.0.json'
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 2000)
        return
      }
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.json'
      input.onchange = async () => {
        const f = input.files?.[0]
        if (!f) return
        if (f.size > 65536) {
          announce('配置文件过大')
          return
        }
        try {
          await apply({ kind: 'restore', value: await f.text() })
        } catch {
          announce('无法读取配置文件')
        }
      }
      input.click()
    } catch {
      announce('本地存储不可用，请使用导入或导出')
    }
  }
  function tray(value: Tray | null) {
    if (s.switching || (s.playback?.active && value)) return
    cancel()
    s.selected = null
    s.settingsPage = null
    s.hidden = false
    s.tray = value
    s.message = ''
    update()
  }
  const zones = { show: false, lab: false }
  return {
    get protocolActive() {
      return !!s.playback?.active
    },
    get deviceBusy() {
      return device.busy || !!s.playback?.active
    },
    announce,
    setRunTarget: setup.setRunTarget,
    comparison: setup.controls,
    canUndoSetup,
    undoSetup,
    capture: mouse.capture,
    immersive: () => void mouse.immersive(captureOnImmersion()),
    commitInstallation: async (command) => (await apply(command, true)) === true,
    file,
    tray,
    stockChange(action) {
      void apply(action)
    },
    spot(spot) {
      const row = project(s.stock, s.environment).placed.find((p) => p.spot.id === spot)
      tray(row ? { mode: 'item', spot, id: row.entry.item.id } : { mode: 'library', spot })
    },
    settings(page = 'general') {
      if (!allowSettings) return
      s.tray = null
      s.settingsPage = s.settingsPage && (page === 'general' || s.settingsPage === page) ? null : page
      if (s.settingsPage) s.hidden = false
      update()
    },
    setAppearance(id) {
      void apply({ kind: 'appearance', id })
    },
    history(which) {
      void apply(which)
    },
    browse(group, page) {
      s.group = group
      s.page = page
      if (s.pending) machine.hint()
      s.pending = undefined
      s.message = ''
      update()
    },
    async environment(id, focusScreen = false) {
      if (s.mode || s.switching || machine.manual.busy || id === s.environment) return
      if (s.installation || machine.screen.instrumentStep) {
        announce(t('请先完成或退出安装向导', 'Finish or exit the wizard first'))
        return
      }
      if (!interaction(s).canSwitchRoom || handwork()?.busy) return
      view.halt()
      s.switching = true
      s.message = ''
      update()
      let prepared: Awaited<ReturnType<Bench['prepare']>> | undefined
      try {
        // Keep the old scene live, including its one running clock. Neither
        // asynchronous preparation publishes objects to the visible room.
        const activate = await prepareRoom(id)
        prepared = await bench.prepare({ state: displayedAssembly(s), stock: s.stock }, id)
        prepared.commit()
        activate()
        prepared = undefined
        zones[s.environment] = s.zones
        if (!s.playback?.active) cancel()
        s.selected = null
        s.zones = zones[id]
        machine.screen.setShowroom(id === 'show')
        s.index = view.enter(id, s.index)
        s.environment = id
        if (focusScreen && id === 'lab') {
          update()
          if (!view.transitioning && guide.approach() === 'far') announce(outOfReach)
        }
        shadow()
        if (!focusScreen) {
          update()
          await enterRoom()
        }
        if (id === 'lab' && s.index < 3 && !s.hidden)
          announce(
            matchMedia('(pointer: coarse)').matches
              ? t('左侧摇杆走动 · 滑动转头 · 轻点操作', 'Stick to walk · Drag to look · Tap to use')
              : t('WASD 移动 · V 鼠标漫游 · 4 看屏', 'WASD to walk · V for mouse look · 4 for screen'),
          )
      } catch (e) {
        console.error(e)
        announce(t('环境加载失败，已保留原场景，请重试', 'Room unavailable. Your current view is unchanged. Please retry.'))
      } finally {
        prepared?.discard()
        s.switching = false
        // Room changes do not change the application or its scroll position.
        update()
      }
    },
    inspect() {
      if (!s.selected) return
      s.zones = false
      view.inspect(...machine.inspect(s.selected, s.state))
      s.index = -1
      update()
    },
    zones() {
      if (s.playback?.active) return
      s.zones = !s.zones
      update()
    },
    camera(i) {
      if (s.playback?.controlsVisible || (s.mode === 'show' && (s.selected || i >= benchCamera))) return
      if (s.switching || s.installation || s.wizard || handwork()?.busy) return
      if (s.playback?.active && i >= benchCamera) return
      if (i === 3 && s.environment === 'lab' && handwork()?.allowGlass() === false) return
      if (i >= benchCamera) mouse.release()
      if (s.settingsPage === 'workbench') s.settingsPage = null
      mouse.focus(i === 3 && s.index !== 3)
      view.halt()
      s.tray = null
      if (i === 3 && s.environment === 'lab' && s.index === 3 && !s.installation) {
        s.index = view.returnToOperator()
        update()
        return
      }
      s.zones = i === benchCamera
      if (i === 3 && s.environment === 'lab') {
        update()
        if (!view.transitioning) {
          const result = guide.approach()
          if (result === 'far' || result === 'blocked') {
            mouse.focus(false)
            announce(result === 'far' ? outOfReach : screenBlocked)
          } else if (result) announce(result === 'adjust' ? screenAdjust : screenReady)
        }
        return
      }
      s.index = i
      view.set(i)
      update()
    },
    config(slot) {
      if (s.switching || (slot && !interaction(s).canConfigure)) return
      s.settingsPage = null
      if (slot && s.moving && s.selected) {
        void apply({ kind: 'move', from: s.selected, to: destination(s.state, s.selected, slot) ?? slot })
        return
      }
      cancel()
      s.selected = slot && s.mode !== 'show' ? (reservedBy(s.state, slot) ?? slot) : slot
      s.hidden = false
      update()
    },
    editShowroom(plan) {
      void apply({ ...plan, kind: 'showroom' })
    },
    inventory(slot, inventory) {
      if (s.mode === 'show') void apply({ kind:'inventory', slot, inventory })
    },
    door() {
      if (!s.playback?.active) handwork()?.door()
    },
    preset(name) {
      if (s.environment !== 'show') return
      void apply({ kind: 'preset', name })
    },
    stage(part) {
      if (!s.selected || s.busy || s.playback?.active) return
      s.pending = part === s.state[s.selected]?.part ? undefined : part
      const slot = s.selected
      machine.hint(s.pending, slot, () => !s.busy && !s.switching &&
        s.selected === slot && s.pending === part && !s.playback?.active)
      s.message = ''
      update()
    },
    move() {
      if (s.playback?.active) return
      s.moving = true
      s.message = ''
      update()
    },
    accept() {
      if (s.pending === undefined || !s.selected) return
      void apply({ kind: 'set', slot: s.selected, part: s.pending })
    },
    cancel() {
      cancel()
      update()
    },
    hide() {
      s.settingsPage = null
      cancel()
      s.hidden = !s.hidden
      s.selected = null
      update()
    },
  }
}

export function listen(
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  machine: Machine,
  hud: Hud,
  actions: Command,
  s: Menu,
  bench: Bench,
  view: View,
  guide: OperatorGuide,
  mouse: MouseLook,
  update: () => void,
  mouseSetting: () => 'capture' | 'drag',
  hands: OperatorHands,
  work: Handwork,
) {
  hud.walking.bind(view.stick)
  let scrub: {id:number; fraction:(x:number)=>number; resume:boolean} | undefined
  function endScrub() {
    s.playback?.hint()
    if (scrub) s.playback?.finishScrub(scrub.resume && !document.hidden)
    scrub = undefined
  }
  const spot = (e: MouseEvent) =>
    s.installation ||
    s.hidden ||
    s.selected ||
    s.settingsPage ||
    s.index !== benchCamera ||
    s.busy ||
    s.switching
      ? undefined
      : bench.pick(
          s.environment,
          (2 * e.clientX) / canvas.clientWidth - 1,
          1 - (2 * e.clientY) / canvas.clientHeight,
          camera,
          s.stock,
          s.zones,
        )
  const pick = (event: MouseEvent) =>
    machine.pick(
      (2 * event.clientX) / canvas.clientWidth - 1,
      1 - (2 * event.clientY) / canvas.clientHeight,
      camera,
      s.environment === 'show' || s.tray?.mode === 'item',
    )
  const portAt = (e: MouseEvent) =>
    s.installation?.pick(
      (2 * e.clientX) / canvas.clientWidth - 1,
      1 - (2 * e.clientY) / canvas.clientHeight,
    )
  const objectAt = (e: MouseEvent) =>
    actions.protocolActive ? undefined : work.hit((2 * e.clientX) / canvas.clientWidth - 1, 1 - (2 * e.clientY) / canvas.clientHeight)
  const glassActive = () =>
    interaction(s).canUseScreen &&
    !view.transitioning &&
    (!s.installation || ('instrument' in s.installation && s.installation.phase === 'waiting'))
  function glass(hit: {x:number;y:number}, key: string, held: boolean) {
    if (!glassActive() || key !== machine.screen.pressKey) return
    if (s.environment === 'show') {
      // The orbit view has no arm reach requirement. An approach consumes
      // the entire gesture so a hidden control cannot be triggered on arrival.
      if (!guide.reach().readable) return actions.camera(3)
      machine.screen.tap(hit.x, hit.y, held, key)
      update()
      return
    }
    if (!work.allowGlass()) return
    hud.walking.reset()
    view.halt()
    // A move consumes this click. Never deliver its old screen coordinates
    // after walking closer, even if the host has reduced motion enabled.
    const result = guide.approach(false, hit)
    if (result === 'far' || result === 'blocked') {
      actions.announce(result === 'far' ? outOfReach : screenBlocked)
      return
    }
    mouse.focus(true)
    if (mouse.owns()) update()
    if (result) {
      actions.announce(result === 'adjust' ? screenAdjust : screenReady)
      return
    }
    const captured = mouse.owns()
    const tap = () => {
      if (!glassActive() || captured !== mouse.owns() || key !== machine.screen.pressKey) return
      if (captured && (!s.cursor || s.settingsPage)) return
      hud.cues.clearScreen()
      machine.screen.tap(hit.x, hit.y, held, key)
      update()
    }
    if (captured) hands.tap(hit.x, hit.y, tap, () => actions.announce(screenBlocked))
    else tap()
  }
  function beginGlass(hit: {x:number;y:number}, x: number, y: number) {
    const key = machine.screen.pressKey
    const captured = mouse.owns()
    const {readable, width, height} = guide.reach()
    const page = s.settingsPage
    const room = s.environment
    const gesture = glassGesture({
      x, y, width, height,
      canHold: readable && machine.screen.canHold(hit.x, hit.y),
      current: () => glassActive() && key === machine.screen.pressKey &&
          room === s.environment && page === s.settingsPage && mouse.owns() === captured,
      tap: (held) => glass(hit, key, held),
      scroll: (dy) => { if (readable) machine.screen.scroll(dy) },
      swipe: (dx) => { if (readable) machine.screen.swipe(dx) },
    })
    return { readable, gesture }
  }
  function panelAt(e:MouseEvent){
    const player=s.playback
    if(!player?.prompt || player.toolsOpen || player.report || player.current?.browser.open ||
       player.current?.browser.optionsOpen || s.settingsPage)return
    return s.director?.screenAt(e.clientX,e.clientY)
  }
  function beginPanel(hit:NonNullable<ReturnType<typeof panelAt>>,e:PointerEvent) {
    const lcd=machine.screen, key=lcd.pressKey
    const gesture=glassGesture({
      x:e.clientX,y:e.clientY,width:hit.width,height:hit.height,canHold:false,
      current:()=>!!panelAt(e) && key===lcd.pressKey,
      tap:()=>{lcd.tap(hit.x,hit.y,false,key);update()},
      scroll:dy=>lcd.scroll(dy),swipe:()=>{},
    })
    return {readable:true,gesture}
  }
  type Gesture = ReturnType<typeof glassGesture>
  let press: {
    rowHeight?: number
    id: number
    x: number
    y: number
    gesture?: Gesture
    drag: boolean
    button?: string
    pressKey?: object
    port?: number
    screen: boolean
    scroll: boolean
    travelling: boolean
    mouse: boolean
  } | null = null
  function cancelPress() {
    press?.gesture?.cancel()
    press = null
  }
  window.addEventListener('blur', cancelPress)
  document.addEventListener('mousemove', (e) => {
    if (work.inspecting && mouse.owns()) {
      work.rotate(e.movementX, e.movementY)
      return
    }
    const pt = s.cursor
    if (!mouse.owns() || !pt || (!e.movementX && !e.movementY)) return
    if (Math.hypot(e.movementX, e.movementY) > Math.max(390, canvas.clientWidth * 0.63)) return
    pt.x = Math.max(0, Math.min(canvas.clientWidth - 1, pt.x + e.movementX))
    pt.y = Math.max(0, Math.min(canvas.clientHeight - 1, pt.y + e.movementY))
    press?.gesture?.move(pt.x, pt.y)
    const control = hud.hit(pt.x, pt.y)
    hud.setHover(control?.title ?? '')
    work.hover(!control && work.hit(2 * pt.x / canvas.clientWidth - 1, 1 - 2 * pt.y / canvas.clientHeight) === 'prompt')
    hud.movePointer()
  })
  document.addEventListener('pointerlockchange', () => {
    cancelPress()
    work.hover(false)
    hud.setHover('')
  })
  function resume() {
    if (s.wizard || s.installation) return
    cancelPress()
    mouse.focus(false)
    hud.cues.clearScreen()
    hud.setHover('')
    update()
  }
  function capturedPress(button: number, id: number) {
    if (hands.pending) return
    if (button === 2) {
      if (work.inspecting) return work.inspect()
      if (s.settingsPage) actions.settings()
      else if (s.cursor) resume()
      return
    }
    if (button !== 0) return
    const { x, y } = s.cursor ?? { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }
    const control = hud.hit(x, y)
    if (control) return control.act()
    if (work.inspecting) return work.inspect()
    if (s.settingsPage || view.transitioning) return
    const nx = (2 * x) / canvas.clientWidth - 1,
      ny = 1 - (2 * y) / canvas.clientHeight
    const port = s.installation?.pick(nx, ny)
    if (port) return s.installation?.choose(port)
    const obj = actions.protocolActive ? undefined : work.hit(nx, ny)
    if (obj) return work.activate(obj)
    if (!glassActive()) return
    const hit = machine.pick(nx, ny, camera, false)
    if (hit?.screen) {
      // Keep the captured cursor over the glass throughout the gesture.
      // Without this, movement between down/up also turns the operator.
      if (!s.cursor && guide.reach().readable) {
        mouse.focus(true)
        update()
      }
      const { gesture } = beginGlass(hit, x, y)
      press = { id, x, y, gesture, drag: false, screen: true, scroll: true, travelling: false, mouse: true }
    } else if (machine.blockedDisplay(nx, ny, camera)) actions.announce(screenBlocked)
    else if (s.cursor) resume()
  }
  canvas.addEventListener('contextmenu', (e) => {
    if (mouse.owns()) e.preventDefault()
  })
  const block = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (s.mode === 'show' && !s.settingsPage) {
        if (s.selected) block(e)
        return
      }
      if (mouse.owns()) {
        block(e)
        cancelPress()
        capturedPress(e.button, e.pointerId)
        return
      }
      if (s.switching || s.playback?.loading || scrub) return block(e)
      if (s.playback?.active && !press && e.button === 0) {
        if (s.playback.searching) canvas.focus({preventScroll:true})
        const fraction = hud.scrubAt(e.clientX,e.clientY)
        if (fraction) {
          block(e)
          const resume = !!s.playback.current?.clock.playing
          scrub = { id:e.pointerId, fraction, resume }
          if (resume || s.mode==='replay') s.playback.suspendForScrub()
          s.playback.seek(fraction(e.clientX),true)
          canvas.setPointerCapture(e.pointerId)
          return
        }
      }
      if (press) {
        press.gesture?.cancel()
        press.drag = true
        if (press.scroll) block(e)
        return
      }
      if (e.button !== 0) {
        if (s.playback?.controlsVisible || hud.hit(e.clientX, e.clientY)) block(e)
        return
      }
      const targetButton = hud.hit(e.clientX, e.clientY)
      const button = targetButton?.title
      const panel = button===undefined && panelAt(e)
      if (s.playback?.controlsVisible && button === undefined && !panel) return block(e)
      if ((s.playback?.catalog||s.playback?.toolsOpen) && button === undefined)return block(e)
      const port = button === undefined && !view.transitioning ? portAt(e) : undefined
      const hit = button === undefined && !port && glassActive() && !work.inspecting && !objectAt(e)
        ? pick(e) : undefined
      const glassInput = panel ? beginPanel(panel,e) : hit?.screen ? beginGlass(hit, e.clientX, e.clientY) : undefined
      const screen = !!glassInput
      // While the device is distant, a drag starting on its glass still
      // turns the camera. At reading distance the list owns the gesture.
      const scroll = screen && (s.environment === 'show' || e.pointerType !== 'touch' || glassInput.readable)
      press = {
        rowHeight: s.playback?.active ? hud.timelineRowAt(e.clientX,e.clientY) : undefined,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        gesture: glassInput?.gesture,
        drag: false,
        button,
        pressKey: targetButton?.pressKey,
        screen,
        scroll,
        travelling: view.transitioning,
        mouse: e.pointerType === 'mouse',
        port,
      }
      if (scroll || port || button !== undefined) {
        block(e)
        canvas.setPointerCapture(e.pointerId)
      }
    },
    true,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (s.mode === 'show' && !s.settingsPage) {
        if (s.selected) block(e)
        return
      }
      if (mouse.owns()) return
      if (scrub?.id === e.pointerId) {
        block(e)
        s.playback?.seek(scrub.fraction(e.clientX),true)
        return
      }
      if (!press) {
        const item = hud.hit(e.clientX, e.clientY)
        if (s.playback?.controlsVisible) {
          hud.setHover(item?.title ?? '')
          const fraction=hud.scrubAt(e.clientX,e.clientY)
          if (e.pointerType==='mouse') s.playback.hint(fraction?.(e.clientX))
          canvas.style.cursor = fraction ? 'ew-resize' : item?.title || panelAt(e) ? 'pointer' : 'grab'
          return
        }
        hud.setHover(item?.title ?? '')
        const target = !item && objectAt(e)
        work.hover(e.pointerType !== 'touch' && target === 'prompt')
        canvas.style.cursor = item?.title
          ? 'pointer'
          : item
            ? 'default'
            : portAt(e) || target || spot(e) || (glassActive() && pick(e)?.screen)
              ? 'pointer'
              : s.installation || s.wizard
                ? 'default'
                : 'grab'
        return
      }
      if (e.pointerId !== press.id) return
      const p = press
      if (Math.hypot(p.x - e.clientX, p.y - e.clientY) > 5) p.drag = true
      if (p.rowHeight && p.drag && s.playback?.active) {
        const n=Math.trunc((p.y-e.clientY)/p.rowHeight)
        if (n) {
          s.playback.scroll(n)
          p.y-=n*p.rowHeight
        }
        block(e)
        return
      }
      if (work.inspecting && p.drag && p.button === undefined) {
        work.rotate(e.clientX - p.x, e.clientY - p.y)
        p.x = e.clientX
        p.y = e.clientY
        block(e)
        return
      }
      p.gesture?.move(e.clientX, e.clientY)
      if (p.scroll || p.port || p.button !== undefined) block(e)
    },
    true,
  )
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (scrub?.id === e.pointerId) {
        block(e)
        s.playback?.seek(scrub.fraction(e.clientX))
        endScrub()
        return
      }
      if (press?.id !== e.pointerId) return
      const p = press
      press = null
      if (p.scroll || p.port || p.button !== undefined) block(e)
      if (p.gesture) {
        const point = mouse.owns() ? s.cursor ?? p : {x:e.clientX, y:e.clientY}
        p.gesture.finish(point.x, point.y)
        return
      }
      if (p.drag || s.switching) return
      const item = hud.hit(e.clientX, e.clientY)
      if (p.button !== undefined) {
        // Adjacent waits share a label but a press belongs to just one cue.
        if (item?.title === p.button && item.pressKey === p.pressKey) item.act()
        return
      }
      if (item || !interaction(s).scene) return
      if (p.travelling && s.environment === 'lab') return
      if (p.port) {
        if (!view.transitioning && p.port === portAt(e)) s.installation?.choose(p.port)
        return
      }
      if (work.inspecting) return work.inspect()
      const obj = objectAt(e)
      if (obj) return work.activate(obj)
      if (
        glassActive() &&
        !s.settingsPage &&
        s.index < benchCamera &&
        machine.blockedDisplay(
          (2 * e.clientX) / canvas.clientWidth - 1,
          1 - (2 * e.clientY) / canvas.clientHeight,
          camera,
        )
      )
        return actions.announce(screenBlocked)
      if (s.installation || s.wizard) return
      // The exposed touchscreen stays interactive beside Settings. Keep assembly picks suspended.
      if (s.settingsPage && !p.screen) return
      const place = spot(e)
      if (place) {
        actions.spot(place)
        return
      }
      const target = pick(e)
      if (s.tray) {
        if (s.tray.mode === 'item' && target?.slot) {
          let slot = target.slot
          while (s.state[slot]) slot += '+'
          const row = s.stock.find((e) => e.item.id === s.tray?.id)
          if (row && !reservedBy(s.state, slot) && options(slot, s.state).includes(row.item.part))
            actions.tray({ ...s.tray, target: slot })
        } else actions.tray(null)
        return
      }
      if (target?.screen) {
        if (s.environment === 'show' && s.index !== 3) actions.camera(3)
      } else if (!s.settingsPage && interaction(s).canConfigure && target?.slot) actions.config(target.slot)
      else if (!p.mouse && s.environment === 'lab' && s.index === 3) actions.camera(3)
      else if (s.hidden) actions.hide()
      else if (p.mouse && mouse.allowed() && mouseSetting() === 'capture' && !view.transitioning)
        mouse.capture()
    },
    true,
  )
  function clearPress(e: PointerEvent) {
    if (scrub?.id === e.pointerId) endScrub()
    if (press?.id === e.pointerId) cancelPress()
  }
  canvas.addEventListener('pointercancel', clearPress, true)
  canvas.addEventListener('lostpointercapture', clearPress, true)
  canvas.addEventListener('pointerleave', () => {
    if (!scrub) s.playback?.hint()
    hud.setHover('')
    work.hover(false)
  })
  let horizontal = 0
  let wheelTime = -Infinity
  let swiped = false
  function wheel(e: WheelEvent) {
    if (press || hands.pending) return
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 600 : 1
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return machine.screen.scroll(e.deltaY * unit)
    const now = performance.now()
    if (now - wheelTime > 180) {
      horizontal = 0
      swiped = false
    }
    wheelTime = now
    horizontal -= e.deltaX * unit
    if (!swiped && Math.abs(horizontal) >= 48) {
      machine.screen.swipe(horizontal)
      swiped = true
    }
  }
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (s.mode === 'show' && !s.settingsPage) {
        if (s.selected) block(e)
        return
      }
      if(s.switching||s.playback?.catalog||s.playback?.toolsOpen)return block(e)
      if (s.playback?.active && s.playback.controlsVisible) {
        const panel=panelAt(e)
        if(panel)machine.screen.scroll(e.deltaY*(e.deltaMode===0?600/panel.height:28))
        const height=hud.timelineRowAt(e.clientX,e.clientY)
        if (height && e.deltaY) {
          const amount=e.deltaMode===0?e.deltaY/height:e.deltaY
          s.playback.scroll(Math.round(amount)||Math.sign(e.deltaY))
        }
        block(e)
        return
      }
      if (mouse.owns()) {
        block(e)
        const pt = s.cursor
        if (!glassActive() || s.settingsPage || !pt || hud.hit(pt.x, pt.y)) return
        if (
          machine.pick(
            (2 * pt.x) / canvas.clientWidth - 1,
            1 - (2 * pt.y) / canvas.clientHeight,
            camera,
            false,
          )?.screen &&
          guide.reach().readable
        )
          wheel(e)
      } else if (hud.hit(e.clientX, e.clientY)) {
        block(e)
        if (s.selected) hud.wheel(e.deltaY)
      } else if (glassActive() && !s.wizard && pick(e)?.screen) {
        block(e)
        if (guide.reach().readable) wheel(e)
      } else if (s.environment === 'lab') block(e)
    },
    { capture: true, passive: false },
  )
  const walkKey = (e: KeyboardEvent) => (e.key === 'Shift' ? e.code || 'shift' : e.key.toLowerCase())
  window.addEventListener('keyup', (e) => view.walk(walkKey(e), false))
  window.addEventListener('keydown', (e) => {
    if (s.switching) return
    if (s.mode === 'show') {
      if (s.settingsPage && e.key === 'Escape') actions.settings()
      return
    }
    const player = s.playback
    if(player?.catalog){
      if(e.key==='Escape')player.showLibrary(false)
      return
    }
    if (player?.active) {
      if (e.ctrlKey || e.altKey || e.metaKey || player.loading || scrub) return
      if (e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) return
      const lab=s.environment==='lab', key=e.key.toLowerCase()
      if(e.key==='Escape' && (mouse.owns()||mouse.justReleased())){
        mouse.release()
        return
      }
      if(s.settingsPage){
        if(e.key==='Escape') actions.settings()
        return
      }
      if(key==='h'||(e.key==='Tab' && (mouse.owns()||e.target===canvas))){
        if(!e.repeat)player.showControls(!player.controlsVisible)
      }else if(!player.controlsVisible && s.mode !== 'replay'){
        if(!s.mode && key==='e'){if(!e.repeat)actions.environment(lab?'show':'lab')}
        else if(lab && key==='v'){if(!e.repeat)mouse.captureIfFree()}
        else if(lab && e.key==='4'){if(!e.repeat)actions.camera(3)}
        else if(lab && view.walk(walkKey(e),true)){
          if(s.cursor && /^[wasd]$/.test(key))resume()
        }else if(!lab && /^[1-4]$/.test(key))actions.camera(Number(key)-1)
        else return
      }else if (e.key === 'Escape' && player.toolsOpen) player.showTools(false)
      else if (key==='r'){if(!e.repeat)player.reverse()}
      else if (e.key === 'Escape' && player.report) player.showReport(false)
      else if (e.key === 'Escape' && (player.current?.browser.open || player.current?.browser.optionsOpen)) player.browse()
      else if (e.key.toLowerCase()==='i') {if(!e.repeat) player.showReport(!player.report)}
      else if (e.key === 'Escape' && lab) player.showControls(!player.controlsVisible)
      else if (e.key === 'Escape') void player.close()
      else if (e.key === '/') player.find()
      else if ((e.key==='PageUp'||e.key==='PageDown') && player.current?.browser.open)
        player.scroll(player.current.browser.capacity*(e.key==='PageDown'?1:-1))
      else if (e.shiftKey && (e.key==='ArrowLeft'||e.key==='ArrowRight'))
        player.adjacent('segments',e.key==='ArrowRight'?1:-1)
      else if (e.key === ' ') { if (!e.repeat) player.toggle() }
      else if (e.key === 'ArrowLeft') player.step(-1)
      else if (e.key === 'ArrowRight') player.step(1)
      else if (e.key === 'Home') player.seek(0)
      else if (e.key === 'End') player.seek(1)
      else return
      e.preventDefault()
      return
    }
    if (
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      s.environment === 'lab' &&
      !s.settingsPage &&
      !s.tray &&
      !s.installation &&
      !s.wizard
    ) {
      const k = e.key.toLowerCase()
      if (k === 'k' && work.carrying) {
        if (!e.repeat) work.inspect()
        return
      }
      if (k === 't' && !actions.protocolActive) {
        if (!e.repeat) work.help()
        return
      }
      if (k === 'escape' && work.inspecting) {
        work.inspect()
        return
      }
      if (k === 'escape' && !mouse.owns() && work.cancel()) return
    }
    if (e.key === 'Escape' && (mouse.owns() || mouse.justReleased())) {
      mouse.release()
      return
    }
    if (e.key === 'Escape' && inFullscreen()) return
    if (!e.altKey && !e.ctrlKey && !e.metaKey && s.environment === 'lab') {
      if (e.key.toLowerCase() === 'v') {
        if (!e.repeat) mouse.capture()
        return
      }
      if (!s.mode && e.key === 'Tab' && mouse.owns()) {
        e.preventDefault()
        if (!s.installation && !s.wizard && !e.repeat)
          actions.settings(s.settingsPage ? 'general' : 'camera')
        return
      }
      if (!s.settingsPage && !s.installation && !s.wizard && s.cursor && /^[wasd]$/i.test(e.key)) resume()
    }
    if (
      s.environment === 'lab' &&
      !s.wizard &&
      !s.tray &&
      !s.settingsPage &&
      !s.installation &&
      (!s.busy || actions.protocolActive) &&
      !e.repeat &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      view.walk(walkKey(e), true)
    ) {
      e.preventDefault()
      return
    }
    if (s.installation) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const session = s.installation
      if (e.key === 'Escape') session.cancel()
      else if (e.key === ' ' && e.target === canvas) {
        e.preventDefault()
        session.pause()
      } else if (e.key.toLowerCase() === 's') session.skip()
      return
    }
    if (s.wizard) {
      if (e.key === 'Escape' && !e.repeat) {
        machine.screen.exitInstrumentWizard()
        update()
      }
      return
    }
    if (
      !s.settingsPage &&
      (s.selected || s.index === benchCamera) &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'z'
    ) {
      e.preventDefault()
      actions.history(e.shiftKey ? 'redo' : 'undo')
      return
    }
    if (e.metaKey || e.altKey || e.ctrlKey || e.repeat) return
    const key = e.key.toLowerCase()
    if (
      key === 'escape' &&
      s.environment === 'lab' &&
      !s.tray &&
      !s.settingsPage &&
      !s.selected &&
      (machine.screen.exitInstrumentWizard() || machine.screen.dismissDeckDialog())
    )
      return
    if (
      key === 'k' &&
      s.environment === 'lab' &&
      !s.settingsPage &&
      !s.tray &&
      s.index < 3 &&
      !view.transitioning &&
      !s.cursor
    )
      hands.inspect()
    else if (key === '5') actions.settings('workbench')
    else if (!s.mode && key === 'g') actions.settings('graphics')
    else if (s.settingsPage && key === 'escape') actions.settings()
    else if (key === 'i' || (key === 'w' && s.environment === 'show')) {
      if (s.index !== benchCamera) actions.camera(benchCamera)
      actions.tray(s.tray ? null : { mode: 'list' })
    } else if (key === 'b') actions.zones()
    else if (/^[1-6]$/.test(key)) actions.camera(+key - 1)
    else if (!s.mode && key === 'e') actions.environment(s.environment === 'show' ? 'lab' : 'show')
    else if (key === 'm') actions.preset('full')
    else if (key === 'f') actions.inspect()
    else if (key === 'o' || (key === 'd' && s.environment === 'show')) actions.door()
    else if (key === 'h') actions.hide()
    else if (key === 'c' && s.environment === 'show') actions.config(s.selected ? null : 'left')
    else if (key === 'escape') {
      if (s.moving || s.pending !== undefined || s.busy) actions.cancel()
      else if (s.tray) actions.tray(null)
      else if (s.selected) actions.config(null)
      else if (s.hidden) actions.hide()
      else if (s.environment === 'lab' && s.index === 3) actions.camera(3)
      else if (s.environment === 'show') actions.camera(0)
    }
  })
  return () => {
    const id=scrub?.id??press?.id
    cancelPress()
    if (scrub) s.playback?.finishScrub(false)
    scrub=undefined
    if(id!==undefined && canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)
    hud.walking.reset()
    hud.setHover('')
    view.halt()
  }
}
