import { CommandError } from '../engine/errors.ts'

type Primitive = string | number | boolean
export type ParameterChoice = Readonly<{ display_name: string; value: Primitive }>
type Meta = { display_name: string; variable_name: string; description?: string | null }
type Choices = { choices?: readonly ParameterChoice[] | null }
type Numeric = Meta & Choices & { default: number; minimum?: number | null; maximum?: number | null; unit?: string | null }
type Text = Meta & Choices & { default: string }
type Toggle = Meta & { default: boolean }
type Spec = Readonly<Meta & Choices & { type: 'int' | 'float' | 'bool' | 'str' | 'csv_file'
  default?: Primitive; minimum?: number | null; maximum?: number | null; unit?: string | null }>
export type UserValue = Primitive | CSVParameter

// protocol_engine/resources/file_provider.py:SPECIAL_CHARACTERS. Names are
// stems, not paths. The engine's forbidden set includes the period in .csv.
const forbidden = new Set(Array.from("#%&{}\\/<>*$!?.'\":;@\u0060|"))
// Dialect detection is limited to the separator. Skip quoted header text
// so e.g. "City, Country";Year won't incorrectly select a comma.
function separator(text: string) {
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const chr = text[i]
    if (chr === '"') {
      if (quoted && text[i + 1] === '"') i++
      else quoted = !quoted
    } else if (!quoted && ',;\t|'.includes(chr)) return chr
    else if (!quoted && '\r\n'.includes(chr)) break
  }
  throw new CommandError('ParameterValueError', 'Cannot detect a supported CSV delimiter')
}

/** In-memory CSV only. No paths, fetches or filesystem access. */
export class CSVParameter {
  readonly #text?: string
  #reader?: Readonly<{read(): string}>
  constructor(text?: string) {
    if (text !== undefined && typeof text !== 'string') throw new CommandError('InvalidCSV')
    this.#text = text
  }
  get contents() {
    if (this.#text === undefined) throw new CommandError('RuntimeParameterRequired')
    return this.#text
  }
  get file_opened() { return this.#reader !== undefined }
  get file() {
    if (!this.#reader) {
      let remaining = this.contents
      this.#reader = Object.freeze({
        read() {
          const contents = remaining
          remaining = ''
          return contents
        },
      })
    }
    return this.#reader
  }
  parse_as_csv({ detect_dialect = true, kwargs = {} }: {
    detect_dialect?: boolean; kwargs?: Readonly<Record<string, unknown>>
  } = {}) {
    const src = this.contents.replace(/^\uFEFF/, '')
    const delimiter = kwargs.delimiter ?? (detect_dialect ? separator(src) : ',')
    if (typeof delimiter !== 'string' || delimiter.length !== 1 || /["\n\r]/.test(delimiter) ||
      Object.keys(kwargs).some(k => k !== 'delimiter')) throw new CommandError('UnsupportedCSVOption')
    const rows: string[][] = []
    let row: string[] = [], cell = '', quoted = false, closed = false
    for (let i = 0; i < src.length; i++) {
      const c = src[i]
      if (quoted) {
        if (c !== '"') cell += c
        else if (src[i+1] === '"') { cell += '"'; i++ }
        else { quoted = false; closed = true }
      } else if (c === delimiter) { row.push(cell); cell = ''; closed = false }
      else if (c === '\r' || c === '\n') {
        if (cell || closed || row.length) row.push(cell)
        rows.push(row)
        row = []; cell = ''; closed = false
        if (c === '\r' && src[i+1] === '\n') i++
      } else if (closed) throw new CommandError('MalformedCSV')
      else if (!cell && c === '"') quoted = true
      else cell += c
    }
    if (quoted) throw new CommandError('MalformedCSV')
    if (cell || closed || row.length) rows.push([...row, cell])
    return rows
  }
}

export class CSVContext {
  readonly filename: string
  private readonly columns?: number
  private readonly lines: (readonly string[])[] = []
  constructor({filename, columns, title_row}: { filename: string; columns?: number | null; title_row?: readonly string[] | null }) {
    if ((columns != null) === (title_row != null) ||
        (title_row != null && (!Array.isArray(title_row) || !title_row.length)) ||
        (columns != null && (!Number.isSafeInteger(columns) || columns < 1))) throw new CommandError('InvalidCSV')
    if (typeof filename !== 'string' || !filename.trim() || /[\0\r\n]/.test(filename) ||
        Array.from(filename).some(c => forbidden.has(c))) throw new CommandError('FileNameInvalidError')
    this.filename = filename
    this.columns = columns ?? title_row?.length
    if (title_row) this.append(title_row)
  }
  private append(row: readonly string[]) {
    if (!Array.isArray(row) || row.some(c => typeof c !== 'string') ||
      (this.columns !== undefined && row.length !== this.columns)) throw new CommandError('InvalidCSVRow')
    this.lines.push(Object.freeze([...row]))
  }
  async write_row({row}: {row: readonly string[]}) { this.append(row) }
  get rows() { return Object.freeze(this.lines.slice()) }
  get contents() {
    return this.lines.map(row => row.map(cell => /[,"\r\n]/.test(cell) || (row.length === 1 && !cell)
      ? '"' + cell.replaceAll('"','""') + '"' : cell).join(',') + '\r\n').join('')
  }
}

export class Parameters {
  private readonly values: Readonly<Record<string, UserValue>>
  constructor(values: Readonly<Record<string, UserValue>> = {}) {
    this.values = Object.freeze({...values})
  }
  get_all() { return this.values }
  get(name: string) {
    if (!Object.hasOwn(this.values, name)) throw new CommandError('UnknownParameter')
    return this.values[name]
  }
}
// Python 3.11 keywords, plus handles reserved by the Python and TS parameter
// bags. Soft keywords such as "match" are valid parameter identifiers.
const reserved = new Set((
  'False None True and as assert async await break class continue def del elif else except finally for ' +
  'from global if import in is lambda nonlocal not or pass raise return try while with yield ' +
  '_values _initialize_parameter get_all get constructor __proto__ __class__ __dict__'
).split(' '))
function label(value: unknown, limit: number) {
  if (typeof value !== 'string' || Array.from(value).length > limit) throw new CommandError('ParameterNameError')
}
function validType(spec: Spec, value: unknown) {
  switch (spec.type) {
    case 'bool': return typeof value === 'boolean'
    case 'str': return typeof value === 'string'
    case 'int': return Number.isSafeInteger(value)
    case 'float': return Number.isFinite(value)
    default: return false
  }
}
function validate(spec: Spec, value: Primitive) {
  if (!validType(spec, value) ||
      (spec.choices && !spec.choices.some(c => c.value === value)) ||
      (typeof value === 'number' && (value < (spec.minimum ?? -Infinity) || value > (spec.maximum ?? Infinity))))
    throw new CommandError('ParameterValueError')
}
export class ParameterContext {
  private readonly specs = new Map<string, Spec>()
  private readonly values = new Map<string, UserValue>()
  private add(spec: Spec) {
    const key = spec.variable_name
    if (typeof key !== 'string' || !/^[_\p{XID_Start}]\p{XID_Continue}*$/u.test(key) ||
        reserved.has(key) || this.specs.has(key)) throw new CommandError('ParameterNameError')
    label(spec.display_name, 30)
    if (spec.description != null) label(spec.description, 100)
    if (spec.unit != null) label(spec.unit, 10)
    const hasRange = spec.minimum != null || spec.maximum != null
    if (spec.type === 'csv_file' || spec.type === 'bool') {
      if (hasRange || spec.choices != null) throw new CommandError('ParameterDefinitionError')
    } else if (spec.choices != null) {
      if (hasRange || !Array.isArray(spec.choices) || !spec.choices.length)
        throw new CommandError('ParameterDefinitionError')
      for (const c of spec.choices) {
        if (!c || !Object.hasOwn(c, 'display_name') || !validType(spec, c.value))
          throw new CommandError('ParameterDefinitionError')
        label(c.display_name, 30)
      }
    } else if (spec.type === 'str' || spec.minimum == null || spec.maximum == null ||
        !validType(spec, spec.minimum) || !validType(spec, spec.maximum) || spec.minimum > spec.maximum)
      throw new CommandError('ParameterDefinitionError')
    if (spec.type === 'csv_file') {
      if ([...this.specs.values()].some(item => item.type === 'csv_file'))
        throw new CommandError('IncompatibleParameterError')
      this.values.set(key, new CSVParameter())
    } else {
      if (spec.default === undefined) throw new CommandError('ParameterValueError')
      validate(spec, spec.default)
      this.values.set(key, spec.default)
    }
    this.specs.set(key, Object.freeze({...spec,
      choices: spec.choices && Object.freeze(spec.choices.map(c => Object.freeze({...c}))) }))
  }
  async add_bool(options: Toggle) { this.add({...options, type:'bool'}) }
  async add_int(options: Numeric) { this.add({...options, type:'int'}) }
  async add_float(options: Numeric) { this.add({...options, type:'float'}) }
  async add_str(options: Text) { this.add({...options, type:'str'}) }
  async add_csv_file(options: Meta) { this.add({...options, type:'csv_file'}) }
  async set_parameters({parameter_overrides}: {parameter_overrides: Readonly<Record<string, Primitive>>}) {
    const updates = Object.entries(parameter_overrides).map(([key, raw]) => {
      const spec = this.specs.get(key)
      if (!spec) throw new CommandError('ParameterDefinitionError')
      const value = spec.type === 'bool' && (raw === 0 || raw === 1) ? !!raw : raw
      validate(spec, value)
      return [key, value] as const
    })
    for (const [key, value] of updates) this.values.set(key, value)
  }
  async initialize_csv_files({run_time_param_file_overrides}: {run_time_param_file_overrides: Readonly<Record<string, CSVParameter>>}) {
    const updates = Object.entries(run_time_param_file_overrides)
    for (const [key, value] of updates) {
      if (this.specs.get(key)?.type !== 'csv_file' || !(value instanceof CSVParameter))
        throw new CommandError('InvalidCSV')
      // Availability of contents and opening a TextIO handle are separate.
      void value.contents
    }
    for (const [key, value] of updates) this.values.set(key, value)
  }
  async export_parameters_for_analysis() {
    return Object.freeze([...this.specs.values()].map(spec => Object.freeze({...spec, value: this.values.get(spec.variable_name)})))
  }
  async export_parameters_for_protocol() { return new Parameters(Object.fromEntries(this.values)) }
}
