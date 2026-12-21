import { NodeRuntime, NodeServices } from '@effect/platform-node'
import { Console, Effect, Option, Path, Predicate, Record, String } from 'effect'

import { defaultBaseUrl, defaultSourceRepository } from '#src/http-constants.ts'
import { registerVersion, RegisterVersionError } from '#src/register-version.ts'
import type { RegisterVersionInput } from '#src/register-version.ts'

const pairStep = 2
const valueOffset = 1
const argvSliceStart = 2

const parseFlagPairs = (args: string[], index: number, acc: Record<string, string>): Record<string, string> => {
  if (index >= args.length) {
    return acc
  }
  const flag = args[index]
  const value = args[index + valueOffset]
  if (Predicate.isNullish(flag) || !String.startsWith('--')(flag) || Predicate.isNullish(value)) {
    return acc
  }
  return parseFlagPairs(args, index + pairStep, { ...acc, [flag]: value })
}

const requireFlag = (flags: Record<string, string>, name: string): Effect.Effect<string, RegisterVersionError> => {
  const value = Record.get(flags, name)
  return Option.match(value, {
    onNone: () => Effect.fail(new RegisterVersionError({ message: `Missing required flag ${name}` })),
    onSome: (resolved) => Effect.succeed(resolved),
  })
}

const parseCliInput = (args: string[]): Effect.Effect<RegisterVersionInput, RegisterVersionError, Path.Path> =>
  Effect.gen(function* () {
    const flags = parseFlagPairs(args, 0, Record.empty())
    const pathService = yield* Path.Path
    const version = yield* requireFlag(flags, '--version')
    const wasmPath = yield* requireFlag(flags, '--wasm')
    const sourceCommit = yield* requireFlag(flags, '--commit')
    const optimizer = yield* requireFlag(flags, '--optimizer')
    const target = Option.getOrElse(Record.get(flags, '--target'), () => 'wasm-core')
    const publicDir = pathService.resolve(Option.getOrElse(Record.get(flags, '--public-dir'), () => 'public'))
    const baseUrl = Option.getOrElse(Record.get(flags, '--base-url'), () => defaultBaseUrl)
    const sourceRepository = Option.getOrElse(Record.get(flags, '--source-repo'), () => defaultSourceRepository)
    const customLoaderPath = Option.getOrUndefined(Record.get(flags, '--loader'))
    const setLatest = Option.getOrUndefined(Record.get(flags, '--set-latest')) !== 'false'
    return {
      baseUrl,
      customLoaderPath,
      optimizer,
      publicDir,
      setLatest,
      sourceCommit,
      sourceRepository,
      target,
      version,
      wasmPath: pathService.resolve(wasmPath),
    }
  })

const program = Effect.gen(function* () {
  const input = yield* parseCliInput(process.argv.slice(argvSliceStart))
  const entry = yield* registerVersion(input)
  yield* Console.log(JSON.stringify(entry, undefined, pairStep))
}).pipe(Effect.provide(NodeServices.layer))

NodeRuntime.runMain(program)
