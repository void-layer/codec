/**
 * One-shot oracle freeze writer.
 *
 * Rewrites vectors/v4-codec.json with provenance headers and the current
 * codec's derived bytes. Run ONLY when making a deliberate, reviewed update
 * to the frozen oracle (e.g. adding a new TLV type, new dict code).
 *
 * Usage (from packages/codec root):
 *   FREEZE_GATE_WRITE=1 pnpm exec vitest run scripts/run-freeze-write.test.ts --config scripts/check-vectors.config.ts
 *
 * After running, verify with:
 *   pnpm check-vectors
 *
 * Requires maintainer review before merging any oracle update.
 */
import { test, expect } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runWrite } from './check-vectors.js'

test('runWrite is append-only: keeps decode_* entries and refuses to change existing bytes', async () => {
  const src = path.resolve(import.meta.dirname, '../vectors/v4-codec.json')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freeze-write-'))
  const tmp = path.join(dir, 'v4-codec.json')
  const original = fs.readFileSync(src, 'utf-8')
  const parsed = JSON.parse(original) as { vectors: { name: string; canonical_hex?: string }[] }

  // Drop a scenario vector: it must be re-appended, everything else untouched.
  const dropped = parsed.vectors.filter((v) => v.name !== 'chain-ethereum')
  fs.writeFileSync(tmp, JSON.stringify({ ...parsed, vectors: dropped }, null, 2) + '\n')
  await runWrite(tmp)
  const after = JSON.parse(fs.readFileSync(tmp, 'utf-8')) as typeof parsed
  expect(after.vectors.length).toBe(parsed.vectors.length)
  expect(after.vectors.filter((v) => v.name.startsWith('decode_')).length).toBe(
    parsed.vectors.filter((v) => v.name.startsWith('decode_')).length,
  )

  // Corrupt an existing entry's bytes: must throw and leave the file as-is.
  const corrupted = structuredClone(parsed)
  const target = corrupted.vectors.find((v) => v.name === 'chain-ethereum')!
  target.canonical_hex = '00' + target.canonical_hex!.slice(2)
  fs.writeFileSync(tmp, JSON.stringify(corrupted, null, 2) + '\n')
  const before = fs.readFileSync(tmp, 'utf-8')
  await expect(runWrite(tmp)).rejects.toThrow(/append-only/)
  expect(fs.readFileSync(tmp, 'utf-8')).toBe(before)
  fs.rmSync(dir, { recursive: true, force: true })
}, 120_000)

test(
  'freeze-write: stamp v4-codec.json with provenance headers',
  async () => {
    if (!process.env['FREEZE_GATE_WRITE']) {
      console.log(
        '[freeze-write] Skipped — set FREEZE_GATE_WRITE=1 to actually write the oracle',
      )
      return
    }
    await runWrite()
    console.log('[freeze-write] Oracle written successfully')
  },
  120_000,
)
