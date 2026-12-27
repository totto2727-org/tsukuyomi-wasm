export const httpStatusOk = 200
export const httpStatusNoContent = 204
export const httpStatusNotModified = 304
export const httpStatusBadRequest = 400
export const httpStatusNotFound = 404
export const httpStatusMethodNotAllowed = 405
export const httpStatusInternalServerError = 500

export const immutableCacheControl = 'public, max-age=31536000, immutable'
export const manifestCacheControl = 'public, max-age=60, must-revalidate'
export const noStoreCacheControl = 'no-store'

export const wasmContentType = 'application/wasm'
export const wasmZstContentType = 'application/zstd'
export const loaderContentType = 'text/javascript; charset=utf-8'
export const jsonContentType = 'application/json; charset=utf-8'
export const textContentType = 'text/plain; charset=utf-8'

export const allowedMethods = 'GET, HEAD, OPTIONS'
export const corsAllowOrigin = '*'
export const contentTypeOptions = 'nosniff'

export const defaultBaseUrl = 'https://tsukuyomi-wasm.totto2727.dev'
export const defaultSourceRepository = 'totto2727-org/tsukuyomi-lang'
export const manifestSchemaVersion = 1 as const
export const manifestFileName = 'manifest.json'
export const wasmFileName = 'tky.wasm'
export const wasmZstFileName = 'tky.wasm.zst'
export const loaderFileName = 'loader.mjs'
export const versionDirectoryName = 'v'
export const jsonIndentSpaces = 2
