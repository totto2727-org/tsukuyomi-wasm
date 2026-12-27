import { NodeServices } from '@effect/platform-node'
import { describe, effect, expect, test } from '@effect/vitest'
import { Effect, FileSystem, Layer, Option, Path, Predicate, Record } from 'effect'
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
  wasmZstContentType,
} from './http-constants.ts'
import { decodeManifestJson, getWasmArtifact } from './manifest.ts'
import type { ArtifactMetadata, VersionEntry } from './manifest.ts'
import { formatManifestJson } from './register-version.ts'
import { etagMatches, formatEtag, makeRouteKind, matchPathname } from './route-match.ts'
import { compressZstd } from './zstd.ts'

const sampleWasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
const sampleWasmZst = compressZstd(sampleWasm)
const sampleLoader = new TextEncoder().encode('export const VERSION = "0.2.0"\n')
const sampleWasmDigest = computeDigest(sampleWasm)
const sampleWasmZstDigest = computeDigest(sampleWasmZst)
const sampleLoaderDigest = computeDigest(sampleLoader)
const sampleManifestRaw = formatManifestJson({
  baseUrl: 'https://tsukuyomi-wasm.totto2727.dev',
  latest: '0.4.0-cm.test',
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
    '0.3.0-cm.d63df81dd7fc': {
      loader: {
        bytes: sampleLoaderDigest.bytes,
        contentType: loaderContentType,
        path: '/v/0.3.0-cm.d63df81dd7fc/loader.mjs',
        sha256: sampleLoaderDigest.sha256,
        sri: sampleLoaderDigest.sri,
      },
      optimizer: 'Binaryen 133 program core -Oz then --reorder-functions-by-name',
      sourceCommit: 'd63df81dd7fcd3e887805c35c5d11ebef84e0a54',
      sourceRepository: 'totto2727-org/tsukuyomi-lang',
      target: 'wasm-cm',
      version: '0.3.0-cm.d63df81dd7fc',
      wasm: {
        bytes: sampleWasmDigest.bytes,
        contentType: wasmContentType,
        path: '/v/0.3.0-cm.d63df81dd7fc/tky.wasm',
        sha256: sampleWasmDigest.sha256,
        sri: sampleWasmDigest.sri,
      },
    },
    '0.4.0-cm.test': {
      loader: {
        bytes: sampleLoaderDigest.bytes,
        contentType: loaderContentType,
        path: '/v/0.4.0-cm.test/loader.mjs',
        sha256: sampleLoaderDigest.sha256,
        sri: sampleLoaderDigest.sri,
      },
      optimizer: 'Binaryen 133 program core -Oz then --reorder-functions-by-name',
      rawWasmBytes: sampleWasmDigest.bytes,
      rawWasmSha256: sampleWasmDigest.sha256,
      sourceCommit: '20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae',
      sourceRepository: 'totto2727-org/tsukuyomi-lang',
      target: 'wasm-cm',
      version: '0.4.0-cm.test',
      wasmZstBytes: sampleWasmZstDigest.bytes,
      wasmZstSha256: sampleWasmZstDigest.sha256,
      wasmZstSri: sampleWasmZstDigest.sri,
    },
  },
})
const sampleManifestSha256 = computeTextDigest(sampleManifestRaw).sha256

const mockAssetStoreLayer = Layer.succeed(AssetStore, {
  fetchAsset: ({ path }) => {
    const entries: Record<string, Uint8Array> = {
      '/v/0.2.0/loader.mjs': sampleLoader,
      '/v/0.2.0/tky.wasm': sampleWasm,
      '/v/0.3.0-cm.d63df81dd7fc/tky.wasm': sampleWasm,
      '/v/0.4.0-cm.test/tky.wasm.zst': sampleWasmZst,
    }
    const found = Record.get(entries, path)
    if (Option.isNone(found)) {
      return Effect.succeed({ bytes: new Uint8Array(), ok: false, status: httpStatusNotFound })
    }
    return Effect.succeed({ bytes: found.value, ok: true, status: httpStatusOk })
  },
})

const getLegacyWasm = (entry: VersionEntry | undefined): ArtifactMetadata | undefined =>
  Predicate.isNullish(entry) ? undefined : Option.getOrUndefined(getWasmArtifact(entry))

interface SelectedHeaders {
  cacheControl: string | undefined
  contentLength: string | undefined
  contentType: string | undefined
  etag: string | undefined
  xContentSha256: string | undefined
}

const pickResponseHeaders = (response: HttpServerResponse.HttpServerResponse): SelectedHeaders => ({
  cacheControl: Option.getOrUndefined(Headers.get(response.headers, 'cache-control')),
  contentLength: Option.getOrUndefined(Headers.get(response.headers, 'content-length')),
  contentType: Option.getOrUndefined(Headers.get(response.headers, 'content-type')),
  etag: Option.getOrUndefined(Headers.get(response.headers, 'etag')),
  xContentSha256: Option.getOrUndefined(Headers.get(response.headers, 'x-content-sha256')),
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

  test('routes versioned wasm, wasm.zst, and loader assets and rejects invalid paths', () => {
    expect(matchPathname('/v/0.2.0/tky.wasm')).toStrictEqual(makeRouteKind.WasmArtifact({ version: '0.2.0' }))
    expect(matchPathname('/v/0.4.0/tky.wasm.zst')).toStrictEqual(makeRouteKind.WasmZstArtifact({ version: '0.4.0' }))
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
      const wasm = getLegacyWasm(entry)
      const wasmBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.2.0', 'tky.wasm'))
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-core')
      expect(entry?.sourceCommit).toBe('20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae')
      expect(wasm?.sha256).toBe(wasmDigest.sha256)
      expect(wasm?.sri).toBe(wasmDigest.sri)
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
      const wasm = getLegacyWasm(entry)
      const wasmBytes = yield* fileSystem.readFile(pathService.join(publicDir, 'v', '0.3.0', 'tky.wasm'))
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-core')
      expect(entry?.sourceCommit).toBe('05437d009d374eb6a411f78d9e65baa6539ea3b0')
      expect(wasm?.sha256).toBe(wasmDigest.sha256)
      expect(wasm?.sri).toBe(wasmDigest.sri)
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
      const wasm = getLegacyWasm(entry)
      const wasmBytes = yield* fileSystem.readFile(
        pathService.join(publicDir, 'v', '0.3.0-seed.c67cf0f75a8d', 'tky.wasm'),
      )
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-core')
      expect(entry?.sourceCommit).toBe('c67cf0f75a8d680731f608ce5720a7ac21a860cd')
      expect(wasm).toMatchObject(wasmDigest)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  effect('preserves on-disk legacy 0.3.0-cm.d63df81dd7fc tky.wasm parity', () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const pathService = yield* Path.Path
      const publicDir = pathService.resolve('public')
      const manifestRaw = yield* fileSystem.readFileString(pathService.join(publicDir, 'manifest.json'))
      const manifest = yield* decodeManifestJson(manifestRaw)
      const entry = manifest.versions['0.3.0-cm.d63df81dd7fc']
      const wasm = getLegacyWasm(entry)
      const wasmBytes = yield* fileSystem.readFile(
        pathService.join(publicDir, 'v', '0.3.0-cm.d63df81dd7fc', 'tky.wasm'),
      )
      const wasmDigest = computeDigest(wasmBytes)

      expect(formatManifestJson(manifest)).toBe(manifestRaw)
      expect(entry?.target).toBe('wasm-cm')
      expect(entry?.sourceCommit).toBe('d63df81dd7fcd3e887805c35c5d11ebef84e0a54')
      expect(wasm).toMatchObject(wasmDigest)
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

describe('worker HTTP handler core routes', () => {
  effect('serves versioned tky.wasm with immutable SHA-256 headers', () =>
    Effect.gen(function* () {
      const response = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.2.0/tky.wasm'))

      expect(response.status).toBe(httpStatusOk)
      expect(pickResponseHeaders(response)).toStrictEqual({
        cacheControl: immutableCacheControl,
        contentLength: `${sampleWasmDigest.bytes}`,
        contentType: wasmContentType,
        etag: `"${sampleWasmDigest.sha256}"`,
        xContentSha256: sampleWasmDigest.sha256,
      })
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
      expect(pickResponseHeaders(loader)).toStrictEqual({
        cacheControl: immutableCacheControl,
        contentLength: `${sampleLoaderDigest.bytes}`,
        contentType: loaderContentType,
        etag: `"${sampleLoaderDigest.sha256}"`,
        xContentSha256: sampleLoaderDigest.sha256,
      })
    }),
  )

  effect('serves manifest.json, health, 404, 405, and OPTIONS responses', () =>
    Effect.gen(function* () {
      const manifest = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/manifest.json'))
      const health = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/health'))
      const missing = yield* runRequest(HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/9.9.9/tky.wasm'))
      const methodNotAllowed = yield* runRequest(
        HttpClientRequest.post('https://tsukuyomi-wasm.totto2727.dev/manifest.json'),
      )
      const preflight = yield* runRequest(
        HttpClientRequest.make('OPTIONS')('https://tsukuyomi-wasm.totto2727.dev/v/0.2.0/tky.wasm'),
      )

      expect(Option.getOrUndefined(Headers.get(manifest.headers, 'content-type'))).toBe(jsonContentType)
      expect(Option.getOrUndefined(Headers.get(manifest.headers, 'cache-control'))).toBe(manifestCacheControl)
      expect(health.status).toBe(httpStatusOk)
      expect(missing.status).toBe(httpStatusNotFound)
      expect([methodNotAllowed.status, preflight.status]).toStrictEqual([
        httpStatusMethodNotAllowed,
        httpStatusNoContent,
      ])
    }),
  )
})

describe('worker HTTP handler zst and legacy routes', () => {
  effect('serves versioned tky.wasm.zst with application/zstd and compressed SHA-256 headers', () =>
    Effect.gen(function* () {
      const expectedHeaders = {
        cacheControl: immutableCacheControl,
        contentLength: `${sampleWasmZstDigest.bytes}`,
        contentType: wasmZstContentType,
        etag: `"${sampleWasmZstDigest.sha256}"`,
        xContentSha256: sampleWasmZstDigest.sha256,
      }
      const response = yield* runRequest(
        HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.4.0-cm.test/tky.wasm.zst'),
      )
      const headResponse = yield* runRequest(
        HttpClientRequest.head('https://tsukuyomi-wasm.totto2727.dev/v/0.4.0-cm.test/tky.wasm.zst'),
      )

      expect(response.status).toBe(httpStatusOk)
      expect(pickResponseHeaders(response)).toStrictEqual(expectedHeaders)
      expect(headResponse.status).toBe(httpStatusOk)
      expect(pickResponseHeaders(headResponse)).toStrictEqual(expectedHeaders)
    }),
  )

  effect('returns 304 for matching zst ETag and 404 for raw tky.wasm on compressed versions', () =>
    Effect.gen(function* () {
      const notModified = yield* runRequest(
        HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.4.0-cm.test/tky.wasm.zst').pipe(
          HttpClientRequest.setHeader('if-none-match', `"${sampleWasmZstDigest.sha256}"`),
        ),
      )
      const rawMissing = yield* runRequest(
        HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.4.0-cm.test/tky.wasm'),
      )

      expect(notModified.status).toBe(httpStatusNotModified)
      expect(rawMissing.status).toBe(httpStatusNotFound)
    }),
  )

  effect('preserves legacy 0.3.0-cm.d63df81dd7fc tky.wasm route and returns 404 for tky.wasm.zst', () =>
    Effect.gen(function* () {
      const legacy = yield* runRequest(
        HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.3.0-cm.d63df81dd7fc/tky.wasm'),
      )
      const zstMissing = yield* runRequest(
        HttpClientRequest.get('https://tsukuyomi-wasm.totto2727.dev/v/0.3.0-cm.d63df81dd7fc/tky.wasm.zst'),
      )

      expect(legacy.status).toBe(httpStatusOk)
      expect(pickResponseHeaders(legacy)).toStrictEqual({
        cacheControl: immutableCacheControl,
        contentLength: `${sampleWasmDigest.bytes}`,
        contentType: wasmContentType,
        etag: `"${sampleWasmDigest.sha256}"`,
        xContentSha256: sampleWasmDigest.sha256,
      })
      expect(zstMissing.status).toBe(httpStatusNotFound)
    }),
  )
})
