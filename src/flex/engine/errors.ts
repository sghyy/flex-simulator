export class CommandError extends Error {
  constructor(name: string, message = name) {
    super(message)
    this.name = name
  }
}
