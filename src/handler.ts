import { Effect, Match, Option, Record, String } from 'effect'
import { Headers, HttpEffect, HttpServerRequest, HttpServerResponse } from 'effect/http'

import type { AssetStoreError } from './asset-store-error.ts'
import { AssetStore, makeAssetsBindingLayer } from './asset-store.ts'
import {
  allowedMethods,
  contentTypeOptions,
  corsAllowOrigin,
  httpStatusBadRequest,
  httpStatusInternalServerError,
  httpStatusMethodNotAllowed,
  httpStatusNoContent,
  httpStatusNotFound,
  httpStatusNotModified,
  httpStatusOk,
  immutableCacheControl,
  jsonContentType,
  manifestCacheControl,
  noStoreCacheControl,
  textContentType,
} from './http-constants.ts'
import { decodeManifestJson, findVersion, getWasmArtifact, getWasmZstArtifact } from './manifest.ts'
import type { ArtifactMetadata, Manifest, VersionEntry } from './manifest.ts'
import { etagMatches, formatEtag, matchPathname } from './route-match.ts'

const baseSecurityHeaders = {
  'access-control-allow-methods': allowedMethods,
  'access-control-allow-origin': corsAllowOrigin,
  'x-content-type-options': contentTypeOptions,
}

const makeTextResponse = (
  body: string,
  status: number,
  extraHeaders: Record<string, string> = Record.empty(),
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.text(body, {
    contentType: textContentType,
    headers: { ...baseSecurityHeaders, 'cache-control': noStoreCacheControl, ...extraHeaders },
    status,
  })

const makeNotModifiedResponse = (headers: Record<string, string>): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.empty({
    headers,
    status: httpStatusNotModified,
  })

const buildArtifactHeaders = (artifact: ArtifactMetadata): Record<string, string> => ({
  ...baseSecurityHeaders,
  'cache-control': immutableCacheControl,
  'content-type': artifact.contentType,
  etag: formatEtag(artifact.sha256),
  'x-content-sha256': artifact.sha256,
})

const serveVersionedArtifact = (options: {
  artifact: ArtifactMetadata
  ifNoneMatch: string | undefined
  method: string
  originUrl: string
}): Effect.Effect<HttpServerResponse.HttpServerResponse, AssetStoreError, AssetStore> =>
  Effect.gen(function* () {
    const headers = buildArtifactHeaders(options.artifact)
    const etag = formatEtag(options.artifact.sha256)
    if (etagMatches(options.ifNoneMatch, etag)) {
      return makeNotModifiedResponse(headers)
    }
    if (options.method === 'HEAD') {
      return HttpServerResponse.empty({
        headers: { ...headers, 'content-length': `${options.artifact.bytes}` },
        status: httpStatusOk,
      })
    }
    const store = yield* AssetStore
    const payload = yield* store.fetchAsset({
      method: options.method,
      originUrl: options.originUrl,
      path: options.artifact.path,
    })
    if (!payload.ok) {
      return makeTextResponse('Artifact missing from static assets', httpStatusNotFound)
    }
    return HttpServerResponse.uint8Array(payload.bytes, {
      contentType: options.artifact.contentType,
      headers: { ...headers, 'content-length': `${payload.bytes.byteLength}` },
      status: httpStatusOk,
    })
  })

const serveManifest = (options: {
  ifNoneMatch: string | undefined
  manifestJsonRaw: string
  manifestSha256: string
  method: string
}): HttpServerResponse.HttpServerResponse => {
  const etag = formatEtag(options.manifestSha256)
  const headers = {
    ...baseSecurityHeaders,
    'cache-control': manifestCacheControl,
    'content-type': jsonContentType,
    etag,
    'x-content-sha256': options.manifestSha256,
  }
  if (etagMatches(options.ifNoneMatch, etag)) {
    return makeNotModifiedResponse(headers)
  }
  if (options.method === 'HEAD') {
    return HttpServerResponse.empty({ headers, status: httpStatusOk })
  }
  return HttpServerResponse.text(options.manifestJsonRaw, {
    contentType: jsonContentType,
    headers,
    status: httpStatusOk,
  })
}

const serveHealth = (manifest: Manifest, method: string): HttpServerResponse.HttpServerResponse => {
  const headers = {
    ...baseSecurityHeaders,
    'cache-control': noStoreCacheControl,
    'content-type': jsonContentType,
  }
  if (method === 'HEAD') {
    return HttpServerResponse.empty({ headers, status: httpStatusOk })
  }
  return HttpServerResponse.jsonUnsafe(
    { latest: manifest.latest, status: 'ok' },
    {
      contentType: jsonContentType,
      headers,
      status: httpStatusOk,
    },
  )
}

const parseRequestUrl = (rawUrl: string): Option.Option<URL> => {
  try {
    return Option.some(
      String.startsWith('http://')(rawUrl) || String.startsWith('https://')(rawUrl)
        ? new URL(rawUrl)
        : new URL(rawUrl, 'https://tsukuyomi-wasm.local'),
    )
  } catch {
    return Option.none()
  }
}

const dispatchRoute = (options: {
  ifNoneMatch: string | undefined
  manifest: Manifest
  manifestJsonRaw: string
  manifestSha256: string
  method: string
  originUrl: string
  pathname: string
}): Effect.Effect<HttpServerResponse.HttpServerResponse, AssetStoreError, AssetStore> => {
  const serveManifestResponse = (): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
    Effect.succeed(
      serveManifest({
        ifNoneMatch: options.ifNoneMatch,
        manifestJsonRaw: options.manifestJsonRaw,
        manifestSha256: options.manifestSha256,
        method: options.method,
      }),
    )
  const serveArtifactForVersion = (
    version: string,
    pick: (entry: VersionEntry) => Option.Option<ArtifactMetadata>,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, AssetStoreError, AssetStore> =>
    Option.match(findVersion(options.manifest, version), {
      onNone: () => Effect.succeed(makeTextResponse(`Unknown version: ${version}`, httpStatusNotFound)),
      onSome: (entry) =>
        Option.match(pick(entry), {
          onNone: () =>
            Effect.succeed(makeTextResponse(`Artifact not available for version: ${version}`, httpStatusNotFound)),
          onSome: (artifact) =>
            serveVersionedArtifact({
              artifact,
              ifNoneMatch: options.ifNoneMatch,
              method: options.method,
              originUrl: options.originUrl,
            }),
        }),
    })

  return Match.value(matchPathname(options.pathname)).pipe(
    Match.tagsExhaustive({
      Health: () => Effect.succeed(serveHealth(options.manifest, options.method)),
      LoaderArtifact: ({ version }) => serveArtifactForVersion(version, (entry) => Option.some(entry.loader)),
      Manifest: serveManifestResponse,
      NotFound: () => Effect.succeed(makeTextResponse('Not found', httpStatusNotFound)),
      Root: serveManifestResponse,
      WasmArtifact: ({ version }) => serveArtifactForVersion(version, getWasmArtifact),
      WasmZstArtifact: ({ version }) => serveArtifactForVersion(version, getWasmZstArtifact),
    }),
  )
}

export const makeHttpEffect = (options: {
  manifestJsonRaw: string
  manifestSha256: string
}): Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest | AssetStore> =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    if (request.method === 'OPTIONS') {
      return HttpServerResponse.empty({
        headers: { ...baseSecurityHeaders, 'cache-control': noStoreCacheControl },
        status: httpStatusNoContent,
      })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return makeTextResponse('Method not allowed', httpStatusMethodNotAllowed, { allow: allowedMethods })
    }
    const parsedUrl = parseRequestUrl(request.originalUrl || request.url)
    if (Option.isNone(parsedUrl)) {
      return makeTextResponse('Invalid request URL', httpStatusBadRequest)
    }
    const manifest = yield* decodeManifestJson(options.manifestJsonRaw)
    const ifNoneMatch = Option.getOrUndefined(Headers.get(request.headers, 'if-none-match'))
    return yield* dispatchRoute({
      ifNoneMatch,
      manifest,
      manifestJsonRaw: options.manifestJsonRaw,
      manifestSha256: options.manifestSha256,
      method: request.method,
      originUrl: parsedUrl.value.origin,
      pathname: parsedUrl.value.pathname,
    })
  }).pipe(
    Effect.catchTag('AssetStoreError', () =>
      Effect.succeed(makeTextResponse('Failed to load static asset', httpStatusInternalServerError)),
    ),
    Effect.catchTag('SchemaError', () =>
      Effect.succeed(makeTextResponse('Invalid manifest configuration', httpStatusInternalServerError)),
    ),
  )

export const createWorkerWebHandler = (options: {
  assets: Fetcher
  manifestJsonRaw: string
  manifestSha256: string
}): {
  dispose: () => Promise<void>
  handler: (request: Request) => Promise<Response>
} => {
  const layer = makeAssetsBindingLayer(options.assets)
  const effect = makeHttpEffect({
    manifestJsonRaw: options.manifestJsonRaw,
    manifestSha256: options.manifestSha256,
  })
  return HttpEffect.toWebHandlerLayer(effect, layer)
}
