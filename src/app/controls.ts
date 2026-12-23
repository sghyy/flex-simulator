import { t } from '../i18n'
import { createPreferences, maxSettingsBytes, type Preferences, type General } from '../settings'
import { schema, initialTier, type Parameter, type Values, type Preset } from '../graphics/settings'
import { title, presetLabel, label } from '../graphics/labels'
import { modeTitle, session, type Mode } from './session'
import { modeDefaults, modes } from '../graphics/modes.ts'

export function item<K extends keyof HTMLElementTagNameMap>(root: HTMLElement, tag: K, text = '', style = '') {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (style) node.className = style
  root.append(node)
  return node
}

export function button(root: HTMLElement, label: string, action: () => void, style = '') {
  const b = item(root, 'button', label, style)
  b.type = 'button'
  b.onclick = action
  return b
}

export function modal(title: string, closed: () => void) {
  const dialog = item(document.body, 'dialog', '', 'flex-ui')
  dialog.ariaLabel = title
  item(dialog, 'div', 'Flex Simulator', 'eyebrow')
  item(dialog, 'h2', title)
  dialog.onclose = () => { dialog.remove(); closed() }
  dialog.showModal()
  return dialog
}

export function select<V extends string | number | boolean>(
  root: HTMLElement, title: string, choices: readonly V[], current: V,
  label: (value: V) => string, change: (value: V) => void,
) {
  const row = item(root, 'label')
  item(row, 'span', title)
  const field = item(row, 'select')
  for (const value of choices) {
    const o = item(field, 'option', label(value))
    o.value = String(value)
    o.selected = current === value
  }
  field.onchange = () => change(choices[field.selectedIndex])
  return field
}

// Edit against a private snapshot. Cancel and Escape must not reallocate
// the active renderer's targets or write to the user's saved preferences.
export function settings(prefs: Preferences, closed: () => void) {
  const original = prefs.exportJSON()
  const draft = createPreferences(prefs.graphics.platform.profile, prefs.graphics.getCapabilities(),
    {width:innerWidth,height:innerHeight,dpr:devicePixelRatio}, () => {}, () => {}, navigator.language,
    () => ({getItem: () => original, setItem: () => {}}), prefs.mode)
  let selected:Mode = session?.mode ?? 'show'
  const dialog = modal(t('设置', 'Settings'), closed)
  dialog.classList.add('options')
  const tabs = item(dialog,'nav')
  const panel = item(dialog,'section')
  const notice = item(dialog,'div')
  notice.role = 'status'
  const foot = item(dialog,'div','','foot')
  const categories = {
    general:t('常规','General'), graphics:t('图形','Graphics'), sound:t('声音','Sound'),
    controls:t('控制','Controls'), aids:t('辅助','Accessibility'), data:t('数据','Data'),
  }
  type Tab = keyof typeof categories
  let tab: Tab = 'general'
  function draw() {
    panel.replaceChildren()
    for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.tab===tab))
    const g = draft.getSettings().general
    const graphics = draft.forMode(selected)
    const q = graphics.getSettings()
    const toggle = (key: keyof General, zh: string, en: string) => {
      const row = item(panel,'label')
      item(row,'span',t(zh,en))
      const field = item(row,'input')
      field.type = 'checkbox'
      field.checked = Boolean(g[key])
      field.onchange = () => draft.setGeneral({[key]:field.checked})
    }
    const slider = (key: keyof General, zh:string, en:string, min:number, max:number, unit='%') => {
      const row = item(panel,'label')
      const caption = item(row,'span')
      const input = item(row,'input')
      input.type='range'
      input.min=String(min)
      input.max=String(max)
      input.value=String(g[key])
      const describe = () => { caption.textContent=t(zh,en)+' · '+input.value+unit }
      input.oninput = () => { draft.setGeneral({[key]:Number(input.value)}); describe() }
      describe()
    }
    function option(parent:HTMLElement,key:Parameter) {
      const choices: readonly Values[Parameter][] = schema[key].options
      const field = select(parent,title(key),choices,q[key],v=>label(key,v),v=>{
        graphics.set(key,v)
        draw()
        panel.querySelector<HTMLSelectElement>('[data-key="'+key+'"]')?.focus({preventScroll:true})
      })
      field.dataset.key=key
      if (session) for (const [i,o] of Array.from(field.options).entries())
        o.disabled=!graphics.supports(key,choices[i])
    }
    switch (tab) {
      case 'general':
        select(panel,t('语言','Language'),['en-US','zh-CN','auto'] as const,g.language,
          v=>({'en-US':'English','zh-CN':'简体中文',auto:t('跟随浏览器','Browser')})[v],
          language=>draft.setGeneral({language}))
        select(panel,t('设备语言','Device language'),['follow','en-US','zh-CN'] as const,g.deviceLanguage,
          v=>({'en-US':'English','zh-CN':'简体中文',follow:t('跟随界面','Interface')})[v],
          deviceLanguage=>draft.setGeneral({deviceLanguage}))
        select(panel,t('帧率显示','FPS meter'),['off','simple','detail'] as const,
          !g.showFps?'off':g.fpsDetail?'detail':'simple',
          v=>({off:t('关','Off'),simple:t('简洁','Simple'),detail:t('详细','Detailed')})[v],
          v=>draft.setGeneral({showFps:v!=='off',fpsDetail:v==='detail'}))
        toggle('autoFullscreen','进入场景时自动全屏','Fullscreen on launch')
        item(panel,'small',t('浏览器允许时生效，返回主菜单时退出。','When supported by your browser. Returning to the menu exits fullscreen.'))
        break
      case 'graphics': {
        const modesBar=item(panel,'div','','mode-tabs')
        modesBar.role='group'
        modesBar.ariaLabel=t('场景画质','Mode graphics')
        for (const id of modes) {
          const current=draft.forMode(id).getSettings()
          const b=button(modesBar,modeTitle(id),()=>{
            selected=id
            draw()
            panel.querySelector<HTMLButtonElement>('[data-profile="'+id+'"]')?.focus({preventScroll:true})
          })
          b.dataset.profile=id
          b.ariaPressed=String(selected===id)
          item(b,'small',presetLabel(current.preset)+' · '+(current.fps?current.fps+' FPS':t('不限','Uncapped')))
        }
        item(panel,'small',{
          show:t('产品展示 · 优先保留材质、反射和阴影细节。','Product showcase · Prioritize surfaces, reflections and shadows.'),
          lab:t('第一人称 · 保留配件与线缆，关闭远景虚化。','First person · Accessories stay visible and depth of field stays off.'),
          replay:t('动作观察 · 与播放器画质同步，关闭虚化、反射和外接配件。','Playback · Synced with the timeline. No depth of field, reflections or external accessories.'),
        }[selected])
        const choices: Preset[] = ['low','balanced','high','ultra']
        if(q.preset==='custom') choices.push('custom')
        const preset = select(panel,t('画质','Quality'),choices,q.preset,presetLabel,v=>{
          if(v!=='custom')graphics.setPreset(v)
          draw()
          panel.querySelector('select')?.focus()
        })
        if(q.preset==='custom')preset.options[4].disabled=true
        option(panel,'scale')
        option(panel,'fps')
        if(session) {
          const e=graphics.getEffectiveSettings()
          item(panel,'small',t('预计渲染','Render target')+' · '+e.width+' × '+e.height+' · '+e.msaa+'× MSAA')
          item(panel,'small',t('设备建议','Suggested')+' · '+presetLabel(initialTier(graphics.getCapabilities())))
          if(e.limits.length) item(panel,'small',t(e.limits.join('、'),'Some settings are limited by hardware or pixel budget.'))
        } else item(panel,'small',t('进入场景后按硬件上限应用。画质不会随帧率变化。',
          'Hardware limits apply in the scene. Frame rate never changes the preset.'))
        const advanced = item(panel,'details')
        item(advanced,'summary',t('高级图形','Advanced graphics'))
        advanced.open = expanded
        advanced.ontoggle = () => { if(advanced.isConnected)expanded=advanced.open }
        for(const k of ['msaa','fxaa','ao','shadow','anisotropy'] as const) option(advanced,k)
        if(selected!=='replay') option(advanced,'reflection')
        if(selected==='show') {
          option(advanced,'dof')
          option(advanced,'peripherals')
        }
        for(const k of ['exposure','grain'] as const) if(graphics.platform.rules[k]==='user') option(advanced,k)
        const actions=item(panel,'div','','mode-actions')
        button(actions,t('恢复本模式默认','Reset this mode'),()=>{
          graphics.replace(modeDefaults()[selected])
          notice.textContent=t('保存后恢复本模式默认画质。','Save to restore this mode’s defaults.')
          draw()
        })
        button(actions,t('应用到全部模式','Apply to all modes'),()=>{
          for(const id of modes) if(id!==selected) draft.forMode(id).replace({...q})
          notice.textContent=t('三种模式已复制当前参数，保存后生效。','Copied to all three modes. Save to apply.')
          draw()
        })
        break
      }
      case 'sound':
        slider('soundVolume','音量','Volume',0,100)
        toggle('ambientSounds','环境音','Ambient sounds')
        toggle('actionSounds','操作音效','Action sounds')
        toggle('cueSound','提示音','Audio cues')
        break
      case 'controls':
        select(panel,t('实验室视角','Lab look'),['capture','drag'] as const,g.mouseLook,
          v=>v==='capture'?t('接管鼠标','Mouse look'):t('按住拖动','Drag'),mouseLook=>draft.setGeneral({mouseLook}))
        slider('orbitRotation','旋转速度','Orbit speed',50,150)
        slider('orbitZoom','缩放速度','Zoom speed',50,150)
        slider('orbitDampingMs','镜头阻尼','Damping',0,180,' ms')
        slider('lookSpeed','转头速度','Look speed',50,150)
        slider('walkSpeed','行走速度','Walk speed',50,150)
        slider('eyeHeight','视点高度','Eye height',140,185,' cm')
        toggle('manualActions','手动参与','Manual interaction')
        break
      case 'aids':
        toggle('headBob','行走起伏','Head bob')
        toggle('bodyVisible','第一人称身体','First-person body')
        toggle('armSwing','手臂摆动','Arm swing')
        toggle('operationHints','操作提示','Action hints')
        toggle('directionHints','方向提示','Direction hints')
        toggle('objectHighlights','物品高亮','Object highlights')
        toggle('bendAssist','弯腰辅助','Bend assist')
        break
      case 'data': {
        item(panel,'p',t('只管理模拟器偏好，不会覆盖装配或协议文件。','Preferences only. Layouts and recordings are separate.'))
        const picker = item(panel,'input')
        picker.type='file'
        picker.hidden=true
        picker.accept='.json'
        picker.onchange=async()=>{
          const file=picker.files?.[0]
          picker.value=''
          if(!file)return
          try{
            if(file.size>maxSettingsBytes)throw Error()
            draft.importJSON(await file.text())
            notice.textContent=t('已读取，保存后生效','Imported. Save to apply.')
          }catch{notice.textContent=t('设置文件无效','Invalid settings file')}
        }
        button(panel,t('导入设置','Import settings'),()=>picker.click(),'route')
        button(panel,t('导出设置','Export settings'),()=>{
          const a=document.createElement('a')
          a.download='Flex-Settings.json'
          a.href=URL.createObjectURL(new Blob([draft.exportJSON()],{type:'application/json'}))
          a.click()
          setTimeout(()=>URL.revokeObjectURL(a.href),2000)
        },'route')
        button(panel,t('恢复默认','Reset to defaults'),()=>{
          draft.reset()
          notice.textContent=t('保存后恢复默认设置','Save to restore the defaults.')
        },'route')
      }
    }
  }
  let expanded=false
  for (const key of Object.keys(categories) as Tab[])
    button(tabs,categories[key],()=>{tab=key;draw()}).dataset.tab=key
  button(foot,t('取消','Cancel'),()=>dialog.close())
  button(foot,t('保存设置','Save settings'),()=>{
    try{
      prefs.importJSON(draft.exportJSON())
      if(prefs.save())return dialog.close('save')
      prefs.importJSON(original)
      notice.textContent=t('浏览器无法保存设置','Browser storage unavailable')
    }catch{notice.textContent=t('应用设置失败，请检查选项','Cannot apply these settings. Check the selected options.')}
  },'primary')
  draw()
  tabs.querySelector('button')?.focus()
}
