// Portable IDs only. No asset URLs, renderer state or imported material values.
export const appearances = { flex: 'Opentrons Flex', aaw: 'Millipore® AAW™' } as const
export type AppearanceId = keyof typeof appearances

export function appearanceId(id: unknown): AppearanceId {
  return typeof id === 'string' && Object.hasOwn(appearances, id) ? (id as AppearanceId) : 'flex'
}
