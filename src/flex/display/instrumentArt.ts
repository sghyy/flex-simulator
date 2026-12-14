import type { InstrumentSession } from './instrumentFlow.ts'

export type Tool = 'driver' | 'head' | 'probe' | 'pipette' | 'pin' | 'gripper' | 'plate'
type Context = CanvasRenderingContext2D
const navy = '#32455b',
  gray = '#8b9eb1',
  white = '#fff',
  blue = '#006cfa',
  soft = '#d7e2ea',
  dark = '#516679',
  light = '#edf3f7'
const purple = '#9e39a8'

// Original instruction drawings in a 400 x 320 frame. Keep the same instrument
// silhouette when changing from the equipment checklist to an assembly close-up.
function pen(ctx: Context) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  function path(d: string, color: string, stroke = navy, width = 2) {
    const shape = new Path2D(d)
    if (color) {
      ctx.fillStyle = color
      ctx.fill(shape)
    }
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = width
      ctx.stroke(shape)
    }
  }
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: string,
    stroke = navy,
    width = 2,
  ) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    if (color) {
      ctx.fillStyle = color
      ctx.fill()
    }
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = width
      ctx.stroke()
    }
  }
  function circle(x: number, y: number, r: number, fill: string, stroke = '', width = 2) {
    box(x - r, y - r, 2 * r, 2 * r, r, fill, stroke, width)
  }
  function arrow(x: number, y: number, a: number, b: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.atan2(b - y, a - x))
    const d = Math.hypot(b - y, a - x)
    ctx.translate(d, 0)
    path('M-' + d + ' 0H-4 M-15 -13 L0 0 L-15 13', '', white, 12)
    path('M-' + d + ' 0H-4 M-15 -13 L0 0 L-15 13', '', blue, 6)
    ctx.restore()
  }
  function screw(x: number, y: number, focus = false) {
    if (focus) circle(x, y, 15, '#d8eaff', blue, 3)
    circle(x, y, 8, white, navy, 2)
    ctx.save()
    ctx.translate(x, y)
    path('M-4 0L-2 -4H2L4 0L2 4H-2Z', navy, '')
    ctx.restore()
  }
  return { box, circle, path, arrow, screw }
}

function tool(
  ctx: Context,
  kind: Tool,
  x: number,
  y: number,
  scale = 1,
  angle = 0,
  focus = false,
  eight = false,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(scale, scale)
  const { path, box, circle, screw } = pen(ctx)
  switch (kind) {
    case 'driver':
      box(-4, -136, 8, 134, 2, soft)
      path(
        'M-11 -12H11L15 15 Q11 45 18 74 Q25 119 9 125 Q0 130 -9 125 Q-25 119 -18 74 Q-11 45 -15 15Z',
        '#ea5140',
      )
      path('M-12 35H12 C14 60 30 114 10 121H-10C-30 114 -14 60 -12 35Z', navy)
      box(-4, 58, 8, 38, 3, '#ea5140', '')
      break
    case 'probe':
      box(-6, 38, 12, 74, 5, soft)
      circle(0, 112, 9, white, navy)
      box(-14, -21, 28, 77, 7, gray)
      box(-24, -70, 48, 74, 5, white)
      box(-27, -96, 54, 48, 5, soft)
      for (let i = -18; i <= 18; i += 6) box(i, -90, 2, 36, 1, gray, '')
      box(-24, -34, 48, 18, 1, purple, '')
      path('M-20 -17 H20 M-9 15 H9 M-9 28 H9', '', navy, 3)
      break
    case 'pin':
      box(-5, -65, 10, 137, 4, gray)
      box(-12, -74, 24, 45, 4, soft)
      box(-20, -74, 40, 14, 4, white)
      circle(0, 72, 7, white, navy)
      break
    case 'pipette':
      path('M-43 -112L-23 -124H49L61 -114V40L37 69H-30L-43 50Z', soft)
      path('M39 -108L59 -115 V36 L39 59Z', gray)
      box(-44, -110, 84, 172, 12, white)
      box(-40, 31, 76, 30, 5, soft, gray)
      box(-34, -73, 66, 84, 5, light, '')
      box(-36, -37, 32, 6, 2, purple, '')
      path('M-38 -16H34 M-38 -9H34', '', soft)
      screw(-2, -91, focus)
      screw(-2, 45, focus)
      if (eight) {
        box(-57, 67, 112, 30, 5, soft)
        for (let i = 0; i < 8; i++) box(-51 + i * 13, 96, 9, 23, 3, white)
      } else {
        box(-20, 62, 36, 26, 4, gray)
        box(-13, 84, 22, 27, 3, soft)
        box(-8, 109, 12, 19, 4, white)
      }
      break
    case 'head':
      path('M-112 -76L-75 -108H94L115 -92V50L86 79H-88Z', soft)
      path('M84 -69L114 -90V49L84 79Z', gray)
      box(-112, -75, 198, 151, 12, white)
      box(-102, -26, 178, 62, 6, light, '')
      for (let i = 0; i < 7; i++) box(-72 + i * 19, -16, 10, 42, 3, gray, '')
      box(-112, 20, 30, 7, 1, purple, '')
      for (const sx of [-93, 66]) for (const sy of [-53, 55]) screw(sx, sy, focus)
      box(-99, 76, 172, 13, 3, gray)
      for (let i = 0; i < 12; i++) box(-94 + i * 14, 89, 8, 23, 3, white)
      break
    case 'plate':
      path('M-99 -101H-18V-78H18V-101H99V94H45V77H-45V94H-99Z', gray)
      for (const sx of [-58, 58]) {
        box(sx - 35, -92, 70, 168, 6, soft)
        box(sx - 20, -38, 40, 72, 6, navy)
        for (const sy of [-69, 54]) circle(sx, sy, 7, white, gray, 3)
      }
      box(-34, -36, 68, 64, 6, gray)
      box(-22, -25, 44, 42, 3, navy)
      for (let i = -12; i <= 12; i += 8) box(i, -19, 4, 28, 1, '#ffcc5c', '')
      break
    case 'gripper':
      path('M-54 -92L-31 -111H49L65 -99V8L41 34H-55Z', soft)
      box(-55, -92, 99, 128, 12, white)
      box(-53, -58, 95, 48, 5, light, '')
      box(-54, -28, 33, 6, 1, purple, '')
      screw(-7, -75, focus)
      screw(-7, 15, focus)
      box(-39, 35, 72, 26, 3, gray)
      box(-109, 53, 216, 26, 6, soft)
      for (const sx of [-89, 87]) {
        box(sx - 17, 68, 34, 54, 4, white)
        box(sx - 12, 102, 24, 19, 3, navy)
      }
      break
  }
  ctx.restore()
}

export function drawTool(ctx: Context, kind: Tool, x: number, y: number) {
  const thin = kind === 'driver' || kind === 'pin' || kind === 'probe'
  tool(ctx, kind, x, y, kind === 'pin' ? 0.44 : kind === 'probe' ? 0.33 : 0.265, thin ? Math.PI / 4 : 0)
}

// The calibration square is shared by all probes, including both gripper jaws.
export function drawCalibration(ctx: Context, grip: boolean) {
  ctx.save()
  ctx.translate(512, 227)
  const { path, box } = pen(ctx)
  path('M-132 52L-78 25H130L78 60H-132Z', soft)
  path('M-132 52L78 60V76L-132 68Z', gray)
  path('M78 60L130 25V41L78 76Z', dark)
  path('M-45 49L-19 33H46L20 50Z', navy, blue, 3)
  for (const x of [-95, 74]) box(x, 37, 14, 5, 2, dark, '')
  tool(ctx, grip ? 'pin' : 'probe', 0, -23, grip ? 0.92 : 0.59)
  path('M-38 12H-12M-26 2L-38 12L-26 22M38 12H12M26 2L38 12L26 22', '', blue, 4)
  ctx.restore()
}

export function drawIllustration(ctx: Context, job: InstrumentSession, x: number, y: number, scale = 1) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  const page = job.steps[job.index]
  const grip = job.mount === 'extension'
  const dual = job.dual && !(page === 'detach' && job.other)
  const kind: Tool = grip ? 'gripper' : dual ? 'head' : 'pipette'
  const eight = job.part?.startsWith('eight')
  const { path, box, circle, screw, arrow } = pen(ctx)
  function check() {
    circle(93, 63, 45, '#28ae61', white, 7)
    path('M72 63L87 78L113 48', '', white, 9)
  }
  circle(0, 0, 154, light)
  switch (page) {
    case 'cleared':
    case 'carriage':
    case 'lock':
    case 'plate':
    case 'takePlate': {
      const locking = page === 'lock' || page === 'carriage'
      box(-172, -108, 306, 54, 5, soft)
      box(-172, -90, 306, 15, 0, gray)
      const dx = locking || page === 'cleared' ? 0 : -54
      for (const s of [-56, 56]) {
        box(dx + s - 51, -126, 102, 225, 9, gray)
        box(dx + s - 44, -116, 88, 206, 8, white)
        box(dx + s - 23, -78, 46, 118, 4, soft)
        box(dx + s - 15, -45, 30, 54, 4, navy)
        screw(dx + s, -96, locking && s === 56)
        screw(dx + s, 64)
      }
      if (page === 'cleared') check()
      else if (locking) {
        tool(ctx, 'driver', 114, -53, 0.53, -0.94)
        arrow(57, page === 'lock' ? 140 : 105, 57, page === 'lock' ? 100 : 145)
      } else {
        tool(ctx, 'plate', 59, 38)
        if (page === 'plate') arrow(83, -96, 13, -96)
        else arrow(13, -96, 83, -96)
      }
      break
    }
    case 'frontPin':
    case 'rearPin':
    case 'storePin': {
      tool(ctx, 'gripper', 0, -57, 0.91)
      const sx = page === 'frontPin' ? -81 : 79
      circle(sx, 53, 21, '', blue, 4)
      tool(ctx, 'pin', sx, 113, 0.55)
      const from = page === 'frontPin' ? 79 : -81
      if (page === 'storePin') {
        arrow(119, 126, 119, 7)
        tool(ctx, 'pin', 118, -56, 0.55)
      } else {
        arrow(from * 0.6, 107, sx * 0.57, 107)
        arrow(sx + (sx < 0 ? -36 : 36), 128, sx + (sx < 0 ? -36 : 36), 67)
      }
      break
    }
    case 'probe':
    case 'removeProbe': {
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(-150, -152, 300, 301, 12)
      ctx.clip()
      tool(ctx, kind, dual ? 93 : eight ? 52 : 2, -131, 1, 0, false, eight)
      ctx.restore()
      circle(0, -19, 18, '', blue, 3)
      tool(ctx, 'probe', 0, 79, 0.75)
      const up = page === 'probe'
      arrow(62, up ? 111 : 23, 62, up ? 23 : 111)
      path('M-34 50 C-58 89 46 90 35 52 L47 59 M35 52L29 68', '', blue, 4)
      break
    }
    case 'removeChute':
    case 'returnChute': {
      path('M-169 74L-65 26H137L169 75L62 139H-143Z', soft)
      path('M-102 80L-36 51H108L46 97H-100Z', dark)
      path('M-91 -69H58L81 -105H-65Z', white)
      path('M-91 -69H58V-47L34 -20V36H-64V-20L-91 -47Z', white)
      path('M58 -69L81 -105V-68L60 -39V14L34 36V-20L58 -47Z', gray)
      path('M-74 -77H49L63 -97H-58Z', navy)
      const up = page === 'removeChute'
      arrow(119, up ? 21 : -81, 119, up ? -81 : 21)
      break
    }
    case 'calibrated':
    case 'detached':
    case 'attached':
      tool(ctx, kind, 0, 0, 1, 0, false, eight)
      check()
      break
    default: {
      const s = grip || dual ? 0.92 : 1.03
      box(-146, -116, 134, 209, 10, gray)
      box(-135, -108, 112, 191, 9, white)
      box(-115, -57, 72, 80, 6, soft)
      box(-99, -39, 40, 43, 3, navy)
      screw(-79, -84)
      screw(-79, 52)
      const px = dual ? 59 : 54
      tool(ctx, kind, px, 16, s, 0, true, eight)
      if (page === 'detach') arrow(-49, 0, 2, 0)
      else arrow(2, 0, -49, 0)
      break
    }
  }
  ctx.restore()
}
