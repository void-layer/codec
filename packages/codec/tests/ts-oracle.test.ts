/**
 * Cross-implementation oracle test: the Rust codec (WASM) must produce the same
 * bytes as the DEPLOYED vl/app TypeScript codec.
 *
 * vectors/ts-oracle.json is captured from vl/app by
 * scripts/generate-ts-oracle.test.ts and is never regenerated from this crate.
 * See vectors/README.md.
 *
 * Per case:
 *   - encode:   Rust canonical bytes === TS canonical bytes
 *   - decode:   Rust decode(TS canonical bytes) deep-equals what the TS decoder yields
 *   - wire:     Rust wire decode(TS wire bytes) deep-equals the same value
 *               (wire bytes themselves depend on the brotli build, so only the
 *               canonical bytes are compared byte-for-byte)
 *
 * Cases listed in KNOWN_DIVERGENCES are expected to FAIL the encode comparison.
 * That is an explicit expected-failure: when the divergence is fixed the entry
 * must be deleted, and this test turns red until it is.
 */
import { describe, it, expect } from 'vitest'
import type { Invoice } from '@void-layer/types'
import { encodeInvoiceCanonical, decodeInvoiceCanonical } from '../pkg/void_layer_codec.js'
import { decodeInvoiceWire } from '../src/index.js'
import oracle from '../vectors/ts-oracle.json'
import { KNOWN_DIVERGENCES } from './ts-oracle-known-divergences.js'

const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex')
const fromHex = (h: string): Uint8Array => new Uint8Array(Buffer.from(h, 'hex'))

const cases = oracle.cases as unknown as Array<{
  id: string
  group: string
  invoice: Invoice
  decoded: Invoice
  canonical_hex: string
  wire_hex: string
}>

describe('ts-oracle: corpus shape', () => {
  it('has the expected groups and unique ids', () => {
    expect(oracle.case_count).toBe(cases.length)
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length)
    for (const group of ['v4', 'quantity', 'property']) {
      expect(
        cases.some((c) => c.group === group),
        `group ${group} is empty`,
      ).toBe(true)
    }
    for (const label of ['0.07', '19.99', '1.005', '0.1+0.2']) {
      expect(
        cases.some((c) => c.id === `quantity-${label}`),
        `missing quantity-${label}`,
      ).toBe(true)
    }
  })

  it('every KNOWN_DIVERGENCES key names a real case', () => {
    const ids = new Set(cases.map((c) => c.id))
    for (const id of Object.keys(KNOWN_DIVERGENCES)) {
      expect(ids.has(id), `KNOWN_DIVERGENCES has unknown id ${id}`).toBe(true)
    }
  })
})

describe('ts-oracle: encode (Rust === deployed TS)', () => {
  for (const c of cases) {
    const reason = KNOWN_DIVERGENCES[c.id]
    if (reason === undefined) {
      it(`encode:${c.id}`, () => {
        expect(toHex(encodeInvoiceCanonical(c.invoice))).toBe(c.canonical_hex)
      })
    } else {
      it(`encode:${c.id} [xfail ${reason.split(':')[0]}]`, () => {
        const rust = toHex(encodeInvoiceCanonical(c.invoice))
        expect(
          rust,
          `${c.id} now matches the TS oracle: the divergence is fixed, delete its KNOWN_DIVERGENCES entry`,
        ).not.toBe(c.canonical_hex)
      })
    }
  }
})

describe('ts-oracle: decode (Rust reads deployed TS bytes)', () => {
  for (const c of cases) {
    it(`decode:canonical:${c.id}`, () => {
      expect(decodeInvoiceCanonical(fromHex(c.canonical_hex))).toEqual(c.decoded)
    })
    it(`decode:wire:${c.id}`, async () => {
      expect(await decodeInvoiceWire(fromHex(c.wire_hex))).toEqual(c.decoded)
    })
  }
})
