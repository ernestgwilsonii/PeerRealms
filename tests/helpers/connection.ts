/** A WebRTC connection without a network: it opens, breaks and fills up when the test says so. */
export class Connection {
  connectionState = 'new'
  onconnectionstatechange?: () => void
  localDescription?: object
  remoteDescription?: object
  /** The ways to the other side that it has been told. */
  ways: unknown[] = []
  closed = false
  /** Its channels by name, each with its options and all that was sent. The other side takes nothing in. */
  channels: Record<string, any> = {}

  createDataChannel(name: string, options: object) {
    const channel = {
      options,
      readyState: 'connecting',
      bufferedAmount: 0,
      sent: [] as (string | Uint8Array)[],
      send(data: string | Uint8Array) {
        channel.sent.push(data)
        channel.bufferedAmount += data.length
      },
    }
    this.channels[name] = channel
    return channel
  }

  async createOffer() {
    return { type: 'offer', sdp: '' }
  }
  async createAnswer() {
    return { type: 'answer', sdp: '' }
  }
  async setLocalDescription(description: object) {
    this.localDescription = description
  }
  async setRemoteDescription(description: object) {
    await Promise.resolve() // A browser needs a moment too, and other messages may arrive meanwhile.
    this.remoteDescription = description
  }
  async addIceCandidate(way: unknown) {
    // A browser refuses what comes too early. The WebRTC of Node does not, so a test with that notices no loss.
    if (!this.remoteDescription) throw new DOMException('The remote description was null', 'InvalidStateError')
    this.ways.push(way)
  }
  close() {
    this.closed = true
  }

  open() {
    for (const channel of Object.values(this.channels)) channel.readyState = 'open'
    for (const channel of Object.values(this.channels)) channel.onopen()
  }
  becomes(state: string) {
    this.connectionState = state
    this.onconnectionstatechange?.()
  }
}
