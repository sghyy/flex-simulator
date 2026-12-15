// Inventory of the pinned catalog. Presence in the source index never enables a command.
import { writeFileSync } from 'node:fs'
import * as api from '../../src/flex/api/flex.ts'
import { supportedCommands } from '../../src/flex/engine/engine.ts'
import methods from '../../data/compatibility/mappings/index.json' with { type: 'json' }
import upstream from '../../data/compatibility/api/index.json' with { type: 'json' }
import definitions from '../../data/compatibility/commands/index.json' with { type: 'json' }
import reference from '../../tests/reference/official.json' with { type: 'json' }
import baseline from '../../src/flex/baseline.json' with { type: 'json' }

const exposed = new Set(supportedCommands)
const classes = Object.fromEntries(
  Object.keys(upstream.classes).map((name) => [name, api[name]?.prototype ? 'virtual-object' : 'indexed']),
)
const entries = Object.fromEntries(
  Object.entries(methods.methods).map(([name, value]) => {
    const dot = name.indexOf('.')
    const klass = name.slice(0, dot),
      member = name.slice(dot + 1)
    const surface = api[klass]?.prototype
    const implemented = !!surface && member in surface && !Object.hasOwn(Object.prototype, member)
    const state = implemented ? 'virtual-subset' : value.status === 'review' ? 'needs-review' : 'indexed-only'
    return [
      name,
      {
        state,
        sourceMapping: value.status,
        commands: value.commands,
        source: upstream.classes[klass]?.members?.[member]?.source,
      },
    ]
  }),
)
const verified = new Set(reference.cases.flatMap((c) => c.commands.map((cmd) => cmd.commandType)))
const commands = Object.fromEntries(
  Object.entries(definitions.commands).map(([key, d]) => [
    key,
    {
      state: exposed.has(key) ? (verified.has(key) ? 'reference-case' : 'virtual-subset') : 'unsupported',
      source: d.execute,
    },
  ]),
)
const counts = (values) =>
  Object.values(values).reduce((total, v) => {
    const k = v.state ?? v
    total[k] = (total[k] ?? 0) + 1
    return total
  }, {})
const summary = {
  classes: counts(classes),
  members: counts(entries),
  commands: counts(commands),
  names: Object.keys(definitions.aliases).length,
}
const result = {
  baseline,
  api: upstream.max,
  schema: definitions.version,
  summary,
  classes,
  members: entries,
  commands,
  aliases: definitions.aliases,
  sourceOnly: definitions.sourceOnly,
  local: [...exposed].filter((k) => k.startsWith('simulator/')),
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n')
console.log(summary)
