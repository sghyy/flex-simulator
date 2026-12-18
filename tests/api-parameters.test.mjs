import assert from 'node:assert/strict'
import test from 'node:test'
import { CSVParameter, Flex, ParameterContext } from '../src/flex/api/flex.ts'

const meta = { display_name: 'Title', variable_name: 'title' }
const range = { ...meta, default: 1, minimum: 1, maximum: 2 }
const named = (value) => ({ display_name: String(value), value })

test('parameter names follow Python identifiers and count Unicode code points', async () => {
  const p = new ParameterContext()
  for (const variable_name of ['class', 'None', 'await', 'def', '2bad', 'bad name', 'get_all', '__proto__'])
    await assert.rejects(p.add_bool({ ...meta, variable_name, default: true }), { name: 'ParameterNameError' })
  for (const extra of [{ display_name: '界'.repeat(31) }, { description: 'a'.repeat(101) }, { unit: 'A'.repeat(11) }])
    await assert.rejects(p.add_int({ ...range, ...extra }), { name: 'ParameterNameError' })
  await p.add_int({
    ...range, variable_name: '标题_1', display_name: '🙂'.repeat(30), description: 'a'.repeat(100), unit: 'A'.repeat(10),
  })
  await p.add_bool({ ...meta, variable_name: 'match', default: true })
  await assert.rejects(p.add_bool({ ...meta, variable_name: 'match', default: false }), { name: 'ParameterNameError' })
  assert.equal((await p.export_parameters_for_protocol()).get('标题_1'), 1)
})

test('numeric parameters accept inclusive paired bounds or choices and reject ambiguous definitions', async () => {
  const p = new ParameterContext()
  for (const extra of [
    { minimum: null }, { maximum: null }, { minimum: null, maximum: null }, { minimum: 3 },
    { minimum: 0.5 }, { maximum: Infinity }, { choices: [named(1)] },
  ]) await assert.rejects(p.add_int({ ...range, ...extra }), { name: 'ParameterDefinitionError' })
  await assert.rejects(p.add_int({ ...range, default: 3 }), { name: 'ParameterValueError' })
  await p.add_int({ ...range, maximum: range.minimum })
  await p.add_float({ ...range, variable_name: 'scale', default: 1.5 })
  await p.add_bool({ ...meta, variable_name: 'preview', default: false })
  const set = (parameter_overrides) => p.set_parameters({ parameter_overrides })
  await set({ scale: 2, preview: 1 })
  await assert.rejects(set({ preview: 0, title: 2 }), { name: 'ParameterValueError' })
  await assert.rejects(set({ scale: NaN }), { name: 'ParameterValueError' })
  await assert.rejects(set({ title: '1' }), { name: 'ParameterValueError' })
  assert.deepEqual((await p.export_parameters_for_protocol()).get_all(), { title: 1, scale: 2, preview: true })
})

test('string and numeric choices are validated, copied and frozen', async () => {
  const p = new ParameterContext()
  for (const choices of [null, [], [named(1)], [{ value: 'a' }]])
    await assert.rejects(p.add_str({ ...meta, default: 'a', choices }), { name: 'ParameterDefinitionError' })
  await assert.rejects(p.add_str({ ...meta, default: 'a', choices: [named('b')] }), { name: 'ParameterValueError' })
  const choices = [named('a'), named('b')]
  await p.add_str({ ...meta, default: 'a', choices })
  choices[0].value = 'changed'
  await p.add_float({ ...meta, variable_name: 'scale', default: 1, choices: [named(1), named(1.5)] })
  await assert.rejects(p.set_parameters({ parameter_overrides: { title: 'changed' } }))
  await p.set_parameters({ parameter_overrides: { title: 'b', scale: 1.5 } })
  const output = await p.export_parameters_for_analysis()
  assert.deepEqual(output.map(v => v.value), ['b', 1.5])
  assert.equal(output[0].choices[0].value, 'a')
  assert.ok(Object.isFrozen(output[0].choices[0]))
})

test('one in-memory CSV parameter opens its read-only handle lazily', async () => {
  const p = new ParameterContext()
  await p.add_csv_file(meta)
  await assert.rejects(p.add_csv_file({ ...meta, variable_name: 'second' }), { name: 'IncompatibleParameterError' })
  const load = (title) => p.initialize_csv_files({ run_time_param_file_overrides: { title } })
  await assert.rejects(load(new CSVParameter()), { name: 'RuntimeParameterRequired' })
  await assert.rejects(load('file.csv'), { name: 'InvalidCSV' })
  const csv = new CSVParameter('\uFEFF"City, Country";Year\r\n"A\nB";"C""D"')
  await load(csv)
  assert.equal(csv.file_opened, false)
  assert.deepEqual(csv.parse_as_csv(), [['City, Country', 'Year'], ['A\nB', 'C"D']])
  assert.equal(csv.file_opened, false)
  assert.equal(csv.file.read(), csv.contents)
  assert.equal(csv.file_opened, true)
  assert.equal(csv.file.read(), '')
  assert.equal(csv.file, csv.file)
  assert.throws(() => new CSVParameter('A,B\n"bad').parse_as_csv(), { name: 'MalformedCSV' })
  assert.deepEqual(new CSVParameter('A;B').parse_as_csv({ detect_dialect: false }), [['A;B']])
})

test('CSV names use filename stems and writers require exactly one column source', async () => {
  const ctx = new Flex().createProtocolContext()
  for (const c of Array.from("#%&{}\\/<>*$!?.'\":;@\u0060|"))
    await assert.rejects(ctx.create_csv({ filename: 'test' + c, columns: 1 }), { name: 'FileNameInvalidError' })
  for (const spec of [{}, { columns: 0 }, { columns: 1.5 }, { title_row: [] }, { columns: 1, title_row: ['a'] }])
    await assert.rejects(ctx.create_csv({ filename: 'test', ...spec }), { name: 'InvalidCSV' })
  const writer = await ctx.create_csv({ filename: 'test', title_row: ['Title', 'Notes'] })
  await assert.rejects(writer.write_row({ row: ['short'] }), { name: 'InvalidCSVRow' })
  await writer.write_row({ row: ['A, B', '"line"\nnext'] })
  assert.deepEqual(new CSVParameter(writer.contents).parse_as_csv(), writer.rows)
  await assert.rejects(ctx.create_csv({ filename: 'test', columns: 1 }), { name: 'DuplicateFilename' })
  const single = await ctx.create_csv({ filename: 'empty field', columns: 1 })
  await single.write_row({ row: [''] })
  assert.equal(single.contents, '""\r\n')
})
