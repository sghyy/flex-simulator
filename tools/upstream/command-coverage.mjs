import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import index from '../../data/compatibility/commands/index.json' with { type: 'json' }
import baseline from '../../src/flex/baseline.json' with { type: 'json' }
import { requestSupport } from '../../src/flex/commands/translate.ts'
import { commandCapability, commandNames } from '../../src/flex/core/capabilities.ts'
import samples from '../../tests/reference/analyses.json' with { type: 'json' }

const args = process.argv.slice(2)
if (args.length > 1 || (args.length && args[0] !== '--check')) {
  throw new Error('Usage: node --experimental-strip-types tools/upstream/command-coverage.mjs [--check]')
}

const modes = new Map([
  ['virtual', '独立虚拟入口'],
  ['session', '需要会话'],
  ['internal', '内部'],
  ['indexed', '未接通'],
  ['not-applicable', '不适用'],
  ['source-only', '仅源码登记'],
])
const states = new Map([
  ['subset', '部分支持'],
  ['internal', '内部'],
  ['unimplemented', '未实现'],
  ['not-applicable', '不适用'],
])

assert.equal(samples.software, baseline.robotSoftwareVersion)
assert.equal(samples.commit, baseline.sourceCommit)
const rows = [...commandNames].sort().map(name => {
  const capability = commandCapability(name)
  const mode = requestSupport(name)
  assert.ok(modes.has(mode), `Unknown entry for ${name}: ${mode}`)
  assert.ok(states.has(capability.status), `Unknown capability for ${name}: ${capability.status}`)
  if (capability.origin === 'schema') {
    assert.equal(capability.canonical, index.aliases[name], name)
    assert.equal(capability.request, index.commands[capability.canonical].request, name)
  }
  return { ...capability, mode }
})
const schema = rows.filter(row => row.origin === 'schema')
const other = rows.filter(row => row.origin !== 'schema')
const structureCount = entries => new Set(entries.map(row => row.request)).size
assert.deepEqual(schema.map(row => row.name), Object.keys(index.aliases).sort())
assert.deepEqual([...new Set(schema.map(row => row.canonical))].sort(), Object.keys(index.commands).sort())
assert.equal(structureCount(schema), Object.keys(index.commands).length)
assert.deepEqual(other.filter(row => row.origin === 'source-only').map(row => row.name), Object.keys(index.sourceOnly).sort())
assert.ok(other.every(row => row.origin === 'source-only' || row.origin === 'local'))

// Keep the original spelling. A waitForResume occurrence is not evidence for its pause alias.
const cases = samples.cases.map(({ name, analysis }) => {
  const counts = new Map()
  for (const { commandType } of analysis.commands) {
    assert.ok(commandNames.includes(commandType), `Unregistered command in ${name}: ${commandType}`)
    counts.set(commandType, (counts.get(commandType) ?? 0) + 1)
  }
  return { name, counts, result: analysis.result, length: analysis.commands.length }
})
const positive = cases.filter(item => item.result === 'ok')
const negative = cases.filter(item => item.result !== 'ok')
const stats = group => {
  const total = group.reduce((sum, item) => sum + item.length, 0)
  const distinct = new Set(group.flatMap(item => [...item.counts.keys()])).size
  return `${group.length} 组，共 ${total} 条记录，涉及 ${distinct} 个命令名`
}
const hits = (name, group) => group.filter(item => item.counts.has(name))
  .map(item => item.name + (item.counts.get(name) > 1 ? ` ×${item.counts.get(name)}` : '')).join('、') || '—'

const lines = []
function table(headers, entries) {
  const line = cells => '| ' + cells.join(' | ') + ' |'
  lines.push(line(headers), line(headers.map(() => '---')), ...entries.map(line), '')
}
const code = value => '`' + value + '`'
const aliases = schema.filter(row => row.canonical !== row.name)
  .map(row => `${code(row.name)} → ${code(row.canonical)}`)
lines.push(
  '# Flex 设备命令覆盖矩阵',
  '',
  `机器人软件 ${samples.software} · [Command Schema ${index.version}](https://github.com/Opentrons/opentrons/blob/${samples.commit}/${index.schema}) · ${structureCount(schema)} 种请求结构 · ${schema.length} 个名称。`,
  '',
  '运行范围仅限离线虚拟设备。命令可更新模拟状态、时间或三维画面，不连接真实硬件。可用入口仍有参数、配置和前置状态限制。样例命中只说明官方分析结果中出现过这个名称，无法证明所有参数、机械轨迹或视觉效果都已对齐。',
  '',
  '## 怎样阅读',
  '',
  '- [请求校验](../src/flex/commands/request.ts)依据[锁定的结构与约束](../data/compatibility/commands/constraints.json)检查输入。通过结构校验后仍需检查入口和执行条件。',
  '- [命令入口](../src/flex/commands/translate.ts)按 `requestSupport` 分类。独立虚拟入口允许单独提交受支持的请求，需要会话的命令依赖上下文。内部、未接通、不适用及仅源码登记的名称均未开放独立执行。',
  '- [能力登记](../src/flex/core/capabilities.ts)来自 `commandCapability`。部分支持表示另有代码可处理部分行为。判断能否从统一命令入口提交时，以入口列为准。',
  '',
  '## Schema 内的入口分布',
  '',
)
table(['入口', '名称数', '请求结构数'], [...modes].flatMap(([mode, label]) => {
  const matching = schema.filter(row => row.mode === mode)
  return matching.length ? [[label, matching.length, structureCount(matching)]] : []
}))
lines.push(
  '## 官方离线分析样例',
  '',
  `[固定样例](../tests/reference/analyses.json)按整组分析结果统计。正例 ${stats(positive)}。未通过样例 ${stats(negative)}。后者可能包含分析中止前已成功的命令，不能据此认定该命令执行失败。`,
  '',
)
table(['样例', '分析结果', '命令记录数'], cases.map(item => [code(item.name), code(item.result), item.length]))
lines.push(
  `下表按原始命令名统计。单次出现仅显示样例名，多次出现附次数，破折号表示未出现。别名和规范名分开计数。${aliases.join('、')}。`,
  '',
  `## Schema ${index.version} 命令`,
  '',
  '请求结构列显示简名。完整标识和对应源码见[命令索引](../data/compatibility/commands/index.json)。',
  '',
)
function detail(entries) {
  return entries.map(row => [
    code(row.name),
    row.origin === 'schema' ? code(row.request.split('__').at(-1)) : row.origin === 'local' ? '模拟器扩展' : '官方源码',
    modes.get(row.mode), states.get(row.status), hits(row.name, positive), hits(row.name, negative),
  ])
}
const columns = ['入口', '能力登记', '正例出现', '未通过样例出现']
table(['命令名', '请求结构', ...columns], detail(schema))
lines.push('## Schema 外的名称', '', '以下名称单独登记，不计入官方请求结构和名称总数。', '')
table(['命令名', '来源', ...columns], detail(other))
lines.push(
  '## 复核',
  '',
  '按[参考环境说明](../tools/upstream/reference/README.md)复核官方分析样例。在仓库根目录运行 `node --experimental-strip-types tools/upstream/command-coverage.mjs --check` 可检查本文与当前代码、样例是否一致。去掉 `--check` 可重新生成。',
  '',
)

const file = new URL('../../docs/device-commands.md', import.meta.url)
const markdown = lines.join('\n')
if (args[0] === '--check') {
  if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== markdown) {
    throw new Error('docs/device-commands.md is stale. Run node --experimental-strip-types tools/upstream/command-coverage.mjs')
  }
} else {
  writeFileSync(file, markdown)
}
console.log(`docs/device-commands.md · ${schema.length} schema names · ${other.length} additional names · ${cases.length} analyses`)
