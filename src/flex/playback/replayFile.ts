import { t } from '../../i18n.ts'

export function parseReplayJSON(text:string) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) as unknown }
  catch { throw Error(t('无法读取 JSON 文件','Could not read JSON')) }
}

export async function readJSON(file:File) {
  return parseReplayJSON(await file.text())
}

export async function identity(text: string) {
  // An unchanged re-import updates the existing row, but two versions under
  // the same filename must remain separately accessible.
  if (!crypto.subtle) return 'local-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return 'file-' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
}

const record = (x: unknown): x is Record<string, any> =>
  !!x && typeof x === 'object' && !Array.isArray(x)

export function recordingData(source: unknown) {
  const raw = record(source) ? source : {}
  return [raw, raw.data, raw.analysis].find(d => record(d) && Array.isArray(d.commands))
}

export function validatedRecordingData(source: unknown) {
  const data = recordingData(source)
  if (!data || !data.commands.length) {
    throw Error(t('请选择包含完整 commands 的官方分析 JSON', 'Select a full analysis JSON with commands'))
  }
  if (!data.commands.some((c: any) => record(c) && ('result' in c || 'status' in c))) {
    throw Error(t('需要已分析的记录，文件中只有命令请求', 'Expected analyzed steps, found only requests'))
  }
  if (data.robotType && !['OT-3 Standard', 'Flex', 'OT-3'].includes(data.robotType)) {
    throw Error(t('此分析不适用于 Flex', 'This recording is not for Flex'))
  }
  if (data.result && data.result !== 'ok' && data.result !== 'succeeded' && data.result !== 'completed') {
    throw Error(t('官方分析未成功，无法回放', 'The analysis did not succeed'))
  }
  return data
}
