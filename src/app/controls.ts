import { t } from '../i18n'
import type { Preferences } from '../settings'
import { presetNames, type Tier } from '../graphics/settings'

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

export function settings(prefs: Preferences, closed: () => void) {
  const original = prefs.exportJSON()
  const dialog = modal(t('设置', 'Settings'), () => {
    if (dialog.returnValue !== 'save') prefs.importJSON(original)
    closed()
  })
  const { general, graphics } = prefs.getSettings()
  select(dialog, t('语言', 'Language'), ['en-US','zh-CN','auto'] as const, general.language,
    v => ({ 'en-US':'English','zh-CN':'简体中文',auto:t('浏览器','Browser') })[v],
    language => prefs.setGeneral({ language }))
  select(dialog, t('画质', 'Quality'), ['auto','low','balanced','high','ultra'] as const,
    graphics.preset as Tier, v => t(presetNames[v], v[0].toUpperCase() + v.slice(1)), v => prefs.graphics.setPreset(v))
  select(dialog, t('帧率上限', 'Frame limit'), [30,60,90,120,0] as const, graphics.fps,
    v => v ? v + ' FPS' : t('跟随浏览器','Browser'), v => prefs.graphics.set('fps', v))
  select(dialog, t('帧率显示', 'FPS meter'), [true,false], general.showFps,
    v => v ? t('开启','On') : t('关闭','Off'), showFps => prefs.setGeneral({ showFps }))
  const notice = item(dialog, 'p')
  notice.role = 'status'
  const foot = item(dialog, 'div', '', 'foot')
  button(foot, t('取消','Cancel'), () => dialog.close())
  button(foot, t('保存设置','Save settings'), () => {
    if (prefs.save()) dialog.close('save')
    else notice.textContent = t('浏览器无法保存设置','Browser storage unavailable')
  }, 'primary')
}
