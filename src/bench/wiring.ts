import { rows, usbPort, type Assembly } from '../flex/runtime/assembly.ts'

type Tower = { slot: string; row: number; port: number }
type Socket = { usb: number; usbSign?: -1 | 1 }
type Powered = Socket & {
  slot: string
  part: 'temperature' | 'shaker' | 'cycler'
  sign: -1 | 1
  row: number
  supply: number
}
type Reader = Socket & { slot: string; part: 'reader'; sign: 1; row: number }

// The scene indexes each bank from the bottom. A socket on the opposite side
// changes only the data cable, never the module pose or the DC supply position.
export function usbBank(port: number) {
  const sign: -1 | 1 = port <= 4 ? -1 : 1
  return { sign, index: 3 - ((port - 1) % 4) }
}

export function planWiring(state: Assembly) {
  const stacks: Tower[] = []
  const powered: Powered[] = []
  const readers: Reader[] = []
  let hubUSB: number | null = null
  let hubSign: -1 | undefined
  for (const [row, letter] of rows.entries()) {
    for (const sign of [-1, 1] as const) {
      const slot = letter + (sign === -1 ? '1' : '3')
      const part = state[slot]?.part
      const port = usbPort(state, slot)
      if (port === undefined) continue
      const { index: usb, sign: usbSign } = usbBank(port)
      const socket = usbSign === sign ? { usb } : { usb, usbSign }
      if (part === 'temperature' || part === 'shaker' || part === 'cycler') {
        const supply = sign === -1 ? row : rows.length + row
        powered.push({ slot, part, sign, row, ...socket, supply })
      } else if (sign === 1 && part === 'reader') {
        readers.push({ slot, part, sign, row, ...socket })
      } else if (sign === 1 && part?.startsWith('stacker')) {
        // All towers use the same host socket, with distinct downstream S ports.
        stacks.push({ slot, row, port: row + 1 })
        hubUSB ??= usb
        if (usbSign === -1) hubSign = -1
      }
    }
  }
  return { stacks, powered, readers, hubUSB, ...(hubSign ? { hubSign } : {}) }
}

export type WiringPlan = ReturnType<typeof planWiring>
