import type { ProtocolView } from '../runtime/protocolView.ts'
import { BLUE, INK, MUTED, PALE, PANEL, RED, WHITE, type Painter, type Dialog } from './protocolPaint.ts'

export type DeviceDisplay = {
  pipettes: () => readonly (string | null)[]
  instruments: () => void
  camera?: () => CameraView
  capture?: () => Promise<ImageBitmap>
}
export type CameraView = { enabled: boolean; stream: boolean; recovery: boolean }

export function catalogDialog(
  p: Painter, v: ProtocolView, key: Extract<Dialog, 'delete' | 'attach' | 'exitQuick'>,
  dismiss: () => void, proceed: () => void,
) {
  const { t, dim, label, multi, button } = p
  const deleting = key === 'delete'
  const attaching = key === 'attach'
  const title = deleting ? t('Delete protocol?', '删除协议？')
    : attaching ? t('Attach a pipette', '安装移液器') : t('Exit quick transfer?', '退出快速转移？')
  const body = deleting ? t('This built-in example and its run history are protected.', '内置演示及其运行历史受保护，无法删除。')
    : attaching ? t('Quick transfer requires an attached pipette.', '快速转移需要先安装移液器。')
    : t('You will lose all progress on this quick transfer.', '此快速转移中未保存的进度将丢失。')
  const top = deleting ? 104 : 132
  dim(dismiss, 147, top, 730, 600 - 2 * top)
  p.mark(195, top + 48, false, 32, attaching ? RED : '#f09d20')
  label(title, 228, top + 48, 28, INK, 700, 600)
  p.box(147, top + 95, 730, 1, PANEL, 0)
  if (deleting) multi(v.title, 179, 251, 666, 22, INK, 600, 3)
  multi(body, 179, deleting ? 342 : 287, 666, 24, MUTED, 400, 3)
  button(attaching ? t('Exit', '退出') : t('Cancel', '取消'), 179, 508 - top, 329, 60, dismiss, PALE, INK)
  button(attaching ? t('Attach pipette', '安装移液器') : t('Delete', '删除'), 516, 508 - top, 329, 60,
    deleting ? undefined : proceed, attaching ? BLUE : RED)
}
