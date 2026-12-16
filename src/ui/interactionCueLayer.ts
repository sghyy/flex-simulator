import * as T from 'three'
import type { Menu } from './hud'
import type { Preferences } from '../settings'
import type { buildMachine } from '../flex/visual/machine'
import { benchCamera, type viewController } from '../world/camera'
import { operatorRoute } from '../world/operator'
import type { OperatorGuide } from '../world/installationCamera'
import { portPosition } from '../world/installationUSB'
import { t } from '../i18n'
import { outOfReach, screenBlocked, screenAdjust, screenReady, isLabIntro, sceneMessage } from './sceneText'
import { cuePaint } from './interactionCuePaint'
import { interactionSounds } from '../world/interactionSounds'
import {
  actionCue,
  cueHistory,
  edgeArrow,
  resolveCue,
  type ScreenNotice,
  type InteractionCue,
  type InteractionPrompt,
  type EdgeArrow,
} from './interactionCue'

export type CueView = {
  camera: T.PerspectiveCamera
  machine: ReturnType<typeof buildMachine>
  guide: OperatorGuide
  view: ReturnType<typeof viewController>
}

const notices = new Map<string, ScreenNotice>([
  [outOfReach, 'far'],
  [screenBlocked, 'blocked'],
  [screenAdjust, 'adjust'],
  [screenReady, 'ready'],
])

export function interactionCueLayer(
  layer: T.Scene,
  canvas: HTMLCanvasElement,
  draw: () => void,
  prefs: Preferences,
  viewer: CueView,
  hint: HTMLElement,
  repaint: () => void,
) {
  const { camera, guide, view, machine } = viewer
  const paint = cuePaint(layer)
  const touch = matchMedia('(pointer: coarse)')
  const sounds = interactionSounds(prefs.getEffectiveSettings().general)
  const history = cueHistory()
  const handHistory = cueHistory()
  let prompt: InteractionPrompt | undefined
  const obstructionEye = new T.Vector3()
  let menu: Menu | undefined, notice: ScreenNotice | undefined
  let current: InteractionCue | undefined, arrow: EdgeArrow | undefined
  let delay: number | undefined, captureHelp: number | undefined
  let started = 0,
    said = '',
    showHelp = false,
    wasCaptured = false
  let settings = prefs.getEffectiveSettings().general

  function setInteraction(next?: InteractionPrompt) {
    const changed = !!prompt !== !!next
    if (prompt && !next && !menu?.installation && !menu?.wizard && !view.transitioning) handHistory.reset()
    prompt = next
    // The ordinary scene notice lives in a cached HUD texture. Remove it
    // while a hand action owns the caption, including on the first frame.
    if (changed && menu?.message) repaint()
  }

  function clearScreen() {
    notice = undefined
    if (menu && notices.has(menu.message)) menu.message = ''
    if (!menu?.wizard && !menu?.installation) history.reset()
    draw()
  }

  function sync(s: Menu) {
    menu = s
    settings = prefs.getEffectiveSettings().general
    sounds.sync(settings, s.environment === 'lab' && !s.switching)
    if (!wasCaptured && s.captured && !s.wizard && !s.installation && !s.settingsPage) {
      showHelp = true
      clearTimeout(captureHelp)
      captureHelp = window.setTimeout(() => {
        showHelp = false
        draw()
      }, 2300)
    }
    if (!s.captured || s.cursor || s.installation || s.wizard || s.settingsPage) showHelp = false
    wasCaptured = s.captured
    if (s.environment !== 'lab' || s.switching || s.index >= benchCamera || s.tray) {
      prompt = undefined
      handHistory.reset()
      if (notice) clearScreen()
      history.reset()
      return
    }
    const next = notices.get(s.message)
    if (next) {
      showHelp = false
      if (next === 'blocked' && notice !== 'blocked') obstructionEye.copy(camera.position)
      notice = next
    }
    if (!s.wizard && !s.installation && !notice && !machine.screen.waitingKey) history.reset()
  }
  // Keep ordinary scene messages in their existing toolbar. While captured
  // that toolbar is hidden, so relay feedback here instead.
  function handles(s: Menu) {
    return (
      s.environment === 'lab' &&
      (notices.has(s.message) ||
        !!prompt ||
        !!notice ||
        s.captured ||
        s.wizard ||
        !!s.installation ||
        (!settings.operationHints && isLabIntro(s.message)))
    )
  }

  function visibility() {
    // Avoid probing the dense chassis meshes per frame. A previous blocked
    // hit is checked again only after taking a step or reaching the front.
    const centre = machine.screenPoint(512, 300)
    if (camera.position.z <= centre.z + 0.03) return false
    const p = centre.project(camera)
    if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1) return false
    if (notice === 'blocked') {
      if (camera.position.distanceToSquared(obstructionEye) < 0.005) return false
      obstructionEye.copy(camera.position)
      if (!machine.pick(p.x, p.y, camera, false)?.screen) return false
      notice = 'far'
      if (menu?.message === screenBlocked) menu.message = ''
    }
    const reach = guide.reach()
    return reach.readable || view.distanceTo(reach.eye) <= 1.35
  }
  function resolve(s: Menu): InteractionCue | undefined {
    if (s.environment !== 'lab' || s.switching || s.index >= benchCamera || s.settingsPage || s.tray) return
    if (prompt) return actionCue(prompt)
    const step = machine.screen.instrumentStep
    const text = s.message
    const generic = text && !notices.has(text) && !isLabIntro(text)
    if (generic && handles(s)) {
      const message = sceneMessage(text)
      const failed =
        /未能|未完成|无法|请先|失败|没有|不可用|请重试|未允许|Unable|Failed|unavailable|interrupted|Finish or exit|Cannot/i.test(
          text,
        )
      if (failed || (!step && !s.installation && !notice))
        return {
          key: 'feedback:' + text,
          kind: failed ? 'blocked' : 'feedback',
          title: failed ? t('暂时无法操作', 'Action unavailable') : t('操作反馈', 'Update'),
          detail: message,
        }
    }
    if (!notice && !step && !s.installation) {
      const wait = machine.screen.waitingKey
      if (wait && s.index !== 3 && !view.transitioning)
        return {
          key: 'protocol:' + wait,
          kind: 'action',
          target: 'screen',
          control: 'tap',
          title: t('演示等待确认', 'Waiting for confirmation'),
          detail: t('请回到机载触摸屏，点按继续。', 'Return to the display and tap Resume.'),
        }
      if (showHelp)
        return {
          key: 'capture',
          kind: 'feedback',
          control: 'mouse',
          title: t('白点操作', 'Aim and click'),
          detail: t('点按触摸屏交互，右键返回漫游。', 'Click the display. Right-click to look around.'),
        }
      return
    }
    const moving = view.transitioning
    // The return button in drawInstrumentOverlay exists only outside the
    // display stance. Don't refer to a hidden button during the approach.
    const readable =
      !moving &&
      ((notice === 'far' || notice === 'blocked') && !s.installation ? visibility() : s.index === 3)
    return resolveCue({
      installation: s.installation,
      step,
      notice,
      moving,
      readable,
      captured: s.captured,
      mobile: touch.matches,
    })
  }

  // The camera matrices already reflect this frame's eye position.
  function displayBounds(w: number, h: number) {
    const box = new T.Box2()
    for (const [x, y] of [
      [0, 0],
      [1024, 0],
      [0, 600],
      [1024, 600],
    ]) {
      const p = machine.screenPoint(x, y).project(camera)
      if (p.z < -1 || p.z > 1) return
      box.expandByPoint(new T.Vector2(((1 + p.x) * w) / 2, ((1 - p.y) * h) / 2))
    }
    return box
  }
  function project(cue: InteractionCue, w: number, h: number, top: number, bottom: number) {
    let point: T.Vector3
    if (cue.point) point = cue.point
    else if (cue.target === 'screen') {
      point = machine.screenPoint(512, 300)
      const eye = camera.position
      // From behind the worktop or at the side, point to a walkable
      // waypoint first. Never use an x-ray outline through the robot.
      if (eye.z < point.z + 0.03 || notice === 'blocked') {
        const station = new T.Vector3(point.x, eye.y, 0.7)
        const path = operatorRoute(eye, station)
        point = path.find((v) => v.distanceTo(eye) > 0.12) ?? station
      }
    } else if (cue.target !== undefined) point = portPosition(cue.target)
    else return
    const q = new T.Vector4(point.x, point.y, point.z, 1)
      .applyMatrix4(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix)
    return edgeArrow(q.x, q.y, q.w, w, h, { top, bottom, side: 28 })
  }
  function render(s: Menu, toolbarBottom = 0) {
    const now = performance.now()
    const cue = resolve(s)
    const changed = cue?.key !== current?.key
    paint.hide()
    arrow = undefined
    if (changed) {
      clearTimeout(delay)
      delay = undefined
      started = now
      if (
        cue &&
        cue.kind !== 'feedback' &&
        (prompt ? handHistory : history).first(cue.key) &&
        !prompt?.quiet
      )
        sounds.cue(cue.kind === 'blocked')
    }
    current = cue
    const visible = cue && (settings.operationHints || cue.kind === 'blocked')
    const line = visible ? cue.title + t('。', '. ') + cue.detail : ''
    if (said !== line) {
      if (line || hint.textContent === said) hint.textContent = line
      said = line
    }
    if (!cue) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const top = cue.key.startsWith('usb:')
      ? w < 1030
        ? s.installation && 'plate' in s.installation && s.installation.plate
          ? 102
          : 68
        : 18
      : s.captured || s.wizard || s.installation || s.hidden
        ? 14
        : Math.max(68, toolbarBottom + 10)
    const bottom = s.installation ? 146 : 28
    const card = visible
      ? paint.caption(cue, w, h, top, cue.target === 'screen' ? displayBounds(w, h) : undefined)
      : undefined
    if (!settings.directionHints || (!cue.target && !cue.point) || view.transitioning) return
    const projection = project(cue, w, h, Math.max(28, top + 20), bottom)
    if (!projection) return
    const remaining = started + 3000 - now
    if (remaining > 0) {
      delay ??= window.setTimeout(
        () => {
          delay = undefined
          draw()
        },
        Math.ceil(remaining) + 1,
      )
      return
    }
    if (
      card &&
      projection.x >= card.x - 20 &&
      projection.x < card.x + card.width + 20 &&
      projection.y >= card.y - 20 &&
      projection.y < card.y + card.height + 20
    )
      projection.y = card.y + card.height + 23
    if (touch.matches && projection.x < 160 && projection.y > h - 170) projection.y = h - 170
    arrow = projection
    paint.direction(arrow, w, h)
  }
  return {
    sounds,
    setInteraction,
    clearScreen,
    sync,
    render,
    handles,
    get current() {
      return current
    },
    get arrow() {
      return arrow
    },
    get chimes() {
      return sounds.count
    },
  }
}
