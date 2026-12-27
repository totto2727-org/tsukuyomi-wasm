import { NodeServices } from '@effect/platform-node'
import { describe, effect, expect } from '@effect/vitest'
import { Effect, Exit, FileSystem, Option, Path, Predicate } from 'effect'
import type { Scope } from 'effect'

import { verifyWasmBytes } from '#public/v/0.2.0/loader.mjs'
import { verifyWasmBytes as verifyWasmBytesSeed } from '#public/v/0.3.0-seed.c67cf0f75a8d/loader.mjs'
import { verifyWasmBytes as verifyWasmBytesV030 } from '#public/v/0.3.0/loader.mjs'

import { computeDigest } from './digest.ts'
import { loaderContentType, wasmContentType } from './http-constants.ts'
import { decodeManifestJson, getWasmArtifact } from './manifest.ts'
import type { CompressedWasmVersionEntry, Manifest } from './manifest.ts'
import { formatManifestJson, registerVersion } from './register-version.ts'
import { decompressZstd } from './zstd.ts'

const sampleWasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
const sampleCommit = '20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae'

interface RegisteredSample {
  entry: CompressedWasmVersionEntry
  loaderSource: string
  manifest: Manifest
  manifestRaw: string
  rawWasmExists: boolean
  zstBytes: Uint8Array
  zstWasmExists: boolean
}

const registerSampleVersion = (
  version: string,
): Effect.Effect<RegisteredSample, unknown, FileSystem.FileSystem | Path.Path | Scope.Scope> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const pathService = yield* Path.Path
    const tempDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'tsukuyomi-wasm-reg-' })
    const inputWasm = pathService.join(tempDir, 'input.wasm')
    const publicDir = pathService.join(tempDir, 'public')
    yield* fileSystem.writeFile(inputWasm, sampleWasm)
    const entry = yield* registerVersion({
      optimizer: 'binaryen-129 -O3',
      publicDir,
      sourceCommit: sampleCommit,
      target: 'wasm-cm',
      version,
      wasmPath: inputWasm,
    })
    const versionDir = pathService.join(publicDir, 'v', version)
    const rawWasmExists = yield* fileSystem.exists(pathService.join(versionDir, 'tky.wasm'))
    const zstWasmPath = pathService.join(versionDir, 'tky.wasm.zst')
    const zstWasmExists = yield* fileSystem.exists(zstWasmPath)
    const zstBytes = yield* fileSystem.readFile(zstWasmPath)
    const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
    const manifest = yield* decodeManifestJson(manifestRaw)
    const loaderSource = yield* fileSystem.readFileString(pathService.join(versionDir, 'loader.mjs'))
    return { entry, loaderSource, manifest, manifestRaw, rawWasmExists, zstBytes, zstWasmExists }
  })

describe('version registration zstd output', () => {
  effect('emits compressed tky.wasm.zst without raw tky.wasm and round-trips input bytes', () =>
    Effect.gen(function* () {
      const result = yield* registerSampleVersion('0.4.0-cm.test')

      expect(result.rawWasmExists).toBe(false)
      expect(result.zstWasmExists).toBe(true)
      expect(decompressZstd(result.zstBytes)).toStrictEqual(sampleWasm)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('records dual compressed and raw metadata in manifest.json and loader.mjs', () =>
    Effect.gen(function* () {
      const result = yield* registerSampleVersion('0.4.0-cm.test')
      const expectedRawDigest = computeDigest(sampleWasm)
      const expectedZstDigest = computeDigest(result.zstBytes)

      expect(result.entry).toMatchObject({
        rawWasmBytes: expectedRawDigest.bytes,
        rawWasmSha256: expectedRawDigest.sha256,
        wasmZstBytes: expectedZstDigest.bytes,
        wasmZstSha256: expectedZstDigest.sha256,
        wasmZstSri: expectedZstDigest.sri,
      })
      expect(formatManifestJson(result.manifest)).toBe(result.manifestRaw)
      expect(result.manifest.versions['0.4.0-cm.test']).toStrictEqual(result.entry)
      expect(result.loaderSource).toContain(expectedZstDigest.sha256)
      expect(result.loaderSource).toContain('./tky.wasm.zst')
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('preserves legacy uncompressed manifest entries when registering a zst version', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const tempDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'tsukuyomi-wasm-legacy-' })
      const inputWasm = pathService.join(tempDir, 'input.wasm')
      const publicDir = pathService.join(tempDir, 'public')
      const legacyDigest = computeDigest(sampleWasm)
      const legacyLoaderDigest = computeDigest(
        new TextEncoder().encode('export const VERSION = "0.3.0-cm.d63df81dd7fc"\n'),
      )
      yield* fileSystem.makeDirectory(publicDir, { recursive: true })
      yield* fileSystem.writeFile(inputWasm, sampleWasm)
      yield* fileSystem.writeFileString(
        pathService.join(publicDir, 'manifest.json'),
        formatManifestJson({
          baseUrl: 'https://tsukuyomi-wasm.totto2727.dev',
          latest: '0.3.0-cm.d63df81dd7fc',
          schemaVersion: 1,
          versions: {
            '0.3.0-cm.d63df81dd7fc': {
              loader: {
                bytes: legacyLoaderDigest.bytes,
                contentType: loaderContentType,
                path: '/v/0.3.0-cm.d63df81dd7fc/loader.mjs',
                sha256: legacyLoaderDigest.sha256,
                sri: legacyLoaderDigest.sri,
              },
              optimizer: 'Binaryen 133',
              sourceCommit: 'd63df81dd7fcd3e887805c35c5d11ebef84e0a54',
              sourceRepository: 'totto2727-org/tsukuyomi-lang',
              target: 'wasm-cm',
              version: '0.3.0-cm.d63df81dd7fc',
              wasm: {
                bytes: legacyDigest.bytes,
                contentType: wasmContentType,
                path: '/v/0.3.0-cm.d63df81dd7fc/tky.wasm',
                sha256: legacyDigest.sha256,
                sri: legacyDigest.sri,
              },
            },
          },
        }),
      )
      yield* registerVersion({
        optimizer: 'Binaryen 133',
        publicDir,
        sourceCommit: sampleCommit,
        target: 'wasm-cm',
        version: '0.4.0-cm.next',
        wasmPath: inputWasm,
      })
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const legacyEntry = manifest.versions['0.3.0-cm.d63df81dd7fc']
      const legacyWasm = Predicate.isNullish(legacyEntry) ? Option.none() : getWasmArtifact(legacyEntry)

      expect(Option.isSome(legacyWasm)).toBe(true)
      expect(manifest.versions['0.4.0-cm.next']?.version).toBe('0.4.0-cm.next')
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})

describe('version registration validation', () => {
  effect('rejects bare wasm target', () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        registerVersion({
          optimizer: 'binaryen-129 -O3',
          publicDir: '/tmp/unused',
          sourceCommit: sampleCommit,
          target: 'wasm',
          version: '0.2.0',
          wasmPath: '/tmp/unused.wasm',
        }),
      )

      expect(Exit.isFailure(exit)).toBe(true)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('rejects non-wasm input bytes such as already compressed zstd frames', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const tempDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'tsukuyomi-wasm-invalid-' })
      const inputPath = pathService.join(tempDir, 'already.zst')
      yield* fileSystem.writeFile(inputPath, new Uint8Array([40, 181, 47, 253, 0, 0, 0, 0]))

      const exit = yield* Effect.exit(
        registerVersion({
          optimizer: 'binaryen-129 -O3',
          publicDir: pathService.join(tempDir, 'public'),
          sourceCommit: sampleCommit,
          target: 'wasm-cm',
          version: '0.4.0-cm.bad',
          wasmPath: inputPath,
        }),
      )

      expect(Exit.isFailure(exit)).toBe(true)
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})

describe('legacy on-disk loaders', () => {
  effect('generated v0.2.0 loader verifies on-disk tky.wasm bytes', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const wasmBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.2.0', 'tky.wasm'))
      const verified = yield* Effect.tryPromise(async () => {
        const result = await verifyWasmBytes(wasmBytes)
        return result.byteLength
      })

      expect(verified).toBe(wasmBytes.byteLength)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('generated v0.3.0 loader verifies on-disk tky.wasm bytes', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const wasmBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.3.0', 'tky.wasm'))
      const verified = yield* Effect.tryPromise(async () => {
        const result = await verifyWasmBytesV030(wasmBytes)
        return result.byteLength
      })

      expect(verified).toBe(wasmBytes.byteLength)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('generated v0.3.0-seed.c67cf0f75a8d loader verifies on-disk tky.wasm bytes', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const wasmBytes = yield* fileSystem.readFile(
        pathService.join(publicDir, 'v', '0.3.0-seed.c67cf0f75a8d', 'tky.wasm'),
      )
      const verified = yield* Effect.tryPromise(async () => {
        const result = await verifyWasmBytesSeed(wasmBytes)
        return result.byteLength
      })

      expect(verified).toBe(wasmBytes.byteLength)
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
