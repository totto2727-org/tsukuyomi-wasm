import { Option, Schema } from 'effect'

import { manifestSchemaVersion, versionDirectoryName, wasmZstContentType, wasmZstFileName } from './http-constants.ts'

const sha256HexPattern = /^[0-9a-f]{64}$/u
const sha256SriPattern = /^sha256-[A-Za-z0-9+/=]{43,44}$/u
const commitShaPattern = /^[0-9a-f]{40}$/u
const versionSegmentPattern = /^[0-9A-Za-z][0-9A-Za-z._-]*$/u
const artifactPathPattern = /^\/v\/[0-9A-Za-z][0-9A-Za-z._-]*\/(?:tky\.wasm(?:\.zst)?|loader\.mjs)$/u
const nonNegativeInt = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))

export const WasmTargetSchema = Schema.Literals(['wasm-core', 'wasm-jspi', 'wasm-cm'])
export type WasmTarget = typeof WasmTargetSchema.Type

export const VersionIdSchema = Schema.String.pipe(Schema.check(Schema.isPattern(versionSegmentPattern)))
export type VersionId = typeof VersionIdSchema.Type

export const Sha256HexSchema = Schema.String.pipe(Schema.check(Schema.isPattern(sha256HexPattern)))
export type Sha256Hex = typeof Sha256HexSchema.Type

export const Sha256SriSchema = Schema.String.pipe(Schema.check(Schema.isPattern(sha256SriPattern)))
export type Sha256Sri = typeof Sha256SriSchema.Type

export const CommitShaSchema = Schema.String.pipe(Schema.check(Schema.isPattern(commitShaPattern)))
export type CommitSha = typeof CommitShaSchema.Type

export const ArtifactPathSchema = Schema.String.pipe(Schema.check(Schema.isPattern(artifactPathPattern)))

export const ArtifactMetadataSchema = Schema.Struct({
  bytes: nonNegativeInt,
  contentType: Schema.NonEmptyString,
  path: ArtifactPathSchema,
  sha256: Sha256HexSchema,
  sri: Sha256SriSchema,
})
export type ArtifactMetadata = typeof ArtifactMetadataSchema.Type

export const LegacyWasmVersionEntrySchema = Schema.Struct({
  loader: ArtifactMetadataSchema,
  optimizer: Schema.NonEmptyString,
  sourceCommit: CommitShaSchema,
  sourceRepository: Schema.NonEmptyString,
  target: WasmTargetSchema,
  version: VersionIdSchema,
  wasm: ArtifactMetadataSchema,
})
export type LegacyWasmVersionEntry = typeof LegacyWasmVersionEntrySchema.Type

export const CompressedWasmVersionEntrySchema = Schema.Struct({
  loader: ArtifactMetadataSchema,
  optimizer: Schema.NonEmptyString,
  rawWasmBytes: nonNegativeInt,
  rawWasmSha256: Sha256HexSchema,
  sourceCommit: CommitShaSchema,
  sourceRepository: Schema.NonEmptyString,
  target: WasmTargetSchema,
  version: VersionIdSchema,
  wasmZstBytes: nonNegativeInt,
  wasmZstSha256: Sha256HexSchema,
  wasmZstSri: Sha256SriSchema,
})
export type CompressedWasmVersionEntry = typeof CompressedWasmVersionEntrySchema.Type

export const VersionEntrySchema = Schema.Union([CompressedWasmVersionEntrySchema, LegacyWasmVersionEntrySchema])
export type VersionEntry = typeof VersionEntrySchema.Type

export const ManifestSchema = Schema.Struct({
  baseUrl: Schema.NonEmptyString,
  latest: VersionIdSchema,
  schemaVersion: Schema.Literal(manifestSchemaVersion),
  versions: Schema.Record(Schema.String, VersionEntrySchema),
})
export type Manifest = typeof ManifestSchema.Type

export const ManifestJsonSchema = Schema.fromJsonString(ManifestSchema)
export const decodeManifestJson = Schema.decodeEffect(ManifestJsonSchema)
export const decodeWasmTarget = Schema.decodeEffect(WasmTargetSchema)
export const decodeVersionId = Schema.decodeEffect(VersionIdSchema)
export const decodeCommitSha = Schema.decodeEffect(CommitShaSchema)

export const findVersion = (manifest: Manifest, version: string): Option.Option<VersionEntry> =>
  Object.hasOwn(manifest.versions, version) ? Option.fromNullishOr(manifest.versions[version]) : Option.none()

export const getWasmArtifact = (entry: VersionEntry): Option.Option<ArtifactMetadata> =>
  'wasm' in entry ? Option.some(entry.wasm) : Option.none()

export const getWasmZstArtifact = (entry: VersionEntry): Option.Option<ArtifactMetadata> =>
  'wasmZstSha256' in entry
    ? Option.some({
        bytes: entry.wasmZstBytes,
        contentType: wasmZstContentType,
        path: `/${versionDirectoryName}/${entry.version}/${wasmZstFileName}`,
        sha256: entry.wasmZstSha256,
        sri: entry.wasmZstSri,
      })
    : Option.none()
