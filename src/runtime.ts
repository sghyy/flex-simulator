import { inFullscreen } from './ui/fullscreen.ts'
import { createDisplayZoom } from './ui/displayZoom'
import { createScreen } from './flex/display/screen.ts'
import { interaction, displayedAssembly } from './ui/interaction.ts'
import { partName } from './ui/sceneText.ts'
import { imageGains, panelKey } from './flex/display/panelPreferences.ts'
import { deckControls } from './app/deckCamera.ts'
import { deckAspect, deckPreviewCamera, renderDeckPreview } from './flex/visual/deckPreview'
import { createDevice } from './app/device'
import { createBench } from './world/bench'
import { restoreSnapshot, sample } from './bench/stock'
import { createPreferences, type resolveGeneral } from './settings'
import { presetLabel } from './graphics/labels'
import { frameMeter } from './ui/frameMeter'
import { locale, setLocale, t, type Locale } from './i18n'
import { frameGate } from './graphics/timing'
import { session, profile, modeTitle } from './app/session'
import { stopSceneLoading } from './app/scenes'
import { bindPause } from './app/pause'
import type { Effective } from './graphics/settings'
import { depthPass } from './world/depth'
import { createShowroomThumbnails, webThumbnails } from './ui/showroomThumbnails'
import { makeHud, type Menu } from './ui/hud'
import { operatorGuide } from './world/installationCamera'
import { operatorHands } from './world/operatorHands'
import { mouseLook } from './ui/mouseLook'
import { commands, listen } from './ui/input'
import * as T from 'three'
import { handwork, type Handwork } from './world/handwork'
import { makeStudio } from './world/studio'
import { roomArrival } from './world/arrival'
import { benchCamera, viewController } from './world/camera'
import { change, openingAssembly } from './flex/runtime/assembly'
import { buildMachine } from './flex/visual/machine'
import { connectRuntime } from './flex/visual/connectRuntime'
import { connectInstallation } from './installation'
import { operatorControls } from './manualSequence'

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!
const loading = document.querySelector<HTMLDivElement>('#load')!
const status = document.querySelector<HTMLDivElement>('#status')!
const bar = document.querySelector('progress')!
const stage = document.getElementById('phase')!
const amount = document.getElementById('amount')!
// Values are local to a measurable task. The byte total never estimates GPU work.
function phase(index: number, label: string, done?: number, total?: number, detail = '') {
  stage.textContent = session ? '0' + (index+1) + '/06' : '0' + index + '/04'
  if (status.textContent !== label) status.textContent = label
  amount.textContent = detail
  if (done !== undefined && total && total >= done) {
    bar.max = total
    bar.value = done
    if (!detail) amount.textContent = Math.floor(100 * done / total) + '%'
  } else bar.removeAttribute('value')
}
function localizePage(language: Locale, enabled: boolean) {
  setLocale(language)
  document.documentElement.lang = language
  document.title = t('Flex Simulator · 三维模拟器', 'Flex Simulator · 3D simulator')
  bar.ariaLabel = t('场景准备进度', 'Scene loading progress')
  document.getElementById('actions')!.ariaLabel = t('场景操作', 'Scene controls')
  document.getElementById('retry')!.textContent = t('重新加载', 'Reload')
  const shortcut = enabled && !session ? t('G 图形设置，', 'G for graphics, ') : ''
  if (session) {
    canvas.ariaLabel = {
      show:t('展厅。拖动旋转，滚轮缩放，C 打开配置，5 切换机内摄像头，Esc 返回或暂停。','Showroom. Drag to orbit, scroll to zoom, C for setup, 5 for onboard camera, Esc to return or pause.'),
      lab:t('实验室。WASD 移动，4 接近屏幕，Esc 释放鼠标或暂停。','Laboratory. WASD to walk, 4 for screen, Esc to release the pointer or pause.'),
      replay:t('协议回放。空格播放或暂停，H 显示或隐藏控制。','Protocol Replay. Space to play or pause, H to show or hide controls.'),
    }[session.mode]
    document.title = 'Flex Simulator · ' + modeTitle(session.mode)
    return
  }
  canvas.ariaLabel = t(
    'Flex 三维预览。展厅拖动旋转，C 配置。实验室 WASD 移动，Shift 快走，K 查看双手，V 接管鼠标，Esc 释放，4 看屏或返回。数字 1 至 4 切换设备机位，5 工作台分区图，6 查看台前，I 打开工作台清单，B 切换分区标记，E 切换展厅和实验室，' +
      shortcut +
      'O 开合舱门，H 隐藏工具，Esc 返回。',
    'Flex 3D view. Showroom: drag to orbit, C for setup. Lab: WASD to walk, Shift to walk faster, T to find tools, K to view hands or inspect a held tool, V for mouse look, Esc for cursor, 4 for screen or return. Press 1 to 4 for cameras, 5 for the workbench map, 6 for the front view, I for inventory, B for zone markings, E to switch modes, ' +
      shortcut +
      'O for the door, H to hide controls, Esc to return.',
  )
}
localizePage(locale(), false)
function fail(error: unknown) {
  stopSceneLoading()
  console.error(error)
  const fallback = t(
    '加载失败。请检查 WebGL 2 和模型文件。',
    'Loading failed. Check WebGL 2 and the local assets.',
  )
  status.textContent =
    error instanceof Error &&
    (document.documentElement.lang === 'zh-CN' || !/[\u4e00-\u9fff]/.test(error.message))
      ? error.message
      : fallback
  loading.hidden = false
  loading.classList.remove('done')
  bar.hidden = true
  stage.hidden = amount.hidden = true
  document.querySelector<HTMLButtonElement>('#retry')!.hidden = false
}

async function start() {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true })
  if (!context)
    throw new Error(
      t(
        '当前浏览器未提供 WebGL 2，请检查硬件加速设置。',
        'WebGL 2 is unavailable. Check hardware acceleration.',
      ),
    )
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: false, antialias: true })
  renderer.transmissionResolutionScale = .5
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  renderer.autoClear = false
  const camera = new T.PerspectiveCamera(32, 1, 0.007, 18)
  camera.layers.enable(1)
  const scene = new T.Scene()
  const pass = depthPass(renderer)
  renderer.info.autoReset = false
  const fps = frameMeter(document.getElementById('fps')!)
  let showFps = true, detailed = false
  const describeFrame = () => {
    const e = graphics.getEffectiveSettings()
    const { triangles, draws } = graphics.metrics
    return '\n' + presetLabel(e.preset) + ' · ' + e.width + ' × ' + e.height + ' · ' + e.scale + '%'
      + '\n' + triangles.toLocaleString(locale()) + t(' 三角面 · ', ' tris · ') + draws + t(' 次绘制',' draws')
  }
  function advise() {
    const note = document.createElement('div')
    note.role = 'status'
    note.id = 'quality-advice'
    note.textContent = viewer ? t('帧率持续偏低，可在时间轴旁降低回放画质。','Low frame rate. Try a lower playback quality on the timeline.') : t('帧率持续偏低。可在设置 → 图形中降低画质。','Low frame rate. Try a lower preset in Settings → Graphics.')
    document.body.append(note)
    setTimeout(() => note.remove(), 7000)
  }
  function dispose() {
    ready = false
    window.removeEventListener('storage',syncCamera)
    paint?.dispose()
    look?.dispose()
    display.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  let paused = false
  let ready = false,
    scheduled = false,
    dirty = true,
    frames = 0
  function invalidate() {
    dirty = true
    schedule()
  }
  function schedule() {
    if (paused || !ready || scheduled || document.hidden) return
    scheduled = true
    requestAnimationFrame(frame)
  }
  const entry = roomArrival(camera, invalidate, (ambient, cabin) => {
    studio.setEntrance(ambient, cabin)
    machine.setEntranceLight(cabin)
  })
  function waitingForUser() {
    return menu.playback?.onboard.run()?.status === 'waiting'
  }
  async function enterRoom() {
    const replay = session?.mode === 'replay'
    if (!ready || (!replay && (menu.index >= 3 || menu.director?.active)) || waitingForUser()) return
    clearObservationInputs()
    await entry.start(menu.environment, replay || !!menu.playback?.active, replay)
    view.halt()
    invalidate()
  }
  const viewer = session?.mode === 'replay' ? await import('./app/replay.ts') : undefined
  const look = viewer?.appearance()
  const gallery = session?.mode === 'show' ? await import('./ui/showroom.ts') : undefined
  let showLens:T.PerspectiveCamera|undefined
  let showroom: ReturnType<NonNullable<typeof gallery>['mountShowroom']> | undefined
  let configuring: import('./world/camera.ts').ProductView | undefined
  let displayZoom: ReturnType<typeof createDisplayZoom> | undefined
  let work: Handwork | undefined
  const view = viewController(camera, canvas, invalidate, () =>
    (menu.playback?.query ? menu.playback.query.getHardwarePart('B1') : menu.state.B1?.part) === 'cycler')
  let moved = false,
    lastMotion = 0,
    lastReadout = 0,
    motionCount = 0,
    elapsed = 0
  let limit = 0
  const permit = frameGate()
  view.controls.addEventListener('change', () => {
    moved = true
  })
  // The framebuffer is transient. Copy only a requested frame, before the HUD.
  function frame(t: number) {
    scheduled = false
    if (paused || !ready || document.hidden) return
    if (!permit(t, limit)) {
      schedule()
      return
    }
    if (menu.wizard !== !!machine.screen.instrumentStep) update()
    work?.resetCamera()
    if (menu.playback?.active) {
      menu.playback.tick(t)
    } else {
      installation.tick(t)
      runtime.tick(t)
    }
    graphics.setInstalling(!!menu.installation)
    showroom?.tick(t)
    if (view.animate(t, installation.suspendWalk)) invalidate()
    menu.director?.tick(t)
    displayZoom?.sync()
    if (!menu.playback?.active) work?.tick(t, installation.transfer)
    const arriving = entry.active
    if (arriving && waitingForUser()) entry.finish()
    const glance = entry.apply(t, view.controls.target, bodyVisible)
    try {
      hands.tick(t, !menu.director?.active && menu.environment === 'lab' && (!menu.switching || arriving) && menu.index < benchCamera,
        installation.suspendWalk, glance)
      if (!menu.playback?.active) work?.renderDriver()
      renderer.info.reset()
      const focus = camera.position.distanceTo(view.controls.target)
      // More depth precision at normal viewing distances separates coplanar
      // transfers from their carriers. Retain the close limit inside the case.
      const near = menu.director?.sectionNear ??
        (menu.director?.mode === 'onboard' ? .009 : T.MathUtils.clamp((focus - 0.97) * 0.16, 0.007, 0.16))
      if (near !== camera.near) {
        camera.near = near
        camera.updateProjectionMatrix()
      }
      if(!look || look.value.style==='original')machine.projectLabware(scene, renderer)
      const settings=display.preferences.data
      const sensor=showLens || (menu.director?.mode==='onboard' && !menu.director.focused)
        ? {gains:imageGains(settings),aspect:deckAspect} : undefined
      if(showLens){
        // Keep the product orbit untouched. A single render replaces the
        // outside view and a fixed 16:9 gate matches the device preview.
        const zoom=settings.zoom*Math.min(1,camera.aspect/deckAspect)
        if(showLens.aspect!==camera.aspect || showLens.zoom!==zoom){
          showLens.aspect=camera.aspect
          showLens.zoom=zoom
          showLens.updateProjectionMatrix()
        }
      }
      if (showroom?.needsSheet() && !view.transitioning) {
        // Frame the entire instrument independently of the editor rail. Use
        // the existing pass and restore its buffer before presenting the UI.
        const size = renderer.getSize(new T.Vector2())
        const ratio = renderer.getPixelRatio()
        const lens = camera.clone()
        // Reserve headroom for the optional filter while keeping the
        // tabletop lettering below the lower edge of the picture.
        const height = menu.state.roof ? 1200 : 1104
        lens.zoom = 1164 / height
        lens.setViewOffset(1440,height,0,548-height/2,1440,height)
        try {
          renderer.setDrawingBufferSize(1440,height,1)
          pass.render(scene,lens,true,focus)
          showroom.afterRender(false)
        } catch {
          showroom.photoFailed()
        } finally {
          renderer.setDrawingBufferSize(size.x,size.y,ratio)
          dirty = true
        }
      }
      if(look)look.render(machine.root,look.value,()=>{
        pass.render(scene,camera,dirty,focus,sensor)
        menu.director?.renderDetail(renderer,scene)
      })
      else pass.render(scene,showLens??camera,dirty,focus,sensor)
      showroom?.afterRender(view.transitioning)
      menu.director?.render(renderer)
    } finally {
      entry.restore()
    }
    dirty = false
    if ((moved || menu.playback?.current?.clock.playing) && !arriving &&
        (!menu.busy || menu.playback?.current) && !menu.playback?.loading &&
        !menu.switching && !menu.settingsPage && !menu.installation && !menu.wizard) {
      const gap = t - lastMotion
      const metrics = graphics.metrics
      if (lastMotion && gap > 0 && gap < 500) {
        motionCount++
        elapsed += gap
        if (motionCount >= 5) {
          metrics.fps = Math.round((1000 * motionCount) / elapsed)
          metrics.ms = +(elapsed / motionCount).toFixed(1)
          motionCount = elapsed = 0
        }
        // Use the very next scheduled browser callback to measure draw
        // pressure. Slow wheel events alone must not select a lower tier.
        requestAnimationFrame((end) => {
          if (ready && !paused && !document.hidden && !menu.switching && !menu.installation &&
              (!menu.busy || menu.playback?.current) && graphics.sample(end - t)) advise()
        })
      } else {
        elapsed = motionCount = 0
        graphics.sample(0)
      }
      lastMotion = t
    } else if (lastMotion) {
      lastMotion = elapsed = motionCount = 0
      graphics.sample(0)
    }
    if (renderer.info.render.triangles > 10) {
      graphics.metrics.draws = renderer.info.render.calls
      graphics.metrics.triangles = renderer.info.render.triangles
    }
    if (moved && menu.tray?.mode === 'item') hud.update(menu)
    if (menu.settingsPage === 'graphics' && (lastReadout === 0 || (moved && t - lastReadout > 320))) {
      lastReadout = t
      hud.update(menu)
    }
    moved = false
    if (!arriving) {
      hud.render()
    }
    fps.sample(performance.now(), showFps && !arriving && !menu.hidden && !menu.switching &&
      !menu.settingsPage && !menu.selected && !menu.tray && !menu.installation && !menu.wizard &&
      !viewer && !menu.playback?.controlsVisible, detailed ? describeFrame : undefined)
    frames++
  }
  function viewport() {
    return { width: canvas.clientWidth, height: canvas.clientHeight, dpr: window.devicePixelRatio || 1 }
  }
  function capabilities() {
    const gl = renderer.getContext()
    const maxSize = Math.min(
      renderer.capabilities.maxTextureSize,
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
      ...gl.getParameter(gl.MAX_VIEWPORT_DIMS),
    )
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    return {
      ...pass.caps,
      nativeSamples: Number(gl.getParameter(gl.SAMPLES)) || 0,
      maxSize,
      maxAnisotropy: Math.max(1, renderer.capabilities.getMaxAnisotropy()),
      limited:
        (memory !== undefined && memory <= 4) ||
        (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4),
    }
  }
  function applyQuality(q: Effective) {
    const { width, height } = viewport()
    limit = q.fps
    if (bench.setPeripherals(q.peripherals)) renderer.shadowMap.needsUpdate = true
    pass.configure(q)
    studio.configure(q)
    machine.configureFinish(q)
    if (!width || !height) return
    lastReadout = 0
    if (
      renderer.getPixelRatio() !== q.pixelRatio ||
      canvas.width !== Math.floor(width * q.pixelRatio) ||
      canvas.height !== Math.floor(height * q.pixelRatio)
    ) {
      renderer.setDrawingBufferSize(width, height, q.pixelRatio)
      renderer.setViewport(0, 0, width, height)
    }
    hud.update(menu)
    invalidate()
  }
  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    frameView()
    graphics.resize(viewport())
    if (ready && !displayZoom?.open && !entry.active) guide.reframe()
  }
  const studio = makeStudio(scene, renderer, viewer?.replaySet)
  const display = createScreen()
  const machine = buildMachine(invalidate, async (candidate) => {
    if (ready) await pass.prepare(scene, camera, candidate)
  }, display)
  scene.add(machine.root)
  const bench = createBench(scene, renderer, machine, !!viewer)
  const menu: Menu = {
    mode: session?.mode,
    settingsPage: null,
    captured: false,
    wizard: false,
    page: 0,
    canUndo: false,
    canRedo: false,
    stock: [],
    tray: null,
    state: openingAssembly(),
    index: 0,
    environment: 'show',
    switching: false,
    selected: null,
    moving: false,
    open: false,
    pending: undefined,
    hidden: false,
    zones: false,
    message: '',
    busy: false,
  }
  let last: string | null = null
  function frameView() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    camera.aspect = w / h
    if (gallery && configuring) {
      const area = gallery.showroomFrame(w,h)
      camera.setViewOffset(w, h, (w-area.width)/2, (h-area.height)/2, w, h)
      view.fit(area.width/area.height, true, area.height/h)
      return
    }
    if (gallery) {
      camera.clearViewOffset()
      view.fit((w - 2 * gallery.sideSpace(w,h)) / h, true)
      return
    }
    const panel = menu.selected || menu.settingsPage || menu.tray
    if (panel && w >= 780) camera.setViewOffset(w, h, 206, 0, w, h)
    else camera.clearViewOffset()
    view.fit(
      (w - (menu.environment === 'show' && panel && w >= 780 ? 412 : 0)) / h,
      menu.environment === 'show',
    )
  }
  let previousEnvironment = menu.environment,
    previous = menu.index,
    settingsVisible = !!(menu.settingsPage || menu.tray)
  function update() {
    const trigger = document.getElementById('pause-trigger')
    if (trigger) {
      trigger.hidden = menu.hidden || !!menu.installation || menu.captured || !!menu.selected || !!menu.tray || !!menu.settingsPage
      trigger.classList.toggle('watching', !!menu.playback?.controlsVisible)
    }
    graphics.setLaboratory(menu.environment === 'lab')
    display.syncAssembly(displayedAssembly(menu))
    menu.wizard = !!display.instrumentStep
    const editing = menu.selected ? showroom?.area() : undefined
    view.lock(!!showLens || !!editing || (!!gallery && !!menu.settingsPage) || menu.wizard || !!menu.installation || !!menu.director?.active)
    if (editing !== configuring) {
      configuring = editing
      if (editing) {
        menu.index = 0
        view.productPose(editing)
      } else view.set(0)
      frameView()
      invalidate()
    }
    work?.modeChanged()
    mouse.sync()
    view.aimEnabled(interaction(menu).canAim && !work?.busy)
    if (menu.settingsPage || menu.tray || menu.installation || menu.switching) view.halt()
    if (studio.setPlan(menu.zones && !menu.playback?.active, locale())) invalidate()
    if (studio.setFocus(menu.tray?.spot ?? null)) invalidate()
    if (
      previous !== menu.index ||
      previousEnvironment !== menu.environment ||
      settingsVisible !== !!(menu.settingsPage || menu.tray)
    ) {
      if (previous === 3 && menu.index !== 3) hud.cues.clearScreen()
      previousEnvironment = menu.environment
      settingsVisible = !!(menu.settingsPage || menu.tray)
      previous = menu.index
      frameView()
      invalidate()
    }
    const highlight = gallery ? null : menu.tray?.target ?? menu.selected
    if (last !== highlight) {
      last = highlight
      machine.highlight(last ?? undefined)
      frameView()
    }
    hud.update(menu)
    showroom?.update()
  }
  let bodyVisible = true,
    armSwing = true
  function applyGeneral(g: ReturnType<typeof resolveGeneral>) {
    showFps = g.showFps
    detailed = g.fpsDetail
    bodyVisible = g.bodyVisible
    armSwing = g.armSwing
    localizePage(g.language, graphics.platform.panel)
    machine.screen.setLanguage(g.deviceLanguage)
    if (ready) machine.screen.refreshProtocol()
    view.orbit(g.orbitDampingMs, g.orbitRotation, g.orbitZoom)
    view.roaming(g.eyeHeight, g.headBob, g.lookSpeed, g.walkSpeed)
    if (ready && menu.playback?.current) menu.playback.refreshDisplay()
    else if (ready) update()
  }
  const preferences = createPreferences(
    profile,
    capabilities(),
    viewport(),
    applyQuality,
    applyGeneral,
    navigator.language, undefined, session?.mode,
  )
  const { graphics } = preferences
  const startup = preferences.getEffectiveSettings().general
  const reviewBench =
    import.meta.env.MODE === 'review' && document.documentElement.dataset.review === 'workbench'
  const reviewModules =
    import.meta.env.MODE === 'review' && document.documentElement.dataset.review === 'modules'
  const reviewWalk =
    import.meta.env.MODE === 'review' && document.documentElement.dataset.review === 'first-person'
  const reviewModes =
    reviewWalk || (import.meta.env.MODE === 'review' && document.documentElement.dataset.review === 'modes')
  if (reviewModules || reviewModes) {
    // Only the private offline review includes a named starter layout.
    // Use the same validation as file import and leave saved sessions alone.
    const key = location.hash.slice(1) || 'initial'
    const layout = document.getElementById('review-layout-' + key)?.textContent
    if (layout) Object.assign(menu, restoreSnapshot(layout))
    else if (!reviewModes) menu.state = change({}, { kind: 'preset', name: 'empty' })
  }
  if (reviewBench) {
    // A private review may bundle named, ordinary assembly files. Keep the
    // same validation as file import and do not touch the user's saved slot.
    const key = location.hash.slice(1) || 'initial'
    const layout = document.getElementById('review-layout-' + key)?.textContent
    Object.assign(menu, layout ? restoreSnapshot(layout) : sample())
    menu.zones = true
  }
  menu.environment = previousEnvironment =
    reviewBench || reviewModules
      ? 'lab'
      : reviewModes
        ? location.hash === '#lab' || (reviewWalk && !location.hash)
          ? 'lab'
          : 'show'
        : startup.environment
  menu.index = previous = reviewBench ? benchCamera : reviewModules ? 3 : reviewModes ? 0 : startup.camera
  if (session) {
    menu.environment = previousEnvironment = session.mode === 'lab' ? 'lab' : 'show'
    if (startup.environment !== menu.environment || session.mode !== 'lab') menu.index = previous = 0
  }
  applyGeneral(startup)
  machine.screen.onLanguageChange((language) => preferences.setDeviceLanguage(language))
  function syncReceptacle() {
    studio.setChute(/chute/i.test(displayedAssembly(menu).D3?.part ?? ''))
  }
  const hands = operatorHands(camera, machine.screenPoint, invalidate, () => ({
    visible: bodyVisible,
    swing: armSwing,
    eyeY: view.eyeHeight,
    fast: view.fast,
    open: machine.manual.openness > 0.05,
    mounted: machine.installed,
    openness: machine.manual.openness,
    machineRoot: machine.root,
    bin: /chute/i.test(displayedAssembly(menu).D3?.part ?? ''),
    guided: view.locked,
    menuOpen: !!menu.settingsPage || !!menu.tray,
    allowTouch: menu.captured && !!menu.cursor && !menu.settingsPage && !menu.tray,
  }))
  // Only the lab needs a body. Keep it detached until its own warm-up is done.
  let preparingHands: Promise<void> | undefined
  function prepareHands() {
    return preparingHands ??= hands.prepare((candidate) => pass.warm(scene, camera, candidate))
      .then(() => { scene.add(hands.root) })
  }
  const guide = operatorGuide(camera, canvas, machine, view, menu, update, hands)
  const mouse = mouseLook(canvas, menu, update, (message) => actions.announce(message))
  const device = createDevice(menu.state, () =>
    menu.busy || menu.switching || !!menu.installation || machine.manual.busy || !!machine.screen.instrumentStep)
  const runtime = connectRuntime(
    device, machine, menu, update, invalidate,
    () => { renderer.shadowMap.needsUpdate = true },
    (message) => actions.announce(message),
    (on) => studio.setRailLights(on),
    () => renderDeckPreview(renderer,scene,machine.root),
  )
  const operator = operatorControls(machine.manual, device.scene, device.operator)
  const paint = gallery?.createAppearance(machine.root, scene)
  const actions = commands(
    menu,
    machine,
    view,
    update,
    async (room) => {
      const [activate] = await Promise.all([studio.prepareRoom(room), room === 'lab' && prepareHands()])
      return activate
    },
    () => {
      syncReceptacle()
      renderer.shadowMap.needsUpdate = true
      invalidate()
    },
    graphics.platform.panel,
    bench,
    guide,
    mouse,
    () => preferences.getEffectiveSettings().general.mouseLook === 'capture',
    () => work,
    runtime,
    enterRoom,
    paint?.apply,
  )
  const thumbnail = document.getElementById('asset-device')
    ? createShowroomThumbnails(renderer, machine.showroomPiece, bench.thumbnail)
    : webThumbnails()
  const hud = makeHud(
    renderer,
    actions,
    schedule,
    preferences,
    thumbnail,
    (slot) => {
      camera.updateMatrixWorld()
      return machine.inspect(slot, menu.state)[0].project(camera)
    },
    { camera, machine, guide, view },
  )
  work = handwork({
    operator,
    scene,
    camera,
    studio,
    machine,
    hands,
    view,
    hud,
    menu,
    mouse,
    guide,
    actions,
    preferences,
    invalidate,
    update,
    shadow() {
      renderer.shadowMap.needsUpdate = true
      invalidate()
    },
  })
  const installation = connectInstallation(
    scene,
    camera,
    guide,
    machine,
    bench,
    menu,
    actions,
    operator,
    () => graphics.getEffectiveSettings().peripherals,
    update,
    invalidate,
    () => {
      renderer.shadowMap.needsUpdate = true
      invalidate()
    },
    () => preferences.getEffectiveSettings().general.manualActions,
  )
  // The development-only observer exercises the same camera API in isolation.
  const demoCamera=import.meta.env.DEV && new URLSearchParams(location.search).get('replayDemo')==='1'
  let clearObservationInputs=()=>{}
  if (session?.mode === 'show') {
    // A file dropped on the showroom must not navigate away from an unsaved layout.
    canvas.addEventListener('dragover', event => event.preventDefault())
    canvas.addEventListener('drop', event => {
      event.preventDefault()
      actions.announce(t('请在主菜单的协议回放中导入文件', 'Import recordings from Protocol Replay on the main menu.'))
    })
  } else {
    const { filePlayback } = await import('./flex/playback/player.ts')
    let recapture=false
    let playbackOwner: ReturnType<typeof device.scene.acquire> | undefined
    menu.playback = filePlayback({
      menu, machine, bench, canvas,
      switching: () => menu.switching,
      general: () => preferences.getSettings().general,
      available: () => ready && !device.scene.blocked && !menu.installation &&
        !menu.selected && !menu.tray && !menu.settingsPage && !menu.wizard && !menu.switching &&
        !machine.manual.busy && !work?.busy && !work?.carrying && !work?.inspecting,
      prepare() {
        playbackOwner=device.scene.acquire('playback')
        clearObservationInputs()
        machine.highlight(undefined)
      },
      observe(show) {
        clearObservationInputs()
        if(show&&!demoCamera)menu.director?.enter()
        else menu.director?.leave()
      },
      controls(show) {
        clearObservationInputs()
        if(menu.environment!=='lab')return
        if(show){
          recapture ||= mouse.owns()
          view.halt()
          mouse.release()
        }else{
          if(recapture&&!mouse.owns())mouse.capture()
          recapture=false
        }
      },
      refresh: update,
      resume() {
        recapture=false
        if(playbackOwner)device.scene.release(playbackOwner)
        playbackOwner=undefined
        runtime.refresh()
        syncReceptacle()
        if (session?.mode === 'replay' && loading.hidden) {
          queueMicrotask(() => { dispose(); session?.exit('library') })
        }
      },
      redraw() {
        renderer.shadowMap.needsUpdate = true
        invalidate()
      },
      notify: actions.announce,
      repaint: () => hud.update(menu),
      lights: on => studio.setRailLights(on),
      chute: on => studio.setChute(on),
    })
    display.bindPlayback(menu.playback.onboard)
    if (viewer && look) {
      graphics.setReplayTier(look.value.tier)
      menu.playbackSettings = viewer.playbackSettings(preferences, menu.playback, canvas, actions.announce,look,invalidate)
    }
    if (session?.mode === 'lab') {
      const { labGuide } = await import('./app/lab.ts')
      const player = menu.playback
      menu.labGuide = labGuide(player, {
        busy: () => !player.canOpen() || !!displayZoom?.open,
        notify: actions.announce,
        focus: () => canvas.focus({preventScroll:true}),
        visit(page,id) {
          if (!display.guideTo(page,id)) return false
          clearObservationInputs()
          view.halt()
          guide.approach(true)
          update()
          return true
        },
      })
    } else {
      const { replayDirector } = await import('./world/replayDirector.ts')
      const { equipmentBounds } = await import('./flex/visual/target.ts')
      menu.director = replayDirector({
        hardware:()=>equipmentBounds(machine.installed),
        detailAllowed:()=>{
          const p=menu.playback
          return !p?.toolsOpen && !p?.report && !p?.current?.browser.open && !p?.current?.browser.optionsOpen
        },
        screenPoint: viewer && machine.screenPoint,
        compact: () => !!menu.playback?.compact,
        onboard: viewer && (() => deckPreviewCamera(machine.root)),
        onboardZoom: () => display.preferences.data.zoom,
        viewer: !!viewer,
        unobstructed: () => !!viewer && !menu.playback?.controlsVisible,
        port: menu.playback.presentation, camera, view, canvas, invalidate, changed: update,
        name: partName, toWorld: point => machine.root.localToWorld(point),
        diagnostics() {
          const g = preferences.getSettings().general
          return g.replayDiagnostics && g.replaySceneHints
        },
      })
    }
  }
  function syncCamera(event:StorageEvent) {
    if(event.key!==panelKey && event.key!==null)return
    display.preferences.sync()
    if(menu.deckCamera)menu.deckCamera.sync()
    else display.refreshPreferences()
  }
  window.addEventListener('storage',syncCamera)
  if(gallery || viewer){
    menu.deckCamera=deckControls(display.preferences,canvas,
      ()=>!!showLens || menu.director?.mode==='onboard',
      visible=>{
        if(gallery){
          showLens=visible?deckPreviewCamera(machine.root):undefined
          update()
          invalidate()
        }else menu.director?.choose(visible?'onboard':'auto')
      },()=>{display.refreshPreferences();invalidate()})
  }
  view.controls.addEventListener('start', () => {
    if (menu.environment === 'lab' && !menu.installation && menu.index >= 0 && menu.index < benchCamera) {
      menu.index = -1
      update()
    }
  })
  performance.mark('flex:load')
  phase(1, viewer ? t('加载设备与回放背景','Loading instrument and backdrop') :
    menu.environment==='lab' ? t('加载实验室与设备','Loading laboratory and instrument') :
    t('加载机身与环境', 'Loading Flex and lighting'))
  await Promise.all([
    studio.select(menu.environment).catch(async (error) => {
      if (session || menu.environment === 'show') throw error
      // A missing optional room must not make a saved startup choice a boot loop.
      await studio.select('show')
      menu.environment = 'show'
      preferences.report('startupFallback')
    }),
    machine.init((e) => {
      if (bar.hidden) return
      if (e.lengthComputable && e.total && e.loaded === e.total)
        phase(1, t('准备材质与光照', 'Preparing surfaces and lights'))
      else phase(1, t('加载机身', 'Loading Flex'), e.loaded, e.lengthComputable ? e.total : undefined,
        e.lengthComputable && e.total ? '' : (e.loaded / 1e6).toFixed(1) + ' MB')
    }),
  ])
  if (!viewer) studio.brandPodium(machine.root)
  graphics.setLaboratory(menu.environment === 'lab')
  machine.screen.setShowroom(menu.environment === 'show')
  menu.index = view.enter(menu.environment, menu.index, menu.index)
  resize()
  if (menu.environment === 'lab' && menu.index === 3) guide.approach(true)
  phase(2, t('装配工具与甲板', 'Preparing deck and tools'))
  const readyBench = await bench.prepare(menu, menu.environment)
  await machine.apply(menu.state)
  display.syncAssembly(menu.state)
  runtime.refresh()
  readyBench.commit()
  paint?.apply(menu.appearance ?? 'flex')
  syncReceptacle()
  studio.setPlan(menu.zones, locale())
  performance.mark('flex:assembled')
  phase(3, viewer ? t('准备回放视图','Preparing playback view') :
    menu.environment==='lab' ? t('准备交互与照明','Preparing controls and lighting') :
    t('准备展台与照明','Preparing podium and lighting'))
  await pass.prepare(scene, camera)
  if (menu.environment === 'lab') await prepareHands()
  performance.mark('flex:prepared')
  phase(4, t('呈现首帧', 'Drawing first frame'))
  resize()
  ready = true
  hud.update(menu)
  frame(performance.now())
  performance.mark('flex:submitted')
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', () => { fps.reset(); invalidate() })
  clearObservationInputs=listen(
    canvas,
    camera,
    machine,
    hud,
    actions,
    menu,
    bench,
    view,
    guide,
    mouse,
    update,
    () => preferences.getEffectiveSettings().general.mouseLook,
    hands,
    work,
  )
  if (!gallery && !viewer) displayZoom = createDisplayZoom({
    screen: machine.screen, canvas, menu, guide, view, work, update,
    clearInputs: () => clearObservationInputs(),
    transitioning: () => !loading.hidden || !!menu.switching,
    visible: (x, y) => !!machine.pick(
      2 * x / canvas.clientWidth - 1, 1 - 2 * y / canvas.clientHeight, camera, menu.environment === 'show',
    )?.screen,
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    entry.finish()
    displayZoom?.close()
    e.preventDefault()
    ready = false
    fail(new Error(t('图形环境暂时不可用，正在等待恢复。', 'Graphics interrupted. Waiting for recovery.')))
  })
  canvas.addEventListener('webglcontextrestored', () => {
    studio
      .restore()
      .then(() => {
        renderer.shadowMap.needsUpdate = true
        graphics.resize(viewport(), capabilities())
        ready = true
        scheduled = false
        invalidate()
        loading.hidden = true
      })
      .catch(fail)
  })
  if (import.meta.env.DEV)
    Object.assign(window, {
      flexDebug: {
        entry,
        device: runtime.scene.inspection(),
        invalidate,
        playback: menu.playback,
        director: menu.director,
        work,
        hands,
        pad: hud.walking.pad,
        padLayout: hud.walking.layout,
        guide,
        machine,
        installation,
        graphics,
        preferences,
        actions,
        bench,
        scene,
        camera,
        renderer,
        studio,
        view,
        menu,
        hud,
        get state() {
          return menu.state
        },
        get frames() {
          return frames
        },
      },
    })
  if(import.meta.env.DEV){
    if (!session) void import('./dev/motionInspector.ts').then(({motionInspector})=>{
      motionInspector((window as any).flexDebug)
    })
    if(demoCamera && menu.playback){
      const {replayDemo}=await import('./dev/replayDemo.ts')
      const port=menu.playback.presentation
      Object.assign((window as any).flexDebug,{replayDemo:replayDemo(port,scene,view,()=>menu.environment==='show',invalidate)})
    }
  }
  if (session?.mode === 'replay' && menu.playback) {
    phase(4,t('打开回放记录','Opening recording'))
    if (session.file) await menu.playback.open(session.file)
    else await menu.playback.previewEntry(session.recording!, 'simulate')
    if (!menu.playback.current) throw new Error(menu.message || t('无法打开回放', 'Could not open the recording'))
  }
  if (session) phase(5,t('进入场景','Entering scene'))
  requestAnimationFrame(async () => {
    if (!ready) return
    stopSceneLoading()
    const arrival = enterRoom()
    performance.mark('flex:reveal')
    loading.classList.add('done')
    await arrival
    if (!ready) return
    loading.hidden = true
    loading.querySelector('.scene-art')?.remove()
    displayZoom?.sync()
    canvas.focus({ preventScroll: true })
    if (gallery) showroom = gallery.mountShowroom(canvas, menu, actions, invalidate, {
      hopper: machine.hopper,
      start: () => view.productDrag(),
      restore() {
        if (!configuring) return
        view.productPose(configuring,true)
        frameView()
      },
    })
    if (session) bindPause(session, preferences, {
      canPause: () => ready && !document.querySelector('dialog[open]') && (!menu.busy || !!menu.playback?.current) && !menu.installation && !menu.switching && !menu.playback?.loading,
      canEscape: () => !showLens && !inFullscreen() && !mouse.owns() && !mouse.justReleased() &&
        !menu.settingsPage && !menu.wizard && !menu.tray && !menu.selected && !displayZoom?.open &&
        !work?.inspecting && !work?.carrying && !menu.playback?.catalog && !menu.playback?.searching &&
        !menu.playback?.toolsOpen && !menu.playback?.report && !menu.playback?.current?.browser.open &&
        !menu.playback?.current?.browser.optionsOpen,
      suspend(value) {
        paused = value
        if (value) {
          lastMotion = 0
          graphics.sample(0)
          clearObservationInputs()
          mouse.release()
          view.halt()
          fps.reset()
        } else {
          const clock = menu.playback?.current?.clock
          // Re-anchor elapsed time without changing direction, loop or playback state.
          if (clock) clock.setSpeed(clock.speed)
          canvas.focus({preventScroll:true})
          invalidate()
        }
      },
      save: () => actions.file('save'),
      labLayout: session.mode === 'lab' ? {
        available: () => !!menu.playback?.canOpen() && !displayZoom?.open,
        load: () => actions.file('load'),
      } : undefined,
      openTool(page) {
        menu.selected = null
        menu.tray = null
        menu.settingsPage = page
        menu.hidden = false
        update()
      },
      dispose,
    })
    performance.mark('flex:interactive')
    if ((!session || session.mode === 'show') && !capabilities().limited) {
      machine.scheduleIdle(() => ready && !paused && menu.environment === 'show' &&
        !menu.busy && !menu.selected && !menu.switching && !menu.playback?.active &&
        !menu.tray && !menu.settingsPage && !machine.manual.busy)
    }
  })
}
start().catch(fail)
