import { t } from '../../i18n.ts'

export function parseReplayJSON(text:string) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) as unknown }
  catch { throw Error(t('无法读取 JSON 文件','Could not read JSON')) }
}

export async function readJSON(file:File) {
  return parseReplayJSON(await file.text())
}
