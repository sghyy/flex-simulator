// Read TypeScript types only. Never import or instantiate the device runtime.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../../', import.meta.url))
const config = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile)
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'))
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
const runtimeFile = join(root, 'src/flex/api/flex.ts')
const targetFile = join(root, 'src/flex/core/interfaces.generated.ts')
const bindingsFile = join(root, 'src/flex/core/bindings.generated.ts')
const catalogFile = join(root, 'src/flex/core/catalog.generated.ts')
const program = ts.createProgram([runtimeFile, targetFile, bindingsFile, catalogFile], options.options)
const checker = program.getTypeChecker()
const diagnostics = [...options.errors, ...ts.getPreEmitDiagnostics(program)]
if (diagnostics.length)
  throw new Error(ts.formatDiagnostics(diagnostics, {
    getCurrentDirectory: () => root, getCanonicalFileName: name => name, getNewLine: () => '\n',
  }))

function exportsOf(file) {
  const module = checker.getSymbolAtLocation(program.getSourceFile(file))
  return new Map(checker.getExportsOfModule(module).map(symbol => [
    symbol.name,
    symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
  ]))
}
const runtime = exportsOf(runtimeFile)
const full = exportsOf(targetFile)
const target = exportsOf(bindingsFile)
const catalog = exportsOf(catalogFile).get('members')
const memberRows = checker.getTypeOfSymbolAtLocation(catalog, catalog.valueDeclaration)

function typeOf(classes, klass, name, kind) {
  const symbol = classes.get(klass)
  if (!symbol) return
  const type = checker.getDeclaredTypeOfSymbol(symbol)
  if (kind !== 'setter') return checker.getTypeOfPropertyOfType(type, name)
  const setter = type.getProperty(name)?.declarations?.find(ts.isSetAccessor)
  if (setter) return checker.getTypeAtLocation(setter.parameters[0])
}
function show(type) {
  return type ? checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation) : null
}
const counter = () => ({ subset: 0, assignable: 0, mismatch: 0, missing: 0 })
const report = {
  direction: 'Runtime member assignable to generated target member (TypeScript ' + ts.version + ')',
  limits: [
    'Only subset entries are compared. This is a one-way structural check, not a behavioral or visual test.',
    'Target checks reviewed returns recursively and requires local object handles. fullResult also checks the full upstream interface.',
  ],
  total: { ...counter(), declared: 0 },
  byKind: { method: counter(), property: counter(), setter: counter() },
  classes: {},
}
for (const row of memberRows.getProperties()) {
  report.total.declared++
  const [kind, status] = checker.getTypeArguments(checker.getTypeOfSymbolAtLocation(row, row.valueDeclaration))
  assert(kind?.value && status?.value, 'Unexpected catalog entry ' + row.name)
  if (status.value !== 'subset') continue
  const [klass, name] = row.name.split('.')
  const actual = typeOf(runtime, klass, name, kind.value)
  const expected = typeOf(target, klass, name, kind.value)
  assert(expected, 'Missing generated declaration for ' + row.name)
  const complete = typeOf(full, klass, name, kind.value)
  assert(complete)
  const fullResult = !actual ? 'missing' : checker.isTypeAssignableTo(actual, complete) ? 'assignable' : 'mismatch'
  const result = !actual ? 'missing' : checker.isTypeAssignableTo(actual, expected) ? 'assignable' : 'mismatch'
  const group = report.classes[klass] ??= { ...counter(), members: [] }
  for (const bucket of [group, report.total, report.byKind[kind.value]]) {
    bucket.subset++
    bucket[result]++
  }
  group.members.push({
    name: row.name, kind: kind.value, result, fullResult,
    runtime: show(actual), target: show(expected),
  })
}
assert(report.total.subset > 0, 'No subset entries were audited')
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2))
else {
  console.log(report.direction)
  for (const limit of report.limits) console.log(limit)
  console.table({ ...report.byKind, total: report.total })
  for (const [klass, group] of Object.entries(report.classes)) {
    console.log('\n' + klass + '  ' + group.assignable + '/' + group.subset + ' assignable')
    for (const member of group.members) {
      if (member.result === 'assignable') continue
      console.log('  ' + member.name + ' (' + member.result + ')')
      console.log('    runtime: ' + (member.runtime ?? 'missing'))
      console.log('    target:  ' + member.target)
    }
  }
}
if (report.total.missing || report.total.mismatch) process.exitCode = 1
