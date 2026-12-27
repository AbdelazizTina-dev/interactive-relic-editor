import { followUps, parse } from '../../src/core/layout'

/** What the original leaves stale: which relics are worn, how far the game looks through the inventory, and the next item's number. */
export function ownBytes(character: Uint8Array): number[] {
  const { worn, bag } = followUps(parse(character))
  return [...worn, ...bag].flatMap(([at, size]) => Array.from({ length: size }, (_, i) => at + i))
}
