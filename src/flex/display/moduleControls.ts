// A simulator extension. The controller owns the actual mechanical state.
type ModuleRow = {
  id: string
  slot: string
  part: string
  open: boolean
  busy: boolean
  unknown?: boolean
  disabled?: boolean
  occupied?: boolean
}

export type ModuleControls = {
  rows: () => ModuleRow[]
  toggle: (id: string) => void
}

const names = {
  cycler: ['Thermocycler Module GEN2', '热循环模块 Gen 2'],
  reader: ['Absorbance Plate Reader', '吸光度读板仪'],
  shaker: ['Heater-Shaker Module', '加热振荡模块'],
} as const

const pageSize = 3

export function modulePage(actions: ModuleControls, requested: number, zh: boolean) {
  const all = actions.rows().filter((item) => Object.hasOwn(names, item.part))
  if (!all.length) return
  all.sort((a, b) => a.slot.localeCompare(b.slot))
  const pages = Math.ceil(all.length / pageSize)
  const page = Math.max(0, Math.min(pages - 1, requested))
  const busy = all.some((item) => item.busy)
  const rows = all.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
    const { id, slot, part, open, unknown, disabled } = row
    const latch = part === 'shaker'
    const name = names[part as keyof typeof names][zh ? 1 : 0]
    const subject = zh ? (latch ? '锁扣' : '上盖') : latch ? 'latch' : 'lid'
    let state = zh
      ? subject + (open ? '已打开' : '已关闭')
      : (latch ? 'Latch' : 'Lid') + (open ? ' open' : ' closed')
    if (unknown) state = zh ? subject + '状态未确认' : (latch ? 'Latch' : 'Lid') + ' status unknown'
    let action = zh ? (open ? '关闭' : '打开') + subject : (open ? 'Close ' : 'Open ') + subject
    if (disabled)
      action =
        row.occupied && row.open
          ? zh
            ? '请先移走孔板'
            : 'Remove plate first'
          : zh
            ? '需要夹爪'
            : 'Gripper required'
    if (row.busy) action = zh ? '操作中…' : 'Moving…'
    function toggle() {
      // Reject a stale hit after a module was moved, replaced or changed by another input.
      const current = actions.rows()
      if (current.some((item) => item.busy)) return
      const item = current.find((item) => item.id === id)
      if (item?.slot !== slot || item.part !== part || item.disabled) return
      if (item.open === open && !!item.unknown === !!unknown) actions.toggle(id)
    }
    return { name, slot, state, action, run: busy || disabled ? undefined : toggle }
  })
  return { page, pages, rows }
}
