import { constants as zlibConstants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'

const zstdCompressionLevel = 19

const toUint8Array = (buffer: Buffer): Uint8Array => new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)

export const compressZstd = (data: Uint8Array): Uint8Array =>
  toUint8Array(
    zstdCompressSync(data, {
      params: { [zlibConstants.ZSTD_c_compressionLevel]: zstdCompressionLevel },
    }),
  )

export const decompressZstd = (data: Uint8Array): Uint8Array => toUint8Array(zstdDecompressSync(data))
