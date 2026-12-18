import assert from 'node:assert/strict'
import test from 'node:test'
import { CSVContext } from '../src/flex/api/parameters.ts'
import { RunFiles, fileCommands, isFileRequest } from '../src/flex/commands/runFiles.ts'

const create = (fileName, columns) => ({commandType: 'createCSV', params: {fileName, columns}})
const write = (fileId, rowData) => ({commandType: 'csvWriteRow', params: {fileId, rowData}})

function rejected(store, request, name) {
  const before = store.snapshot()
  assert.throws(() => store.execute(request), {name})
  assert.deepEqual(store.snapshot(), before)
}

test('file results follow the pinned command models and rows match the existing CSV context', async () => {
  assert.deepEqual(fileCommands, ['createCSV', 'csvWriteRow'])
  const files = new RunFiles()
  const request = create('记录 1', 3)
  assert.ok(isFileRequest(request))
  const created = files.execute({...request, key: 'k1', intent: 'protocol', commandAnnotationIds: ['group']})
  const {fileId} = created
  assert.equal(typeof fileId, 'string')
  assert.ok(fileId.length)
  assert.deepEqual(created, {fileId, columns: 3})
  assert.ok(Object.isFrozen(created))
  assert.deepEqual(files.snapshot(), [{
    fileId, fileName: '记录 1', columns: 3, mimeType: 'text/csv', rows: [], contents: '',
  }])
  const api = new CSVContext({filename: '记录 1', columns: 3})
  for (const row of [['A, B', 'a"b', 'c\r\nd'], ['尾', '', ' '], ['a\rb', 'c\nd', '📝']]) {
    const append = write(fileId, row)
    assert.ok(isFileRequest(append))
    const result = files.execute(append)
    assert.ok(Object.isFrozen(result))
    assert.deepEqual(result, {})
    await api.write_row({row})
    row[0] = 'changed after execution'
  }
  const [file] = files.snapshot()
  assert.equal(file.contents, '"A, B","a""b","c\r\nd"\r\n尾,, \r\n"a\rb","c\nd",📝\r\n')
  assert.equal(file.contents, api.contents)
  assert.deepEqual(file.rows, api.rows)
})

test('file IDs and data stay local to a run, and old snapshots never change', () => {
  const a = new RunFiles(), b = new RunFiles()
  const first = a.execute(create('log', 1)).fileId
  const second = a.execute(create('another', 1)).fileId
  const other = b.execute(create('log', 1)).fileId
  assert.equal(new Set([first, second, other]).size, 3)
  a.execute(write(first, ['']))
  const snapshot = a.snapshot()
  assert.equal(snapshot[0].contents, '""\r\n')
  for (const value of [snapshot, snapshot[0], snapshot[0].rows, snapshot[0].rows[0]])
    assert.ok(Object.isFrozen(value))
  assert.throws(() => { snapshot[0].rows[0][0] = 'edited' }, TypeError)
  a.execute(write(second, ['two']))
  a.execute(write(first, ['one']))
  assert.deepEqual(snapshot.map(file => file.rows), [[['']], []])
  assert.deepEqual(a.snapshot().map(file => file.rows), [[[''], ['one']], [['two']]])
  rejected(b, write(first, ['foreign']), 'CSVFileNotFoundError')
  rejected(a, write(other, ['foreign']), 'CSVFileNotFoundError')
  assert.deepEqual(b.snapshot()[0].rows, [])
})

test('invalid names and non-normalized records fail without changing the store', () => {
  const files = new RunFiles()
  const {fileId} = files.execute(create('log', 2))
  files.execute(write(fileId, ['one', 'two']))
  const invalidNames = ['', ' ', ...Array.from("#%&{}\\/<>*$!?.'\":;@\u0060|\0\r\n", c => 'x' + c)]
  for (const name of invalidNames) rejected(files, create(name, 1), 'FileNameInvalidError')
  for (const n of [-1, 0, Number.MAX_SAFE_INTEGER + 1]) rejected(files, create('next', n), 'InvalidCSV')
  rejected(files, create('log', 2), 'DuplicateFilename')
  rejected(files, write('', ['x']), 'CSVFileNotFoundError')
  for (const row of [[], ['a'], ['a', 'b', 'c']]) rejected(files, write(fileId, row), 'InvalidCSVRow')
  files.execute(write(fileId, ['three', 'four']))
  assert.deepEqual(files.snapshot()[0].rows, [['one', 'two'], ['three', 'four']])
})

test('file commands reject unknown options, non-protocol intents and non-CSV commands', () => {
  const files = new RunFiles()
  const {fileId} = files.execute(create('log', 1))
  for (const request of [create('another', 1), write(fileId, ['x'])]) {
    rejected(files, {...request, params: {...request.params, path: 'ignored'}}, 'InvalidCommand')
    rejected(files, {...request, unexpected: true}, 'InvalidCommand')
    for (const intent of ['setup', 'fixit']) rejected(files, {...request, intent}, 'UnsupportedCommandOption')
  }
  rejected(files, create('next', 1.5), 'InvalidCommand')
  for (const row of [[2], [null], new Array(1)]) rejected(files, write(fileId, row), 'InvalidCommand')
  const other = {commandType: 'comment', params: {message: 'example'}}
  assert.equal(isFileRequest(other), false)
  rejected(files, other, 'UnsupportedCommand')
})
