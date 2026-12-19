// Audit existing result JSON only. The optional manifest lives next to the
// caller's files. Paths are resolved relative to the manifest, not the app.
import { createHash } from 'node:crypto'
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import { dirname,resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { inspectTimeline } from './audit-timeline.mjs'

const digest = raw=>createHash('sha256').update(raw).digest('hex')
const json = raw=>JSON.parse(raw.toString().replace(/^\uFEFF/,''))
const sum = values=>values.reduce((a,b)=>a+b,0)
const increment = (target,key,n=1)=>{ target[key]=(target[key]??0)+n }
const checks = ['existing','metadata','timing','display','unresolved']

// Presentation-only test vectors. Their origin is always reported separately.
export function samples() {
  const fixture=(name,states,stop)=>({
    name,kind:'synthetic',source:'timeline',stop,
    data:{commands:states.map(([commandType,params={},result={}],i)=>({
      id:String(i),status:'succeeded',commandType,params,result,
    }))},
  })
  return [
    fixture('lighting-clock',[
      ['setRailLights',{on:false}],['createTimer',{}, {task_id:'counter',time:2.4}],
      ['setStatusBar',{animation:'confirm'}],['waitForTasks',{task_ids:['counter']}],
      ['waitForResume'],['setRailLights',{on:true}],['setStatusBar',{animation:'off'}],
    ]),
    fixture('independent-joints',[
      ['loadModule',{model:'heaterShakerModuleV1',location:{slotName:'A1'}},{moduleId:'first'}],
      ['loadModule',{model:'heaterShakerModuleV1',location:{slotName:'D1'}},{moduleId:'second'}],
      ['heaterShaker/openLabwareLatch',{moduleId:'first'}],
      ['heaterShaker/openLabwareLatch',{moduleId:'second'}],
      ['heaterShaker/closeLabwareLatch',{moduleId:'first'}],
    ]),
    {
      ...fixture('nested-objects',[
        ['loadLabware',{loadName:'virtual-base',location:{slotName:'D2'}},
          {labwareId:'base',definition:{dimensions:{xDimension:120,yDimension:80,zDimension:20}}}],
        ['loadLabware',{loadName:'virtual-child',location:{labwareId:'base'}},
          {labwareId:'child',definition:{dimensions:{xDimension:120,yDimension:80,zDimension:5}}}],
        ['comment',{message:'Inspection marker'}],
      ]),
      objects:[
        {step:3,id:'base',parent:'D2',position:[164,0,0]},
        {step:3,id:'child',parent:'base',position:[164,0,20]},
      ],
    },
    fixture('preserve-prefix',[
      ['setRailLights',{on:false}],['thermocycler/openLid',{moduleId:'absent'}],
      ['setRailLights',{on:true}],
    ],{step:2,type:'thermocycler/openLid'}),
    fixture('long-clock',Array.from({length:2048},(_,i)=>i%257===0?['pause']:
      i%3===0?['setRailLights',{on:Boolean(i%2)}]:['waitForDuration',{seconds:0.100000000003}])),
    fixture('repeated-localized-captions',[
      ['comment',{message:'片段 · A'}],['comment',{message:'片段 · A'}],
      ['waitForDuration',{seconds:0}],['comment',{message:'Display / 片段 #3'}],
      ['pause'],['comment',{message:''}],
    ]),
  ]
}

function loadCases(manifest) {
  if(!manifest)return samples()
  const {cases}=json(readFileSync(manifest))
  if(!Array.isArray(cases)||!cases.length)throw Error('清单缺少样本')
  return [...cases.map(spec=>{
    if(!spec.file || !spec.sha256 || !Number.isInteger(spec.steps) || !spec.kind)throw Error('清单缺少文件、类别、摘要或条目数')
    return {...spec,data:undefined,path:resolve(dirname(manifest),spec.file)}
  }),...samples()]
}

export function audit(manifest) {
  const seen=new Set(), cases=[],duplicates=[], failures=[]
  for(const spec of loadCases(manifest)){
    const {source,kind,name}=spec
    const begin=performance.now()
    try {
      const raw=spec.path?readFileSync(spec.path):Buffer.from(JSON.stringify(spec.data))
      const sha256=digest(raw)
      if(spec.path && sha256!==spec.sha256)throw Error('文件摘要与清单不一致')
      if(seen.has(sha256)){
        duplicates.push({name,sha256})
        continue
      }
      seen.add(sha256)
      const stats=inspectTimeline(json(raw),spec)
      cases.push({name,kind,source,sha256,...stats,elapsedMs:Math.round(performance.now()-begin)})
    }catch(error){
      failures.push({name,kind,source,reason:error.message})
    }
  }
  const totals=Object.create(null)
  const byGroup=Object.create(null)
  const fields=['steps','played','checks','lights','moduleStates','parentEdges','frames','rewinds','children','pauses',
    'inventoryEdges','identities','ghosts','extras','conflicts','retired','returned','endpoints']
  for(const item of cases){
    const row=totals[item.kind]??={counts:0}
    const group=byGroup[item.kind]??=Object.fromEntries(checks.map(key=>[key,0]))
    for(const key of checks)group[key]+=sum(Object.values(item.evidence[key]))
    increment(row,'counts')
    for(const key of fields)increment(row,key,item[key])
    increment(row,'carries',item.carries.length)
    increment(row,'stops',Number(!!item.stop))
    increment(row,'verified',sum(Object.values(item.verified)))
  }
  const runs=cases.filter(c=>c.kind!=='synthetic')
  const sourceStats=(key,evidence=false)=>{
    const counts=Object.create(null)
    for(const item of runs)for(const [k,n] of Object.entries((evidence?item.evidence:item)[key]))increment(counts,k,n)
    return counts
  }
  return {
    runtime:process.version,
    version:json(readFileSync(new URL('../package.json',import.meta.url))).version,
    elapsedMs:sum(cases.map(item=>item.elapsedMs)),
    totals,commands:sourceStats('commands'),verified:sourceStats('verified'),
    evidence:Object.fromEntries(checks.map(key=>[key,sourceStats(key,true)])),byGroup,
    timing:sourceStats('timing'),differences:sourceStats('differences'),
    maxPositionErrorMm:Math.max(0,...cases.map(item=>item.maxPositionErrorMm)),
    cases,duplicates,failures,
  }
}

export function summary(report) {
  const measured=report.cases.filter(c=>c.kind!=='synthetic')
  const sumField=key=>sum(measured.map(c=>c[key]??0))
  function differenceRows(item){
    const groups=new Map()
    for(const d of item.differenceEvents){
      const line='- '+item.name+' 第 '+d.step+' 步，'+d.phase+' · '+d.code+' · '+d.evidence+' · '+d.at.toFixed(3)+' ms'
      groups.set(line,(groups.get(line)??0)+1)
    }
    return [...groups].map(([label,n])=>label+(n===1?'。':'，共 '+n+' 条明细。'))
  }
  const names={baseline:'冻结基线',negative:'预期停止',historical:'旧空载样本',snapshot:'上游脱敏快照',
    additional:'新增独立输入','additional-stop':'新增预期停止',synthetic:'合成界面数据'}
  const rows=[
    '# 离线回放数据验收',
    '',
    'Flex Simulator '+report.version+' · Node '+report.runtime+' · 成功核验用时 '+report.elapsedMs+' ms。已核对 '+report.cases.length+' 份，排除重复 '+report.duplicates.length+' 份，失败 '+report.failures.length+' 份。',
    '',
    '输入来自已保存的分析文件和独立的显示状态测试。只采样数据与事件，不执行协议，不连接设备，不检查画面。',
    '',
    '| 组别 | 文件 | 原始条目 | 成功前缀 | 专项核对条目 | 正确停止 | 搬运 | 父级边界 | 架与工具边界 | 来源实体 | 灯光 | 模块 | 采样时刻 | 倒序与乱序复查 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...Object.entries(report.totals).map(([kind,r])=>'| '+[names[kind]??kind,r.counts,r.steps,r.played,r.verified,r.stops,r.carries,r.parentEdges,r.inventoryEdges,r.identities,r.lights,r.moduleStates,r.frames,r.rewinds].join(' | ')+' |'),
    '',
    '## 专项核对依据',
    '',
    '| 组别 | 原有判据 | 新增元数据 | 新增展示时间 | 新增场景状态 | 无独立证据 |',
    '|---|---:|---:|---:|---:|---:|',
    ...Object.entries(report.byGroup).map(([kind,r])=>'| '+[names[kind]??kind,...checks.map(key=>r[key])].join(' | ')+' |'),
    '',
    '每条成功前缀记录只归入一列。前四列之和为专项核对条目数。未获支持的步骤及其后续内容不计入成功前缀。',
    '',
    '- 原有判据沿用 0.13 的实体、挂载、位置、模块、灯光、计时和暂停检查。',
    '- 新增元数据检查覆盖原记录保留、说明文本、事件及时间。它不证明文件写入或内容物变化。',
    '- 新增展示时间检查覆盖标记、界面停留和场景静止。只核对播放器的显示约定。',
    '- 新增场景状态检查覆盖可见姿态、库存数和后续挂载的启用锚点。未出现可观察状态即被替换的布局单列。',
    '',
    '## 实体归属',
    '',
    '边界前后逐一核对各架、两侧工具的 ID 与空位。虚影不参与实体计数，额外带出计入取出实体，冲突计入退场。重复取出同一实体按次数累计。零次表示这组输入未覆盖该情况。',
    '',
    '| 组别 | 取出实体 | 正常归还 | 退场 | 虚影 | 额外带出 | 归还冲突 |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...Object.entries(report.totals).filter(([,r])=>r.inventoryEdges).map(([kind,r])=>'| '+[names[kind]??kind,r.identities,r.returned,r.retired,r.ghosts,r.extras,r.conflicts].join(' | ')+' |'),
    '',
    '## 验收边界',
    '',
    '- 对原始 ID、顺序、区间、暂停、首个错误和成功前缀逐条核对。专项列另计可从原始字段、独立锚点或展示约定确认的状态。该列只覆盖受检属性。',
    '- 搬运按原始步骤清单复核，包含读板仪盖的实际状态切换。父级边界仅统计普通对象在夹爪与固定位置间的切换，每处复核前 0.001 ms、当时和后 0.001 ms。',
    '- 将工具的显示坐标还原到文件参考点，逐项核对 '+sum(report.cases.map(c=>c.endpoints))+' 个三维终点。计入盖体终点与分支相对位置后，最大偏差为 '+report.maxPositionErrorMm+' mm。内部数值容差为 1e-6 mm。',
    '- 此项验证已登记锚点与输入终点间的坐标转换。共享的模型注册尺寸和推算的中间路径不在独立验证范围内。',
    '- 时间一致性在同一份文件内对比正序、倒序和固定种子乱序。采样次数不代表语义正确率。异常提示是回放输出，独立统计。',
    '- 上游脱敏快照只核对可辨识的状态与时间。多对象 ID 被统一替换的长快照不能证明身份一致性。合成长记录覆盖界面时钟，不计为真实输入。',
    '',
    '## 外部样本覆盖',
    '',
    '| 命令 | 已播放 | 专项核对 | 原有判据 | 元数据 | 展示时间 | 场景状态 | 无独立证据 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...Object.keys(report.commands).sort().map(type=>'| '+[type,report.commands[type],report.verified[type]??0,
      ...checks.map(key=>report.evidence[key][type]??0)].join(' | ')+' |'),
    '',
    '## 时间与差异分类',
    '',
    '原始文件的可播放前缀中，已核对 '+sumField('strokes')+' 段吸排、空气或吹出时间。其中 '+sumField('estimatedStrokes')+' 段缺少有效时长依据，使用估时。液体警告按通道计数，以下按同一步骤、时刻和类型合并。说明性标记不代表操作失败。',
    '',
    ...Object.entries({...report.timing,...report.differences}).map(([key,n])=>'- '+key+' 共 '+n+' 次。'),
    '',
    '## 差异定位与缺少依据的步骤',
    '',
    ...report.cases.flatMap(c=>[
      ...differenceRows(c),
      ...c.unknownGrip.map(d=>'- '+c.name+' 第 '+d.step+' 步，缺少明确的几何或高度依据，未判定接触。'),
      ...c.unresolved.map(d=>'- '+c.name+' 第 '+d.step+' 步，'+d.type+'，'+d.reason+'。'),
    ]),
    '',
    '## 停止及失败记录',
    '',
    ...report.cases.filter(item=>item.stop).map(item=>'- '+item.name+' ('+item.sha256.slice(0,10)+') 预期停止于 '+item.stop.reason),
    ...report.failures.map(item=>'- '+item.name+' 失败，'+item.reason),
    '',
    '完整来源、摘要、各文件受检条目和时刻数见 [audit.json](audit.json)。',
  ]
  return rows.join('\n')+'\n'
}

if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const {values:{manifest,out}}=parseArgs({options:{manifest:{type:'string'},out:{type:'string'}}})
  const report=audit(manifest)
  if(out){
    mkdirSync(out,{recursive:true})
    writeFileSync(resolve(out,'audit.json'),JSON.stringify(report,null,2)+'\n')
    writeFileSync(resolve(out,'验收.md'),summary(report))
  }
  console.log({totals:report.totals,elapsedMs:report.elapsedMs,failures:report.failures})
  if(report.failures.length)process.exitCode=1
}
