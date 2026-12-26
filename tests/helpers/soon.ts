import { vi } from 'vitest'

/** Tries until the check passes. The limit is generous, so that a busy computer does not fail a test. */
export const soon = <T>(check: () => T | Promise<T>) => vi.waitFor(check, 20_000)
