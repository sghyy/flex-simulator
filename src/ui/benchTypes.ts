import type { StockCommand } from '../bench/stock'

export type Tray = {
  mode: 'list' | 'library' | 'item' | 'pull' | 'sample'
  page?: number
  spot?: string
  id?: string
  target?: string
}
export type BenchControls = {
  tray: (page: Tray | null) => void
  stockChange: (change: StockCommand) => void
  spot: (spot: string) => void
}
