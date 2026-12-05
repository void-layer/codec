/**
 * Vitest config for the TS-oracle generator (scripts/generate-ts-oracle.test.ts).
 *
 * Imports the DEPLOYED vl/app codec sources through an `@/` alias. Point
 * VOIDPAY_SRC at the `src` directory of a vl/app checkout of the release tag
 * recorded in vectors/ts-oracle.json (see vectors/README.md). The checkout needs
 * its dependencies installed (@noble/hashes, viem, brotli-wasm).
 *
 * LOCAL-ONLY: never run in CI. CI only reads the frozen vectors/ts-oracle.json.
 */
import { defineConfig } from 'vitest/config'
import wasm from 'vite-plugin-wasm'
import topLevelAwait from 'vite-plugin-top-level-await'
import { createRequire } from 'node:module'
import * as path from 'node:path'

const require = createRequire(import.meta.url)

const voidpaySrc = process.env['VOIDPAY_SRC']
if (!voidpaySrc) throw new Error('VOIDPAY_SRC must be set to the absolute path of voidpay/src')
const VOIDPAY_SRC = path.resolve(voidpaySrc)

export default defineConfig({
  plugins: [wasm(), topLevelAwait()],
  test: {
    environment: 'node',
    include: ['scripts/generate-ts-oracle.test.ts'],
    coverage: { enabled: false },
  },
  // vl/app tsconfig files are irrelevant for transpiling and may be absent from a sparse checkout.
  esbuild: { tsconfigRaw: '{}' },
  server: { fs: { strict: false } },
  resolve: {
    alias: {
      'brotli-wasm': require.resolve('brotli-wasm'),
      '@': VOIDPAY_SRC,
    },
  },
})
