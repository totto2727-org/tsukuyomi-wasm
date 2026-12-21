import manifestData from '#public/manifest.json' with { type: 'json' }

import { computeTextDigest } from './digest.ts'
import { createWorkerWebHandler } from './handler.ts'
import { jsonIndentSpaces } from './http-constants.ts'

export interface Env {
  ASSETS: Fetcher
}

const manifestJsonRaw = `${JSON.stringify(manifestData, undefined, jsonIndentSpaces)}\n`
const manifestSha256 = computeTextDigest(manifestJsonRaw).sha256

const worker = {
  fetch: async (request: Request, env: Env): Promise<Response> => {
    const webHandler = createWorkerWebHandler({
      assets: env.ASSETS,
      manifestJsonRaw,
      manifestSha256,
    })
    try {
      return await webHandler.handler(request)
    } finally {
      await webHandler.dispose()
    }
  },
}

export default worker
