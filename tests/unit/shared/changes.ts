/** Compares a realm file with what the core makes of it. */
import { core } from '../../helpers/core.ts'

/** Every value in the file that the core reads differently, such as "objects.3.color: red is read as nothing". */
export function changes(file: string) {
  const compare = (written: any, read: any, path: string[]): string[] => {
    if (written !== null && typeof written === 'object')
      return Object.keys(written).flatMap(key => compare(written[key], read?.[key], [...path, key]))
    // The core leaves out what is zero or empty, and its numbers are half as precise as those of JavaScript.
    const same =
      typeof written === 'number' ? Math.fround(written) === Math.fround(read ?? 0) : written === (read ?? '')
    return same ? [] : [`${path.join('.')}: ${written} is read as ${read ?? 'nothing'}`]
  }
  return compare(JSON.parse(file), JSON.parse(core.clean_realm(file)), [])
}
