import type { CommandByName } from '../core/capabilities.ts'
import { CommandError } from '../engine/errors.ts'
import { parseRequest, type DeviceRequest } from './request.ts'

export const fileCommands = Object.freeze(['createCSV', 'csvWriteRow'] as const)
type FileRequest = Extract<DeviceRequest, {commandType: typeof fileCommands[number]}>
type Created = Readonly<CommandByName['createCSV']['result']>
type Written = Readonly<CommandByName['csvWriteRow']['result']>
type Row = readonly string[]
type FileEntry = Created & { fileName: string; rows: Row[] }
export type RunFile = Created & Readonly<{
  fileName: string
  mimeType: 'text/csv'
  rows: readonly Row[]
  contents: string
}>

export function isFileRequest(request: DeviceRequest): request is FileRequest {
  return request.commandType === 'createCSV' || request.commandType === 'csvWriteRow'
}

// protocol_engine/resources/file_provider.py SPECIAL_CHARACTERS. A local
// name is a stem, never a path. Keep the stricter local CSVContext checks.
const forbidden = new Set(Array.from("#%&{}\\/<>*$!?.'\":;@\u0060|"))
const written: Written = Object.freeze({})
let sequence = 0

// protocol_engine/commands/csv_write_row.py uses csv.writer's default dialect.
function encode(row: Row) {
  return row.map(value => /[,"\r\n]/.test(value) || (row.length === 1 && !value)
    ? '"' + value.replaceAll('"', '""') + '"'
    : value).join(',') + '\r\n'
}

// One in-memory store per run, including a distinct store for preflight.
// Upstream analysis can return empty placeholder IDs. Allocate local IDs
// instead so a reference from a different session cannot select a live file.
export class RunFiles {
  private readonly prefix = 'csv-' + ++sequence + '-'
  private readonly entries = new Map<string, FileEntry>()

  execute(input: Extract<FileRequest, {commandType: 'createCSV'}>): Created
  execute(input: Extract<FileRequest, {commandType: 'csvWriteRow'}>): Written
  execute(input: DeviceRequest): Created | Written
  execute(input: DeviceRequest): Created | Written {
    const request = parseRequest(input)
    if (!isFileRequest(request)) throw new CommandError('UnsupportedCommand', request.commandType)
    if (request.intent !== undefined && request.intent !== 'protocol')
      throw new CommandError('UnsupportedCommandOption', 'intent')
    if (request.commandType === 'createCSV') {
      const { fileName, columns } = request.params
      if (!Number.isSafeInteger(columns) || columns < 1) throw new CommandError('InvalidCSV')
      if (!fileName.trim() || /[\0\r\n]/.test(fileName) || Array.from(fileName).some(c => forbidden.has(c)))
        throw new CommandError('FileNameInvalidError')
      for (const entry of this.entries.values())
        if (entry.fileName === fileName) throw new CommandError('DuplicateFilename')
      const fileId = this.prefix + (this.entries.size + 1)
      this.entries.set(fileId, {fileId, fileName, columns, rows: []})
      return Object.freeze({fileId, columns})
    }
    const {fileId, rowData} = request.params
    const file = this.entries.get(fileId)
    if (!file) throw new CommandError('CSVFileNotFoundError')
    // Python's API pads short rows before emitting the command. Only accept
    // normalized rows here, matching the existing simulator CSVContext.
    if (rowData.length !== file.columns) throw new CommandError('InvalidCSVRow')
    file.rows.push(rowData) // parseRequest cloned and froze each row
    return written
  }

  snapshot(): readonly RunFile[] {
    return Object.freeze(Array.from(this.entries.values(), ({fileId, fileName, columns, rows}) =>
      Object.freeze({
        fileId, fileName, columns, mimeType: 'text/csv' as const,
        rows: Object.freeze(rows.slice()),
        contents: rows.map(encode).join(''),
      })))
  }
}
