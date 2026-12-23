declare module '#public/v/0.2.0/loader.mjs' {
  export const VERSION: string
  export const TARGET: string
  export const SOURCE_COMMIT: string
  export const WASM_BYTES: number
  export const WASM_SHA256: string
  export const WASM_SRI: string
  export const defaultWasmUrl: () => URL
  export const verifyWasmBytes: (bytes: Uint8Array) => Promise<Uint8Array>
  export const fetchWasmBytes: (url?: URL) => Promise<Uint8Array>
  export const instantiateTkyWasm: (
    imports?: WebAssembly.Imports,
    url?: URL,
  ) => Promise<WebAssembly.WebAssemblyInstantiatedSource>
}

declare module '#public/v/0.3.0/loader.mjs' {
  export const VERSION: string
  export const TARGET: string
  export const SOURCE_COMMIT: string
  export const WASM_BYTES: number
  export const WASM_SHA256: string
  export const WASM_SRI: string
  export const defaultWasmUrl: () => URL
  export const verifyWasmBytes: (bytes: Uint8Array) => Promise<Uint8Array>
  export const fetchWasmBytes: (url?: URL) => Promise<Uint8Array>
  export const instantiateTkyWasm: (
    imports?: WebAssembly.Imports,
    url?: URL,
  ) => Promise<WebAssembly.WebAssemblyInstantiatedSource>
}

declare module '#public/v/0.3.0-seed.c67cf0f75a8d/loader.mjs' {
  export const VERSION: string
  export const TARGET: string
  export const SOURCE_COMMIT: string
  export const WASM_BYTES: number
  export const WASM_SHA256: string
  export const WASM_SRI: string
  export const defaultWasmUrl: () => URL
  export const verifyWasmBytes: (bytes: Uint8Array) => Promise<Uint8Array>
  export const fetchWasmBytes: (url?: URL) => Promise<Uint8Array>
  export const instantiateTkyWasm: (
    imports?: WebAssembly.Imports,
    url?: URL,
  ) => Promise<WebAssembly.WebAssemblyInstantiatedSource>
}
