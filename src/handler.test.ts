import { NodeServices } from '@effect/platform-node'
import { describe, effect, expect, test } from '@effect/vitest'
import { Effect, FileSystem, Layer, Option, Path, Record } from 'effect'
import { Headers, HttpClientRequest, HttpServerRequest } from 'effect/http'
import type { HttpServerResponse } from 'effect/http'

import { AssetStore } from './asset-store.ts'
import { computeDigest, computeTextDigest } from './digest.ts'
import { makeHttpEffect } from './handler.ts'
import {
  httpStatusMethodNotAllowed,
  httpStatusNoContent,
  httpStatusNotFound,
  httpStatusNotModified,
  httpStatusOk,
  immutableCacheControl,
  jsonContentType,
  loaderContentType,
  manifestCacheControl,
  wasmContentType,
} from './http-constants.ts'
import { decodeManifestJson } from './manifest.ts'
import { formatManifestJson } from './register-version.ts'
import { etagMatches, formatEtag, makeRouteKind, matchPathname } from './route-match.ts'

const sampleWasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
const sampleLoader = new TextEncoder().encode('export const VERSION = "0.2.0"\n')
const sampleWasmDigest = computeDigest(sampleWasm)
const sampleLoaderDigest = computeDigest(sampleLoader)
const sampleManifestRaw = formatManifestJson({
  baseUrl: 'https://tsukuyomi-wasm.totto2727.dev',
  latest: '0.2.0',
  schemaVersion: 1,
  versions: {
    '0.2.0': {
      loader: {
        bytes: sampleLoaderDigest.bytes,
        contentType: loaderContentType,
        path: '/v/0.2.0/loader.mjs',
        sha256: sampleLoaderDigest.sha256,
        sri: sampleLoaderDigest.sri,
      },
      optimizer: 'binaryen-129 -O3',
      sourceCommit: '20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae',
      sourceRepository: 'totto2727-org/tsukuyomi-lang',
      target: 'wasm-core',
      version: '0.2.0',
      wasm: {
        bytes: sampleWasmDigest.bytes,
        contentType: wasmContentType,
        path: '/v/0.2.0/tky.wasm',
        sha256: sampleWasmDigest.sha256,
        sri: sampleWasmDigest.sri,
      },
    },
  },
})
const sampleManifestSha256 = computeTextDigest(sampleManifestRaw).sha256

const mockAssetStoreLayer = Layer.succeed(AssetStore, {
  fetchAsset: ({ path }) => {
    const entries: Record<string, Uint8Array> = {
      '/v/0.2.0/loader.mjs': sampleLoader,
      '/v/0.2.0/tky.wasm': sampleWasm,
    }
    const found = Record.get(entries, path)
    if (Option.isNone(found)) {
      return Effect.succeed({ bytes: new Uint8Array(), ok: false, status: httpStatusNotFound })
    }
    return Effect.succeed({ bytes: found.value, ok: true, status: httpStatusOk })
  },
})

const runRequest = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
  makeHttpEffect({
    manifestJsonRaw: sampleManifestRaw,
    manifestSha256: sampleManifestSha256,
  }).pipe(
    Effect.provideService(HttpServerRequest.HttpServerRequest, HttpServerRequest.fromClientRequest(request)),
    Effect.provide(mockAssetStoreLayer),
  )

describe('route-match', () => {
  test('routes root, health, and manifest paths', () => {
    expect(matchPathname('/')).toStrictEqual(makeRouteKind.Root({ pathname: '/' }))
    expect(matchPathname('/health')).toStrictEqual(makeRouteKind.Health({ pathname: '/health' }))
    expect(matchPathname('/manifest.json')).toStrictEqual(makeRouteKind.Manifest({ pathname: '/manifest.json' }))
  })

  test('routes versioned wasm and loader assets and rejects invalid paths', () => {
    expect(matchPathname('/v/0.2.0/tky.wasm')).toStrictEqual(makeRouteKind.WasmArtifact({ version: '0.2.0' }))
    expect(matchPathname('/v/0.2.0/loader.mjs')).toStrictEqual(makeRouteKind.LoaderArtifact({ version: '0.2.0' }))
    expect(matchPathname('/v/0.2.0/other.txt')).toStrictEqual(
      makeRouteKind.NotFound({ pathname: '/v/0.2.0/other.txt' }),
    )
    expect(matchPathname('/v/0.2.0/extra/tky.wasm')).toStrictEqual(
      makeRouteKind.NotFound({ pathname: '/v/0.2.0/extra/tky.wasm' }),
    )
  })

  test('matches exact, weak, comma-separated, and wildcard ETags', () => {
    const etag = formatEtag('abcd')

    expect(etagMatches(etag, etag)).toBe(true)
    expect(etagMatches(`W/${etag}`, etag)).toBe(true)
    expect(etagMatches(`"other", ${etag}`, etag)).toBe(true)
    expect(etagMatches('*', etag)).toBe(true)
    expect(etagMatches('"other"', etag)).toBe(false)
  })
})

describe('public manifest parity', () => {
  effect('matches on-disk v0.2.0 wasm artifact and metadata', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.2.0']
      const wasmBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.2.0', 'tky.wasm'))
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-core')
      expect(entry?.sourceCommit).toBe('20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae')
      expect(entry?.wasm.sha256).toBe(wasmDigest.sha256)
      expect(entry?.wasm.sri).toBe(wasmDigest.sri)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('matches on-disk v0.2.0 loader artifact and metadata', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.2.0']
      const loaderBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.2.0', 'loader.mjs'))
      const loaderDigest = computeDigest(loaderBytes)

      expect(manifest.latest).toBe('0.3.0-seed.c67cf0f75a8d')
      expect(entry?.loader.sha256).toBe(loaderDigest.sha256)
      expect(entry?.loader.sri).toBe(loaderDigest.sri)
      expect(entry?.loader.bytes).toBe(loaderDigest.bytes)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('matches on-disk v0.3.0 wasm artifact and metadata', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.3.0']
      const wasmBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.3.0', 'tky.wasm'))
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-core')
      expect(entry?.sourceCommit).toBe('05437d009d374eb6a411f78d9e65baa6539ea3b0')
      expect(entry?.wasm.sha256).toBe(wasmDigest.sha256)
      expect(entry?.wasm.sri).toBe(wasmDigest.sri)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('matches on-disk v0.3.0 loader artifact and metadata', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.3.0']
      const loaderBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.3.0', 'loader.mjs'))
      const loaderDigest = computeDigest(loaderBytes)

      expect(manifest.latest).toBe('0.3.0-seed.c67cf0f75a8d')
      expect(entry?.loader.sha256).toBe(loaderDigest.sha256)
      expect(entry?.loader.sri).toBe(loaderDigest.sri)
      expect(entry?.loader.bytes).toBe(loaderDigest.bytes)
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})

describe('latest seed manifest parity', () => {
  effect('matches on-disk v0.3.0-seed.c67cf0f75a8d wasm artifact and metadata', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.3.0-seed.c67cf0f75a8d']
      const wasmBytes = yield* fileSystem.readFile(
        pathService.join(publicDir, 'v', '0.3.0-seed.c67cf0f75a8d', 'tky.wasm'),
      )
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-core')
      expect(entry?.sourceCommit).toBe('c67cf0f75a8d680731f608ce5720a7ac21a860cd')
      expect(entry?.wasm).toMatchObject(wasmDigest)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('matches on-disk v0.3.0-seed.c67cf0f75a8d loader artifact and metadata', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.3.0-seed.c67cf0f75a8d']
      const loaderBytes = yield* fileSystem.readFile(
        pathService.join(publicDir, 'v', '0.3.0-seed.c67cf0f75a8d', 'loader.mjs'),
      )
      const loaderDigest = computeDigest(loaderBytes)

      expect(manifest.latest).toBe('0.3.0-seed.c67cf0f75a8d')
      expect(entry?.loader.sha256).toBe(loaderDigest.sha256)
      expect(entry?.loader.sri).toBe(loaderDigest.sri)
      expect(entry?.loader.bytes).toBe(loaderDigest.bytes)
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})

describe('worker HTTP handler', () => {
  effect('serves versioned tky.wasm with immutable SHA-256 headers', () =>
    Effect.gen(function* () {
      const response = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.2.0/tky.wasm'))

      expect(response.status).toBe(httpStatusOk)
      expect(Option.getOrUndefined(Headers.get(response.headers, 'content-type'))).toBe(wasmContentType)
      expect(Option.getOrUndefined(Headers.get(response.headers, 'cache-control'))).toBe(immutableCacheControl)
      expect(Option.getOrUndefined(Headers.get(response.headers, 'x-content-sha256'))).toBe(sampleWasmDigest.sha256)
      expect(Option.getOrUndefined(Headers.get(response.headers, 'etag'))).toBe(`"${sampleWasmDigest.sha256}"`)
    }),
  )

  effect('serves 304 for matching ETag and immutable headers for loader.mjs', () =>
    Effect.gen(function* () {
      const notModified = yield* runRequest(
        HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.2.0/tky.wasm').pipe(
          HttpClientRequest.setHeader('if-none-match', `"${sampleWasmDigest.sha256}"`),
        ),
      )
      const loader = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.2.0/loader.mjs'))

      expect(notModified.status).toBe(httpStatusNotModified)
      expect(loader.status).toBe(httpStatusOk)
      expect(Option.getOrUndefined(Headers.get(loader.headers, 'content-type'))).toBe(loaderContentType)
      expect(Option.getOrUndefined(Headers.get(loader.headers, 'cache-control'))).toBe(immutableCacheControl)
      expect(Option.getOrUndefined(Headers.get(loader.headers, 'x-content-sha256'))).toBe(sampleLoaderDigest.sha256)
    }),
  )

  effect('serves manifest.json and health', () =>
    Effect.gen(function* () {
      const manifest = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/manifest.json'))
      const health = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/health'))

      expect(Option.getOrUndefined(Headers.get(manifest.headers, 'content-type'))).toBe(jsonContentType)
      expect(Option.getOrUndefined(Headers.get(manifest.headers, 'cache-control'))).toBe(manifestCacheControl)
      expect(health.status).toBe(httpStatusOk)
    }),
  )

  effect('serves 404, 405, and OPTIONS responses', () =>
    Effect.gen(function* () {
      const missing = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/9.9.9/tky.wasm'))
      const methodNotAllowed = yield* runRequest(
        HttpClientRequest.post('https://tsukuyomi-wasm.totto2727.dev/manifest.json'),
      )
      const preflight = yield* runRequest(
        HttpClientRequest.make('OPTIONS')('https://tsukuyomi-wasm.totto2727.dev/v/0.2.0/tky.wasm'),
      )

      expect(missing.status).toBe(httpStatusNotFound)
      expect(methodNotAllowed.status).toBe(httpStatusMethodNotAllowed)
      expect(preflight.status).toBe(httpStatusNoContent)
    }),
  )
})
