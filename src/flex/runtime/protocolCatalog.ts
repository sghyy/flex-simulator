import demo from '../../../data/protocols/flexuniversaldemo.json' with { type: 'json' }
import {
  create,
  labels,
  validate,
  tools,
  wares,
  tips,
  type Assembly,
  type Instance,
  type Layout,
} from './assembly.ts'
import type { Command } from '../engine/engine.ts'
import type { ParameterValue, ProtocolParameter, SetupRow } from './protocolView.ts'

export const catalog = demo
export type Values = Readonly<Record<string, ParameterValue>>
export const defaults: Values = Object.freeze(
  Object.fromEntries(demo.parameters.map((p) => [p.key, p.default])),
)
export function parameters(values: Values, zh: boolean): ProtocolParameter[] {
  return demo.parameters.map((p) => ({
    key: p.key,
    name: zh ? p.zh : p.en,
    default: p.default,
    value: values[p.key],
    min: p.min,
    max: p.max,
    options: p.options?.map((o: { value: string; en: string; zh?: string }) => ({
      value: o.value,
      label: zh && o.zh ? o.zh : o.en,
    })),
    description:
      p.key === 'plate_reader' || p.key === 'reps'
        ? zh
          ? '调整后重新分析演示。'
          : 'Reanalyze to update this preview.'
        : zh
          ? '此离线预览仅支持该项的默认值。'
          : 'Only the default value is supported in this offline preview.',
  }))
}
export function validValue(key: string, value: ParameterValue) {
  const p = demo.parameters.find((p) => p.key === key)
  if (!p || typeof value !== typeof p.default) return false
  if (typeof value === 'number') return Number.isInteger(value) && value >= p.min! && value <= p.max!
  if (typeof value === 'string') return !!p.options?.some((o) => o.value === value)
  return typeof value === 'boolean'
}
const english: Record<string, string> = {
  eight1000: 'Flex 8-Channel 1000 µL',
  grip: 'Flex Gripper',
  cycler: 'Thermocycler Module GEN2',
  shaker: 'Heater-Shaker Module',
  magnetic: 'Magnetic Block',
  temperature: 'Temperature Module GEN2',
  reader: 'Absorbance Plate Reader',
  chute: 'Waste Chute',
  'filter-200ul': 'Flex 200 µL Filter Tip Rack',
}
function label(part: string, zh: boolean) {
  if (!part) return ''
  return (zh ? labels[part] : (english[part] ?? wares.get(part)?.label)) ?? part.replaceAll('_', ' ')
}
export function compareSetup(layout: Layout, assembly: Assembly, zh: boolean): SetupRow[] {
  return [...new Set([...Object.keys(layout), ...Object.keys(assembly)])].map((slot) => {
    const actual = assembly[slot]?.part ?? '',
      part = layout[slot] ?? '',
      name = part || actual
    return {
      slot,
      part,
      label: part ? label(part, zh) : zh ? '留空' : 'Empty',
      actual: label(actual, zh),
      match: part === actual,
      kind: tools.includes(slot)
        ? 'instrument'
        : wares.has(name) || tips.includes(name)
          ? 'labware'
          : name === 'chute'
            ? 'fixture'
            : 'module',
    }
  })
}
export function stageLayout(layout: Layout, previous: Assembly) {
  const draft: Record<string, Instance> = {}
  for (const [slot, part] of Object.entries(layout)) {
    const item = previous[slot]
    draft[slot] = item?.part === part ? item : create(part)
  }
  return validate(draft, previous)
}
export type SceneBeat = Readonly<{
  key: string
  en: string
  zh: string
  subject?: string
  command: Readonly<Command>
}>
// Offline storyboard. One displayed beat maps to one virtual engine record.
// No source interpreter, robot transport, liquid model or instrument readings.
export function analyzeDemo(values: Values) {
  if (
    Object.keys(values).length !== demo.parameters.length ||
    demo.parameters.some((p) => !validValue(p.key, values[p.key]))
  )
    throw new Error('InvalidParameters')
  const unavailable = demo.parameters.find(
    (p) => values[p.key] !== p.default && p.key !== 'plate_reader' && p.key !== 'reps',
  )
  if (unavailable) throw new Error('UnsupportedParameter:' + unavailable.key)
  const params = Object.freeze({ ...values })
  const layout: Layout = {
    left: 'eight1000',
    extension: 'grip',
    B1: 'cycler',
    C1: 'shaker',
    D1: 'magnetic',
    C3: 'temperature',
    D3: 'chute',
    ...(params.plate_reader ? { A3: 'reader' } : {}),
    'B1+': 'opentrons_96_wellplate_200ul_pcr_full_skirt',
    'C1+': 'opentrons_96_pcr_adapter',
    'C3+': 'opentrons_96_well_aluminum_block',
    B2: 'nest_12_reservoir_15ml',
    D2: 'nest_96_wellplate_2ml_deep',
    C2: 'filter-200ul',
    B3: 'filter-200ul',
  }
  const steps: SceneBeat[] = []
  const rounds = Number(params.reps)
  const analysisId = [
    demo.id,
    demo.revision,
    demo.source.api,
    rounds,
    params.plate_reader ? 'reader' : 'standard',
  ].join('/')
  for (let round = 1; round <= rounds; round++) {
    let index = 0
    function beat(zh: string, en: string, command: Command, subject?: string) {
      const key = analysisId + '/' + round + '/' + ++index
      const prefix = round + '/' + rounds + '  ·  '
      steps.push(
        Object.freeze({
          key,
          zh: prefix + zh,
          en: prefix + en,
          subject,
          command: Object.freeze({ ...command, key }),
        }),
      )
    }
    const visit = (slot: string, well: string, nozzle = 'A1') =>
      beat(
        '定位至 ' + slot + '  ' + well,
        'Move to ' + slot + '  ' + well,
        { commandType: 'moveToWell', slot, well, nozzle, surface: true, continuous: true },
        'left',
      )
    function transfer(from: string, destination: string, rack = false) {
      const route = '  ' + from + ' → ' + destination
      beat(
        (rack ? '搬运枪头盒' : '转移板') + route,
        (rack ? 'Move tip rack' : 'Move plate') + route,
        { commandType: 'moveLabware', destination },
        from,
      )
    }
    function lid(open: boolean, reader = false) {
      beat(
        (open ? '打开' : '关闭') + (reader ? '读板仪盖' : '热循环仪盖'),
        (open ? 'Open ' : 'Close ') + (reader ? 'reader lid' : 'thermocycler lid'),
        { commandType: (reader ? 'absorbanceReader' : 'thermocycler') + (open ? '/openLid' : '/closeLid') },
        reader ? 'A3' : 'B1',
      )
    }
    const latch = (open: boolean) =>
      beat(
        open ? '打开振荡模块锁扣' : '关闭振荡模块锁扣',
        open ? 'Open labware latch' : 'Close labware latch',
        { commandType: 'heaterShaker/' + (open ? 'open' : 'close') + 'LabwareLatch' },
        'C1',
      )
    const hold = (zh: string, en: string, durationMs: number) =>
      beat(zh, en, { commandType: 'waitForDuration', durationMs })
    function pickup(slot: string, well: string, layout = 'Full', nozzle = 'A1') {
      const suffix = '  ' + slot + ' · ' + well
      beat(
        '取枪头' + suffix,
        'Pick up tips' + suffix,
        { commandType: 'pickUpTip', slot, well, layout, nozzle, continuous: true },
        'left',
      )
    }
    const discard = () =>
      beat(
        '退枪头至废料槽',
        'Drop tips into waste chute',
        { commandType: 'dropTip', destination: 'D3', continuous: true },
        'left',
      )
    lid(true)
    hold('热循环模块演示', 'Thermocycler preview', 1100)
    transfer('B1+', 'A2')
    transfer('A2', 'D1+')
    for (const well of ['A1', 'A2']) {
      pickup('B3', well)
      visit('D1+', well)
      visit('D2', well)
      beat(
        '归还枪头  B3 · ' + well,
        'Return tips  B3 · ' + well,
        { commandType: 'dropTip', slot: 'B3', well, nozzle: 'A1', continuous: true },
        'left',
      )
    }
    latch(true)
    transfer('D1+', 'C1++')
    latch(false)
    beat(
      '启动平台振荡',
      'Start platform orbit',
      { commandType: 'heaterShaker/setAndWaitForShakeSpeed', value: 500 },
      'C1',
    )
    hold('振荡演示', 'Platform orbit', 3500)
    beat('停止振荡', 'Stop platform orbit', { commandType: 'heaterShaker/deactivateShaker' }, 'C1')
    for (let i = 1; i <= 3; i++) {
      pickup('C2', 'H' + ((round - 1) * 3 + i), 'SingleA1')
      visit('D2', 'A' + i)
      visit('B2', 'A' + i)
      discard()
    }
    pickup('C2', 'D' + round, 'H1toE1', 'H1')
    visit('B2', 'A1', 'H1')
    visit('C1++', 'D1', 'H1')
    discard()
    transfer('B3', 'A2', true)
    transfer('A2', 'B3', true)
    latch(true)
    transfer('C1++', 'C3++')
    if (params.plate_reader) {
      lid(false, true)
      hold('读板仪初始化演示', 'Reader initialization preview', 1400)
      lid(true, true)
      // The source example omits the reader plate transfer. Do not invent a reading.
      lid(false, true)
      hold('读板仪演示 · 无测量数据', 'Reader preview · no measurement', 2200)
      beat(
        '等待确认读板演示',
        'Confirm reader preview',
        { commandType: 'waitForResume', message: 'Reader preview' },
        undefined,
      )
      lid(true, true)
    }
    transfer('C3++', 'B1+')
    latch(false)
    lid(false)
    hold('本轮演示结束', 'End of demo cycle', 1200)
  }
  return Object.freeze({ analysisId, params, layout: Object.freeze(layout), steps: Object.freeze(steps) })
}
export type DemoAnalysis = ReturnType<typeof analyzeDemo>
