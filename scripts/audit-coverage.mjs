// Offline coverage. A name, a tested display path, and an independently
// checked field are different claims. Never infer implementation from counts.
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { catalogue,displayModes } from '../src/flex/playback/catalogue.ts'
import snapshot from '../data/compatibility/replay.json' with {type:'json'}
import baseline from '../src/flex/baseline.json' with {type:'json'}

export function coverage(evidence, entries=catalogue) {
  const {version,commit,schema,union,commands}=snapshot
  assert.equal(commit,baseline.sourceCommit)
  assert.equal(version,baseline.robotSoftwareVersion)
  assert.deepEqual([...entries.keys()].sort(),Object.keys(commands).sort(),'Unclassified or obsolete replay name')
  const models=new Set(Object.values(commands).map(x=>x.model))
  const source='https://github.com/Opentrons/opentrons/blob/'+commit+'/'
  const totals={}
  const rows=Object.entries(commands).map(([type,{model,line}])=>{
    const mode=entries.get(type)
    assert.ok(Object.hasOwn(displayModes,mode),type)
    totals[mode]=(totals[mode]??0)+1
    const played=evidence?.commands[type]??0, verified=evidence?.verified[type]??0
    assert.ok(verified>=0 && verified<=played,'Invalid check count for '+type)
    return {type,model,source:source+union+'#L'+line,mode,...(evidence?{played,verified}:{})}
  })
  const unlisted=Object.keys(evidence?.commands??{}).filter(key=>!entries.has(key))
  return {version,commit,schema:source+schema,models:models.size,names:rows.length,totals,unlisted,rows}
}

export function table(report,withEvidence=false) {
  const rows=[
    '# 分析回放命令覆盖表',
    '',
    '机器人软件 '+report.version+' · [Command Schema 18]('+report.schema+') · '+report.models+' 种结构，'+report.names+' 个名称。pause 与 waitForResume 共用一个模型。名称链接到固定版本的结果类型。',
    '',
    '表中列出正常记录可提供的主要表现。三维动作的中间路径和时长可能是估算值。终点示意只重建可见终点。元数据和标记不模拟内部过程。模块状态可能仅有文字，条件分支、手动交接和缺少模型时的具体结果以文件回放为准。',
    '',
    '未支持、非 Flex 模块、未知名称或缺少必要信息时，回放在相应步骤停止，首步失败则无法导入。没有命令会发送到设备。',
    '',
    '| 回放表现 | 名称数 |','|---|---:|',
    ...Object.entries(report.totals).map(([mode,total])=>'| '+displayModes[mode][0]+' | '+total+' |'),
    '',
    ...(withEvidence?['已播放与专项核对均按外部样本中的记录次数统计，排除合成数据。零表示本批未覆盖该项。专项数只代表受检字段，不能作为整条命令准确率。','']:[]),
    '| 命令 | 结果模型 | 回放表现 |'+(withEvidence?' 已播放 | 专项核对 |':''),
    '|---|---|---|'+(withEvidence?'---:|---:|':''),
    ...report.rows.map(r=>'| ['+r.type+']('+r.source+') | '+r.model+' | '+displayModes[r.mode][0]+' |'+
      (withEvidence?' '+r.played+' | '+r.verified+' |':'')),
  ]
  return rows.join('\n')+'\n'
}

if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const {values:{out,batch,docs}}=parseArgs({options:{out:{type:'string'},batch:{type:'string'},docs:{type:'boolean'}}})
  const evidence=batch?JSON.parse(readFileSync(batch,'utf8')):undefined
  if(evidence)assert.deepEqual(evidence.failures,[],'Batch contains failures')
  const report=coverage(evidence)
  const file=new URL('../docs/replay-coverage.md',import.meta.url)
  if(docs)writeFileSync(file,table(report))
  else assert.equal(readFileSync(file,'utf8').replaceAll('\r',''),table(report),'Regenerate the command table with --docs')
  if(out){
    mkdirSync(out,{recursive:true})
    writeFileSync(resolve(out,'coverage.json'),JSON.stringify(report,null,2)+'\n')
    writeFileSync(resolve(out,'coverage.md'),table(report,!!evidence))
  }
  console.log(report.models,'upstream models,',report.names,'names',report.totals)
}
