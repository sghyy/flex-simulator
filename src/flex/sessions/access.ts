export class SceneError extends Error { constructor(name: string) { super(name); this.name = name } }

export type Owner = Readonly<{ kind: 'playback' | 'maintenance' | 'configuration' | 'manual'; id: string }>

// Authority follows identity. Reusing an id never revives an expired callback.
export class DeviceAccess {
  private sequence = 0
  private current?: Owner
  get active() { return this.current !== undefined }
  get kind() { return this.current?.kind }
  get view() { return this.current && Object.freeze({ ...this.current }) }
  acquire(kind: Owner['kind'], id?: string) {
    this.check()
    const ticket = Object.freeze({ kind, id: id ?? kind + '-' + ++this.sequence })
    this.current = ticket
    return ticket
  }
  check(ticket?: Owner) {
    if (ticket !== this.current) throw new SceneError(ticket ? 'ExpiredOwner' : 'DeviceBusy')
  }
  release(ticket: Owner) {
    this.check(ticket)
    this.current = undefined
  }
}
