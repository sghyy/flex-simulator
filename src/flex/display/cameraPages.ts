import { BLUE, INK, MUTED, PALE, PANEL, WHITE, type Painter } from './protocolPaint.ts'
import { cameraDefaults, imageGains, imageLevels, zoomLevels, type PanelPrefs } from './panelPreferences.ts'
import { levelTiles, radio, toggle } from './settingComponents.ts'

type Adjustment = 'brightness'|'contrast'|'saturation'
type Page = 'CameraPreferences'|'CameraControls'|'zoom'|Adjustment

// Preview the virtual deck only. The image is never persisted or sent
// to a service. A late frame cannot reopen a dismissed modal.
export function createCameraPages(prefs: PanelPrefs, refresh:()=>void, capture:()=>Promise<ImageBitmap>) {
  let page:Page = 'CameraPreferences'
  let modal: 'waiting'|'preview'|'error'|undefined
  let image: ImageBitmap | undefined
  let generation=0
  let time=''
  function close() {
    generation++
    modal=undefined
    image?.close()
    image=undefined
  }
  async function preview() {
    close()
    const id=generation
    modal='waiting'
    try {
      const frame=await capture()
      if (id!==generation) return frame.close()
      image=frame
      time=new Date().toLocaleTimeString()
      modal='preview'
    } catch {
      if (id!==generation) return
      modal='error'
    }
    refresh()
  }
  function paint(p:Painter, back:()=>void, run?: {confirmed:boolean; confirm:()=>void}) {
    const {t}=p, data=prefs.data
    const title={
      zoom:t('Zoom','变焦'),brightness:t('Brightness','亮度'),
      contrast:t('Contrast','对比度'),saturation:t('Saturation','饱和度'),
    }
    const zooms=[t('Default','默认'),t('Moderate','适中'),t('Maximum','最大')]
    const labels=zoomLevels.map((n,i)=>zooms[i]+' ('+n+'×)')
    if (page==='CameraPreferences') {
      p.back(run ? t('Camera','摄像头') : t('Camera preferences','摄像头偏好设置'), back, run ? 490 : 865)
      if (run?.confirmed) {
        p.label(data.camera ? t('Camera enabled','摄像头已启用') : t('Camera disabled','摄像头已停用'),918,62,25,INK,600,390,'right')
        p.mark(955,62,true)
      } else if (run) p.button(t('Confirm preferences','确认偏好设置'),642,30,342,64,run.confirm,BLUE,WHITE,24)
      p.list(124,476,data.camera ? 666 : 238, y=>{
        p.multi(t('The deck camera offers live video monitoring during protocol runs and supports image capture.',
          '工作台摄像头在协议运行期间提供实时视频监控，并支持图像拍摄。'),40,y+36,936,25,INK)
        y+=90
        p.box(40,y,944,86,PANEL)
        p.label(t('Camera','摄像头'),64,y+43)
        p.label(data.camera?t('Enabled','已启用'):t('Disabled','已停用'),854,y+43,24,MUTED,400,240,'right')
        toggle(p,882,y+43,data.camera)
        p.add(40,y,944,86,()=>prefs.toggle('camera'))
        if (!data.camera) return
        y+=86
        p.label(t('Usage preferences','使用偏好设置'),40,y+43,28,INK,700)
        y+=80
        const usage = (key:'live'|'recoveryImage', text:string, info:string) => {
          p.box(40,y,944,112,PANEL)
          p.label(text,64,y+35)
          p.multi(info,64,y+76,785,22,MUTED,400)
          toggle(p,882,y+56,data[key])
          p.add(40,y,944,112,()=>prefs.toggle(key))
          y+=120
        }
        usage('live', t('Live video','实时视频'), t('View a live feed of the deck in the Opentrons App.','在 Opentrons 应用中查看工作台的实时画面。'))
        usage('recoveryImage',t('Error recovery','错误恢复'), t('Capture an image when a run pauses on an error.','因出错暂停运行时拍摄图像。'))
        p.label(t('Camera controls','摄像头控制'),40,y+36,28,INK,700)
        y+=72
        p.box(40,y,944,108,PANEL)
        p.label(t('Image and video settings','图像和视频设置'),64,y+34)
        p.label(t('Configure camera settings','配置摄像头设置'),64,y+75,24,MUTED,400)
        p.glyph('next',938,y+54,40)
        p.add(40,y,944,108,()=>{ page='CameraControls' })
      })
    } else if (page==='CameraControls') {
      p.back(t('Image and video settings','图像和视频设置'),()=>{page='CameraPreferences'},601)
      p.button(t('Preview image','预览图像'),724,30,260,64,()=>void preview(),BLUE,WHITE,24)
      const keys=['zoom','brightness','contrast','saturation'] as const
      keys.forEach((k,i)=>{
        const y=124+i*88
        p.box(40,y,944,80,PANEL)
        p.label(title[k],64,y+40)
        p.label(k==='zoom'?labels[zoomLevels.indexOf(data.zoom)]:data[k]+'%',874,y+40,26,MUTED,400,450,'right')
        p.glyph('next',936,y+40,40)
        p.add(40,y,944,80,()=>{page=k})
      })
      p.button(t('Reset settings to default','恢复默认设置'),40,492,944,68,()=>prefs.change(cameraDefaults),PALE,INK,26)
      if (modal) {
        p.dim(close,78,20,868,560)
        p.label(t('Image preview','图像预览')+(image?' · '+time:''),108,63,29,INK,700)
        p.label(t('Simulated deck','模拟甲板'),856,63,22,MUTED,400,250,'right')
        p.label('×',903,61,46,INK,400,50,'center')
        p.add(865,22,80,80,close)
        if (image) {
          const {ctx}=p
          const scale=data.zoom*Math.max(800/image.width,450/image.height)
          ctx.save()
          ctx.beginPath()
          ctx.rect(112,100,800,450)
          ctx.clip()
          const [brightness,contrast,saturation]=imageGains(data)
          ctx.filter=`brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`
          ctx.drawImage(image,512-image.width*scale/2,325-image.height*scale/2,image.width*scale,image.height*scale)
          ctx.restore()
        } else p.label(modal==='waiting'?t('Capturing…','正在获取图像…'):t('Preview unavailable','预览不可用'),512,324,30,MUTED,400,760,'center')
      }
    } else {
      const field=page
      p.back(title[field],()=>{page='CameraControls'})
      if (field==='zoom') {
        p.label(t('Adjust how the deck appears in images and videos.','调整工作台在图像和视频中的显示大小。'),40,153,25,MUTED,400)
        zoomLevels.forEach((n,i)=>radio(p,204+i*104,labels[i],n===data.zoom,()=>prefs.change({zoom:n})))
      } else {
        const subtext={ brightness:t('Adjust image brightness.','调整图像亮度。'),
          contrast:t('Adjust image contrast.','调整图像对比度。'), saturation:t('Adjust color saturation.','调整图像色彩饱和度。') }
        p.label(subtext[field],40,154,26,MUTED,400)
        levelTiles(p,imageLevels.length-1,0,imageLevels.indexOf(data[field]),n=>prefs.change({[field]:imageLevels[n]}))
      }
    }
  }
  return { paint, get page(){return modal ?? page}, reset(){close();page='CameraPreferences'} }
}
