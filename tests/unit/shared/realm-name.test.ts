import { expect, it } from 'vitest'
import { isRealmName } from '../../../web/src/shared/realm-name.ts'

it('a realm can be called what fits into an address and the name of a file', () => {
  for (const name of ['meadow', 'my-realm-2', '7', '-', 'x'.repeat(40)]) expect(isRealmName(name), name).toBe(true)
  for (const name of ['', 'x'.repeat(41), 'Meadow', 'a b', 'a_b', 'a.b', '../a', 'café', 'a\n', 'index'])
    expect(isRealmName(name), name).toBe(false)
})
