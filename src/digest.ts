import { sha256 } from '@noble/hashes/sha2.js'
import { Base64, Hex } from 'effect/encoding'

export interface ContentDigest {
  bytes: number
  sha256: string
  sri: string
}

export const computeDigest = (data: Uint8Array): ContentDigest => {
  const hashBytes = sha256(data)
  return {
    bytes: data.byteLength,
    sha256: Hex.encode(hashBytes),
    sri: `sha256-${Base64.encode(hashBytes)}`,
  }
}

export const computeTextDigest = (text: string): ContentDigest => computeDigest(new TextEncoder().encode(text))
