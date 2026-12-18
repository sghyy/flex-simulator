import { BLUE, INK, MUTED, PANEL, RED, WHITE, type Painter } from './protocolPaint.ts'

type Layout = 'letters' | 'caps' | 'numbers' | 'symbols'
type Input = 'name' | 'network' | 'preview'

// The ODD has separate layouts for the alphanumeric name and the network SSID.
// This keyboard is a set of panel hit regions, never a browser text field.
function keyRows(layout: Layout, full: boolean) {
  if (layout === 'numbers' && !full) {
    return [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['abc', '0', '⌫']]
  }
  const caps = layout === 'caps'
  const letters = (keys: string) => [...(caps ? keys.toUpperCase() : keys)]
  const rows = layout === 'numbers' || layout === 'symbols'
    ? [
      [...(layout === 'symbols' ? '[]{}%^+' : '1234567890')],
      ['abc', ...(layout === 'symbols' ? '_\\|<>#=' : '-/:;()$&@"')],
      [layout === 'symbols' ? '123' : '#+=', ...".,?!'*~", '⌫'],
    ]
    : [
      letters('qwertyuiop'),
      ['123', ...letters('asdfghjkl')],
      [full ? '⇧' : caps ? 'abc' : 'ABC', ...letters('zxcvbnm'), '⌫'],
    ]
  if (full) rows.push(['space', 'return'])
  return rows
}

export function createPanelKeyboard() {
  let layout: Layout = 'letters'
  let text = ''
  let invalid = false
  function reset() {
    layout = 'letters'
    text = ''
    invalid = false
  }
  function paint(p: Painter, input: Input, back: () => void, submit: (value: string) => void, setup = false) {
    const { t, label, box, button, add } = p
    const name = input === 'name'
    const preview = input === 'preview'
    const title = name ? t('Rename robot', '重命名工作站') : preview ? 'Wi-Fi' : t('Join other network', '加入其他网络')
    const action = name ? t('Confirm', '确认') : preview ? t('Connect', '连接') : t('Continue', '继续')
    const min = name ? 1 : 2
    const max = name ? 17 : 32
    const validate = () => {
      invalid = !preview && (text.length < min || text.length > max)
      if (!invalid) submit(text)
    }
    if (setup) {
      p.glyph('back', 64, 62, 48)
      add(0, 10, 116, 100, back)
      label(name ? t('Name your robot', '给您的工作站起个名字') : title, 512, 62, 40, INK, 700, 562, 'center')
      if (name) label(t('Don’t worry, you can always change this in your settings.', '别担心，您可以在设置中随时更改这个名称。'),
        512, 131, 25, MUTED, 400, 944, 'center')
    } else p.back(title, back)
    button(action, 800, 32, 184, 60, validate)
    if (!name) label(preview ? t('Enter password', '输入密码') : t('Enter network name', '输入网络名称'), 102, 136, 22, invalid ? RED : INK, 400)
    const y = name ? 170 : 164
    box(100, y, 824, 72, invalid ? RED : BLUE, 10)
    box(102, y + 2, 820, 68, WHITE, 8)
    const value = preview ? '••••••••' : text
    const size = Math.min(32, 32 * 778 / Math.max(1, p.width(value, 32, 400)))
    label(value, name ? 512 : 122, y + 36, size, INK, 400, 790, name ? 'center' : 'left')
    if (!preview) box((name ? 512 + p.width(value, size, 400) / 2 : 122 + p.width(value, size, 400)) + 2, y + 18, 2, 36, BLUE, 1)
    if (name) {
      label(t('Enter up to 17 characters (letters and numbers only)', '输入最多 17 个字符（仅限字母和数字）'), 512, 267, 22, MUTED, 400, 900, 'center')
    }
    if (invalid) {
      const error = name
        ? t('Oops! Robot name must follow the character count and limitations.', '哎呀！工作站名称必须遵循字符计数和限制。')
        : t('Must be 2–32 characters long', '长度必须为 2–32 个字符')
      label(error, 512, name ? 301 : 266, 22, RED, 400, 900, 'center')
    } else if (preview) {
      label(t('Preview only. Password entry is disabled.', '仅供预览，密码输入已停用。'), 512, 265, 22, MUTED, 400, 900, 'center')
    }
    function keypress(key: string) {
      if (key === '123') layout = 'numbers'
      else if (key === 'abc') layout = 'letters'
      else if (key === 'ABC') layout = 'caps'
      else if (key === '⇧') layout = layout === 'caps' ? 'letters' : 'caps'
      else if (key === '#+=') layout = 'symbols'
      else if (key === 'return') validate()
      else if (!preview) {
        if (key === '⌫') text = text.slice(0, -1)
        else if (text.length <= max) text += key === 'space' ? ' ' : key
        invalid = text.length > max
      }
    }
    const rows = keyRows(layout, !name)
    const top = name ? 326 : 297
    const pitch = (600 - top - 16) / rows.length
    box(0, top, 1024, 600 - top, '#e8e9e9', 0)
    rows.forEach((row, r) => {
      const numeric = name && layout === 'numbers'
      const width = numeric ? 608 : 992
      const step = width / row.length
      const ky = top + 12 + r * pitch
      row.forEach((key, i) => {
        const kx = (1024 - width) / 2 + i * step + 4
        const display = key === 'space' ? t('space', '空格') : key === 'return' ? t('return', '回车') : key
        const control = key.length > 1 || key === '⌫' || key === '⇧'
        const enabled = !preview || (control && key !== 'space')
        const c = key === '⇧' && layout === 'caps' ? BLUE : control && key !== 'space' ? PANEL : WHITE
        box(kx, ky, step - 8, pitch - 8, c, 9)
        label(display, kx + (step - 8) / 2, ky + (pitch - 8) / 2, key.length > 1 ? 23 : 29, c === BLUE ? WHITE : enabled ? INK : MUTED, 600, step - 14, 'center')
        if (enabled) add(kx, ky, step - 8, pitch - 8, () => keypress(key), key === '⌫' ? reset : undefined)
      })
    })
  }
  return { reset, paint }
}
