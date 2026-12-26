/** WebRTC for Node, set up to behave as it does in a browser. */
import { RTCPeerConnection as Werift } from 'werift'

class PeerConnection extends Werift {
  constructor(config) {
    super({
      // Otherwise nothing is sent until every STUN server has answered: about 5 seconds if one is down.
      iceGatheringCompletion: 'standard',
      // Otherwise an empty list means one of Google's.
      iceUseDefaultStunServer: false,
      ...config,
    })
  }
}

/** It lacks some parts of the browser's class, which nothing here uses. */
export const RTCPeerConnection = /** @type {any} */ (PeerConnection)
