# Golden Vectors — `vectors/v4-codec.json`

> **Append-only forever.** Once a vector is committed, its `name`, `canonical_hex`,
> and `wire_hex` are immutable. The only permitted change is adding new vectors at
> the end of the array. Amending an existing vector is a Constitution IV violation.

---

## Purpose

Golden vectors are the wire-format regression suite for `@void-layer/codec`. They
serve three functions:

1. **Byte-stable reference** — any future codec implementation (Rust, TS, Python,
   Go) must produce identical `canonical_hex` bytes for the same `decoded` input.
2. **Parity gate** — the `vector-parity` CI job (T-P2-13) loads `v4-codec.json`
   and asserts both directions × both forms (canonical + wire) in Rust and TS.
   `v4-codec.json` is derived from the Rust build, so it only proves the codec did
   not change. Equality with the deployed TS codec is proven by the separate
   `vectors/ts-oracle.json` (see [Tier 0](#tier-0--vectorsts-oraclejson-captured-from-deployed-ts)).
3. **Perpetuity proof** — URLs generated today must decode correctly in any future
   version. The vectors are the machine-readable proof of that contract.

---

## Schema (`schema_version: 1`)

### Non-malformed vector

```jsonc
{
  "name": "minimal-single-tlv",           // stable identifier, kebab-case
  "canonical_hex": "5601...",             // hex of encodeInvoiceCanonical output
  "wire_hex": "5601...",                  // hex of encodeInvoiceWire output
  "decoded": { ... },                     // the Invoice object (source of truth)
  "roundtrip": true,                      // decode(encode(decoded)) === decoded
  "diagnostic": "..."                     // human-readable note
}
```

`wire_hex` is Brotli-compressed (VERSION byte has `0x80` set) when Brotli reduces
the payload size. For small invoices Brotli expands, so `wire_hex === canonical_hex`
and the `COMPRESSED_FLAG` is NOT set — per C4 amendment (2026-05-20). Both fields
are always present regardless.

### Malformed vector — decode-input subtype

```jsonc
{
  "name": "malformed-bad-magic",
  "canonical_hex": "ff01...",        // OR wire_hex — whichever layer the error targets
  "diagnostic": "malformed:canonical",  // or "malformed:wire"
  "expected_error": "BadMagic"
}
```

Decode-input malformed vectors carry one hex field (`canonical_hex` or `wire_hex`)
and no `decoded` field. Feed the bytes to the decoder; assert the named error variant.

### Malformed vector — encode-input subtype

```jsonc
{
  "name": "bigint-amount-over-u256",
  "decoded": { "total": "115792...", ... },  // full Invoice
  "diagnostic": "malformed:encode-input",
  "expected_error": "InvalidAmount"
}
```

Encode-input malformed vectors carry a `decoded` Invoice and no hex fields. The error
fires at encode time — no bytes are produced. Construct the Invoice from `decoded` and
assert that `encodeInvoiceCanonical` throws the named error variant.

`diagnostic` prefix summary:
- `malformed:canonical` — decode `canonical_hex` → expect error
- `malformed:wire` — decode `wire_hex` → expect error
- `malformed:encode-input` — encode `decoded` Invoice → expect error

---

## Starter Set (v4-codec.json, schema_version=1)

37 vectors: 23 round-trip, 10 malformed, 4 decode-only forward-compat fixtures
(`decode_*`, `roundtrip: false`). The table below lists the original 27; the demo
invoices and `decode_*` fixtures were appended after it. Last extended 2026-05-22 with
5 unicode coverage vectors and 4 malformed vectors anchoring the v1 decoder strictness
invariants (Tranche B hardening — see
[../../../SECURITY.md#decoder-strictness-invariants-v1](../../../SECURITY.md#decoder-strictness-invariants-v1)).

`malformed-non-canonical-varint` and `malformed-unknown-content-tag` do not fail for
the reason in their `expected_error`; `tests/parity.test.ts` asserts the error actually
produced (`STALE_MALFORMED`). The JSON holds 38 entries: `malformed-unknown-content-tag`
appears twice (frozen duplicate, allowlisted) and is counted once above.
`malformed-unknown-even-content-tag` (appended last) is the same payload with an EVEN
unknown tag 254 (`fe`, experimental range 128-255, never allocated), expected
`UnknownExtension`.

| # | Name | Category | wire compressed |
|---|------|----------|----------------|
| 1 | `minimal-single-tlv` | Minimal | false |
| 2 | `chain-ethereum` | Chain selector | false |
| 3 | `chain-base` | Chain selector | false |
| 4 | `chain-arbitrum` | Chain selector | false |
| 5 | `chain-optimism` | Chain selector | false |
| 6 | `chain-polygon` | Chain selector | false |
| 7 | `bigint-amount-zero` | BigInt edge | false |
| 8 | `bigint-amount-one` | BigInt edge | false |
| 9 | `bigint-amount-uint256-max` | BigInt edge | **true** |
| 10 | `bigint-amount-over-u256` | BigInt edge (malformed, InvalidAmount) | — |
| 11 | `malformed-checksum-mismatch` | Malformed (ChecksumMismatch) | — |
| 12 | `malformed-varint-overflow` | Malformed (VarintOverflow) | — |
| 13 | `extension-magic-dust` | Extension | **true** |
| 14 | `extension-og-param` | Extension | **true** |
| 15 | `extension-sub-invoice-chain` | Extension | false |
| 16 | `unicode-cyrillic` | Unicode coverage | **true** |
| 17 | `unicode-cjk` | Unicode coverage | false |
| 18 | `unicode-emoji` | Unicode coverage | false |
| 19 | `unicode-rtl` | Unicode coverage | **true** |
| 20 | `unicode-mixed` | Unicode coverage | **true** |
| 21 | `malformed-corrupted-brotli` | Malformed (CompressionFailed) | **true** |
| 22 | `malformed-oversize` | Malformed (Truncated) | — |
| 23 | `malformed-bad-magic` | Malformed (BadMagic) | — |
| 24 | `malformed-duplicate-tlv-tag` | Malformed (InvalidData) | — |
| 25 | `malformed-non-canonical-varint` | Malformed (Truncated) | — |
| 26 | `malformed-unknown-content-tag` | Malformed (UnknownExtension) | — |
| 27 | `malformed-unknown-content-tag` | Malformed (UnknownExtension) | — |
| 28 | `demo-landing-eth-001` | Landing demo | **true** |
| 29 | `demo-landing-base-002` | Landing demo | **true** |
| 30 | `demo-landing-arb-003` | Landing demo | **true** |
| 31 | `demo-landing-op-004` | Landing demo | **true** |
| 32 | `demo-landing-poly-005` | Landing demo | **true** |
| 33 | `demo-video-base-treasury-006` | Video demo | false |
| 34 | `decode_unknown_odd_tag_in_full_invoice` | Forward-compat (unknown odd tag ignored) | false |
| 35 | `decode_unknown_odd_tag_ignored` | Forward-compat (unknown odd tag ignored) | false |
| 36 | `decode_unknown_even_tag_rejected` | Forward-compat (unknown even tag rejected) | false |
| 37 | `decode_non_monotone_rejected` | Strict-monotone (rejected) | false |

**Changes from initial 16-vector set (C9 amendment, 2026-05-20)**:
- `bigint-amount-u128-max` replaced by `bigint-amount-uint256-max` (U256::MAX =
  `115792089237316195423570985008687907853269984665640564039457584007913129639935`).
  After U256 widening this encodes successfully (roundtrip=true, wire compressed).
- `bigint-amount-over-u256` added: amount = 2^256, encode rejects with `InvalidAmount`.
  No canonical_hex field — error fires at encode time, no bytes produced.

**Changes from 17-vector set (T-P2-12 follow-up, Kai decision 2026-05-20)**:
- `malformed-varint-overflow` corrected: the previous hex (`56 01 01 18 0x26 38×0x80`)
  was misidentified — the codec hits `ChecksumMismatch` before any varint overflow path.
  The old hex is preserved as `malformed-checksum-mismatch` (new name, same bytes).
- New `malformed-varint-overflow` added: hex = `56 01 01 18` + 37×`0x80`. The LENGTH
  field of the first TLV record is 37 continuation bytes with no terminal byte. The
  varint decoder fires `VarintOverflow` at `bytes_read == MAX_BYTES (37)` before the
  checksum stage. Empirically confirmed on both WASM and Rust surfaces.

**Later additions** (numbers refer to the table above):
- Unicode coverage vectors (#16-20) close the gap left by the original ASCII-only set: multi-byte UTF-8 paths through TLV length encoding, dict reverse-lookup, and Brotli on high-entropy non-Latin text.
- Decoder strictness anchors: `malformed-duplicate-tlv-tag` (#24, two `TLV_TOTAL` records, `InvalidData("duplicate TLV tag")`, raised inside `read_tlv_stream` before `verify_domain_separator`), `malformed-non-canonical-varint` (#25) and `malformed-unknown-content-tag` (#26 and #27, see the note below). Malformed vectors carry a *valid* domain separator computed over the malformed content, otherwise the decoder hits `ChecksumMismatch` before reaching the strictness guard.
- Demo vectors (#28-33) and forward-compat vectors (#34-37): `decode_unknown_odd_tag_ignored` and `decode_unknown_odd_tag_in_full_invoice` (unknown odd tag 39 is ignored), `decode_unknown_even_tag_rejected` (unknown even tag 26 gives `UnknownExtension(26)`), `decode_non_monotone_rejected` (tags out of order give `InvalidData("non-monotone TLV stream")`).

Note: the vector name `malformed-unknown-content-tag` appears twice (#26 and #27). The file is append-only, so the duplicate is documented here rather than fixed.

**Why some vectors are uncompressed**: the T-P2-0a Brotli spike measured that
payloads under ~180 bytes expand under Brotli q11. All single-item minimal invoices
fall below this threshold. The `bigint-amount-uint256-max`, `extension-magic-dust`,
and `extension-og-param` vectors are compressed due to larger payloads. Unicode
vectors vary: high-entropy / non-Latin text exercises both the fallback and
compressed paths depending on the field content and length.

---

## Tier 0 — `vectors/ts-oracle.json` (captured from deployed TS)

The only fixture that is not produced by this crate. Cases are encoded by the deployed
vl/app TS codec and compared with the Rust output byte for byte
(`tests/ts-oracle.test.ts`, run by the `ts-rust-parity` CI job and `pnpm test`). Known gaps
are listed in `tests/ts-oracle-known-divergences.ts` and asserted to still fail. How it
is generated and regenerated: [../vectors/README.md](../vectors/README.md).

---

## Tier 2 — `vectors/corpus.json` (regenerable, property-checked)

The golden vectors above are the **frozen** byte-exact regression contract (Tier 1).
Sitting alongside is **`vectors/corpus.json`** — 54 parametric entries forming the
property-checked Tier 2:

- **Generator**: `scripts/generate-corpus.ts` (deterministic — fixed timestamps,
  seeded PRNG → re-running produces a byte-identical file).
- **Sampling**: curated cross-product across {chain × fill-level × language ×
  amount-edge}, capped at 54 to avoid 5×3×6×5=450 explosion.
- **Tests** (`tests/compression.test.ts`): every entry must (a) roundtrip through
  `decodeInvoiceWire`, (b) satisfy `wire_len ≤ canonical_len` (shim fallback
  invariant), (c) strictly `wire_len < canonical_len` when `compressed=true`,
  (d) fit the 2000-byte URL cap after base64url for medium/full-fill shapes.
- **Rust mirror**: `tests/corpus.rs` runs canonical roundtrip on the same corpus.

Why two tiers: Tier 1 proves "the codec emits **exactly** these bytes" (breaking-
change detector). Tier 2 proves "for **any** honest invoice, properties hold"
(logic-regression detector). Mixing them would either freeze parametric noise
forever or lose the breaking-change anchor.

---

## Append-Only Rule

Adding new vectors (at the end of the array) is always safe.

The following operations are FORBIDDEN:
- Changing `name`, `canonical_hex`, or `wire_hex` of any existing vector
- Reordering vectors
- Removing vectors
- Changing `schema_version` (a new schema gets a new file, e.g. `v4-codec-v2.json`)

If you need to correct a vector that has never been published in an npm release,
open a PR, reference the Kai decision that approves the correction, and include a
`BREAKING` note in the changeset.

---

## Regenerating

The generator is `scripts/generate-vectors.ts`. It imports from `pkg-node/`
(nodejs-target WASM build) and mirrors the `src/wire.ts` shim wire logic.

```bash
# From packages/codec root:
pnpm build:nodejs      # rebuild pkg-node/ if Rust changed
pnpm generate-vectors  # runs scripts/run-generate-vectors.test.ts via dedicated config
```

`pnpm test` intentionally excludes `scripts/**` — regeneration is always explicit.

Regeneration replaces the file. Diff the output carefully before committing —
any change to an existing vector's hex fields is a perpetuity violation.

---

## CodecError variants (expected_error values)

| Variant | Trigger |
|---------|---------|
| `BadMagic` | First byte is not `0x56` |
| `UnsupportedVersion` | Version byte signals an unknown codec version |
| `VarintOverflow` | LEB128 continuation bytes exceed `MAX_BYTES = 37` |
| `Truncated` | Buffer ends before a TLV value is fully read, or `tlv_count` mismatches actual records |
| `InvalidData` | Invalid UTF-8 in a string field; **duplicate TLV tag** (Tranche B C-1, anchored by `malformed-duplicate-tlv-tag`); **non-canonical LEB128 varint** (Tranche B C-3); compressed flag set on a canonical-decode input |
| `UnknownExtension` | **Unknown even TLV tag in a v1 payload** (anchored by `decode_unknown_even_tag_rejected`; unknown odd tags are ignored, see `decode_unknown_odd_tag_ignored`); or unknown dict code for chain / currency / token |
| `ChecksumMismatch` | Domain separator validation failed, or salt length ≠ 16 (Tranche B C-5) |
| `CompressionFailed` | Brotli decompression error on a wire payload |
| `DictionaryMismatch` | Dict hash in payload does not match compiled dict |
| `InvalidAmount` | Amount string exceeds `U256::MAX`, is not a valid decimal, `mantissa × 10^zeros` overflows U256, or `issued_at + due_delta` overflows u32 |

See `src/error.rs` for the full enum definitions and the [decode-flow Mermaid diagram in
`docs/architecture-overview.md`](../../../docs/architecture-overview.md#decode-flow--strictness-invariants-v1)
for the order in which guards fire.
