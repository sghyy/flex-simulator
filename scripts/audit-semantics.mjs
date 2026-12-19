// Static display audit. Expected source facts are hand-authored outside the
// player. No Python, hardware interface, network or browser is involved.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { makeRecording } from '../src/flex/playback/timeline.ts'

const EPS = 0.00001
const location = loc => typeof loc === 'string' ? loc :
  loc.labwareId ?? loc.moduleId ?? loc.slotName ?? loc.addressableAreaName
const support = obj => !obj ? 'absent' : obj.held ? 'held' : obj.offDeck ? 'offDeck' :
  obj.parentId ?? obj.slot?.replace(/\++$/, '')
const sum = contents => [...(contents?.values() ?? [])].flat().reduce((n, x) => n + x.volume, 0)

// This projection has no access to a recording, layout, motion builder or
// generated event list. Source ordinals outlive random IDs across analyses.
export function checkSource(commands, expected) {
  const names = new Map(), models = [], covers = [], tools = []
  const loads = [], modules = [], stacks = [], open = [], late = [], visits = []
  const inventory = [], carry = [], batches = []
  let moving = false, attached = false
  const alias = id => names.get(id) ?? id
  for (const {commandType: type, params: p, result: r} of commands) {
    switch (type) {
      case 'loadPipette':
        tools.push(({
          p1000_96:'flex_96channel_1000', p200_96:'flex_96channel_200',
          p1000_single_flex:'flex_1channel_1000@' + p.mount,
        })[p.pipetteName] ?? p.pipetteName)
        break
      case 'loadModule': {
        const slot = location(p.location)
        const apiSlot = p.model === 'flexStackerModuleV1' ? slot.replace(/3$/, '4') : slot
        modules.push(p.model + '@' + apiSlot)
        names.set(r.moduleId, 'M' + modules.length)
        break
      }
      case 'loadLabware':
        loads.push(alias(location(p.location)))
        models.push(p.loadName)
        names.set(r.labwareId, 'L' + loads.length)
        if (moving) late.push(alias(r.labwareId))
        break
      case 'loadLidStack':
        covers.push(p.loadName)
        stacks.push(alias(location(p.location)) + ':' + r.labwareIds.length)
        break
      case 'flexStacker/setStoredLabware':
        inventory.push(alias(p.moduleId) + ':' + r.storedLabware.map(x => alias(x.primaryLabwareId)).join(','))
        break
      case 'thermocycler/openLid':
        open.push(alias(p.moduleId))
        moving = true
        break
      case 'moveLabware':
        assert.equal(p.strategy, 'usingGripper', 'script requested automatic transfer')
        carry.push(alias(p.labwareId) + '>' + alias(location(p.newLocation)))
        moving = true
        break
      case 'moveToWell':
        visits.push([alias(p.labwareId), p.wellName, p.wellLocation.origin].join('/'))
        moving = true
        break
      case 'configureNozzleLayout':
        assert.ok(!attached, 'nozzle change before release')
        batches.push({layout:p.configurationParams, count:0})
        break
      case 'pickUpTip':
        assert.ok(!attached && batches.length, 'expected a new pick after release')
        batches.at(-1).count++
        attached = true
        break
      case 'dropTip':
      case 'dropTipInPlace':
        assert.ok(attached, 'release without pick')
        attached = false
        break
      case 'waitForResume':
        assert.fail('unexpected pause in paired source')
    }
  }
  assert.ok(!attached, 'script ends with tips still held')
  const projection = {loads, models, tools, modules, open, stacks, covers, inventory, carry, late, visits,
    batches:batches.map(({layout, count}) => [layout.style, layout.primaryNozzle, count].join(':'))}
  for (const [key, values] of Object.entries(projection)) {
    assert.deepEqual(values, expected[key] ?? [], 'source ' + key + ' differs from record')
  }
  return projection
}

function checkTransfer(cue, p, sample, from, to) {
  const manual = p.strategy !== 'usingGripper'
  assert.ok(['manualMoveWithPause','manualMoveWithoutPause','usingGripper'].includes(p.strategy))
  assert.equal(cue.pause, p.strategy === 'manualMoveWithPause', 'wait policy')
  const at = ms => support(sample(ms).objects.get(p.labwareId))
  const event = kind => cue.events.filter(e => e.kind === kind)
  assert.equal(at(cue.start), from, 'transfer start')
  assert.equal(event('release').length, 1, 'single transfer of ownership')
  const release = event('release')[0].at
  assert.ok(cue.start < release && release < cue.end, 'release inside transfer')
  if (manual) {
    assert.equal(event('attach').length, 0, 'manual move cannot use gripper')
    assert.equal(event('manual')[0]?.at, cue.start, 'handoff at start')
    assert.equal(at(release - EPS), from, 'manual support before handoff')
    const frame = sample(release).handoff
    assert.equal(frame?.id, p.labwareId, 'manual identity')
    assert.equal(frame.opacity, 0, 'conceal manual change of parent')
    assert.equal(support(frame.from), from, 'manual source')
    assert.equal(support(frame.to), to, 'manual target')
    assert.equal(sample(cue.start).handoff.opacity, 1, 'visible while paused')
  } else {
    assert.equal(event('attach').length, 1, 'single grip')
    const attach = event('attach')[0].at
    assert.ok(cue.start < attach && attach < release, 'attach before release')
    assert.equal(at(attach - EPS), from, 'premature grip')
    for (const t of [attach, (attach + release) / 2, release - EPS])
      assert.equal(at(t), 'held', 'carry lost before release')
  }
  assert.equal(at(release), to, 'transfer destination')
  assert.equal(at(cue.end - EPS), to, 'transfer final support')
  return {from, to, strategy:p.strategy, start:cue.start, release, end:cue.end}
}

// Compare effects of the recorded operations with sampled display state.
// Expectations are derived before looking at sampled object positions.
export function inspectSemantics(data, movie, {expected, stop} = {}) {
  const {commands} = data
  const source = expected && checkSource(commands, expected)
  assert.equal(movie.cues.length, stop?.step ?? commands.length, 'unexpected replay length')
  const evidence = [], counts = {}, mounts = new Map(), inventory = new Map(), parents = new Map()
  const widths = new Map(), active = new Map()
  const sample = ms => movie.motion.sample(ms)
  const show = (step, kind, details) => {
    counts[kind] = (counts[kind] ?? 0) + 1
    evidence.push({step, kind, ...details})
  }
  let moving = false
  for (const [i, cue] of movie.cues.entries()) {
    const step = i+1
    const {commandType:type, params:p, result:r} = commands[i]
    assert.equal(cue.command.commandType, type, 'command order at #' + step)
    if (stop?.step === step) {
      assert.ok(cue.issue && stop.type === type, 'expected explicit stop')
      show(step, 'stop', {type, reason:cue.issue})
      break
    }
    try {
      assert.ok(!cue.issue, cue.issue)
      const until = Math.max(cue.start, cue.end - EPS)
      const mount = mounts.get(p?.pipetteId)
      const register = (id, parent) => {
        assert.ok(id && !parents.has(id), 'duplicate registration')
        const obj = sample(cue.start).objects.get(id)
        assert.equal(support(obj), parent, 'initial support')
        const ware = movie.layout.wares.get(id)
        assert.equal(ware?.id, id, 'registered object identity')
        if (r.stackLabwareId !== id) assert.equal(ware.name, p.loadName, 'registered object model')
        if (moving) assert.ok(!sample(cue.start - EPS).objects.has(id), 'late arrival visible too early')
        parents.set(id, parent)
        show(step, 'arrival', {id, parent, type, late:moving})
      }
      const mod = () => movie.modules.sample(until).modules.get(p.moduleId)
      switch (type) {
        case 'loadPipette':
          mounts.set(r.pipetteId, p.mount)
          // Only layouts actually present in this static display corpus.
          widths.set(r.pipetteId, /_96$/.test(p.pipetteName) ? 96 : /_single_/.test(p.pipetteName) ? 1 : undefined)
          active.set(r.pipetteId, widths.get(r.pipetteId))
          assert.equal(movie.layout.pipettes.get(r.pipetteId), p.mount, 'tool mount')
          show(step,'tool',{mount:p.mount, id:r.pipetteId})
          break
        case 'configureNozzleLayout': {
          const style = p.configurationParams.style
          const count = {ROW:12, COLUMN:8, SINGLE:1, ALL:widths.get(p.pipetteId)}[style]
          assert.ok(count, 'no independent expectation for layout ' + style)
          active.set(p.pipetteId, count)
          show(step,'layout',{mount, style, count})
          break
        }
        case 'loadModule':
          assert.ok(movie.modules.sample(0).modules.has(r.moduleId), 'module missing at start')
          assert.equal(movie.layout.modules.get(r.moduleId), location(p.location), 'module slot')
          show(step,'module',{id:r.moduleId, model:p.model, at:location(p.location)})
          break
        case 'loadLabware':
        case 'loadLid':
          register(r.labwareId, location(p.location))
          break
        case 'loadLidStack': {
          let parent = r.stackLabwareId
          register(parent, location(p.location))
          assert.equal(r.labwareIds.length, p.quantity)
          for (const id of r.labwareIds) {
            register(id, parent)
            parent = id
          }
          break
        }
        case 'reloadLabware':
          assert.equal(support(sample(until).objects.get(p.labwareId)), parents.get(p.labwareId), 'reload shifted object')
          show(step,'reload',{id:p.labwareId})
          break
        case 'moveLabware': {
          const id = p.labwareId
          const target = location(p.newLocation)
          const to = target === 'gripperWasteChute' ? 'offDeck' : target
          assert.ok(parents.has(id), 'unregistered transfer')
          const trace = checkTransfer(cue, p, sample, parents.get(id), to)
          parents.set(id, to)
          show(step, p.strategy === 'usingGripper' ? 'gripper' : 'manual', {id, target, ...trace})
          moving = true
          break
        }
        case 'flexStacker/setStoredLabware':
          assert.equal(mod().count, r.count)
          assert.equal(r.storedLabware.length, r.count)
          inventory.set(p.moduleId, r.count)
          show(step, 'inventory', {id:p.moduleId, count:r.count})
          break
        case 'flexStacker/retrieve':
        case 'flexStacker/store': {
          const store = type.endsWith('/store')
          const count = inventory.get(p.moduleId) + (store ? 1 : -1)
          const id = r.primaryLabwareId ?? r.labwareId, lid = r.lidLabwareId ?? r.lidId
          const adapter = r.adapterLabwareId ?? r.adapterId
          const root = adapter ?? id
          const target = store ? 'offDeck' : p.moduleId
          const after = sample(cue.end).objects
          assert.equal(mod().count, count, 'inventory change')
          assert.equal(support(after.get(root)), target, 'stacker movement')
          parents.set(root, target)
          for (const [child, parent] of [[lid,id],[adapter && id,adapter]]) if (child) {
            assert.equal(after.get(child)?.parentId, parent, 'stacker branch')
            parents.set(child, parent)
          }
          inventory.set(p.moduleId, count)
          show(step, store ? 'store' : 'retrieve', {module:p.moduleId, id, lid, adapter, count})
          moving = true
          break
        }
        case 'heaterShaker/openLabwareLatch':
        case 'heaterShaker/closeLabwareLatch':
        case 'thermocycler/openLid':
        case 'thermocycler/closeLid':
        case 'absorbanceReader/openLid':
        case 'absorbanceReader/closeLid': {
          const open = type.includes('/open')
          if (type.startsWith('absorbanceReader/'))
            assert.equal(movie.modules.sample(cue.end).modules.get(p.moduleId).readerOpen, open, 'reader lid')
          else assert.ok(Math.abs(mod().opening - Number(open)) < 1e-5, 'module open state')
          show(step, 'lidOrLatch', {module:p.moduleId, type, open})
          moving = true
          break
        }
        case 'pickUpTip':
        case 'dropTip':
        case 'dropTipInPlace': {
          const before = sample(cue.start).tips[mount], after = sample(cue.end).tips[mount]
          const pick = type === 'pickUpTip'
          assert.equal(Boolean(before), !pick, 'tip state at start')
          assert.equal(Boolean(after), pick, 'tip state at end')
          if (pick) {
            assert.equal(after.rack, p.labwareId, 'tip rack identity')
            assert.equal(after.matches.filter(x => x.active).length, active.get(p.pipetteId), 'active tip count')
          }
          show(step, pick ? 'pick' : 'drop', {mount, id:p.labwareId, well:p.wellName})
          moving = true
          break
        }
        case 'aspirate':
        case 'dispense':
        case 'aspirateInPlace':
        case 'dispenseInPlace':
        case 'airGapInPlace': {
          const before = sum(movie.liquids.sample(i, 0).tips[mount])
          const after = sum(movie.liquids.sample(i, 1).tips[mount])
          const sign = type.startsWith('dispense') ? -1 : 1
          const delta = sign * (r.volume ?? p.volume) * active.get(p.pipetteId)
          assert.ok(Math.abs(after - before - delta) < EPS, 'contents delta differs from recorded active volume')
          if (type.endsWith('InPlace'))
            assert.deepEqual(sample(cue.start).pose, sample(until).pose, 'in-place gesture moved axes')
          show(step, 'contents', {type, mount, before, after, delta})
          break
        }
        case 'touchTip': {
          const segments = cue.segments.filter(x => x.kind === 'touch')
          assert.ok(segments.length >= 4, 'missing edge contacts')
          show(step,'touch',{id:p.labwareId, well:p.wellName, segments:segments.length})
          break
        }
        case 'moveToWell':
          assert.ok(sample(until).objects.has(p.labwareId), 'missing visit target')
          if (expected) assert.notDeepEqual(sample(cue.start).pose, sample(until).pose, 'missing approach')
          show(step,'visit',{id:p.labwareId, well:p.wellName})
          moving = true
          break
      }
    } catch (error) {
      throw new Error('#' + step + ' ' + type + ' · ' + error.message, {cause:error})
    }
  }
  return {source, counts, evidence}
}

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const hash = contents => createHash('sha256').update(contents).digest('hex')
function run({manifest, sources, expected, out}) {
  const pairs = read(sources), catalog = read(expected)
  assert.equal(catalog.commit, pairs.commit, 'source commit drift')
  const used = new Set(), reports = [], totals = {}
  for (const row of read(manifest).cases) {
    const file = resolve(dirname(manifest), row.file)
    const raw = readFileSync(file)
    assert.equal(hash(raw), row.sha256, 'record drift ' + row.name)
    const pair = pairs.cases.find(x => x.outputSha256 === row.sha256)
    const key = pair && basename(pair.source)
    const expectation = key && catalog.cases[key]
    if (pair) {
      assert.equal(expectation?.sourceSha256, pair.sourceSha256, 'source drift ' + key)
      used.add(key)
    }
    const data = JSON.parse(raw)
    const original = [data,data.data,data.analysis].find(x => Array.isArray(x?.commands))
    const name = row.name
    try {
      const movie = makeRecording(JSON.parse(raw))
      const result = inspectSemantics(original, movie, {expected:expectation, stop:row.stop})
      for (const [kind,n] of Object.entries(result.counts)) totals[kind] = (totals[kind] ?? 0) + n
      reports.push({name, file:row.file, sha256:row.sha256, steps:row.steps, stop:row.stop,
        level:pair ? 'paired' : 'record',
        link:pair && pairs.source + '/blob/' + pairs.commit + '/' + pair.source,
        expected:expectation, ...result})
    } catch (error) {
      console.error(name, error.message, error.cause?.actual ?? error.actual, error.cause?.expected ?? error.expected)
      process.exitCode = 1
    }
  }
  if (process.exitCode) return
  assert.equal(used.size, Object.keys(catalog.cases).length, 'missing source pairs')
  const summary = {records:reports.length, paired:used.size, ...totals}
  const report = {commit:pairs.commit, oracleSha256:hash(readFileSync(expected)), summary, reports}
  const core = pairs.source + '/blob/' + pairs.commit + '/api/src/opentrons/'
  const lines = [
    '# 回放语义对照', '',
    '只读取已保存记录。手工从 ' + pairs.software + ' 版固定源码摘出对象序号、支撑关系、移动顺序与操作组。载入结果与原脚本按各自 SHA-256 关联。',
    '执行时先对照原始命令与手写预期，再检查播放器的时间点和归属。其余记录只按命令本义检查，无法确认原作者的脚本意图。首个不支持的命令单列停止，之后不计通过。', '',
    '## 原脚本配对', '',
    ...reports.filter(x => x.link).map(x => '- [' + x.name + '](' + x.link + ') · L' + x.expected.lines + ' · ' + x.expected.note),
    '', '## 逐类语义依据', '',
    '- [物件装载](' + core + 'protocol_api/protocol_context.py#L418) 和 [盖堆叠](' + core + 'protocol_api/core/engine/protocol.py#L1025) 对照型号、数量、支撑和父子身份。L 和 M 是各自类别中的装载顺序，从 1 开始。',
    '- [移板](' + core + 'protocol_api/core/engine/protocol.py#L405-L430) 和 [移盖](' + core + 'protocol_api/core/engine/protocol.py#L478-L500) 区分夹爪和两类人工移交。[Engine 等待条件](' + core + 'protocol_engine/commands/move_labware.py#L515-L527) 决定人工步骤是否停下。',
    '- [模块开合](' + core + 'protocol_api/core/engine/module_core.py#L346) 对照盖和锁扣终态。[堆栈](' + core + 'protocol_api/core/engine/module_core.py#L882-L901) 对照取存后的支撑和库存。载具动作在 StackerAnalysis 中为命令证据。',
    '- [工具操作](' + core + 'protocol_api/core/engine/instrument.py#L562-L678) 关注挂载状态和触边片段。[内容变化](' + core + 'protocol_api/core/engine/instrument.py#L209) 以记录值及激活数量独立核对总量增减，原位动作另查轴姿态。',
    '', '## 检查数', '',
    ...Object.entries(summary).map(([k,n]) => '- ' + k + ' · ' + n),
    '', '## 逐份记录', '', '| 文件 | 原始证据 | 到场 | 自动 | 人工 | 状态 |','|---|---|---:|---:|---:|---|',
    ...reports.map(x => '| ' + [x.name, x.link ? '配对脚本' : '命令记录', x.counts.arrival ?? 0, x.counts.gripper ?? 0,
      x.counts.manual ?? 0, x.stop ? '预期停止 #' + x.stop.step + ' ' + x.stop.type : '通过'].join(' | ') + ' |'),
    '', '## 边界', '',
    '移交和可见性属于播放器表现。人工移交的暂停条件按官方 Core 及 Engine 的移动策略核对。配对脚本中不含人工移交，不能把人工项写成脚本实证。',
    '检查对象到场、承载关系、抓取与释放、移交、堆栈和代表性状态变化。未验证硬件实测轨迹、液体物理或未覆盖 API。逐步证据见 [semantic.json](semantic.json)。',
  ]
  mkdirSync(out, {recursive:true})
  writeFileSync(join(out,'semantic.json'), JSON.stringify(report, null, 2) + '\n')
  writeFileSync(join(out,'semantic.md'), lines.join('\n') + '\n')
  console.log(summary)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = ['manifest','sources','expected','out']
  const {values} = parseArgs({options:Object.fromEntries(names.map(key=>[key,{type:'string'}]))})
  for (const key of names) assert.ok(values[key], 'Missing --' + key)
  run(values)
}
