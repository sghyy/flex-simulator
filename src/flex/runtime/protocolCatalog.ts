import {readAnalysis,previewAnalysis,type Analysis, type SequenceStep} from '../commands/analysis.ts'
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
import { parseRequest } from '../commands/request.ts'
import type { ParameterValue, ProtocolParameter, SetupRow } from './protocolView.ts'

export type Values = Readonly<Record<string, ParameterValue>>
type Parameter = Omit<ProtocolParameter, 'value'>
export type ProtocolAnalysis = Readonly<{
  analysisId: string
  layout: Layout
  origin?: Analysis
  steps: readonly (SequenceStep & {label:string})[]
}>

// Only a supplied source can populate the screen. Storage contains run metadata,
// never executable steps, layout overrides or a catalog entry.
export type ProtocolSource = {
  id: string
  title: string
  author: string
  api: string
  description: string
  parameters: readonly Parameter[]
  analyze: (values: Values) => ProtocolAnalysis
}
export function validValue(p: Parameter | undefined, value: ParameterValue) {
  if (!p || typeof value !== typeof p.default) return false
  if (p.options && !p.options.some((o) => o.value === value)) return false
  if (typeof value === 'number')
    return Number.isFinite(value) && value >= (p.min ?? -Infinity) && value <= (p.max ?? Infinity)
  return typeof value === 'boolean' || typeof value === 'string'
}
export function defaultValues(source: ProtocolSource): Values {
  if (!source.id.trim() || !source.title.trim()) throw new Error('InvalidProtocol')
  const keys = new Set<string>()
  for (const p of source.parameters) {
    if (!p.key.trim() || keys.has(p.key) || !validValue(p, p.default)) throw new Error('InvalidParameters')
    keys.add(p.key)
  }
  return Object.freeze(Object.fromEntries(source.parameters.map((p) => [p.key, p.default])))
}
export function checkedAnalysis(input: ProtocolAnalysis): ProtocolAnalysis {
  if (!input.analysisId.trim() || !input.steps.length) throw new Error('InvalidAnalysis')
  const steps = input.steps.map(({ label, request, id, output }) => Object.freeze({
    label,request:parseRequest(request),...(id!==undefined && {id}),...(output!==undefined && {output}),
  }))
  return Object.freeze({
    analysisId: input.analysisId,
    ...(input.origin && {origin:input.origin}),
    layout: Object.freeze({ ...input.layout }),
    steps: Object.freeze(steps),
  })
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

// A host can supply one already analyzed item. No built-in catalog, source
// execution, automatic boot selection, or implicit restoration from storage.
export function sourceFromAnalysis(raw:unknown, info:{id:string;title:string;author?:string;description?:string}): ProtocolSource {
  const origin=readAnalysis(raw)
  const steps=Object.freeze(origin.steps.map(s=>Object.freeze({...s,label:s.request.commandType})))
  return Object.freeze({
    id:info.id,title:info.title,author:info.author ?? '',api:origin.apiVersion,
    description:info.description ?? '',parameters:Object.freeze([]),
    analyze:()=>Object.freeze({analysisId:info.id,layout:origin.target.positions,origin,steps}),
  })
}

export function projectedLayout(input:ProtocolAnalysis,current:Assembly,canCapture=false):ProtocolAnalysis {
  if (!input.origin) return input
  const {next}=previewAnalysis(current,input.origin,canCapture)
  const layout=Object.fromEntries(Object.entries(next).flatMap(([slot,item])=>item?[[slot,item.part]]:[]))
  return Object.freeze({...input,layout:Object.freeze(layout)})
}
