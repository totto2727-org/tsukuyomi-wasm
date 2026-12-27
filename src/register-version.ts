import { Data, Effect, FileSystem, Option, Path, Predicate, Record, String } from 'effect'

import { computeDigest, computeTextDigest } from './digest.ts'
import {
  defaultBaseUrl,
  defaultSourceRepository,
  jsonIndentSpaces,
  loaderContentType,
  loaderFileName,
  manifestFileName,
  manifestSchemaVersion,
  versionDirectoryName,
  wasmZstFileName,
} from './http-constants.ts'
import { renderLoaderModule } from './loader-template.ts'
import { decodeCommitSha, decodeManifestJson, decodeVersionId } from './manifest.ts'
import type { CommitSha, CompressedWasmVersionEntry, Manifest, VersionId, WasmTarget } from './manifest.ts'
import { compressZstd } from './zstd.ts'

const wasmMagicByte0Index = 0
const wasmMagicByte1Index = 1
const wasmMagicByte2Index = 2
const wasmMagicByte3Index = 3
const wasmMagicByte0 = 0
const wasmMagicByte1 = 97
const wasmMagicByte2 = 115
const wasmMagicByte3 = 109
const wasmMagicLength = 4

export class RegisterVersionError extends Data.TaggedError('RegisterVersionError')<{
  message: string
}> {}

export interface RegisterVersionInput {
  baseUrl?: string | undefined
  customLoaderPath?: string | undefined
  optimizer: string
  publicDir: string
  setLatest?: boolean | undefined
  sourceCommit: string
  sourceRepository?: string | undefined
  target: string
  version: string
  wasmPath: string
}

interface ValidatedRegisterInput {
  optimizer: string
  sourceCommit: CommitSha
  target: WasmTarget
  version: VersionId
}

const hasWasmMagic = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= wasmMagicLength &&
  bytes[wasmMagicByte0Index] === wasmMagicByte0 &&
  bytes[wasmMagicByte1Index] === wasmMagicByte1 &&
  bytes[wasmMagicByte2Index] === wasmMagicByte2 &&
  bytes[wasmMagicByte3Index] === wasmMagicByte3

const compressWasmZst = (wasmBytes: Uint8Array): Effect.Effect<Uint8Array, RegisterVersionError> =>
  Effect.gen(function* () {
    if (!hasWasmMagic(wasmBytes)) {
      return yield* Effect.fail(
        new RegisterVersionError({
          message: 'Input file must be an uncompressed WebAssembly binary starting with the 4-byte Wasm magic header',
        }),
      )
    }
    return yield* Effect.try({
      catch: () => new RegisterVersionError({ message: 'Failed to compress Wasm binary with zstd' }),
      try: () => compressZstd(wasmBytes),
    })
  })

const loadExistingManifest = (
  manifestPath: string,
  baseUrl: string,
  latestFallback: string,
): Effect.Effect<Manifest, RegisterVersionError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    const exists = yield* fileSystem.exists(manifestPath)
    if (!exists) {
      return {
        baseUrl,
        latest: latestFallback,
        schemaVersion: manifestSchemaVersion,
        versions: Record.empty(),
      }
    }
    const raw = yield* fileSystem.readFileString(manifestPath)
    return yield* decodeManifestJson(raw)
  }).pipe(
    Effect.mapError(
      () =>
        new RegisterVersionError({
          message: `Failed to read existing manifest at ${manifestPath}`,
        }),
    ),
  )

const readLoaderSource = (options: {
  customLoaderPath: string | undefined
  rawWasmBytes: number
  rawWasmSha256: string
  rawWasmSri: string
  sourceCommit: CommitSha
  target: WasmTarget
  version: VersionId
  wasmZstBytes: number
  wasmZstSha256: string
  wasmZstSri: string
}): Effect.Effect<string, RegisterVersionError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    if (Predicate.isNotNullish(options.customLoaderPath)) {
      return yield* fileSystem.readFileString(options.customLoaderPath)
    }
    return renderLoaderModule({
      rawWasmBytes: options.rawWasmBytes,
      rawWasmSha256: options.rawWasmSha256,
      rawWasmSri: options.rawWasmSri,
      sourceCommit: options.sourceCommit,
      target: options.target,
      version: options.version,
      wasmZstBytes: options.wasmZstBytes,
      wasmZstSha256: options.wasmZstSha256,
      wasmZstSri: options.wasmZstSri,
    })
  }).pipe(
    Effect.mapError(
      () =>
        new RegisterVersionError({
          message: 'Failed to prepare loader.mjs module',
        }),
    ),
  )

const parseExplicitWasmTarget = (raw: string): Option.Option<WasmTarget> => {
  if (raw === 'wasm-core') {
    return Option.some('wasm-core')
  }
  if (raw === 'wasm-jspi') {
    return Option.some('wasm-jspi')
  }
  if (raw === 'wasm-cm') {
    return Option.some('wasm-cm')
  }
  return Option.none()
}

const validateRegisterInput = (
  input: RegisterVersionInput,
): Effect.Effect<ValidatedRegisterInput, RegisterVersionError> =>
  Effect.gen(function* () {
    if (input.target === 'wasm') {
      return yield* Effect.fail(
        new RegisterVersionError({
          message: 'Bare target "wasm" is disallowed; specify wasm-core, wasm-jspi, or wasm-cm',
        }),
      )
    }
    const version = yield* decodeVersionId(input.version).pipe(
      Effect.mapError(() => new RegisterVersionError({ message: `Invalid version identifier: ${input.version}` })),
    )
    const targetOption = parseExplicitWasmTarget(input.target)
    if (Option.isNone(targetOption)) {
      return yield* Effect.fail(new RegisterVersionError({ message: `Invalid Wasm target: ${input.target}` }))
    }
    const target = targetOption.value
    const sourceCommit = yield* decodeCommitSha(input.sourceCommit).pipe(
      Effect.mapError(
        () => new RegisterVersionError({ message: `Expected 40-char lowercase commit SHA: ${input.sourceCommit}` }),
      ),
    )
    const optimizer = String.trim(input.optimizer)
    if (String.isEmpty(optimizer)) {
      return yield* Effect.fail(new RegisterVersionError({ message: 'Optimizer description must be non-empty' }))
    }
    return { optimizer, sourceCommit, target, version }
  })

export const formatManifestJson = (manifest: Manifest): string =>
  `${JSON.stringify(manifest, undefined, jsonIndentSpaces)}\n`

const writeVersionArtifacts = (options: {
  destLoaderPath: string
  destWasmZstPath: string
  loaderSource: string
  manifestJson: string
  manifestPath: string
  versionDir: string
  wasmZstBytes: Uint8Array
}): Effect.Effect<void, RegisterVersionError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    yield* fileSystem
      .makeDirectory(options.versionDir, { recursive: true })
      .pipe(
        Effect.mapError(
          () => new RegisterVersionError({ message: `Failed to create directory: ${options.versionDir}` }),
        ),
      )
    yield* fileSystem
      .writeFile(options.destWasmZstPath, options.wasmZstBytes)
      .pipe(
        Effect.mapError(
          () =>
            new RegisterVersionError({ message: `Failed to write compressed Wasm file: ${options.destWasmZstPath}` }),
        ),
      )
    yield* fileSystem
      .writeFileString(options.destLoaderPath, options.loaderSource)
      .pipe(
        Effect.mapError(
          () => new RegisterVersionError({ message: `Failed to write loader file: ${options.destLoaderPath}` }),
        ),
      )
    yield* fileSystem
      .writeFileString(options.manifestPath, options.manifestJson)
      .pipe(
        Effect.mapError(
          () => new RegisterVersionError({ message: `Failed to write manifest: ${options.manifestPath}` }),
        ),
      )
  })

const buildVersionEntry = (options: {
  loaderSource: string
  optimizer: string
  rawWasmDigest: { bytes: number; sha256: string }
  sourceCommit: CommitSha
  sourceRepository: string
  target: WasmTarget
  version: VersionId
  wasmZstDigest: { bytes: number; sha256: string; sri: string }
}): CompressedWasmVersionEntry => {
  const loaderDigest = computeTextDigest(options.loaderSource)
  return {
    loader: {
      bytes: loaderDigest.bytes,
      contentType: loaderContentType,
      path: `/${versionDirectoryName}/${options.version}/${loaderFileName}`,
      sha256: loaderDigest.sha256,
      sri: loaderDigest.sri,
    },
    optimizer: options.optimizer,
    rawWasmBytes: options.rawWasmDigest.bytes,
    rawWasmSha256: options.rawWasmDigest.sha256,
    sourceCommit: options.sourceCommit,
    sourceRepository: options.sourceRepository,
    target: options.target,
    version: options.version,
    wasmZstBytes: options.wasmZstDigest.bytes,
    wasmZstSha256: options.wasmZstDigest.sha256,
    wasmZstSri: options.wasmZstDigest.sri,
  }
}

export const registerVersion = (
  input: RegisterVersionInput,
): Effect.Effect<CompressedWasmVersionEntry, RegisterVersionError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const validated = yield* validateRegisterInput(input)
    const fileSystem = yield* FileSystem.FileSystem
    const pathService = yield* Path.Path
    const versionDir = pathService.join(input.publicDir, versionDirectoryName, validated.version)
    const manifestPath = pathService.join(input.publicDir, manifestFileName)
    const rawWasmBytes = yield* fileSystem
      .readFile(input.wasmPath)
      .pipe(Effect.mapError(() => new RegisterVersionError({ message: `Failed to read Wasm file: ${input.wasmPath}` })))
    const wasmZstBytes = yield* compressWasmZst(rawWasmBytes)
    const rawWasmDigest = computeDigest(rawWasmBytes)
    const wasmZstDigest = computeDigest(wasmZstBytes)
    const loaderSource = yield* readLoaderSource({
      customLoaderPath: input.customLoaderPath,
      rawWasmBytes: rawWasmDigest.bytes,
      rawWasmSha256: rawWasmDigest.sha256,
      rawWasmSri: rawWasmDigest.sri,
      sourceCommit: validated.sourceCommit,
      target: validated.target,
      version: validated.version,
      wasmZstBytes: wasmZstDigest.bytes,
      wasmZstSha256: wasmZstDigest.sha256,
      wasmZstSri: wasmZstDigest.sri,
    })
    const existingManifest = yield* loadExistingManifest(
      manifestPath,
      input.baseUrl ?? defaultBaseUrl,
      validated.version,
    )
    const entry = buildVersionEntry({
      loaderSource,
      optimizer: validated.optimizer,
      rawWasmDigest,
      sourceCommit: validated.sourceCommit,
      sourceRepository: input.sourceRepository ?? defaultSourceRepository,
      target: validated.target,
      version: validated.version,
      wasmZstDigest,
    })
    const nextManifest: Manifest = {
      baseUrl: Option.getOrElse(Option.fromNullishOr(input.baseUrl), () => existingManifest.baseUrl),
      latest: input.setLatest === false ? existingManifest.latest : validated.version,
      schemaVersion: manifestSchemaVersion,
      versions: { ...existingManifest.versions, [validated.version]: entry },
    }
    yield* writeVersionArtifacts({
      destLoaderPath: pathService.join(versionDir, loaderFileName),
      destWasmZstPath: pathService.join(versionDir, wasmZstFileName),
      loaderSource,
      manifestJson: formatManifestJson(nextManifest),
      manifestPath,
      versionDir,
      wasmZstBytes,
    })
    return entry
  })
