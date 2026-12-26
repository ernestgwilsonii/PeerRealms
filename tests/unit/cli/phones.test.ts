import type { NetworkInterfaceInfo } from 'node:os'
import { expect, it } from 'vitest'
import { lanAddresses } from '../../../cli/lib/phones.mjs'

const at = (address: string, internal = false) =>
  ({ address, internal, family: address.includes(':') ? 'IPv6' : 'IPv4' }) as NetworkInterfaceInfo

it('phones are given the addresses they can reach, and no others', () => {
  const networks = {
    'Wi-Fi': [at('fe80::1'), at('192.168.1.20')],
    en0: [at('10.0.0.7')],
    'Ethernet without a cable': [at('169.254.10.20')],
    lo: [at('127.0.0.1', true), at('::1', true)],
    'vEthernet (WSL)': [at('172.20.0.1')],
    docker0: [at('172.17.0.1')],
    'br-5f1c2d3e': [at('172.18.0.1')],
    bridge100: [at('192.168.64.1')],
    'VMware Network Adapter VMnet8': [at('192.168.80.1')],
  }
  expect(lanAddresses(networks)).toEqual(['192.168.1.20', '10.0.0.7'])
})
