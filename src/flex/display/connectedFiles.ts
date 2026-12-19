export type ProtocolRecord = {runId:string; title:string; startedAt:number; result:'completed'|'failed'|'stopped'}
import {
  BLUE, DARK_GREEN, GREEN, INK, LIGHT_RED, MUTED, PANEL, RED, WHITE, stamp, type Painter,
} from './protocolPaint.ts'

type Modal = 'DownloadDiagnosticFiles' | 'DownloadProtocolRunRecords' | 'DeleteProtocolRunRecords'
  | 'ConfirmDeleteAllRunRecords' | 'ConfirmRunRecord' | 'DownloadRunRecord' | 'DeleteRunRecord'

// This simulator has no access-control service, audit data or mounted drives.
// As in the disconnected ODD, all file operations end at the USB picker.
export function createFileManager() {
  let records = false
  let modal: Modal | undefined
  let selectedId: string | undefined
  function close() {
    modal = undefined
    selectedId = undefined
  }
  function reset() {
    records = false
    close()
  }
  function paint(p: Painter, back: () => void, history: readonly ProtocolRecord[]) {
    const { add, t, label, box, button, multi } = p
    const hasRecords = records && history.length > 0
    if ((records && !hasRecords) || (selectedId && !history.some(r => r.runId === selectedId))) close()
    p.back(t('File Manager', '文件管理器'), back, 410)
    if (!records || hasRecords) {
      const x = hasRecords ? 535 : 748
      box(x, 32, 236, 60, BLUE, 30)
      p.glyph('update', x + 39, 62, 29, WHITE)
      label(t('Download all', '全部下载'), x + 136, 62, 22, WHITE, 600, 160, 'center')
      add(x, 32, 236, 60, () => { modal = records ? 'DownloadProtocolRunRecords' : 'DownloadDiagnosticFiles' })
      if (hasRecords) button(t('Delete all', '全部删除'), 779, 32, 205, 60, () => { modal = 'ConfirmDeleteAllRunRecords' }, RED)
    }
    box(40, 124, 944, 72, PANEL, 36)
    for (const recordTab of [false, true]) {
      const x = recordTab ? 512 : 46
      const active = records === recordTab
      if (active) box(x, 130, 466, 60, WHITE, 30)
      label(recordTab ? t('Protocol Run Records', '协议运行记录') : t('Diagnostic Files', '诊断文件'),
        x + 233, 160, 22, active ? INK : MUTED, 600, 444, 'center')
      add(x, 130, 466, 60, () => { records = recordTab })
    }
    if (!records) {
      label(t('File type', '文件类型'), 64, 238, 22)
      const files = [t('Troubleshooting Logs', '故障排查日志'), t('Calibration Logs', '校准日志')]
      files.forEach((file, i) => {
        const y = 264 + i * 80
        box(40, y, 944, 72, PANEL, 12)
        label(file, 64, y + 36, 22)
      })
    } else if (!hasRecords) {
      box(40, 220, 944, 340, PANEL, 12)
      label(t('No run records found', '未找到运行记录'), 512, 390, 32, INK, 600, 864, 'center')
    } else {
      label(t('Protocol name', '运行协议名称'), 64, 238, 22)
      label(t('Last run date', '上次运行日期'), 504, 238, 22)
      label(t('Run status', '运行状态'), 742, 238, 22)
      p.list(264, 336, history.length * 88 + 32, start => {
        history.forEach((run, i) => {
          const y = start + i * 88
          const ok = run.result === 'completed'
          const failed = run.result === 'failed'
          const status = ok ? t('Succeeded', '成功') : failed ? t('Failed', '失败') : t('Stopped', '已停止')
          const color = ok ? DARK_GREEN : failed ? RED : MUTED
          box(40, y, 944, 80, ok ? GREEN : failed ? LIGHT_RED : PANEL, 12)
          label(run.title, 64, y + 40, 22, INK, 600, 420)
          label(stamp(run.startedAt), 504, y + 40, 22, MUTED, 400, 220)
          box(742, y + 34, 12, 12, color, 6)
          label(status, 766, y + 40, 21, color, 600, 132)
          for (const dy of [-12, 0, 12]) box(936, y + 36 + dy, 8, 8, INK, 4)
          add(904, y, 80, 80, () => {
            selectedId = run.runId
            modal = 'ConfirmRunRecord'
          })
        })
      })
    }

    if (!modal) return
    if (modal === 'ConfirmRunRecord') {
      p.dim(close, 501, 40, 483, 194)
      for (const remove of [false, true]) {
        const y = remove ? 137 : 49
        const color = remove ? RED : INK
        if (remove) {
          box(523, y, 439, 1, PANEL, 0)
          box(542, y + 36, 26, 25, RED, 3)
          box(538, y + 29, 34, 4, RED, 1)
          box(548, y + 24, 14, 5, RED, 1)
          for (const dx of [0, 7]) box(550 + dx, y + 40, 3, 16, WHITE, 1)
        } else p.glyph('update', 555, y + 44, 40)
        label(remove ? t('Delete protocol files', '删除协议文件') : t('Download protocol files', '下载协议文件'),
          596, y + 44, 26, color, 400, 364)
        add(501, y, 483, 88, () => { modal = remove ? 'DeleteRunRecord' : 'DownloadRunRecord' })
      }
      return
    }
    if (modal === 'ConfirmDeleteAllRunRecords') {
      p.dim(close, 147, 46, 730, 508)
      p.mark(194, 100, false, 34, RED)
      label(t('Delete all protocol run records?', '是否删除所有协议运行记录？'), 227, 100, 28, INK, 700, 560)
      label('×', 829, 100, 36, INK, 400, 56, 'center')
      add(787, 46, 90, 104, close)
      box(147, 150, 730, 1, PANEL, 0)
      multi(t('Deleting all protocol run records will permanently remove them from the robot, along with all associated files. This action cannot be undone.',
        '删除所有协议运行记录将永久从机器人中移除这些记录及其所有关联文件。此操作无法撤销。'), 179, 226, 666, 22, MUTED, 400, 5)
      multi(t('We recommend downloading all protocol files before proceeding.',
        '建议在继续操作前下载所有协议文件。'), 179, 324, 666, 22, MUTED, 400, 2)
      button(t('Download all protocol files', '下载所有协议文件'), 179, 383, 666, 60, () => { modal = 'DownloadProtocolRunRecords' })
      button(t('Delete all protocol records', '删除所有运行协议记录'), 179, 454, 666, 60, () => { modal = 'DeleteProtocolRunRecords' }, RED)
      return
    }
    const title = modal === 'DownloadDiagnosticFiles' ? t('Download diagnostic files', '下载诊断文件') :
      modal === 'DownloadProtocolRunRecords' ? t('Download all protocol run records', '下载所有协议运行记录') :
        modal === 'DeleteProtocolRunRecords' ? t('Delete all protocol run records', '删除所有协议运行记录') :
          t('Download protocol run record', '下载协议运行记录')
    const steps = modal === 'DeleteProtocolRunRecords' || modal === 'DeleteRunRecord' ? 1 : 2
    p.dim(close, 40, 40, 944, 520)
    label(title, 72, 96, 22, INK, 600, 618)
    if (modal !== 'DownloadDiagnosticFiles') {
      label('Step 1 / ' + steps, 80 + p.width(title, 22, 600), 96, 22, MUTED, 600, 130)
    }
    button(t('Exit', '退出'), 844, 68, 108, 56, close, PANEL, INK, 22, 28)
    box(72, 145, 880, 6, PANEL, 3)
    box(72, 145, 880 / steps, 6, BLUE, 3)
    box(72, 184, 880, 344, PANEL, 12)
    p.mark(512, 259, false, 48, INK)
    label(t('No external memory drives detected', '未检测到外部存储设备'), 512, 329, 32, INK, 600, 800, 'center')
    multi(t('Plug a USB memory drive into the robot to download diagnostic files.',
      '将 USB 存储盘插入机器人以下载诊断文件。'), 512, 399, 790, 25, MUTED, 400, 2, 'center')
    label(t('Offline preview · No drives are accessed', '离线预览 · 不会访问外部存储设备'), 512, 476, 21, MUTED, 400, 820, 'center')
  }
  return { paint, reset, get page() { return modal ?? (records ? 'ProtocolRunRecords' : 'FileManager') } }
}
