import { generateIgnorePatterns } from '@totto2727/gitignore-patterns'
import applicationPreset from '@totto2727/oxlint/preset/application'
import { defineConfig } from 'vite-plus'

const gitignorePatterns = await generateIgnorePatterns(import.meta.dirname)

const sharedIgnorePatterns = [...gitignorePatterns, 'public/v/**/*.wasm', 'public/v/**/*.wasm.zst']

export default defineConfig({
  fmt: {
    arrowParens: 'always',
    experimentalSortImports: {
      ignoreCase: true,
      newlinesBetween: true,
      order: 'asc',
    },
    experimentalSortPackageJson: true,
    ignorePatterns: [...sharedIgnorePatterns, 'pnpm-lock.yaml', '.github/workflows/actions.lock', 'public/v/**/*.mjs'],
    jsxSingleQuote: true,
    printWidth: 120,
    proseWrap: 'preserve',
    semi: false,
    singleQuote: true,
  },
  lint: {
    ...applicationPreset,
    ignorePatterns: [...sharedIgnorePatterns, 'public/v/**/*.mjs'],
    options: { ...applicationPreset.options, typeCheck: true },
    overrides: [
      ...applicationPreset.overrides,
      {
        files: ['src/worker.ts'],
        rules: { 'import/no-default-export': 'off' },
      },
      {
        files: ['scripts/*.ts'],
        rules: {
          'rules/no-effect-provide': 'off',
          'rules/no-effect-runtime-run': 'off',
        },
      },
      {
        files: ['src/**/*.test.ts'],
        rules: {
          'rules/consistent-import-extension': 'off',
          'rules/no-effect-provide': 'off',
        },
      },
      {
        files: ['src/zstd.ts'],
        rules: {
          'node/no-sync': 'off',
          'rules/no-node-imports': 'off',
        },
      },
    ],
  },
  run: {
    tasks: {
      check: 'vp check',
      ci: { command: '', dependsOn: ['check', 'test'] },
      fix: 'vp check --fix',
      test: 'vp test run',
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
