import type { AnalysisCommand } from './types.ts'
import { t } from '../../i18n.ts'
import { routeOf } from './catalogue.ts'
import { structuralIssue } from './continuity.ts'
import { buildLayout } from './layout.ts'

import { validatedRecordingData } from './replayFile.ts'
export { recordingData } from './replayFile.ts'

export function readRecording(source: unknown, filename = '') {
  const data = validatedRecordingData(source)
  const commands: AnalysisCommand[] = data.commands.map((c: any, index: number) => ({
    index,
    id: String(c?.id ?? index),
    commandType: String(c?.commandType ?? ''),
    status: String(c?.status ?? ''),
    params: c?.params ?? {},
    result: c?.result ?? {},
    error: c?.error,
    key: c?.key,
    // Analysis timestamps are provenance only. They may describe virtual time.
    ...(typeof c?.startedAt==='string' && {startedAt:c.startedAt}),
    ...(typeof c?.completedAt==='string' && {completedAt:c.completedAt}),
  }))
  const title = String(data.metadata?.protocolName || data.files?.[0]?.name || filename || 'Flex')
  const outer=source as Record<string,any>
  // A successful analysis may be embedded in a cancelled or failed run.
  const lifecycle=outer===data?[data]:[data,outer]
  return { data, commands, title, lifecycle }
}

function blockingReason(c:AnalysisCommand) {
  if(c.error || (c.status && c.status!=='succeeded')) return t('命令未成功','Command did not succeed')
  const mode=routeOf(c.commandType)
  if(mode==='otherRobot')return t('此模块不属于 Flex','This module is not for Flex')
  if(!mode || mode==='unsupported')return t('暂不支持此动作','Unsupported action')
}

export function acceptedPrefix({commands,data}:ReturnType<typeof readRecording>) {
  let limit=commands.length, reason:string|undefined
  const declared=new Set<string>()
  for(const c of commands){
    reason=blockingReason(c)??structuralIssue(c,data.commands[c.index],declared)
    if(reason){limit=c.index;break}
  }
  return {limit,reason}
}

type Prefix = ReturnType<typeof acceptedPrefix>
export function layoutForPrefix({commands,data}:ReturnType<typeof readRecording>,prefix:Prefix) {
  let {limit,reason}=prefix
  for(;;){
    if(!limit)throw Error('#1 · '+(commands[0].commandType||'?')+' · '+reason)
    let layout:ReturnType<typeof buildLayout>
    try{
      layout=buildLayout(commands.slice(0,limit),data)
    }catch(error){
      // Only damaged files pay for isolating the failing opening declaration.
      // A broken file-level hardware summary has no playable command prefix.
      buildLayout([],data)
      let good=0,bad=limit,problem=error
      while(bad-good>1){
        const mid=Math.floor((good+bad)/2)
        try{buildLayout(commands.slice(0,mid),data);good=mid}
        catch(e){bad=mid;problem=e}
      }
      reason=problem instanceof Error?problem.message:String(problem)
      limit=good
      continue
    }
    if(layout.issues.size){
      limit=Math.min(...layout.issues.keys())
      reason=layout.issues.get(limit)
      continue
    }
    return {layout,limit,reason}
  }
}
