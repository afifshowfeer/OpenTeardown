/** Replaces one `#include` of a three.js shader, and says so if an update of three has taken it away. */
export function replace(source: string, find: string, by: string) {
  if (!source.includes(find)) throw new Error(`three.js shader has no "${find}" any more`)
  return source.replace(find, by)
}
