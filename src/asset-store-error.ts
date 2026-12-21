import { Data } from 'effect'

export class AssetStoreError extends Data.TaggedError('AssetStoreError')<{
  message: string
  path: string
}> {}
