import { HASHES } from './worldHashes.ts'

/**
 * The names a world's files are served under. A built site has a hash of its contents in each file's name (height.1a2b3c4d.bin), as the
 * scripts have: a file never changes under its name, so a browser keeps it for good, an update downloads only the files that changed,
 * and new code never meets an old island.
 */

/** Where a world's file is served, from its plain address (worlds/aster-a1/height.bin, whatever comes before it). */
export function worldFile(url: string, hashes = HASHES) {
  const at = url.lastIndexOf('worlds/')
  const hash = at < 0 ? undefined : hashes[url.slice(at + 'worlds/'.length)]
  return hash ? url.replace(/\.[^./]+$/, `.${hash}$&`) : url
}

/** And back: a file's own name, as world.json lists it, from the one it is served under. */
export const plainName = (file: string) => file.replace(/\.[0-9a-f]{8}(?=\.[^./]+$)/, '')
