export type PlaybackTools = {
  glyph?(key:SymbolName,x:number,y:number,size:number,color:string):void
  box(x:number,y:number,w:number,h:number,r:number,fill:string,stroke?:string):void
  surfaceBox(x:number,y:number,w:number,h:number,r:number,dark?:boolean):void
  text(value:string,x:number,y:number,size?:number,color?:string,weight?:number,align?:CanvasTextAlign,width?:number):void
  add(label:string,x:number,y:number,w:number,h:number,action:()=>void,pressKey?:object):boolean
}

/** Shared instrument palette. Controls remain in sRGB, outside room lighting. */
export const night = {
  surface: '#102235f7', tile: '#20374b', hot: '#2d4a61', outline: '#344e61',
  ink: '#f4fafc', muted: '#b4c9d7', accent: '#73e6d0', contrast: '#082e32', warning: '#ffbf80',
}
export const day = {
  surface: '#f9fbfcfa', tile: '#e9f0f3', hot: '#d9e9ec', outline: '#d5e1e6',
  ink: '#112e3c', muted: '#506876', accent: '#00766d', contrast: '#ffffff', warning: '#a65216',
}
export const palette = (dark: boolean) => dark ? night : day

// All symbols use a 24-unit view box. Paths are constructed lazily so that
// headless replay and layout tests can import panel code without a browser.
const strokes = {
  camera: 'M3 5H15V19H3ZM15 10L21 6V18L15 14',
  lens: 'M2 9V4H7M17 4H22V9M22 15V20H17M7 20H2V15M7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12Z',
  studio: 'M12 2L21 7V17L12 22L3 17V7ZM3 7L12 12L21 7M12 12V22',
  lab: 'M8 3H16M10 3V9L3.8 19Q3 21 5.5 21H18.5Q21 21 20.2 19L14 9V3M7 14H17',
  tools: 'M4 6H20Q22 6 22 8V19H2V8Q2 6 4 6M8 6V3H16V6M2 11H22M9 10V13H15V10',
  mouse: 'M5 9A7 7 0 0 1 19 9V15A7 7 0 0 1 5 15ZM12 6V10',
  door: 'M4 21V3H20V21M2 21H22M7 6H17V17H7ZM11 14H13',
  enter: 'M8 4H4V8M16 4H20V8M20 16V20H16M4 16V20H8',
  leave: 'M4 8H8V4M16 4V8H20M20 16H16V20M8 20V16H4',
  inventory: 'M3 5H21V20H3ZM3 10H21M10 14H14',
  front: 'M3 6H21V16H3ZM12 16V20M7 20H17',
  zones: 'M3 4H21V20H3ZM3 12H21M9 4V20M15 4V20',
  hide: 'M3 3L21 21M9 6Q16 3 22 12L19 16M15 18Q8 21 2 12L5 8M10 10A3 3 0 0 0 14 14',
  inspect: 'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12A3 3 0 1 0 9 12A3 3 0 1 0 15 12Z',
  done: 'M4 13L10 18L20 6',
  files: 'M4 4V20M8 4V20M12 4V20M16 5L21 19',
  file: 'M5 2H14L19 7V22H5ZM13 3V8H18M9 12H15M9 16H13',
  upload: 'M5 15V20H19V15M12 15V3M7 8L12 3L17 8',
  play: 'M6.5 4L19 12L6.5 20Z',
  reverse: 'M17.5 4L5 12L17.5 20Z',
  pause: 'M8 5V19M16 5V19',
  restart: 'M4 10A8.5 8.5 0 1 1 5 17M4 4V10H10',
  previous: 'M5 5V19M19 5L9 12L19 19Z',
  next: 'M19 5V19M5 5L15 12L5 19Z',
  adjust: 'M3 7H7M11 7H21M3 17H13M17 17H21M7 7A2 2 0 1 1 11 7A2 2 0 1 1 7 7M13 17A2 2 0 1 1 17 17A2 2 0 1 1 13 17',
  close: 'M5 5L19 19M19 5L5 19',
  back: 'M20 12H4M11 5L4 12L11 19',
  more: 'M5 12H5.1M12 12H12.1M19 12H19.1',
}
export type SymbolName = keyof typeof strokes
const paths = new Map<SymbolName, Path2D>()
export function glyph(ctx: CanvasRenderingContext2D, key: SymbolName, x: number, y: number, size: number, ink: string) {
  let path = paths.get(key)
  if (!path) {
    path = new Path2D(strokes[key])
    paths.set(key, path)
  }
  ctx.save()
  ctx.translate(x - size / 2, y - size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.strokeStyle = ctx.fillStyle = ink
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = key === 'pause' || key === 'more' ? 3.5 : 1.8
  if (key === 'play' || key === 'reverse') ctx.fill(path)
  else ctx.stroke(path)
  ctx.restore()
}

export function segment(p: PlaybackTools, left: number, y: number, width: number, label: string, active: boolean, hot: boolean, dark: boolean, symbol?: SymbolName) {
  const theme = palette(dark)
  const ink = active ? theme.contrast : theme.ink
  if (active || hot) p.box(left, y + 4, width, 36, 9, active ? theme.accent : theme.hot)
  const hasIcon = symbol && p.glyph
  const iconOnly = hasIcon && !label
  if (hasIcon) p.glyph!(symbol, left + (iconOnly ? width / 2 : 18), y + 22, iconOnly ? 21 : 17, ink)
  if (label) p.text(label, left + width / 2 + (hasIcon ? 11 : 0), y + 22, 13, ink, 600, 'center', width - (hasIcon ? 34 : 10))
}
