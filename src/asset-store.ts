import { Context, Effect, Layer } from 'effect'

import { AssetStoreError } from './asset-store-error.ts'

export interface AssetPayload {
  bytes: Uint8Array
  ok: boolean
  status: number
}

export interface AssetStoreService {
  fetchAsset: (options: {
    method: string
    originUrl: string
    path: string
  }) => Effect.Effect<AssetPayload, AssetStoreError>
}

export class AssetStore extends Context.Service<AssetStore, AssetStoreService>()('tsukuyomi-wasm/AssetStore') {}

export const makeAssetsBindingLayer = (assets: Fetcher): Layer.Layer<AssetStore> =>
  Layer.succeed(AssetStore, {
    fetchAsset: ({ method, originUrl, path }) =>
      Effect.tryPromise({
        catch: () =>
          new AssetStoreError({
            message: 'Failed to fetch static asset',
            path,
          }),
        try: async () => {
          const targetUrl = new URL(path, originUrl)
          const response = await assets.fetch(targetUrl, { method })
          const buffer = await response.arrayBuffer()
          return {
            bytes: new Uint8Array(buffer),
            ok: response.ok,
            status: response.status,
          }
        },
      }),
  })
