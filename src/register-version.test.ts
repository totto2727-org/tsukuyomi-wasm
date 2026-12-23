import { NodeServices } from '@effect/platform-node'
import { describe, effect, expect } from '@effect/vitest'
import { Effect, Exit, FileSystem, Path } from 'effect'

import { verifyWasmBytes } from '#public/v/0.2.0/loader.mjs'
import { verifyWasmBytes as verifyWasmBytesSeed } from '#public/v/0.3.0-seed.c67cf0f75a8d/loader.mjs'
import { verifyWasmBytes as verifyWasmBytesV030 } from '#public/v/0.3.0/loader.mjs'

import { computeDigest } from './digest.ts'
import { decodeManifestJson } from './manifest.ts'
import { registerVersion } from './register-version.ts'

describe('version registration', () => {
  effect('writes versioned wasm, loader, and manifest', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const tempDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: 'tsukuyomi-wasm-reg-' })
      const inputWasm = pathService.join(tempDir, 'input.wasm')
      const publicDir = pathService.join(tempDir, 'public')
      const wasmBytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
      yield* fileSystem.writeFile(inputWasm, wasmBytes)

      const entry = yield* registerVersion({
        optimizer: 'binaryen-129 -O3',
        publicDir,
        sourceCommit: '20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae',
        target: 'wasm-core',
        version: '0.2.0',
        wasmPath: inputWasm,
      })
      const expectedDigest = computeDigest(wasmBytes)
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const loaderSource = yield* fileSystem.readFileString(pathService.join(publicDir, 'v', '0.2.0', 'loader.mjs'))

      expect(entry.wasm.sha256).toBe(expectedDigest.sha256)
      expect(entry.wasm.sri).toBe(expectedDigest.sri)
      expect(manifest.latest).toBe('0.2.0')
      expect(manifest.versions['0.2.0']?.wasm.path).toBe('/v/0.2.0/tky.wasm')
      expect(loaderSource).toContain(expectedDigest.sha256)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('rejects bare wasm target', () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        registerVersion({
          optimizer: 'binaryen-129 -O3',
          publicDir: '/tmp/unused',
          sourceCommit: '20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae',
          target: 'wasm',
          version: '0.2.0',
          wasmPath: '/tmp/unused.wasm',
        }),
      )

      expect(Exit.isFailure(exit)).toBe(true)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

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
