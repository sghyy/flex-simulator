import { t } from '../i18n.ts'
import { button, item } from '../app/controls.ts'

// A modal keeps keyboard controls and pointer gestures away from the scene.
// Keep one encoded file active. Sharing and downloading both use this file.
export function previewPhoto(photo:HTMLCanvasElement, kind:'sheet'|'photo'|'onboard',
  sheet?:()=>HTMLCanvasElement) {
  const dialog = item(document.body,'dialog','','sr-preview')
  const title = kind==='onboard' ? t('机内摄像头','Onboard camera') : t('照片预览','Photo preview')
  dialog.ariaLabel = title
  const header = item(dialog,'header')
  item(header,'strong',title)
  const tools = item(header,'div','','sr-preview-tools')
  const fit = button(tools,'',()=>scale(view==='fit'?'width':'fit'))
  const zoom = button(tools,'',()=>scale(view==='large' ? (fit.hidden?'fit':'width') : 'large'))
  zoom.dataset.photoZoom = ''
  const close = button(tools,'×',()=>dialog.close())
  close.ariaLabel = t('关闭预览','Close preview')
  close.dataset.closePhoto = ''
  const stage = item(dialog,'div','','sr-preview-stage')
  const image = item(stage,'img')
  image.alt = title
  image.hidden = true
  const status = item(stage,'span')
  status.role = 'status'
  const footer = item(dialog,'footer')
  const modes = item(footer,'div','','sr-preview-modes')
  const tabs = sheet ? [button(modes,t('仅照片','Photo'),()=>render(false)),
    button(modes,t('附配置清单','With parts list'),()=>render(true))] : []
  if (!sheet) item(modes,'strong','16 : 9')
  const info = item(footer,'small')
  const actions = item(footer,'div','','sr-preview-actions')
  const share = button(actions,t('分享','Share'),async()=>{
    if (!file || sharing) return
    sharing = true
    share.disabled = true
    try {
      await navigator.share({files:[file]})
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        hint.textContent = t('分享不可用，请下载或长按图片保存。','Sharing unavailable. Download or touch and hold the image.')
      }
    } finally {
      sharing = false
      share.disabled = false
    }
  })
  share.hidden = true
  share.dataset.sharePhoto = ''
  const save = item(actions,'a',t('下载 PNG','Download PNG'))
  save.dataset.savePhoto = ''
  save.hidden = true
  const hint = item(footer,'small','','sr-preview-hint')
  hint.role = 'status'
  const touch = navigator.maxTouchPoints > 0
  let file:File|undefined, url='', revision=0, sharing=false
  type View = 'fit'|'width'|'large'
  let view:View = 'fit'

  function scale(next:View) {
    view = next
    stage.dataset.view = view
    fit.textContent = view==='fit' ? t('适宽','Fit width') : t('全图','Fit all')
    zoom.textContent = view==='large' ? t('缩小','Zoom out') : t('放大','Zoom in')
    zoom.setAttribute('aria-pressed',String(view==='large'))
    stage.scrollTo(0,0)
  }
  function release() {
    image.hidden = true
    image.removeAttribute('src')
    save.removeAttribute('href')
    if (url) URL.revokeObjectURL(url)
    url = ''
    file = undefined
  }
  async function render(withList:boolean) {
    const id = ++revision
    fit.hidden = !withList
    scale(withList?'width':'fit')
    release()
    zoom.disabled = true
    save.hidden = share.hidden = true
    info.textContent = hint.textContent = ''
    tabs.forEach((tab,index)=>tab.setAttribute('aria-pressed',String(index===Number(withList))))
    status.hidden = false
    status.textContent = t('正在生成预览…','Preparing preview…')
    let source:HTMLCanvasElement|undefined
    try {
      source = withList && sheet ? sheet() : photo
      const {width,height} = source
      const blob = await new Promise<Blob|null>(resolve=>source!.toBlob(resolve,'image/png'))
      if (id!==revision || !dialog.open) return
      if (!blob) throw Error('PNG encoding failed')
      const name = kind==='onboard'?'Flex-onboard.png':withList?'Flex-configuration.png':'Flex-showroom.png'
      const png = new File([blob],name,{type:'image/png'})
      url = URL.createObjectURL(png)
      image.src = url
      await image.decode()
      if (id!==revision || !dialog.open) return
      file = png
      image.alt = withList ? t('整机图与配置清单','Instrument and parts list') : title
      status.hidden = true
      image.hidden = false
      zoom.disabled = false
      save.href = url
      save.download = name
      save.hidden = false
      info.textContent = width+' × '+height+' px'
      try {
        share.hidden = !navigator.share || !navigator.canShare?.({files:[png]})
      } catch { share.hidden = true }
      if (touch) hint.textContent = share.hidden
        ? t('可尝试长按图片保存，或下载 PNG。','Touch and hold the image or download the PNG.')
        : t('可长按图片，或在系统分享菜单中选择保存。','Touch and hold, or use Share for saving options.')
    } catch {
      if (id!==revision || !dialog.open) return
      release()
      status.textContent = t('预览失败，请关闭后重试。','Preview failed. Close and try again.')
    } finally {
      if (source && source!==photo) source.width = source.height = 0
    }
  }
  dialog.onclose = ()=>{
    revision++
    release()
    photo.width = photo.height = 0
    dialog.remove()
  }
  image.ondblclick = ()=>zoom.click()
  dialog.showModal()
  close.focus()
  void render(kind==='sheet')
}
