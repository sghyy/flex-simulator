import { deckAspect } from '../flex/visual/deckPreview.ts'
import type { Assembly } from '../flex/runtime/assembly.ts'
import { t } from '../i18n.ts'
import { partName, layerTitle } from './sceneText.ts'
import { configurationRows, showroomFrame } from './showroomLayout.ts'

// Called synchronously between the scene pass and HUD. Copy once, without
// enabling preserveDrawingBuffer or keeping a second WebGL context around.
export function showroomPhoto(scene: HTMLCanvasElement, state?: Assembly, onboard=false) {
  const image = document.createElement('canvas')
  const w = scene.clientWidth, h = scene.clientHeight
  const area = state ? showroomFrame(w,h) : { width:w, height:h }
  const sw = onboard ? Math.min(scene.width,Math.round(scene.height*deckAspect)) : Math.round(scene.width * area.width / w)
  const sh = onboard ? Math.min(scene.height,Math.round(scene.width/deckAspect)) : Math.round(scene.height * area.height / h)
  const rows = state ? configurationRows(state).map(({ part, positions }) => ({
    name:partName(part), count:positions.length, location:positions.map(layerTitle).join('  ·  '),
  })) : []
  const width = state ? 1440 : sw
  const photoHeight = state ? Math.round(Math.min(1140, width * sh / sw)) : sh
  const photoWidth = Math.round(photoHeight * sw / sh)
  const columns = Math.ceil((rows.length + 1) / 2)
  image.width = width
  image.height = state ? photoHeight + 222 + columns * 82 : sh
  const c = image.getContext('2d', {alpha:false})!
  c.fillStyle = '#081828'
  c.fillRect(0, 0, image.width, image.height)
  c.drawImage(scene, onboard?(scene.width-sw)/2:0, onboard?(scene.height-sh)/2:0, sw, sh, (width - photoWidth) / 2, 0, photoWidth, photoHeight)
  if (state) {
    c.translate(0,photoHeight)
    c.fillStyle = '#f3f7f8'
    c.fillRect(0,0,width,image.height-photoHeight)
    c.fillStyle = '#11263b'
    c.font = '600 46px system-ui'
    c.fillText('Opentrons Flex',58,76)
    c.fillStyle = '#087367'
    c.font = '500 28px system-ui'
    c.textAlign = 'right'
    c.fillText(t('配置清单','Configuration summary'),width-58,76)
    c.textAlign = 'left'
    rows.unshift({name:t('Flex 主机','Flex instrument'),count:1,location:t('基础设备','Base system')})
    rows.forEach(({name,count,location},i) => {
      const x = 58 + Math.floor(i / columns) * 682, y = 120 + i % columns * 82
      c.fillStyle = '#cad6db'
      c.fillRect(x,y,636,1)
      c.fillStyle = '#11263b'
      c.font = '600 23px system-ui'
      c.fillText(name,x,y+33,550)
      c.fillText('× '+count,x+574,y+33,62)
      c.fillStyle = '#436171'
      c.font = '20px system-ui'
      c.fillText(location,x,y+61,628)
    })
    c.font = '19px system-ui'
    c.fillText(t('Flex Simulator  /  模拟配置，仅供展示','Flex Simulator  /  Simulated configuration for illustration'),58,columns*82+180)
  }
  return new Promise<void>((resolve,reject) => image.toBlob(blob => {
    if (!blob) return reject(new Error('PNG encoding failed'))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = onboard ? 'Flex-onboard.png' : state ? 'Flex-configuration.png' : 'Flex-showroom.png'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href),3000)
    image.width = image.height = 0
    resolve()
  },'image/png'))
}
