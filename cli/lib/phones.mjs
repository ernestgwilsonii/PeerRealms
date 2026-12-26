/** Links that a phone can open. */
import { networkInterfaces } from 'node:os'

/** Networks that containers and virtual machines make inside this computer. No phone is on those. */
const inside = /vEthernet|WSL|VirtualBox|VMware|Loopback|docker|^(br-|virbr|vmnet|bridge)/i

/** This computer's addresses on the Wi-Fi or cable. */
export const lanAddresses = (networks = networkInterfaces()) =>
  Object.entries(networks)
    .filter(([name]) => !inside.test(name))
    .flatMap(([, addresses]) => addresses)
    .filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map(a => a.address)

export async function showQr(url) {
  const { default: QRCode } = await import('qrcode')
  console.log(await QRCode.toString(url, { type: 'terminal', small: true, margin: 1 }))
}
