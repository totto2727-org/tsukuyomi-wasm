# tsukuyomi-wasm

Versioned distribution of self-hosted Tsukuyomi Wasm compiler seeds (`tky.wasm`) and bootstrap loaders, deployed via **Cloudflare Workers Builds** (Git CI, no Alchemy) to `https://tsukuyomi-wasm.totto2727.dev`.

## Endpoints

| Path                       | Content-Type                      | Cache-Control                         | Extra Headers                              |
| -------------------------- | --------------------------------- | ------------------------------------- | ------------------------------------------ |
| `/v/<version>/tky.wasm`    | `application/wasm`                | `public, max-age=31536000, immutable` | `X-Content-SHA256: <hex>`, `ETag: "<hex>"` |
| `/v/<version>/loader.mjs`  | `text/javascript; charset=utf-8`  | `public, max-age=31536000, immutable` | `X-Content-SHA256: <hex>`, `ETag: "<hex>"` |
| `/manifest.json` (and `/`) | `application/json; charset=utf-8` | `public, max-age=60, must-revalidate` | `X-Content-SHA256: <hex>`, `ETag: "<hex>"` |
| `/health`                  | `application/json; charset=utf-8` | `no-store`                            | —                                          |

All responses include `Access-Control-Allow-Origin: *` and `X-Content-Type-Options: nosniff`. Conditional requests matching `If-None-Match` return `304 Not Modified`.

## Registering a New Version

Use the helper script with an explicit Wasm target (`wasm-core`, `wasm-jspi`, or `wasm-cm` — bare `wasm` is rejected):

```sh
node scripts/register-version.ts \
  --version 0.2.0 \
  --wasm /path/to/tky.wasm \
  --target wasm-core \
  --commit 20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae \
  --optimizer "binaryen-129 (-O3 --enable-simd --enable-tail-call --enable-bulk-memory --enable-sign-ext --enable-mutable-globals)"
```

This copies `tky.wasm`, writes a zero-dependency SHA-256-verifying `loader.mjs` (or copies `--loader <path>`), computes exact SHA-256 hex, Nix SRI (`sha256-...`), and byte sizes, and updates `public/manifest.json`.

## Development & Verification

```sh
vp install --frozen-lockfile
vp run ci
npx wrangler dev --port 8787 --local
```

## First-Time Cloudflare Workers Builds Setup

`wrangler.jsonc` declaratively configures static assets (`./public`) and the custom domain (`tsukuyomi-wasm.totto2727.dev`). Connect the Git repository once in Cloudflare Dashboard:

- **Account**: `5643a837ef66765e7881c0831a36ebed`
- **Path**: **Workers & Pages -> Create -> Import a repository** -> select `totto2727-org/tsukuyomi-wasm` (`main` branch, deploy command `npx wrangler deploy`).

After connecting, pushes to `main` deploy automatically and attach the `tsukuyomi-wasm.totto2727.dev` custom domain route.

## References

See [REFERENCES.md](REFERENCES.md) for exact 40-character upstream commit SHAs.
