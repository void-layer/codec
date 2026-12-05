/**
 * Golden-vector parity test — TS/JS surface.
 *
 * Proves both directions × both forms (canonical + wire) conform bit-exact
 * to the frozen vectors in vectors/v4-codec.json.
 *
 * Non-malformed vectors: canonical (sync) + wire (async) encode and decode.
 * Malformed decode-input: assert the thrown error contains a known substring
 *   that identifies the CodecError variant. The WASM layer surfaces errors as
 *   JS Error objects whose message matches the Rust #[error("...")] format string
 *   (e.g. "bad magic bytes" for BadMagic). The brotli-wasm node entry throws a raw
 *   string for decompression failures. Both paths are handled via ERROR_SUBSTRINGS.
 * Malformed encode-input (bigint-amount-over-u256): assert InvalidAmount on encode.
 */

import { describe, it, expect } from 'vitest'
import type { Invoice } from '@void-layer/types'
import {
  encodeInvoiceCanonical,
  decodeInvoiceCanonical,
  receiptHash,
} from '../pkg/void_layer_codec.js'
import { encodeInvoiceWire, decodeInvoiceWire } from '../src/index.js'
import vectors from '../vectors/v4-codec.json'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex')
}

function fromHex(hex: string): Uint8Array {
  return new Uint8Array(Buffer.from(hex, 'hex'))
}

/**
 * Maps CodecError variant names (as stored in expected_error) to a unique
 * substring of the actual thrown message. The WASM layer formats errors from
 * Rust's #[error("...")] strings; brotli-wasm throws a raw string for wire
 * decompression failures.
 *
 * These substrings are stable: they are part of the codec's public error
 * contract and changing them would be a breaking change.
 */
const ERROR_SUBSTRINGS: Record<string, string> = {
  BadMagic: 'bad magic',
  VarintOverflow: 'varint overflow',
  Truncated: 'truncated payload',
  ChecksumMismatch: 'checksum mismatch',
  CompressionFailed: 'decompress failed',
  InvalidAmount: 'invalid amount',
  UnsupportedVersion: 'unsupported version',
  DictionaryMismatch: 'dictionary mismatch',
  UnknownExtension: 'unknown extension',
  InvalidData: 'invalid data',
  SignatureInvalid: 'signature invalid',
}

function errorSubstring(expectedError: string): string {
  // expected_error may carry a payload, e.g. "UnknownExtension(26)": map by variant name.
  const variant = expectedError.split('(')[0]!
  const sub = ERROR_SUBSTRINGS[variant]
  if (!sub) throw new Error(`No error substring mapping for: ${expectedError}`)
  return sub
}

type AnyVector = (typeof vectors.vectors)[number]

// Non-malformed vectors have roundtrip:true, canonical_hex, wire_hex, and decoded.
// This type guard narrows the union so those fields are known to be string/non-null.
// `decoded` is narrowed to `Invoice` so the codec entry points are type-checked
// against the real schema; `network_id` is asserted valid at runtime below.
function isNonMalformed(v: AnyVector): v is AnyVector & {
  canonical_hex: string
  wire_hex: string
  decoded: Invoice
} {
  return (
    'roundtrip' in v &&
    (v as { roundtrip?: unknown }).roundtrip === true &&
    typeof (v as { canonical_hex?: unknown }).canonical_hex === 'string' &&
    typeof (v as { wire_hex?: unknown }).wire_hex === 'string' &&
    (v as { decoded?: unknown }).decoded != null
  )
}

/** Valid EVM chain IDs the v1 schema supports (mirrors `ChainId`). */
const VALID_CHAIN_IDS = new Set([1, 8453, 42161, 10, 137])

const nonMalformed = vectors.vectors.filter(isNonMalformed)

// ---------------------------------------------------------------------------
// Vector classification — every vector must be claimed by a test category.
// The diagnostic of a malformed vector may carry a free-text suffix after the
// category ("malformed:canonical — ..."), so match on the prefix.
// ---------------------------------------------------------------------------

type Category =
  'roundtrip' | 'malformed:canonical' | 'malformed:wire' | 'malformed:encode-input' | 'decode-only'

function categorize(v: AnyVector): Category | null {
  const diagnostic = (v as { diagnostic?: unknown }).diagnostic
  if (typeof diagnostic === 'string' && diagnostic.startsWith('malformed:')) {
    for (const c of ['malformed:canonical', 'malformed:wire', 'malformed:encode-input'] as const) {
      if (diagnostic.startsWith(c)) return c
    }
    return null
  }
  if ((v as { roundtrip?: unknown }).roundtrip === false) return 'decode-only'
  return isNonMalformed(v) ? 'roundtrip' : null
}

describe('golden-vector classification', () => {
  it('vector names are unique', () => {
    // append-only file: historical duplicate kept, see review card B2
    const knownDuplicates = new Set(['malformed-unknown-content-tag'])
    const names = vectors.vectors.map((v) => v.name).filter((n) => !knownDuplicates.has(n))
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
  })

  it('every vector is claimed by exactly one test category', () => {
    const unclaimed = vectors.vectors.filter((v) => categorize(v) === null).map((v) => v.name)
    expect(unclaimed).toEqual([])
  })

  it('no test category is empty', () => {
    const seen = new Set(vectors.vectors.map(categorize))
    for (const c of [
      'roundtrip',
      'malformed:canonical',
      'malformed:wire',
      'malformed:encode-input',
      'decode-only',
    ]) {
      expect(seen.has(c as Category), `category ${c} matched no vector`).toBe(true)
    }
  })
})

// ---------------------------------------------------------------------------
// Schema sanity — every non-malformed vector's network_id must be a valid ChainId
// ---------------------------------------------------------------------------

describe('golden-vector schema sanity', () => {
  for (const v of nonMalformed) {
    it(`network_id is a valid ChainId: ${v.name}`, () => {
      expect(VALID_CHAIN_IDS.has(v.decoded.network_id)).toBe(true)
    })
  }
})

// ---------------------------------------------------------------------------
// Non-malformed vectors — canonical (sync) + wire (async) both directions
// ---------------------------------------------------------------------------

describe('golden-vector parity: canonical (sync)', () => {
  for (const v of nonMalformed) {
    it(`encode:canonical:${v.name}`, () => {
      const encoded = encodeInvoiceCanonical(v.decoded)
      expect(toHex(encoded)).toBe(v.canonical_hex)
    })

    it(`decode:canonical:${v.name}`, () => {
      const decoded = decodeInvoiceCanonical(fromHex(v.canonical_hex))
      expect(decoded).toEqual(v.decoded)
    })
  }
})

describe('golden-vector parity: wire (async)', () => {
  for (const v of nonMalformed) {
    it(`encode:wire:${v.name}`, async () => {
      const encoded = await encodeInvoiceWire(v.decoded)
      expect(toHex(encoded)).toBe(v.wire_hex)
    })

    it(`decode:wire:${v.name}`, async () => {
      const decoded = await decodeInvoiceWire(fromHex(v.wire_hex))
      expect(decoded).toEqual(v.decoded)
    })

    // For uncompressed-fallback vectors (wire == canonical), verify that the
    // COMPRESSED_FLAG bit is clear. This exercises the structural invariant
    // separately from value comparison so the shim's brotli-fallback path is
    // distinguishable from the compressed path.
    if (v.wire_hex === v.canonical_hex) {
      it(`wire:uncompressed-flag-clear:${v.name}`, () => {
        const wire = fromHex(v.wire_hex)
        expect(wire[1]! & 0x80).toBe(0)
      })
    }
  }
})

// ---------------------------------------------------------------------------
// receipt_hash_hex golden vectors — vectors that carry a receipt_hash_hex field
// ---------------------------------------------------------------------------

type VectorWithReceiptHash = (typeof vectors.vectors)[number] & {
  canonical_hex: string
  receipt_hash_hex: string
}

const receiptHashVectors = vectors.vectors.filter(
  (v): v is VectorWithReceiptHash =>
    typeof (v as { canonical_hex?: unknown }).canonical_hex === 'string' &&
    typeof (v as { receipt_hash_hex?: unknown }).receipt_hash_hex === 'string',
)

describe('golden-vector parity: receipt_hash_hex', () => {
  for (const v of receiptHashVectors) {
    it(`receiptHash:${v.name}`, () => {
      const canonical = fromHex(v.canonical_hex)
      const hash = receiptHash(canonical)
      expect(toHex(hash)).toBe(v.receipt_hash_hex)
    })
  }
})

// ---------------------------------------------------------------------------
// Malformed decode-input vectors — expect error containing known substring
// ---------------------------------------------------------------------------

/**
 * Malformed vectors whose declared `expected_error` is NOT what the decoder
 * produces. They were excluded from every run until the category filter was
 * fixed, so the mismatch went unnoticed. They still must be rejected, so they are
 * asserted against the error actually observed, with the reason recorded here.
 * v4-codec.json is append-only, so correcting or replacing them needs an owner
 * decision (review card B2, "Needs owner").
 */
// TODO(P1-1): add a real overlong-varint vector
const STALE_MALFORMED: Record<string, { actualSubstring: string; why: string }> = {
  // Real cause: bytes `56 01 80 00` — the TLV count is the single byte 0x80 (128 > MAX_TLV_COUNT),
  // so the vector never reaches a varint and does not test non-canonical varints.
  'malformed-non-canonical-varint': {
    actualSubstring: 'payload overflow',
    why: 'count byte 0x80 is read as 128, not as a varint',
  },
  // Real cause: tag 39 is ODD, so since the BOLT-12 odd/even change it is ignored, not rejected
  // (see decode_unknown_odd_tag_ignored); the vector also has a stale domain separator.
  // The correctly targeted case is 'malformed-unknown-even-content-tag'.
  'malformed-unknown-content-tag': {
    actualSubstring: 'checksum mismatch',
    why: 'odd tag 39 is ignored by design; the domain separator no longer matches',
  },
}

describe('golden-vector parity: malformed decode-input', () => {
  // Vectors with diagnostic "malformed:canonical" — decode via canonical
  const malformedCanonical = vectors.vectors.filter(
    (v): v is AnyVector & { canonical_hex: string; expected_error: string } =>
      categorize(v) === 'malformed:canonical' &&
      typeof (v as { canonical_hex?: unknown }).canonical_hex === 'string' &&
      typeof (v as { expected_error?: unknown }).expected_error === 'string',
  )

  for (const v of malformedCanonical) {
    const stale = STALE_MALFORMED[v.name]
    const sub = stale?.actualSubstring ?? errorSubstring(v.expected_error)
    it(`malformed:canonical:${v.name} throws containing "${sub}"${stale ? ' [stale expected_error]' : ''}`, () => {
      expect(() => decodeInvoiceCanonical(fromHex(v.canonical_hex))).toThrow(sub)
    })
  }

  // Vectors with diagnostic "malformed:wire" — decode via wire.
  // brotli-wasm node entry throws a raw string on decompress failure,
  // so we catch manually and assert on String(thrown).
  const malformedWire = vectors.vectors.filter(
    (v): v is AnyVector & { wire_hex: string; expected_error: string } =>
      categorize(v) === 'malformed:wire' &&
      typeof (v as { wire_hex?: unknown }).wire_hex === 'string' &&
      typeof (v as { expected_error?: unknown }).expected_error === 'string',
  )

  for (const v of malformedWire) {
    const sub = errorSubstring(v.expected_error)
    it(`malformed:wire:${v.name} throws containing "${sub}"`, async () => {
      let thrown: unknown
      try {
        await decodeInvoiceWire(fromHex(v.wire_hex))
      } catch (e) {
        thrown = e
      }
      expect(thrown).toBeDefined()
      // brotli-wasm node entry throws a raw string, not an Error object.
      // String(thrown) works for both Error.message and raw string throws.
      expect(String(thrown)).toContain(sub)
    })
  }
})

// ---------------------------------------------------------------------------
// Malformed encode-input vector — bigint-amount-over-u256 → InvalidAmount
// ---------------------------------------------------------------------------

describe('golden-vector parity: malformed encode-input', () => {
  const encodeInputMalformed = vectors.vectors.filter(
    (
      v,
    ): v is AnyVector & {
      decoded: NonNullable<AnyVector['decoded']>
      expected_error: string
    } =>
      categorize(v) === 'malformed:encode-input' &&
      (v as { decoded?: unknown }).decoded != null &&
      typeof (v as { expected_error?: unknown }).expected_error === 'string',
  )

  for (const v of encodeInputMalformed) {
    const sub = errorSubstring(v.expected_error)
    it(`malformed:encode-input:${v.name} throws containing "${sub}"`, () => {
      expect(() => encodeInvoiceCanonical(v.decoded)).toThrow(sub)
    })
  }
})

// ---------------------------------------------------------------------------
// Decode-only forward-compat fixtures (roundtrip: false) — the encoder never
// emits these bytes, so only the decoder is exercised.
// ---------------------------------------------------------------------------

describe('golden-vector parity: decode-only', () => {
  const decodeOnly = vectors.vectors.filter((v) => categorize(v) === 'decode-only') as Array<
    AnyVector & {
      canonical_hex: string
      wire_hex: string
      decoded: Invoice | null
      expected_error?: string
    }
  >

  for (const v of decodeOnly) {
    if (typeof v.expected_error === 'string') {
      const sub = errorSubstring(v.expected_error)
      it(`decode-only:${v.name} rejects with "${sub}"`, () => {
        expect(() => decodeInvoiceCanonical(fromHex(v.canonical_hex))).toThrow(sub)
      })
    } else {
      it(`decode-only:${v.name} decodes to the expected invoice`, async () => {
        expect(decodeInvoiceCanonical(fromHex(v.canonical_hex))).toEqual(v.decoded)
        expect(await decodeInvoiceWire(fromHex(v.wire_hex))).toEqual(v.decoded)
      })
    }
  }
})
