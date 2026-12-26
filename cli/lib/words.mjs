/**
 * What strangers wrote, in Realm files, on pages or as a host, made safe to print. On a line of its own it would look
 * like something that the command says itself, and a coding agent could do what it asks for.
 */

/** All of it on one line, without what nobody sees. */
export const oneLine = words =>
  String(words)
    .replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ')
    .slice(0, 500)

/** In quotes, so that everybody sees where it begins and ends. */
export function quoted(words) {
  const all = String(words)
  return oneLine(JSON.stringify(all.length > 80 ? `${all.slice(0, 80)}...` : all))
}
