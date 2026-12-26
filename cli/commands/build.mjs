import { build, hasRust, serverFile } from '../lib/build.mjs'

export const usage = 'npm run build'
export const about = 'build what has changed, ready to publish'

export default function buildAll() {
  build()
  console.log('The web client is in web/dist')
  console.log(hasRust() ? `The central server is ${serverFile}` : 'The central server needs Rust: https://rustup.rs')
}
