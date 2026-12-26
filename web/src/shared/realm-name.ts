/**
 * The short name of a realm, as in an address and as the name of its file. The central server has the same rule,
 * in crates/server/src/directory.rs.
 */

/** 1 to 40 small letters, digits and hyphens. "index" is taken: that file is the list of all realms. */
export const isRealmName = (name: string) => /^[a-z0-9-]{1,40}$/.test(name) && name !== 'index'
