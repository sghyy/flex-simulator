import originalClear from './previews/original.webp'
import originalSolid from './previews/original-opaque.webp'
import whiteClear from './previews/white.webp'
import whiteSolid from './previews/white-opaque.webp'
import studioClear from './previews/studio.webp'
import studioSolid from './previews/studio-opaque.webp'
import flatClear from './previews/flat.webp'
import flatSolid from './previews/flat-opaque.webp'
import { isTier } from '../graphics/settings.ts'
import { presetLabel } from '../graphics/labels.ts'
import { t } from '../i18n.ts'
import { button, item, select } from './controls.ts'

import type { Look } from './session.ts'
const key = (id:string) => 'flex.replay.look.v1.'+(id || 'default')
function read(id:string):Look|undefined {
  try {
    const raw=JSON.parse(localStorage.getItem(key(id))??'null')
    if (!raw || !['original','white','studio','flat'].includes(raw.style) || typeof raw.opaque!=='boolean') return
    return {style:raw.style,opaque:raw.opaque,tier:id && isTier(raw.tier)?raw.tier:undefined}
  } catch { return }
}
export const ownLook = (id:string) => id ? read(id) : undefined
export const defaultLook = ():Look => read('') ?? {style:'original',opaque:false}
export function saveLook(id:string,value?:Look) {
  try {
    if(value) localStorage.setItem(key(id),JSON.stringify(value))
    else localStorage.removeItem(key(id))
    return true
  } catch { return false }
}
export function lookControls(root:HTMLElement,draft:Look,change:()=>void,personal=false) {
  if(personal) select(root,t('画质档位','Quality preset'),['inherit','low','balanced','high','ultra'] as const,
    draft.tier??'inherit',id=>id==='inherit'?t('跟随回放画质','Use playback quality'):presetLabel(id),
    id=>{draft.tier=isTier(id)?id:undefined;change()})
  const styles={original:t('原始材质','Original'),white:t('白模','White'),studio:t('灰模棚灯','Studio clay'),flat:t('简约色块','Flat colors')}
  const grid=item(root,'div','','looks')
  grid.role='group'
  grid.ariaLabel=t('显示风格','Visual style')
  const buttons=(Object.keys(styles) as Look['style'][]).map(id=>{
    const b=button(grid,'',()=>{draft.style=id;refresh();change()})
    b.dataset.style=id
    const thumb=item(b,'img')
    thumb.alt=''
    item(b,'span',styles[id])
    return {id,b,thumb}
  })
  const notes={
    original:t('保留贴图、金属和反光细节，适合看设备外观。','Textures, metal and reflections for inspecting the instrument.'),
    white:t('明亮白模去除贴图，用明暗突出结构与轮廓。','Bright untextured surfaces emphasize shapes and edges.'),
    studio:t('用柔和的灰色明暗表现体积，便于追踪动作、辨认液体颜色。','Soft grey shading makes motion and liquid colors easier to follow.'),
    flat:t('保留零件底色，省去贴图与复杂光照，适合优先保证流畅度。','Base colors without textures or complex lighting for lighter playback.'),
  }
  const description=item(root,'small','','look-description')
  description.ariaLive='polite'
  function refresh(){
    description.textContent=notes[draft.style]+(draft.opaque?t(' 枪头颜色表示液体，不显示精确液位。',' Tip tint shows liquid, not its exact level.'):'')
    for(const {id,b,thumb} of buttons){
      b.setAttribute('aria-pressed',String(id===draft.style))
      thumb.src=previewURL(id,draft.opaque)
    }
  }
  refresh()
  select(root,t('透明效果','Transparency'),[false,true],draft.opaque,
    opaque=>opaque?t('关闭 · 枪头着色','Off · Tint tips'):t('开启','On'),
    opaque=>{draft.opaque=opaque;refresh();change()})
}

const previews={original:[originalClear,originalSolid],white:[whiteClear,whiteSolid],studio:[studioClear,studioSolid],flat:[flatClear,flatSolid]}
export const previewURL=(style:Look['style'],opaque:boolean)=>previews[style][opaque?1:0]
