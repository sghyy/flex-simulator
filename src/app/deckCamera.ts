import { cameraDefaults, imageLevels, zoomLevels, type PanelPrefs, type PanelValues } from '../flex/display/panelPreferences.ts'
import { t } from '../i18n.ts'
import { button, item, modal } from './controls.ts'
import css from './deckCamera.css?inline'

export type CameraControls = { enter():void; settings():void; leave():void; sync():void; active():boolean }

// Both outer viewers edit the same device preference object that paints the
// touchscreen. Live monitoring and recovery are usage flags, not media APIs.
export function deckControls(prefs:PanelPrefs, canvas:HTMLCanvasElement, active:()=>boolean,
  show:(visible:boolean)=>void, refresh:()=>void):CameraControls {
  let repaint:(()=>void)|undefined
  function settings(){
    if(document.querySelector('dialog[open]'))return
    const dialog=modal(t('机内摄像头','Onboard camera'),()=>{
      repaint=undefined
      canvas.focus({preventScroll:true})
    })
    dialog.classList.add('deck-controls')
    dialog.addEventListener('keydown',e=>e.stopPropagation())
    item(dialog,'style',css)
    const fields:(()=>void)[]=[]
    const change=(next:Partial<PanelValues>)=>{
      if(!prefs.change(next))status.textContent=t('无法保存，仅本次生效。','Storage unavailable. Changes apply to this session only.')
      if(next.camera!==undefined)show(next.camera)
      refresh()
      repaint?.()
    }
    function toggle(parent:HTMLElement,id:'camera'|'live'|'recoveryImage',label:string){
      const row=item(parent,'label')
      item(row,'span',label)
      const field=item(row,'input')
      field.type='checkbox'
      field.dataset.cameraKey=id
      field.onchange=()=>change({[id]:field.checked})
      fields.push(()=>field.checked=prefs.data[id])
      return field
    }
    const camera=toggle(dialog,'camera',t('启用摄像头','Enable camera'))
    const options=item(dialog,'div','','deck-options')
    toggle(options,'live',t('实时视频','Live video'))
    toggle(options,'recoveryImage',t('错误恢复','Error recovery'))
    item(options,'div',t('图像和视频设置','Image and video settings'),'section-title')
    function levels(key:keyof typeof cameraDefaults,label:string){
      const row=item(options,'div','','camera-adjust')
      item(row,'span',label)
      const group=item(row,'div')
      group.role='group'
      group.ariaLabel=label
      group.dataset.cameraKey=key
      for(const n of key==='zoom'?zoomLevels:imageLevels){
        const b=button(group,n+(key==='zoom'?'×':'%'),()=>change({[key]:n}))
        b.dataset.value=String(n)
        fields.push(()=>b.setAttribute('aria-pressed',String(n===prefs.data[key])))
      }
    }
    levels('zoom',t('变焦','Zoom'))
    levels('brightness',t('亮度','Brightness'))
    levels('contrast',t('对比度','Contrast'))
    levels('saturation',t('饱和度','Saturation'))
    const status=item(dialog,'small',t('三个模式共用虚拟摄像头设置。','Virtual camera settings are shared across all three modes.'))
    status.ariaLive='polite'
    const foot=item(dialog,'div','','foot')
    const reset=button(foot,t('恢复默认图像','Reset image'),()=>change(cameraDefaults))
    reset.dataset.cameraReset=''
    button(foot,t('完成','Done'),()=>dialog.close(),'primary')
    repaint=()=>{
      for(const update of fields)update()
      options.hidden=reset.hidden=!prefs.data.camera
    }
    repaint()
    if(!prefs.data.camera)camera.focus()
  }
  return {
    active, settings,
    enter(){if(prefs.data.camera)show(true);else settings()},
    leave(){show(false)},
    sync(){
      if(active()&&!prefs.data.camera)show(false)
      repaint?.()
      refresh()
    },
  }
}
