import { CommandError } from '../engine/errors.ts'

import { maximum } from '../core/catalog.generated.ts'
export const API_VERSION = Object.freeze({
  major: Number(maximum.split('.')[0]), minor: Number(maximum.split('.')[1]),
  toString() { return maximum },
})
export type APIVersion = Pick<typeof API_VERSION, 'major' | 'minor'>
export type LiquidOptions = { name: string; description?: string | null; display_color?: string | null }

/** A virtual label. Identity, not color or spelling, distinguishes labels. */
export class Liquid {
  readonly name: string
  readonly description: string | null
  readonly display_color: string | null
  constructor({ name, description = null, display_color = null }: LiquidOptions) {
    if (!name?.trim() || (description !== null && typeof description !== 'string') ||
        (display_color !== null && !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(display_color)))
      throw new CommandError('InvalidLiquid')
    this.name = name
    this.description = description
    this.display_color = display_color
    Object.freeze(this)
  }
}

export function finite(value: number, min = -Infinity) {
  if (!Number.isFinite(value) || value < min) throw new CommandError('ValueError')
  return value
}
export function boolean(value: boolean) {
  if (typeof value !== 'boolean') throw new CommandError('TypeError')
  return value
}
export function positive(value: number) {
  if (!finite(value, 0)) throw new CommandError('ValueError')
  return value
}
