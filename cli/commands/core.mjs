import { buildCore } from '../lib/build.mjs'

export const usage = 'npm run build:core -- [--fast]'
export const about = 'compile the Rust core for browsers; --fast is quicker, for trying things out'
export const takes = { fast: false }

export default function core({ fast }) {
  buildCore(fast)
}
