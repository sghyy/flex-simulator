import { MathUtils, Vector3, type Scene, type Box3, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { ReplayPresentation, PresentationFrame } from '../flex/playback/observers.ts'
import type { viewController } from './camera.ts'
import { frameScreen } from './replayScreen.ts'
import { corner, detailView, type DetailFrame } from './replayDetail.ts'
import { anchor, framing } from './replayFraming.ts'
import { replayLabel, describeLabel } from './replayLabel.ts'

const modes = ['auto', 'robot', 'deck', 'pipette', 'gripper', 'module', 'target', 'onboard', 'top', 'front', 'left', 'right'] as const
export type DirectorMode = typeof modes[number]
type Host = {
  port: ReplayPresentation
  view: Pick<ReturnType<typeof viewController>, 'bookmark' | 'halt' | 'controls'>
  canvas: Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight'>
  camera: PerspectiveCamera
  screenPoint?(x:number,y:number):Vector3
  compact?():boolean
  onboard?(): PerspectiveCamera
  onboardZoom?(): number
  viewer?:boolean
  hardware?():Box3[]
  detailAllowed?():boolean
  unobstructed?(): boolean
  invalidate(): void
  changed(): void
  diagnostics(): boolean
  name?(part: string): string
  toWorld?(local: Vector3): Vector3
}
type Target = { id: string; point: Vector3; well?: string }
type Pose = { eye: Vector3; focus: Vector3; zoom: number }
type Transition = { from: Pose; start?: number }
const center = new Vector3(.232, .225, -.207)
// Fixed views look through a section plane just inside the enclosure.
// Distances use the same local origin as the device, in scene metres.
const distanceToSection = 3.2
const sections = {
  top:   { axis:new Vector3(0,1,0), depth:.145, width:.86, height:.61 },
  front: { axis:new Vector3(0,0,1), depth:.254, width:.86, height:.465 },
  left:  { axis:new Vector3(-1,0,0), depth:.407, width:.65, height:.465 },
  right: { axis:new Vector3(1,0,0), depth:.407, width:.65, height:.465 },
}
function section(which:DirectorMode) {
  return which in sections ? sections[which as keyof typeof sections] : undefined
}
const toolbarPx = 58, timelinePx = 158
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

// Only blend between two director shots. The roaming or orbit view can be
// behind the cabinet, or facing away from it, so it is never a travel endpoint.
function blend(from: Pose, to: Pose, fraction: number): Pose {
  return { eye: from.eye.clone().lerp(to.eye, fraction), focus: from.focus.clone().lerp(to.focus, fraction),
    zoom: MathUtils.lerp(from.zoom, to.zoom, fraction) }
}
function settled(a: Pose, b: Pose) {
  return a.eye.distanceToSquared(b.eye) < 1e-10 && a.focus.distanceToSquared(b.focus) < 1e-10 &&
    Math.abs(a.zoom - b.zoom) < 1e-5
}

/** Borrow the render camera only. Neither the operator's view index and walking
 * constraints nor the recording's time and attachments belong to this observer. */
export function replayDirector(host: Host) {
  const { camera, view, port, canvas } = host
  let mode: DirectorMode = 'auto', info = false, highlight = false, fallback = false
  let frame: PresentationFrame | undefined, target: Target | undefined
  let label: ReturnType<typeof replayLabel> | undefined
  let marked: string | undefined, disposed = false
  let restore: (() => void) | undefined
  let lens: PerspectiveCamera | undefined
  let screenHit: ReturnType<typeof frameScreen> | undefined
  const focused = () => !!(restore && frame?.prompt && host.screenPoint)
  let detail:ReturnType<typeof detailView>|undefined, inset:DetailFrame|undefined
  let alert:{step:number;id:string;since:number}|undefined
  function resetDetail() {
    alert=inset=undefined
    detail?.reset()
  }
  let cut = true
  let lastSeen=-Infinity
  let planner:ReturnType<typeof framing>|undefined
  let plan: {focus:Vector3; space:ReturnType<PresentationFrame['query']['spaceAt']>} | undefined
  let context: { action: PresentationFrame['action']; subject: PresentationFrame['action'] } | undefined
  let transition: Transition | undefined, previous = 0
  const current = (): Pose => ({ eye: camera.position.clone(), focus: view.controls.target.clone(), zoom: camera.zoom })
  const world = (p: Vector3) => host.toWorld?.(p) ?? p

  function available(which: DirectorMode) {
    if (disposed || !restore || !modes.includes(which)) return false
    const q = frame?.query
    if (!q) return false
    if (which === 'onboard') return !!host.onboard
    if (section(which)) return !!host.viewer
    if (which === 'pipette') return !!(q.getHardwareId('left') || q.getHardwareId('right'))
    if (which === 'gripper') return !!q.getHardwareId('extension')
    if (which === 'module') return q.moduleIds.length > 0
    return true
  }
  function mark(id?: string) {
    if (marked === id) return
    // Remember the request even when a projected mesh is unavailable. Each
    // highlight attempt invalidates a frame, so retrying at rest would loop.
    marked = id
    port.highlight(id)
  }
  function enter() {
    if (disposed || restore || !frame) return
    view.halt()
    const back = view.bookmark()
    const oldWindow = camera.view && { ...camera.view }
    restore = () => {
      camera.view = oldWindow
      back()
    }
    mode = 'auto'
    info = !!host.viewer
    cut = true
    host.changed()
    host.invalidate()
  }
  function leave() {
    if (!restore) return
    const back = restore
    restore = undefined
    resetDetail()
    planner = plan = undefined
    screenHit = undefined
    lens = undefined
    transition = target = context = undefined
    info = highlight = fallback = false
    mode = 'auto'
    mark()
    label?.hide()
    back()
    host.changed()
    host.invalidate()
  }
  const detach = port.observe(next => {
    if (next.reason === 'exit' || next.reason === 'error') {
      frame = undefined
      leave()
      return
    }
    // Keep observing while hidden so re-entry works even on a paused frame.
    if (next.reason === 'seek' || frame?.query !== next.query ||
      (next.reason==='tick' && (next.reversed ? next.timeMs>frame.timeMs : next.timeMs<frame.timeMs))) cut = true
    frame = next
  })

  function choose(next: DirectorMode) {
    if (focused() || next === mode || !available(next)) return
    // Cut when the near plane or up direction changes. Blending opposite
    // views would take the eye through the center of the machine.
    if (next === 'onboard' || mode === 'onboard' || section(next) || section(mode)) {
      if (next === 'onboard') lens ??= host.onboard!()
      transition = undefined
      fallback = false
      cut = true
    }
    resetDetail()
    planner = plan = undefined
    lastSeen=-Infinity
    mode = next
    if (!cut) transition = { from: current() }
    host.changed()
    host.invalidate()
  }

  function shot(focus: Vector3, delta: Vector3, framing: number): Pose {
    const height = Math.max(1, canvas.clientHeight)
    const vertical = MathUtils.clamp((1 - (toolbarPx + timelinePx) / height) / .8, .34, 1)
    const zoom = Math.min(vertical, camera.aspect / framing)
    return { eye: focus.clone().add(delta), focus, zoom }
  }
  function overview(deck: boolean, tall: boolean): Pose {
    if (!deck) return shot(world(center.clone()), new Vector3(-1.06, .685, 2.22), .962)
    return tall
      ? shot(world(new Vector3(.218, .067, -.216)), new Vector3(.025, .52, .81), 1.59)
      : shot(world(new Vector3(.229, .002, -.212)), new Vector3(.06, .521, .77), 1.59)
  }
  // Waits have no target of their own. Keep the preceding point of interest,
  // including on a direct seek, with a one-step cache for prolonged waits.
  function pointOfInterest({query, action}: PresentationFrame) {
    if (context?.action === action) return context.subject
    let subject = action
    while (subject.route === 'clock' || subject.route === 'metadata' || subject.route === 'annotation') {
      const prior = query.getAction(subject.step - 1)
      if (!prior) break
      subject = prior
    }
    context = {action, subject}
    return subject
  }
  function follow(f: PresentationFrame, t: number) {
    const { query, timeMs } = f
    const action = pointOfInterest(f)
    const left = query.getHardwareId('left'), right = query.getHardwareId('right')
    const gripper = query.getHardwareId('extension')
    const pipette = action.actor && action.actor === right ? right : left ?? right
    let space: ReturnType<typeof query.spaceAt> | undefined
    const spatial = () => space ??= query.spaceAt(timeMs)
    function moduleId() {
      const modules = query.moduleIds
      const direct = action.objects.find(id => modules.includes(id))
      if (direct || modules.length < 2) return direct ?? modules[0]
      // A nested carrier may have more than one ancestor before the module.
      const ancestors = new Set<string>()
      for (let id = action.subject; id && !ancestors.has(id); id = spatial().getInstance(id)?.parent) {
        if (modules.includes(id)) return id
        ancestors.add(id)
      }
      return modules[0]
    }
    function locate(id?: string, site?:string): Target | undefined {
      if (!id) return
      const well = site ?? (id === action.subject ? action.well : undefined)
      if (id === gripper || id === left || id === right) {
        const point = anchor(spatial(),id,id===gripper,world)
        if (point) return {id,point}
      }
      const opening = well ? port.locate(id, well) : undefined
      const p = opening ?? port.locate(id)
      if (p) return { id, point: new Vector3(p.x, p.y, p.z), well: opening ? well : undefined }
    }

    // An explicit tracking shot stays on that instrument even when another
    // object acts. Auto follows the actor on travel and the recorded subject
    // at contact. All choices derive from the sampled frame, never prior seeks.
    const travelling = action === f.action && /^(approach|xy|direct|lift|withdraw|retract|rise|up)$/.test(f.phase?.kind ?? '')
    const primary = mode === 'pipette' ? pipette : mode === 'gripper' ? gripper :
      mode === 'module' ? moduleId() :
      mode === 'auto' && travelling ? action.actor ?? action.subject : action.subject
    target = locate(primary)
    if (!target && mode === 'auto' && primary !== action.subject) target = locate(action.subject)
    if (!target && mode !== 'pipette' && mode !== 'gripper' && mode !== 'module' && primary !== action.actor)
      target = locate(action.actor)

    plan = undefined
    if (cut) { planner = undefined; resetDetail() }
    let subjects:Vector3[]=[]
    let warningFocus:Vector3|undefined, warningId:string|undefined, error=false
    if (host.viewer && mode==='auto' && host.diagnostics()) {
      const warnings=query.getDiagnostics(timeMs).filter(d=>d.step===f.action.step &&
        (d.severity==='warning' || d.severity==='error'))
      const warning=warnings.find(d=>d.severity==='error') ?? warnings[0]
      warningId=warning?.subject ?? (f.action.issue ? f.action.subject : undefined)
      const spot=warningId ? locate(warningId,warning?.well) : undefined
      if (spot) {
        error=!!f.action.issue || warning?.severity==='error'
        if (alert?.id!==spot.id || alert.step!==f.action.step) {
          resetDetail()
          alert={id:spot.id,step:f.action.step,since:t}
        }
        if (!f.playing || t-alert.since>=150) {
          warningFocus=spot.point
          target ??= spot
        }
      } else resetDetail()
    }
    if (host.viewer && mode==='auto' && target && typeof spatial().ids==='function') {
      planner ??= framing(world)
      const other = target.id===action.actor ? action.subject : action.actor
      const companion = other && other!==target.id ? locate(other) : undefined
      subjects = companion ? [target.point,companion.point] : [target.point]
      if (warningFocus && !subjects.some(v=>v.equals(warningFocus!))) subjects.push(warningFocus)
      const focus=planner.aim(f,t,subjects,Math.max(1,canvas.clientHeight),!!warningFocus)
      plan={focus,space:spatial()}
    }
    animate(t, f)
    mark(highlight ? target?.id : undefined)
    if (info && target && !host.unobstructed?.()) {
      label ??= replayLabel()
      const content = describeLabel(f, target, spatial().getInstance(target.id), host.diagnostics(), host.name)
      label.show(camera, canvas, target.point, content, subjects[1])
    } else label?.hide()

    // Use the warning's own location, never an unrelated previous contact.
    // A transient notice should not flash a secondary view over the action.
    if (!plan || !host.diagnostics()) return resetDetail()
    const id=warningId, focus=warningFocus
    if (!id || !focus || !info || host.unobstructed?.() || host.detailAllowed?.()===false) {
      inset=undefined
      detail?.reset()
      return
    }
    const rect = corner(canvas.clientWidth,canvas.clientHeight,subjects,camera,label?.bounds)
    inset = rect ? {focus,id,rect,time:t,step:f.action.step,error} : undefined
  }

  function destination(f: PresentationFrame, t:number): Pose {
    const plane = section(mode)
    if (plane) {
      const focus = world(new Vector3(.232,.178,-.232))
      const h = Math.max(1,canvas.clientHeight)
      const space = host.unobstructed?.() ? .96 : Math.max(.15,1-(toolbarPx+timelinePx)/h)
      // Fit the nearest visible face too. A long lens keeps the deck grid
      // readable without changing the projection type used by the depth pass.
      const span = 2*(distanceToSection-plane.depth)*Math.tan(MathUtils.degToRad(camera.fov/2))
      const zoom = span*Math.min(space/plane.height,camera.aspect*.96/plane.width)
      return {focus,eye:focus.clone().addScaledVector(plane.axis,distanceToSection),zoom}
    }
    const track = mode !== 'robot' && mode !== 'deck'
    const missing = track && !target
    if (cut) lastSeen=-Infinity
    if (plan) lastSeen=t
    // Keep the master shot through short gaps in the recorded identities.
    if (missing && mode==='auto' && host.viewer && f.playing && t-lastSeen<2100) return current()
    if (missing !== fallback) { fallback = missing; host.changed() }
    if (!track || !target) {
      const wide=overview(mode !== 'robot', f.query.getHardwarePart('B1') === 'cycler')
      if (host.viewer && mode==='auto') {
        const lens=shot(wide.focus,new Vector3(),1.15).zoom*.8
        const scale=lens/wide.zoom
        wide.eye.lerp(wide.focus,1-scale)
        wide.zoom*=scale
      }
      return wide
    }
    const focus = plan?.focus ?? target.point.clone()
    const automatic = host.viewer && mode === 'auto'
    if (automatic && !cut && !transition) {
      // Keep the label on the true target. Small reversals inside this region
      // do not need a pan. Beyond it, move just enough to follow the subject.
      const aim = view.controls.target
      const radius = MathUtils.clamp(camera.position.distanceTo(aim)*.045,.018,.035)
      const displacement = aim.distanceTo(focus)
      if (displacement <= radius) focus.copy(aim)
      else focus.lerp(aim,radius/displacement)
    }
    const origin = world(new Vector3())
    const along = focus.x - origin.x - center.x
    // The display housing begins at x=.434, y=.267 and extends to z=.099
    // on the front window. Look through the pane to its left, including at
    // the parked rear-right anchor. Only the eye moves, never the subject.
    const right = MathUtils.smoothstep(along, .075, .31)
    const grip = mode === 'gripper', tool = mode === 'pipette'
    const offsetX = grip ? -.186 - along * .92 : tool ? -.14 - along * .84 : .045 - along * .88 - right * .22
    const rise = (grip ? .183 : tool ? .107 : .222) * (1 - .36 * right)
    const module = f.query.moduleIds.includes(target.id)
    const distance = Math.max(grip ? .628 : module ? .71 : .52, origin.z + .29 - focus.z)
    const pose = shot(focus, new Vector3(offsetX, rise, distance), grip ? 1.19 : tool ? 1.16 : module && !plan ? 1.25 : 1.15)
    if (automatic) pose.zoom *= .8
    if (plan) planner!.plan(pose,f,t,plan.space,origin,camera,cut,host.hardware)
    return pose
  }
  function apply(pose: Pose) {
    camera.position.copy(pose.eye)
    view.controls.target.copy(pose.focus)
    if (mode === 'top') {
      // Keep the front edge at the bottom, without changing the orbit's up vector.
      const up = camera.up.clone()
      camera.up.set(0,0,-1)
      camera.lookAt(pose.focus)
      camera.up.copy(up)
    } else camera.lookAt(pose.focus)
    if (camera.zoom !== pose.zoom) {
      camera.zoom = pose.zoom
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    view.controls.dispatchEvent({ type: 'change' })
  }
  function animate(t: number, f: PresentationFrame) {
    if (mode === 'onboard' && lens) {
      // Match the device preview's vertical FOV and roll. Keep the main
      // camera's up vector intact for orbit controls and the next shot.
      const zoom = Math.tan(MathUtils.degToRad(camera.fov / 2)) /
        Math.tan(MathUtils.degToRad(lens.fov / 2)) * Math.min(1, camera.aspect / lens.aspect) * (host.onboardZoom?.() ?? 1)
      if (cut || !camera.position.equals(lens.position) || !camera.quaternion.equals(lens.quaternion) || camera.zoom !== zoom) {
        camera.position.copy(lens.position)
        camera.quaternion.copy(lens.quaternion)
        lens.getWorldDirection(view.controls.target).add(lens.position)
        camera.zoom = zoom
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        view.controls.dispatchEvent({ type: 'change' })
      }
      cut = false
      return
    }
    const goal = destination(f,t)
    let next = goal
    if (!cut && !reduced()) {
      if (transition) {
        transition.start ??= t
        const fraction = MathUtils.smoothstep(t - transition.start, 0, 560)
        if (fraction < 1) next = blend(transition.from, goal, fraction)
      } else {
        const now = current()
        if (!settled(now, goal)) {
          // Follow small motions closely, ease into a distant new subject.
          const span = MathUtils.smoothstep(now.focus.distanceTo(goal.focus), .035, .25)
          const tau = host.viewer && mode==='auto' ? MathUtils.lerp(125,210,span) : MathUtils.lerp(62,175,span)
          const elapsed = MathUtils.clamp(t - previous,1,64)
          const fraction=1-Math.exp(-elapsed/tau)
          next = blend(now,goal,fraction)
          if (plan) {
            const distance=MathUtils.lerp(now.eye.distanceTo(now.focus),goal.eye.distanceTo(goal.focus),fraction)
            next.eye.sub(next.focus).setLength(distance).add(next.focus)
          }
          // Release a wider framing slowly across closely spaced movements.
          if (plan && goal.zoom>now.zoom)
            next.zoom=MathUtils.lerp(now.zoom,goal.zoom,1-Math.exp(-elapsed/620))
        }
      }
    }
    cut = false
    previous = t
    if (next === goal || settled(next, goal)) {
      transition = undefined
      next = goal
    } else host.invalidate()
    if (plan && !transition) planner!.protect(next,camera)
    if (!camera.position.equals(next.eye) || !view.controls.target.equals(next.focus) || camera.zoom !== next.zoom)
      apply(next)
  }
  function tick(t: number) {
    if (!frame || !restore || disposed) return
    // Center the optical axis in the unobstructed area. Keep the camera's
    // actual look-at point on the recorded object, including after a resize.
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight)
    if (frame.prompt && host.screenPoint) {
      if (!screenHit) {
        resetDetail()
        planner = plan = target = transition = undefined
        label?.hide()
        mark()
        cut = true
      }
      screenHit=frameScreen(camera,view.controls.target,host.screenPoint,w,h,!!host.compact?.())
      return
    }
    screenHit=undefined
    const shift = mode === 'onboard' || (section(mode) && host.unobstructed?.()) ? 0 : Math.min((timelinePx - toolbarPx) / 2, h * .14)
    const window = camera.view
    if (!window?.enabled || window.fullWidth !== w || window.fullHeight !== h || window.offsetX !== 0 || window.offsetY !== shift)
      camera.setViewOffset(w, h, 0, shift, w, h)
    if (!info && !highlight && (mode === 'robot' || mode === 'deck' || mode === 'onboard' || section(mode))) {
      target = undefined
      animate(t, frame)
      return
    }
    follow(frame, t)
  }
  return Object.freeze({
    enter, leave, choose, available, tick,
    renderDetail(renderer:WebGLRenderer,scene:Scene) {
      if (!inset) return
      detail ??= detailView()
      detail.render(renderer,scene,inset,canvas.clientWidth,canvas.clientHeight)
    },
    get inset(){return !!inset},
    render(renderer: WebGLRenderer) { label?.render(renderer) },
    get shot(){return plan ? planner?.shot : undefined},
    get angle() { return planner?.angle ?? 'front' },
    get mode() { return mode }, get active() { return !!restore },
    get focused(){return focused()},
    screenAt(x:number,y:number){return focused() ? screenHit?.(x,y) : undefined},
    get sectionNear() {
      if (focused()) return .007
      const plane = section(mode)
      return plane ? distanceToSection-plane.depth : undefined
    },
    get selected() { return target?.id }, get fallback() { return fallback },
    get info() { return info }, get highlight() { return highlight },
    get caption() { return label?.caption },
    setInfo(on: boolean) {
      if (disposed || !restore || info === on) return
      info = on
      if (!on) {label?.hide(); resetDetail()}
      host.changed()
      host.invalidate()
    },
    setHighlight(on: boolean) {
      if (disposed || !restore || highlight === on) return
      highlight = on
      if (!on) mark()
      host.changed()
      host.invalidate()
    },
    dispose() {
      if (disposed) return
      disposed = true
      detach()
      leave()
      frame = undefined
      label?.dispose()
      detail?.dispose()
    },
  })
}
export type ReplayDirector = ReturnType<typeof replayDirector>
