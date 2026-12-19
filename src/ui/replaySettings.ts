import { t } from '../i18n.ts'
import type { General, ReplayOption } from '../settings.ts'

// Both panels edit the same stored choices. A disabled parent only masks its
// children so toggling it back on restores each previous preference.
export function replayOptions(g: General) {
  function option(key: ReplayOption, label: string, hint: string, enabled = true) {
    return { key, label, hint, enabled, value: g[key] }
  }
  return [
    option('replayDiagnostics', t('异常显示', 'Diagnostics'),
      t('统一控制场景和时间轴提示', 'Control both sets of hints')),
    option('replaySceneHints', t('场景提示', 'Scene hints'),
      t('标出相关部件与液体', 'Highlight affected objects'), g.replayDiagnostics),
    option('replayMarkers', t('时间轴标记', 'Timeline markers'),
      t('标记差异并按类别定位', 'Flag and filter differences'), g.replayDiagnostics),
    option('liquidInspection', t('液体透视', 'Liquid inspection'),
      t('淡化当前容器和枪头外壳', 'Fade active shells only')),
  ]
}
