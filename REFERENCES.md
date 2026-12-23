# External References & Exact Commit Hashes

Recorded on `2026-12-22`.

Whenever an external repository, runtime, or toolchain is referenced in `totto2727-org/tsukuyomi-wasm`, record its exact 40-character Git commit SHA here.

| Repository                         | URL                                                 | Ref / Version                         | Exact Commit SHA                           | Where Referenced                                                              |
| ---------------------------------- | --------------------------------------------------- | ------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------- |
| `totto2727-org/tsukuyomi-lang`     | https://github.com/totto2727-org/tsukuyomi-lang     | `main` (`v0.2.0` seed)                | `20f69a205b5eb6a4bbd3bf6ce651b5372adf3bae` | Source compiler commit for `public/v/0.2.0/tky.wasm`                          |
| `totto2727-org/tsukuyomi-lang`     | https://github.com/totto2727-org/tsukuyomi-lang     | `main` (`v0.3.0` seed)                | `05437d009d374eb6a411f78d9e65baa6539ea3b0` | Source compiler commit for `public/v/0.3.0/tky.wasm`                          |
| `totto2727-org/tsukuyomi-lang`     | https://github.com/totto2727-org/tsukuyomi-lang     | `main` (seed)                         | `c67cf0f75a8d680731f608ce5720a7ac21a860cd` | Source commit for `public/v/0.3.0-seed.c67cf0f75a8d/tky.wasm`                 |
| `totto2727-org/oxlint-docs`        | https://github.com/totto2727-org/oxlint-docs        | `main`                                | `8a6a3e61bc55306d975ca5c793a9629c62a12fb5` | Prior reference for Workers distribution & static asset layout                |
| `totto2727-org/infra`              | https://github.com/totto2727-org/infra              | `main` (PR #71)                       | `29290b6cd00c9a005b2c5ea42c3234d86dbe31cd` | GitHub repository registration, ruleset, and Cloudflare ownership boundary    |
| `totto2727-org/workspace`          | https://github.com/totto2727-org/workspace          | `main` (PR #51)                       | `3bb4cd300221942e28eec31bc93a012bf221895c` | Workspace Repository Map registration (`toolchain/tsukuyomi-wasm/`)           |
| `WebAssembly/binaryen`             | https://github.com/WebAssembly/binaryen             | tag `version_129`                     | `d0e2be9edd0052e487dde1d8d85d10f1338af584` | Nix `binaryen 129` `wasm-opt -O3` optimizer used on `tky.wasm`                |
| `WebAssembly/binaryen`             | https://github.com/WebAssembly/binaryen             | tag `version_133`                     | `fba5005a132d85d578be5bd010e0487ed8e2ce3e` | Nix `binaryen 133` `wasm-opt -O3` optimizer used on `v0.3.0` `tky.wasm`       |
| `NixOS/nixpkgs`                    | https://github.com/NixOS/nixpkgs                    | `tsukuyomi` `flake.lock`              | `048a61b1bf7f1d58f3103da0f7f4b2da8e5c261c` | Pinned Nixpkgs providing `binaryen 129` and `wasm-tools 1.249.0`              |
| `NixOS/nixpkgs`                    | https://github.com/NixOS/nixpkgs                    | `tsukuyomi` `flake.lock`              | `2786a2a72088ecf32aea5b3ec52099e6a7cff78f` | Pinned Nixpkgs providing `binaryen 133` for `v0.3.0`                          |
| `totto2727-org/monorepo`           | https://github.com/totto2727-org/monorepo           | `main`                                | `861558b6b4e6d636e67ad5c8827c7bf5f6fd3afe` | Shared `.github/actions/setup-typescript` composite action                    |
| `totto2727-org/oxlint`             | https://github.com/totto2727-org/oxlint             | `@totto2727/oxlint@0.14.0`            | `2175605dc51ff8245ef376d0d083d2fd2697f21b` | `@totto2727/oxlint/preset/application` lint preset                            |
| `totto2727-org/gitignore-patterns` | https://github.com/totto2727-org/gitignore-patterns | `@totto2727/gitignore-patterns@0.1.0` | `e1691bb4975abc3e6ca8fa10b22675ff5c0466a4` | `generateIgnorePatterns` integration in `vite.config.ts`                      |
| `github/gh-actions-lock`           | https://github.com/github/gh-actions-lock           | tag `verify/v0.5.1`                   | `5fa07d19c267d19e29f4341f10fdf7f516375038` | `.github/workflows/verify-lockfile.yaml` and `.github/workflows/actions.lock` |
