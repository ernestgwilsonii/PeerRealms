/** One connection between a player and a realm, however it is carried. */
export interface Link {
  /** Reliable, ordered: chat, building, joins. */
  sendText(text: string): void
  /** Fast, may be lost: movement and realm state. */
  sendFast(bytes: Uint8Array): void
  close(): void
  onText: (text: string) => void
  onFast: (bytes: Uint8Array) => void
  onClose: (reason: string) => void
}

export interface Hello {
  name: string
  color: string
  /** Which character, by id from people.json. */
  look?: string
  /** Private token that marks which objects are yours (server mode only). */
  key: string
  admin?: string
}

/** Two ends in one program: the host playing in their own realm. */
export function pair(): [Link, Link] {
  const make = (): Link => ({ sendText() {}, sendFast() {}, close() {}, onText() {}, onFast() {}, onClose() {} })
  const a = make()
  const b = make()
  const join = (from: Link, to: Link) => {
    from.sendText = t => queueMicrotask(() => to.onText(t))
    from.sendFast = f => queueMicrotask(() => to.onFast(f))
    from.close = () => queueMicrotask(() => to.onClose('closed'))
  }
  join(a, b)
  join(b, a)
  return [a, b]
}
