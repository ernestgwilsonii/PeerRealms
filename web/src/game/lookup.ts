/**
 * The entry a name stands for, if there is one. Names come from Realm files and links, which strangers
 * write, and a plain `table[name]` would also find what every object has, such as "constructor".
 */
export const lookup = <T>(table: Record<string, T>, name = ''): T | undefined =>
  Object.hasOwn(table, name) ? table[name] : undefined
