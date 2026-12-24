import { appearances, type AppearanceId } from '../appearance/catalog'
import { deckAspect } from '../flex/visual/deckPreview.ts'
import type { Assembly } from '../flex/runtime/assembly.ts'
import { t } from '../i18n.ts'
import { partName, layerTitle } from './sceneText.ts'
import { configurationRows } from './showroomLayout.ts'
import { previewPhoto } from './photoPreview.ts'

type Context = CanvasRenderingContext2D
const ink = '#102a3d', muted = '#466174', teal = '#00786e'
const font = (weight:number, size:number) => weight+' '+size+'px system-ui, sans-serif'

// Wrap product names and addresses without shrinking text to fit a fixed row.
function wrap(c:Context, value:string, width:number) {
  const lines:string[] = []
  let line = ''
  for (const word of value.split(/(\s+|[\u3000-\u9fff])/u)) {
    if (line && c.measureText(line+word).width > width) {
      lines.push(line.trimEnd())
      line = ''
    }
    if (!word.trim() && !line) continue
    if (c.measureText(word).width <= width) line += word
    else for (const char of word) {
      if (c.measureText(line+char).width > width) {
        lines.push(line)
        line = ''
      }
      line += char
    }
  }
  if (line.trim()) lines.push(line.trimEnd())
  return lines
}

export function inventoryRows(state:Assembly) {
  return Object.entries(state).flatMap(([key,v])=>{
    const stock=v?.inventory
    if(!stock)return []
    return [{name:partName(stock.part)+(/^(plain|filter)-/.test(stock.part)?t(' · 带盖',' · Lid'):''),
      location:key[0]+'4 · '+t('仓内','Hopper'),count:stock.count}]
  })
}

function configurationSheet(photo:HTMLCanvasElement, state:Assembly, finish:AppearanceId) {
  const image = document.createElement('canvas')
  const c = image.getContext('2d', {alpha:false})!
  const width = 1440, margin = 66
  const rows = configurationRows(state).map(({part,positions})=>({
    name:partName(part), location:positions.map(layerTitle).join('  ·  '), count:positions.length,
  }))
  rows.push(...inventoryRows(state))
  rows.unshift({name:t('Flex 主机','Flex instrument'), location:appearances[finish], count:1})
  const items = rows.map(row=>{
    c.font = font(600,42)
    const names = wrap(c,row.name,776)
    c.font = font(500,36)
    const positions = wrap(c,row.location,360)
    return {names,positions,count:row.count, height:52+Math.max(names.length,positions.length)*56}
  })
  const top = 162
  const hero = Math.round(width * photo.height / photo.width)
  image.width = width
  image.height = top + hero + 88 + items.reduce((sum,row)=>sum+row.height,0) + 114
  const label = (value:string,x:number,y:number,size:number,color=ink,weight=600,right=false) => {
    c.fillStyle = color
    c.font = font(weight,size)
    c.textBaseline = 'middle'
    c.textAlign = right ? 'right' : 'left'
    c.fillText(value,x,y)
  }
  c.fillStyle = '#ffffff'
  c.fillRect(0,0,width,image.height)
  // A small deck mark and fixed column anchors are shared by both languages.
  for (let i=0;i<9;i++) {
    c.fillStyle = i===2 || i===4 ? '#2cc9ae' : ink
    c.beginPath()
    c.roundRect(margin+i%3*24,47+Math.floor(i/3)*24,19,19,5)
    c.fill()
  }
  label(appearances[finish],margin+98,83,56,ink,700)
  label(t('配置清单','Configuration'),width-margin,64,36,teal,650,true)
  const count = rows.reduce((n,row)=>n+row.count,0)
  label(t('共 '+count+' 件',count+(count===1?' item':' items')),width-margin,110,27,muted,500,true)
  c.imageSmoothingQuality = 'high'
  c.drawImage(photo,0,top,width,hero)
  let y = top+hero
  c.fillStyle = '#e9f3f4'
  c.fillRect(0,y,width,88)
  label(t('部件','Component'),margin,y+44,34)
  label(t('安装位置','Location'),884,y+44,34)
  label(t('数量','Qty'),width-margin,y+44,34,ink,600,true)
  y += 88
  for (const row of items) {
    const middle = y+row.height/2
    row.names.forEach((line,i)=>label(line,margin,middle+(i-(row.names.length-1)/2)*56,42))
    row.positions.forEach((line,i)=>label(line,884,middle+(i-(row.positions.length-1)/2)*56,36,muted,500))
    label(String(row.count),width-margin,middle,40,teal,650,true)
    y += row.height
    c.fillStyle = '#d7e3e7'
    c.fillRect(margin,y-2,width-2*margin,2)
  }
  label('Flex Simulator',margin,y+56,28,ink)
  label(t('模拟配置，仅供展示','Simulated configuration for illustration'),width-margin,y+56,26,muted,450,true)
  return image
}

// Read the scene synchronously before the next WebGL draw. The preview
// reuses these exact pixels when switching between photo and configuration.
export function showroomPhoto(scene:HTMLCanvasElement,state:Assembly,kind:'photo'|'onboard'|'sheet', finish:AppearanceId='flex') {
  const photo = document.createElement('canvas')
  const onboard = kind==='onboard'
  const w = scene.width, h = scene.height
  photo.width = onboard ? Math.min(w,Math.round(h*deckAspect)) : w
  photo.height = onboard ? Math.min(h,Math.round(w/deckAspect)) : h
  if (!photo.width || !photo.height) throw Error('Empty photo')
  photo.getContext('2d',{alpha:false})!.drawImage(scene,
    Math.floor((w-photo.width)/2),Math.floor((h-photo.height)/2),photo.width,photo.height,
    0,0,photo.width,photo.height)
  previewPhoto(photo,kind,onboard ? undefined : ()=>configurationSheet(photo,state,finish))
}
