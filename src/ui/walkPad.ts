import { safeArea } from './safeFrame.ts'

// Hit testing and drawing use the same CSS pixels, regardless of render scale.
export function walkPadLayout(width: number, height: number) {
  const area = safeArea()
  const radius = Math.round(Math.min(48, width * 0.135, height * 0.15))
  return {
    x: area.left + radius + Math.round(Math.min(27, width / 15)),
    y: height - area.bottom - radius - Math.round(Math.min(51, height * 0.085)),
    radius,
  }
}

export function createWalkPad() {
  const state = { id: undefined as number | undefined, x: 0, y: 0, dx: 0, dy: 0 }
  let centre: ReturnType<typeof walkPadLayout>

  function move(id: number, x: number, y: number) {
    if (id !== state.id) return false
    const u = x - centre.x
    const v = y - centre.y
    const length = Math.hypot(u, v)
    const scale = Math.max(length, centre.radius)
    state.x = u / scale
    state.y = v / scale

    // The cap follows even small finger adjustments. Only walking has a
    // dead zone, with continuous speed across its circular boundary.
    const dead = centre.radius * 0.125
    const speed = Math.min(1, Math.max(0, (length - dead) / (centre.radius - dead)))
    state.dx = speed ? (u / length) * speed : 0
    state.dy = speed ? (v / length) * speed : 0
    return true
  }

  function start(id: number, x: number, y: number, width: number, height: number) {
    if (state.id !== undefined) return false
    centre = walkPadLayout(width, height)
    if (centre.radius <= 0 || Math.hypot(x - centre.x, y - centre.y) > centre.radius) return false
    state.id = id
    return move(id, x, y)
  }

  function reset() {
    state.id = undefined
    state.x = state.y = state.dx = state.dy = 0
  }

  function end(id: number) {
    if (state.id !== id) return false
    reset()
    return true
  }

  return {
    start,
    move,
    end,
    reset,
    get state() {
      return state
    },
  }
}

export function drawWalkPad(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pad: ReturnType<typeof createWalkPad>,
) {
  const { x, y, radius } = walkPadLayout(width, height)
  if (radius <= 0) return
  const thumb = pad.state
  const held = thumb.id !== undefined
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(radius / 48, radius / 48)
  ctx.beginPath()
  ctx.arc(0, 0, 48, 0, 2 * Math.PI)
  ctx.fillStyle = held ? 'rgba(9,45,52,.40)' : 'rgba(16,34,53,.48)'
  ctx.fill()
  ctx.lineWidth = 1.25
  ctx.strokeStyle = held ? 'rgba(115,230,208,.96)' : 'rgba(245,253,255,.58)'
  ctx.stroke()

  ctx.lineCap = ctx.lineJoin = 'round'
  for (let i = 0; i < 4; i++) {
    ctx.beginPath()
    ctx.moveTo(-4, -37)
    ctx.lineTo(0, -41)
    ctx.lineTo(4, -37)
    ctx.stroke()
    ctx.rotate(Math.PI / 2)
  }

  ctx.beginPath()
  ctx.arc(0, 0, 29, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(236,250,255,.21)'
  ctx.stroke()
  ctx.translate(thumb.x * 28, thumb.y * 28)
  const cap = ctx.createLinearGradient(0, -18, 0, 18)
  cap.addColorStop(0, held ? 'rgba(220,255,249,.96)' : 'rgba(255,255,255,.78)')
  cap.addColorStop(1, held ? 'rgba(105,224,210,.86)' : 'rgba(195,224,231,.56)')
  ctx.fillStyle = cap
  ctx.beginPath()
  ctx.arc(0, 0, 18, 0, 2 * Math.PI)
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}
