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
  wasmContentType,
  wasmFileName,
} from './http-constants.ts'
import { renderLoaderModule } from './loader-template.ts'
import { decodeCommitSha, decodeManifestJson, decodeVersionId } from './manifest.ts'
import type { CommitSha, Manifest, VersionEntry, VersionId, WasmTarget } from './manifest.ts'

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
  sourceCommit: CommitSha
  target: WasmTarget
  version: VersionId
  wasmBytes: number
  wasmSha256: string
  wasmSri: string
}): Effect.Effect<string, RegisterVersionError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem
    if (Predicate.isNotNullish(options.customLoaderPath)) {
      return yield* fileSystem.readFileString(options.customLoaderPath)
    }
    return renderLoaderModule({
      sourceCommit: options.sourceCommit,
      target: options.target,
      version: options.version,
      wasmBytes: options.wasmBytes,
      wasmSha256: options.wasmSha256,
      wasmSri: options.wasmSri,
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
  destWasmPath: string
  loaderSource: string
  manifestJson: string
  manifestPath: string
  versionDir: string
  wasmBytes: Uint8Array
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
      .writeFile(options.destWasmPath, options.wasmBytes)
      .pipe(
        Effect.mapError(
          () => new RegisterVersionError({ message: `Failed to write Wasm file: ${options.destWasmPath}` }),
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
  sourceCommit: CommitSha
  sourceRepository: string
  target: WasmTarget
  version: VersionId
  wasmBytes: Uint8Array
}): VersionEntry => {
  const wasmDigest = computeDigest(options.wasmBytes)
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
    sourceCommit: options.sourceCommit,
    sourceRepository: options.sourceRepository,
    target: options.target,
    version: options.version,
    wasm: {
      bytes: wasmDigest.bytes,
      contentType: wasmContentType,
      path: `/${versionDirectoryName}/${options.version}/${wasmFileName}`,
      sha256: wasmDigest.sha256,
      sri: wasmDigest.sri,
    },
  }
}

export const registerVersion = (
  input: RegisterVersionInput,
): Effect.Effect<VersionEntry, RegisterVersionError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const validated = yield* validateRegisterInput(input)
    const fileSystem = yield* FileSystem.FileSystem
    const pathService = yield* Path.Path
    const versionDir = pathService.join(input.publicDir, versionDirectoryName, validated.version)
    const manifestPath = pathService.join(input.publicDir, manifestFileName)
    const wasmBytes = yield* fileSystem
      .readFile(input.wasmPath)
      .pipe(Effect.mapError(() => new RegisterVersionError({ message: `Failed to read Wasm file: ${input.wasmPath}` })))
    const wasmDigest = computeDigest(wasmBytes)
    const loaderSource = yield* readLoaderSource({
      customLoaderPath: input.customLoaderPath,
      sourceCommit: validated.sourceCommit,
      target: validated.target,
      version: validated.version,
      wasmBytes: wasmDigest.bytes,
      wasmSha256: wasmDigest.sha256,
      wasmSri: wasmDigest.sri,
    })
    const existingManifest = yield* loadExistingManifest(
      manifestPath,
      input.baseUrl ?? defaultBaseUrl,
      validated.version,
    )
    const entry = buildVersionEntry({
      loaderSource,
      optimizer: validated.optimizer,
      sourceCommit: validated.sourceCommit,
      sourceRepository: input.sourceRepository ?? defaultSourceRepository,
      target: validated.target,
      version: validated.version,
      wasmBytes,
    })
    const nextManifest: Manifest = {
      baseUrl: Option.getOrElse(Option.fromNullishOr(input.baseUrl), () => existingManifest.baseUrl),
      latest: input.setLatest === false ? existingManifest.latest : validated.version,
      schemaVersion: manifestSchemaVersion,
      versions: { ...existingManifest.versions, [validated.version]: entry },
    }
    yield* writeVersionArtifacts({
      destLoaderPath: pathService.join(versionDir, loaderFileName),
      destWasmPath: pathService.join(versionDir, wasmFileName),
      loaderSource,
      manifestJson: formatManifestJson(nextManifest),
      manifestPath,
      versionDir,
      wasmBytes,
    })
    return entry
  })
