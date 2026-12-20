import { lensCentreOffset } from '../world/cardboard.ts'
import { t } from '../i18n'
import type { SettingsPaint } from './hudTypes'
import type { PhoneVR } from './phoneVR.ts'

type Paint = Pick<SettingsPaint, 'text' | 'box' | 'icon' | 'add'>

export function drawPhoneVR(
  vr: PhoneVR, w: number, h: number, paint: Paint, exit: () => void, refresh: () => void,
) {
  const { text, box, add, icon } = paint
  const dark = 'rgba(9,24,34,.94)', mint = '#88f2dd', white = '#f5fbfc'
  const cx = w / 2, cy = h / 2
  if (vr.mode === 'dual') {
    add(t('返回单屏', 'Return to single view'), 0, 0, w, h, vr.mono)
    if (vr.countdown) {
      const offset = lensCentreOffset(w, h)
      for (const x of [cx - offset, cx + offset]) {
        const width = Math.min(172, w * 0.4)
        box(x - width / 2, cy - 40, width, 80, 18, dark)
        text(t('戴好眼镜，面向正前方', 'Put on viewer · Face ahead'), x, cy - 18, 13, white, 600, 'center', width - 16)
        text(String(vr.countdown), x, cy + 12, 26, mint, 700)
      }
    }
    return
  }
  function button(title: string, label: string, x: number, y: number, width: number, act: () => void, primary = false) {
    const hot = add(title, x, y, width, 44, act)
    box(x, y, width, 44, 13, primary ? (hot ? '#adf9eb' : mint) : hot ? '#355361' : '#203b49')
    text(label, x + width / 2, y + 22, 14, primary ? '#0d302f' : white, 650, 'center', width - 16)
  }
  const close = t('退出手机 VR', 'Exit phone VR')
  const fixed = t('双目预览', 'Stereo preview')
  function preview() {
    vr.stop()
    refresh()
  }
  if (vr.mode === 'mono') {
    const portrait = h > w
    const bar = Math.min(366, w - 28), x = cx - bar / 2, y = 18
    box(x, y, bar, 58, 20, dark, '#ffffff24')
    const label = t('重新居中', 'Recenter')
    button(close, t('退出', 'Exit'), x + 7, y + 7, 66, exit)
    button(label, label, x + 79, y + 7, 100, vr.recenter)
    if (portrait) {
      text(t('请横放手机', 'Rotate phone'), x + (bar + 178) / 2, y + 29, 14, mint, 650, 'center', bar - 200)
    } else {
      button(t('进入双眼模式', 'Enter headset view'), t('双眼模式', 'Headset view'), x + 185, y + 7, bar - 192, vr.dual, true)
    }
    const note = portrait ? t('转动手机，环顾四周', 'Turn your phone to look around')
      : t('双眼模式下轻点画面返回', 'Tap the screen to leave headset view')
    box(cx - 114, 82, 228, 29, 14, '#091822cb')
    text(note, cx, 97, 12, white, 500, 'center', 208)
    return
  }
  const reason = vr.failure
  const detail = reason === 'denied'
    ? t('请在浏览器设置中允许访问运动与方向。', 'Allow motion access in your browser settings.')
    : reason === 'insecure'
      ? t('请使用 HTTPS 打开手机 VR。', 'Open this page over HTTPS to enable tracking.')
      : reason === 'missing'
        ? t('此浏览器未提供方向传感器。', 'No orientation sensor is available in this browser.')
        : reason === 'no-data'
          ? t('没有收到完整的方向数据，请检查权限和传感器。', 'No orientation data. Check permissions and sensors.')
          : t('如浏览器请求权限，请允许访问运动与方向。', 'Allow motion and orientation access if asked.')
  box(0, 0, w, h, 0, '#04152277')
  const width = Math.min(408, w - 32)
  box(cx - width / 2, cy - 98, width, 196, 22, dark, '#e7ffff44')
  icon(11, cx, cy - 69, 24, mint)
  text(reason ? t('无法跟随转头', 'Head tracking unavailable') : t('正在连接方向传感器', 'Connecting to sensors'),
    cx, cy - 33, 19, white, 700)
  text(detail, cx, cy + 1, 13, '#c0d2da', 500, 'center', width - 28)
  const half = (width - 44) / 2
  button(close, t('返回', 'Back'), cx - half - 4, cy + 34, half, exit)
  button(fixed, t('固定双目预览', 'Fixed stereo preview'), cx + 4, cy + 34, half, preview, true)
}
