import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import api from '../../data/compatibility/api/index.json' with { type: 'json' }
import baseline from '../../src/flex/baseline.json' with { type: 'json' }
import project from '../../package.json' with { type: 'json' }
import { memberCapability, memberNames } from '../../src/flex/core/capabilities.ts'
import { topics, labels, describe, scopeFor } from './labels.mjs'

const url = path => new URL('../../' + path, import.meta.url)
const read = path => readFileSync(url(path), 'utf8').replaceAll('\r\n', '\n')
const base = 'https://github.com/Opentrons/opentrons/blob/' + baseline.sourceCommit + '/'
const source = path => {
  assert.match(path, /^api\/src\/opentrons\/[\w/]+\.py#L\d+$/)
  return base + path
}

function interfacesOf(name) {
  const file = ts.createSourceFile(name, read('src/flex/core/' + name + '.ts'), ts.ScriptTarget.Latest, true)
  return new Map(file.statements.filter(ts.isInterfaceDeclaration).map(it => [it.name.text, it]))
}
function memberName(node) {
  return node.name.getText() + (ts.isSetAccessor(node) ? '.setter' : '')
}
function dependencies() {
  const types = new Map()
  for (const name of ['core/dependencies', 'api/values', 'api/deck', 'api/parameters', 'api/instrument', 'runtime/locations', 'runtime/spatial']) {
    const file = ts.createSourceFile(name, read('src/flex/' + name + '.ts'), ts.ScriptTarget.Latest, true)
    for (const decl of file.statements) {
      if (ts.isTypeAliasDeclaration(decl) && decl.name.text !== 'Pick') types.set(decl.name.text, decl.getText())
      if (ts.isClassDeclaration(decl) && ['Point', 'Location'].includes(decl.name?.text)) {
        const fields = decl.members.filter(ts.isPropertyDeclaration).map(p => p.getText())
        types.set(decl.name.text, 'class ' + decl.name.text + ' {\n  ' + fields.join('\n  ') + '\n}')
      }
      if (ts.isVariableStatement(decl)) for (const v of decl.declarationList.declarations) {
        if (['API_VERSION', 'NozzleLayout'].includes(v.name.getText())) types.set(v.name.getText(), decl.getText())
      }
    }
  }
  return interfacesOf('dependencies').get('Dependencies').members.map(node => {
    const id = node.name.text
    const signature = node.getText()
    const links = new Set()
    const expanded = new Map()
    function trace(text) {
      for (const name of text.match(/\b[A-Z]\w*\b/g) ?? []) {
        if (Object.hasOwn(api.classes, name)) links.add(name)
        if (types.has(name) && !expanded.has(name)) {
          expanded.set(name, types.get(name))
          trace(types.get(name))
        }
      }
    }
    trace(node.type.getText())
    return { id, key: 'Dependencies.' + id, signature, types: [...expanded.values()], links: [...links] }
  })
}

// Read the same TypeScript declarations as the signature audit. Keep fields
// separate from methods, properties and setters, including data-only types.
export function directory() {
  const interfaces = interfacesOf('interfaces.generated')
  const bindings = interfacesOf('bindings.generated')
  const types = dependencies()
  const classes = []
  const members = []
  for (const [topic, group] of Object.entries(topics)) {
    for (const [id, title] of Object.entries(group)) {
      const c = api.classes[id]
      assert(c, 'Review label for ' + id)
      const decl = interfaces.get(id)
      const fields = []
      const membersBefore = members.length
      for (const node of decl.members) {
        const name = memberName(node)
        const signature = node.getText()
        if (Object.hasOwn(c.fields, name)) {
          assert(ts.isPropertySignature(node))
          fields.push({ name, signature, type: c.fields[name] })
          continue
        }
        const key = id + '.' + name
        const item = c.members[name]
        const entry = memberCapability(key)
        const binding = bindings.get(id).members.find(d => memberName(d) === name)?.getText()
        const refs = [...signature.matchAll(/External<"([^"]+)">/g)].map(match => match[1])
        for (const ref of refs) assert(types.some(t => t.id === ref), 'Unknown dependency ' + ref)
        const summary = describe(name)
        assert(summary && entry && item, 'Missing API documentation for ' + key)
        for (const field of ['kind', 'owner', 'status', 'execution']) assert(labels[field][entry[field]], key + ' ' + field)
        assert.equal(entry.source, item.source)
        members.push({
          key, id, name, summary, scope: entry.status === 'subset' ? scopeFor(id, name) : undefined, signature, binding, refs: [...new Set(refs)], href: source(item.source),
          kind: entry.kind, status: entry.status, owner: entry.owner, execution: entry.execution,
          minimum: entry.minimum, requires: entry.requires,
          versions: entry.versionNotes, checks: entry.versionChecks, candidates: entry.candidateCommands,
          params: item.params, returns: item.returns,
        })
      }
      assert.equal(fields.length, Object.keys(c.fields).length)
      classes.push({ id, title, topic, href: source(c.source), parents: c.bases, fields, count: members.length - membersBefore })
    }
  }
  assert.deepEqual(new Set(classes.map(c => c.id)), new Set(Object.keys(api.classes)))
  assert.equal(members.length, memberNames.length)
  assert.deepEqual(new Set(members.map(m => m.key)), new Set(memberNames))
  return { classes, members, types, labels, min: api.minFlex, max: api.max, version: project.version, ...baseline }
}

// Identify the changed arguments and nested return types. The checker decides
// assignability. These hints only explain where to inspect a structural mismatch.
function difference(data, member, row) {
  if (!row) return
  if (row.result === 'mismatch') return '运行时类型与开放接口不兼容。请核对参数、返回值与读写权限。'
  if (row.fullResult !== 'mismatch') return
  const args = [...new Set([...member.binding.matchAll(/Handles\.(\w+)/g)].map(match => match[1]))]
  const returned = member.binding.slice(member.binding.lastIndexOf('): ') + 3)
  const results = member.kind === 'setter' ? [] : data.classes.filter(c => new RegExp('\\b' + c.id + '\\b').test(returned))
  const hints = []
  if (args.length) hints.push('开放接口要求本地 ' + args.join('、') + ' 实例，完整声明接受对应的上游对象类型。')
  for (const c of results) {
    const missing = data.members.find(m => m.id === c.id && m.status !== 'subset')
    hints.push('完整声明递归检查 ' + c.id + ' 的全部成员' +
      (missing ? '，其中 ' + missing.name + ' 尚未开放。' : '，包括其引用的对象类型。'))
  }
  return hints.join('') || '完整声明引用的嵌套对象类型超出了开放接口的范围。'
}

export function markdown(data, audit) {
  const rows = audit ? Object.values(audit.classes).flatMap(c => c.members) : []
  const byName = new Map(rows.map(row => [row.name, row]))
  const count = field => rows.filter(r => r[field] === 'assignable').length
  const out = [
    '# Flex TypeScript 成员速查',
    '',
    '[阅读指南](api.md) · [开放接口](../src/flex/core/bindings.generated.ts) · [完整声明](../src/flex/core/interfaces.generated.ts) · [Dependencies](../src/flex/core/dependencies.ts) · [固定版本](../data/upstream.lock.json)',
    '',
    '本页由 `npm run docs:api` 生成。对应机器人软件 ' + data.robotSoftwareVersion + '，包含 ' +
      data.classes.length + ' 个对象和 ' + data.members.length + ' 个成员声明。字段与继承项不重复计数。点击英文标识可查阅对应的官方源码。',
    '',
    '最低等级综合了 Flex 下限、类和成员的版本要求。部分支持仅表示模拟器开放了部分行为，具体参数及类型差异见[离线文档使用说明](api.md)。',
    '',
    '类型审计仅比较已开放成员。开放接口通过 ' + count('result') + '/' + rows.length +
      ' 项，完整声明通过 ' + count('fullResult') + '/' + rows.length + ' 项。前者要求参数引用本地对象，并递归检查已开放的返回成员。后者还检查完整的嵌套声明。表中“—”代表未审计。',
  ]
  for (const topic of Object.keys(topics)) {
    const classes = data.classes.filter(c => c.topic === topic)
    out.push('', '- ' + topic + '　' + classes.map(c => '[' + c.title + '](#' + c.id.toLowerCase() + ')').join('、'))
  }
  for (const c of data.classes) {
    out.push('', '## ' + c.id, '', '[' + c.title + '](' + c.href + ')' +
      (c.parents.length ? '　上游基类 ' + c.parents.map(p => '`' + p + '`').join('、') : ''))
    if (c.fields.length) out.push('', ...c.fields.map(f => '- `' + f.signature + '`'))
    if (!c.count) continue
    out.push('', '| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |', '| --- | --- | --- | --- | --- | --- |')
    for (const m of data.members.filter(m => m.id === c.id)) {
      const a = byName.get(m.key)
      const verdict = field => a ? labels.result[a[field]] : '—'
      out.push('| [`' + m.name + '`](' + m.href + ') | ' + m.summary + ' · ' + labels.kind[m.kind] + (m.scope ? '<br>' + m.scope : '') +
        ' | ' + m.minimum + ' | ' + labels.status[m.status] + ' | ' + verdict('result') + ' | ' + verdict('fullResult') + ' |')
    }
  }
  out.push('', '## 签名差异定位', '', '以下按两套声明中的参数与返回对象列出排查线索。具体可赋值性由 TypeScript 检查。')
  for (const m of data.members) {
    const reason = difference(data, m, byName.get(m.key))
    if (reason) out.push('', '- [`' + m.key + '`](#' + m.id.toLowerCase() + ')　' + reason)
  }
  return out.join('\n') + '\n'
}

// Inspect declarations only. An overload or a shared helper may add constraints
// and errors, so these hints are separate from the checker's runtime signature.
export function inspectRuntime() {
  const files = readdirSync(url('src/flex/api/')).filter(n => n.endsWith('.ts')).sort().map(n => 'api/' + n)
  files.push('runtime/spatial.ts', 'runtime/locations.ts', 'runtime/devices.ts')
  const classes = new Map()
  const aliases = new Map()
  for (const name of files) {
    const file = ts.createSourceFile(name, read('src/flex/' + name), ts.ScriptTarget.Latest, true)
    for (const decl of file.statements) {
      if (ts.isClassDeclaration(decl) && decl.name) classes.set(decl.name.text, decl)
      if (ts.isTypeAliasDeclaration(decl)) {
        const key = decl.name.text
        aliases.set(key, aliases.has(key) ? null : decl)
      }
    }
  }
  function visit(node, callback) {
    callback(node)
    ts.forEachChild(node, child => visit(child, callback))
  }
  return member => {
    const errors = new Set()
    const types = new Map()
    function inspectType(node) {
      if (!ts.isTypeReferenceNode(node)) return
      const name = node.typeName.getText()
      const alias = aliases.get(name)
      if (!alias || types.has(name)) return
      // Avoid e.g. the standard Pick<T, K> and a local type named Pick.
      if ((node.typeArguments?.length ?? 0) !== (alias.typeParameters?.length ?? 0)) return
      types.set(name, alias.getText())
      visit(alias.type, inspectType)
    }
    let cls = classes.get(member.id)
    while (cls) {
      const methods = cls.members.filter(d => d.name && d.name.getText() + (ts.isSetAccessor(d) ? '.setter' : '') === member.name)
      if (methods.length) {
        for (const d of methods) {
          for (const p of d.parameters ?? []) if (p.type) visit(p.type, inspectType)
          if (d.type) visit(d.type, inspectType)
          if (d.body) visit(d.body, node => {
            if (!ts.isThrowStatement(node) || !ts.isNewExpression(node.expression)) return
            const e = node.expression
            const [reason] = e.arguments ?? []
            if (e.expression.getText() === 'CommandError' && reason && ts.isStringLiteral(reason)) errors.add(reason.text)
            else errors.add(e.expression.getText())
          })
        }
        break
      }
      const base = cls.heritageClauses?.find(h => h.token === ts.SyntaxKind.ExtendsKeyword)
      cls = classes.get(base?.types[0].expression.getText())
    }
    return { errors: [...errors], types: [...types.values()] }
  }
}

export function html(data, audit) {
  const rows = Object.values(audit.classes).flatMap(c => c.members)
  const byName = new Map(rows.map(row => [row.name, row]))
  assert.equal(audit.total.declared, data.members.length)
  assert.equal(audit.total.missing, 0)
  assert.deepEqual(new Set(byName.keys()), new Set(data.members.filter(m => m.status === 'subset').map(m => m.key)))
  for (const row of rows) assert(labels.result[row.result] && labels.result[row.fullResult] && row.runtime, row.name)
  const inspect = inspectRuntime()
  const runtime = data.members.filter(m => byName.has(m.key)).map(m => [m.key, {
    ...byName.get(m.key), ...inspect(m), difference: difference(data, m, byName.get(m.key)),
  }])
  const payload = { ...data, audit: Object.fromEntries(runtime) }
  const js = read('tools/docs/browser.js')
  new Function(js) // Syntax check only.
  return read('tools/docs/index.html')
    .replace('/*STYLE*/', () => read('tools/docs/style.css'))
    .replace('/*DATA*/', () => JSON.stringify(payload).replaceAll('<', '\\u003c'))
    .replace('/*APP*/', () => js)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const check = process.argv.includes('--check')
  const run = (tool, ...args) => execFileSync(process.execPath, [fileURLToPath(url('tools/upstream/' + tool)), ...args], {
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  })
  run('contracts.mjs', '--check')
  const data = directory()
  const audit = JSON.parse(run('contract-audit.mjs', '--json'))
  const page = html(data, audit)
  const table = markdown(data, audit)
  const md = 'docs/members.md'
  const site = 'dist/docs/index.html'
  if (check) {
    for (const [file, expected] of [[md, table], [site, page]]) {
      if (file === site && !existsSync(url(site))) continue // Clean checkouts contain only the Markdown reference.
      if (read(file) !== expected) throw new Error('Stale ' + file + '. Run npm run docs:api')
    }
  } else {
    mkdirSync(url('dist/docs/'), { recursive: true })
    writeFileSync(url(site), page)
    writeFileSync(url(md), table)
  }
  console.log((check ? 'Checked' : 'Generated') + ' Flex API · ' + data.classes.length + ' objects · ' +
    data.members.length + ' members' + (check ? '' : ' · ' + site))
}
