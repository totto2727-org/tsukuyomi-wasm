import { Array, Data, Predicate, String } from 'effect'

import {
  loaderFileName,
  manifestFileName,
  versionDirectoryName,
  wasmFileName,
  wasmZstFileName,
} from './http-constants.ts'

export type RouteKind = Data.TaggedEnum<{
  Root: { pathname: '/' }
  Health: { pathname: '/health' }
  Manifest: { pathname: string }
  WasmArtifact: { version: string }
  WasmZstArtifact: { version: string }
  LoaderArtifact: { version: string }
  NotFound: { pathname: string }
}>

export const makeRouteKind = Data.taggedEnum<RouteKind>()

const versionSegmentCount = 3
const versionPathPrefixIndex = 0
const versionValueIndex = 1
const versionAssetIndex = 2
const weakEtagPrefixLength = 2

const matchVersionedSegments = (pathname: string, segments: string[]): RouteKind => {
  if (segments.length !== versionSegmentCount) {
    return makeRouteKind.NotFound({ pathname })
  }
  const prefix = segments[versionPathPrefixIndex]
  const version = segments[versionValueIndex]
  const asset = segments[versionAssetIndex]
  if (
    prefix !== versionDirectoryName ||
    Predicate.isNullish(version) ||
    String.isEmpty(version) ||
    Predicate.isNullish(asset) ||
    String.isEmpty(asset)
  ) {
    return makeRouteKind.NotFound({ pathname })
  }
  if (asset === wasmFileName) {
    return makeRouteKind.WasmArtifact({ version })
  }
  if (asset === wasmZstFileName) {
    return makeRouteKind.WasmZstArtifact({ version })
  }
  if (asset === loaderFileName) {
    return makeRouteKind.LoaderArtifact({ version })
  }
  return makeRouteKind.NotFound({ pathname })
}

export const matchPathname = (pathname: string): RouteKind => {
  if (pathname === '/') {
    return makeRouteKind.Root({ pathname: '/' })
  }
  if (pathname === '/health') {
    return makeRouteKind.Health({ pathname: '/health' })
  }
  if (pathname === `/${manifestFileName}`) {
    return makeRouteKind.Manifest({ pathname })
  }
  if (!String.startsWith('/')(pathname)) {
    return makeRouteKind.NotFound({ pathname })
  }
  return matchVersionedSegments(pathname, String.split(String.slice(1)(pathname), '/'))
}

export const formatEtag = (sha256: string): string => `"${sha256}"`

const normalizeEtagCandidate = (candidate: string): string => {
  const trimmed = String.trim(candidate)
  return String.startsWith('W/')(trimmed) ? String.slice(weakEtagPrefixLength)(trimmed) : trimmed
}

export const etagMatches = (ifNoneMatch: string | undefined, etag: string): boolean => {
  if (Predicate.isNullish(ifNoneMatch) || String.isEmpty(ifNoneMatch)) {
    return false
  }
  return Array.some(String.split(ifNoneMatch, ','), (candidate) => {
    const normalized = normalizeEtagCandidate(candidate)
    return normalized === '*' || normalized === etag
  })
}
