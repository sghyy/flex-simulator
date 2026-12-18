import { BLUE, INK, MUTED, PALE, PANEL, WHITE, type Painter } from './protocolPaint.ts'
import type { Glyph } from './art.ts'

export type Row = {
  text: string; info?: string; icon?: Glyph; checked?: boolean; run: () => void
}
export function toggle(p: Painter, x: number, y: number, checked: boolean) {
  p.box(x, y - 22, 78, 44, checked ? BLUE : '#737578', 22)
  p.box(x + (checked ? 38 : 4), y - 18, 36, 36, WHITE, 18)
}
export function cards(p: Painter, rows: Row[], top = 124) {
  const items = rows.map(row => {
    const w = row.icon ? 720 : 790
    const header = p.lines(row.text,w,28,600,2)
    const detail = row.info ? p.lines(row.info,w,25,400,3) : []
    const h = Math.max(88, 48 + header.length * 35 + detail.length * 31)
    return {row, w, header, detail, h}
  })
  p.list(top, 600 - top, items.reduce((sum, i) => sum + i.h + 8, 32), y => {
    for (const {row, w, header, detail, h} of items) {
      const center = y + h / 2
      if (y + h > top && y < 600) {
        p.box(40,y,944,h,PANEL)
        if (row.icon) p.glyph(row.icon,88,center,42)
        const x = row.icon ? 136 : 64
        const titleY = center + (1-header.length)*17.5 - detail.length*15.5
        header.forEach((line,i) => p.label(line,x,titleY+i*35,28,INK,600,w))
        detail.forEach((line,i) => p.label(line,x,titleY+header.length*35+i*31,25,MUTED,400,w))
        if (row.checked == null) p.glyph('next',936,center,44)
        else toggle(p,882,center,row.checked)
        p.add(40,y,944,h,row.run)
      }
      y += h + 8
    }
  })
}
export function radio(p: Painter, y: number, title: string, selected: boolean, choose: () => void,
  hint?: string, h = hint ? 128 : 84) {
  const fg = selected ? WHITE : INK
  p.box(40,y,944,h,selected ? BLUE : PALE)
  p.label(title,64,y + (hint ? 33 : h/2),28,fg,600,820)
  if (hint) p.multi(hint,64,y+82,832,23,selected ? WHITE : MUTED)
  p.box(918,y+h/2-17,34,34,fg,17)
  p.box(921,y+h/2-14,28,28,selected ? BLUE : PALE,14)
  if (selected) p.box(927,y+h/2-8,16,16,WHITE,8)
  p.add(40,y,944,h,choose)
}

export function levelTiles(p: Painter, steps: number, min: number, level: number, change:(value:number)=>void) {
  const tileWidth=(720-8*(steps-1))/steps
  for (let i=0;i<steps;i++) p.box(152+i*(tileWidth+8),252,tileWidth,140,i<level ? BLUE : PALE,8)
  for (const d of [-1,1]) {
    const active = level+d >= min && level+d <= steps
    const x=d < 0 ? 40 : 904
    p.box(x,282,80,80,active ? BLUE : PANEL,40)
    p.box(x+22,320,36,4,WHITE,2)
    if (d > 0) p.box(x+38,304,4,36,WHITE,2)
    if (active) p.add(x,282,80,80,()=>change(level+d))
  }
}
