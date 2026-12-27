# tsukuyomi-wasm

Simple Cloudflare Workers Builds repository serving versioned Tsukuyomi Wasm compiler seeds (`tky.wasm.zst` and legacy `tky.wasm`), zero-dependency bootstrap loaders (`loader.mjs`), and `manifest.json` at `https://tsukuyomi-wasm.totto2727.dev`.

## Repository structure

- `src/worker.ts`: Thin Cloudflare Workers entrypoint forwarding `env.ASSETS` and bundled `public/manifest.json` into the Effect handler.
- `src/handler.ts`: Effect HTTP request handler, immutable cache headers, `X-Content-SHA256`, `ETag`, `304`, and CORS responses.
- `src/manifest.ts`: Effect `Schema` definitions and decoders for `public/manifest.json`.
- `src/asset-store.ts`: `AssetStore` Effect service backed by the Cloudflare `ASSETS` binding.
- `src/route-match.ts`: Pure pathname router and ETag matching helpers.
- `src/digest.ts`: Pure SHA-256 hex and Nix SRI helpers via `@noble/hashes`.
- `src/loader-template.ts`: Generator for zero-dependency `public/v/<version>/loader.mjs`.
- `src/register-version.ts` & `scripts/register-version.ts`: Version registration logic and CLI.
- `src/zstd.ts`: Isolated Node.js `node:zlib` zstd adapter used by `src/register-version.ts` and tests (not imported by `src/worker.ts`).
- `public/`: Static assets deployed via Cloudflare Workers Static Assets (`manifest.json`, `v/<version>/tky.wasm.zst`, legacy `v/<version>/tky.wasm`, `v/<version>/loader.mjs`).
- `wrangler.jsonc`: Cloudflare Workers Builds config with `custom_domain: true` route for `tsukuyomi-wasm.totto2727.dev` (no Alchemy).
- `REFERENCES.md`: Exact 40-character upstream commit SHAs.

## Commands

- `vp install --frozen-lockfile` — Install dependencies.
- `vp run check` — Run formatting, `@totto2727/oxlint/preset/application`, and TypeScript checks.
- `vp run test` — Run Vitest unit and manifest/artifact parity tests.
- `vp run ci` — Run `check` and `test`.
- `npx wrangler dev --port 8787 --local` — Serve the Worker locally for HTTP header and SHA-256 verification.
- `node scripts/register-version.ts ...` — Register a new explicit-target `tky.wasm` version and update `public/manifest.json`.

## Invariants

- Always use explicit Wasm targets (`wasm-core`, `wasm-jspi`, `wasm-cm`); never accept bare `wasm`.
- Keep `public/manifest.json` hashes, byte counts, SRI strings, and 40-char `sourceCommit` SHAs byte-identical to `public/v/<version>/*`. New registrations emit `tky.wasm.zst` via `node:zlib` with dual compressed/raw metadata and do not write raw `tky.wasm`; legacy uncompressed entries remain preserved.
- Keep `tsukuyomi-wasm` Alchemy-free (simple Wrangler + Workers Builds only).
- Do not add inline lint suppressions (`oxlint-disable`), `readonly`/`Readonly*`, `Layer.merge`/`Layer.mergeAll`, or shell heredocs.
- Keep `CLAUDE.md` as the relative symlink `CLAUDE.md -> AGENTS.md`.
