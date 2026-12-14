import { hardware, labels, tips, wares, type Assembly } from '../runtime/assembly.ts'
import type { Review } from './deck.ts'
import { fixtureLabel, type DisplayLanguage } from './messages.ts'

// Describe each effect with the device's own language, even when the outer
// simulator is using a different locale.
export function partLabel(part: string, language: DisplayLanguage) {
  if (hardware.includes(part)) return fixtureLabel(part, language)
  if (language === 'zh-CN') return labels[part]
  const names: Record<string, string> = {
    rack: 'Empty tip rack',
    covered: 'Covered empty tip rack',
    adapter: 'Tip rack adapter',
    lid: 'Tip rack lid',
  }
  if (tips.includes(part)) {
    const size = part.split('-')[1].replace('ul', ' µL')
    return (part.startsWith('filter') ? 'Filter tips ' : 'Standard tips ') + size
  }
  return wares.get(part)?.label ?? names[part] ?? labels[part]
}

export function reviewItems(review: Review, state: Assembly, language: DisplayLanguage) {
  const items: { slot: string; label: string; keep: boolean }[] = []
  function entry(slot: string, part: string, keep: boolean) {
    items.push({ slot: slot.split('+')[0], label: partLabel(part, language), keep })
  }
  const { position, root, part, remaining } = review
  const at = part === 'cycler' ? 'A1 / B1' : part.startsWith('vacuum') ? 'A3 / A4' : position
  entry(at, part, false)
  if (review.removeCover)
    items.push({ slot: root, label: language === 'zh-CN' ? '废料槽盖' : 'Waste chute cover', keep: false })
  for (const slot of review.removed) entry(slot, state[slot]!.part, false)
  if (remaining) entry(position.endsWith('4') ? root : root[0] + '4', remaining, true)
  for (const slot of review.retained) entry(slot, state[slot]!.part, true)
  return items
}
