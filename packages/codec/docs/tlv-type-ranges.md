# TLV Type Registry

> **Single source of truth for TLV tag allocation.** Other documents link here and do not restate the allocation table.
> The code is authoritative: `src/encode/tags.rs` (`KNOWN_TAGS`) must always match the table below.
> **Status**: LOCKED at npm 0.1.0. Allocated tags never change meaning and are never reused.

## Decisions behind the registry

- **Tag width is one byte (u8).** The namespace is 0-255. Any scheme that needs larger tag numbers (for example a vendor range at 1000+) cannot be expressed in schema v1 and would need a new schema version. The v2 tag-space design is an open question.
- **Odd/even parity** follows the BOLT-12 rule "it's OK to be odd": even tags are mandatory, odd tags are optional (see below).
- **Strictly ascending order.** Tags must appear in strictly ascending order on the wire. A duplicate or out-of-order tag is rejected with `InvalidData` (`"duplicate TLV tag"` / `"non-monotone TLV stream"`).

## Type Range Partition (codec v1, u8 namespace)

| Range | Reserved for | Allocator | Stability |
|-------|--------------|-----------|-----------|
| 0 | Forbidden (collides with magic / structural use) | none | reserved |
| 1-127 | Spec-allocated fields | `@void-layer/codec` maintainers via a PR to the void-layer/codec repo | LOCKED at allocation |
| 128-255 | Experimental / vendor / third-party extensions (253 is reserved, see below) | adopter; no central registry | not stable |

## Odd/Even Parity Rule

Parity semantics apply across **both** ranges. This is the decoder behaviour in `src/decode/mod.rs`:

| Tag parity | Meaning | Decoder behaviour for an unknown tag |
|------------|---------|--------------------------------------|
| **Even** (bit 0 = 0) | Mandatory schema change | **Rejected** with `UnknownExtension(tag)` |
| **Odd** (bit 0 = 1) | Optional extension | **Ignored.** Its bytes are kept only for the domain separator. It must not be re-encoded. |

Re-encoding is lossy: the `Invoice` struct has no field for unknown tags, so a decode followed by an encode drops them, which changes the canonical bytes and therefore the content hash. Treat the originally received canonical bytes as the invoice identity. See [SECURITY.md](../../../SECURITY.md#live-hazard-odd-tag-forward-compat-and-re-encode-lossiness-v10) for the hazard.

Reference: [BOLT 01, "It's OK to be odd"](https://github.com/lightning/bolts/blob/master/01-messaging.md).

| Range | Even tag | Odd tag |
|-------|----------|---------|
| 1-127 (spec) | Mandatory spec field: an existing decoder rejects it | Optional spec field: an existing decoder ignores it |
| 128-255 (experimental) | Experimental mandatory: an unaware decoder rejects it | Experimental optional: an unaware decoder ignores it |

## Allocation Process

**Spec range (1-127)**: open a PR against `void-layer/codec` with:
- The new TLV constant added to `src/encode/tags.rs`
- An entry in `KNOWN_TAGS` (and in the test list `ALL_EMITTED_TAGS`)
- A golden vector in `vectors/v4-codec.json` (append only)
- An update to the table in this file

Use odd numbers for optional fields and even numbers for fields that require every decoder to upgrade before the wire can be used.

**Experimental range (128-255)**: no PR required. Allocate freely within your adopter namespace. Collisions between independent adopters are possible; this is documented behaviour, not a bug. If your extension needs cross-adopter interop, promote it to the spec range via PR. Note that an odd experimental tag is silently ignored (and dropped on re-encode) by any decoder that does not know it.

## Currently Allocated Tags (spec range)

| Tag | Parity | Field | Required |
|-----|--------|-------|----------|
| 1 | odd | `token_address` | no |
| 2 | even | `chain_id` | yes |
| 3 | odd | `client_wallet` | no |
| 4 | even | `issued_at` | yes |
| 5 | odd | `notes` | no |
| 6 | even | `due_at` | yes |
| 7 | odd | `from_email` | no |
| 8 | even | `decimals` | yes |
| 9 | odd | `from_phone` | no |
| 10 | even | `from_wallet` | yes |
| 11 | odd | `from_address` | no |
| 12 | even | `currency` | yes |
| 13 | odd | `client_email` | no |
| 14 | even | `items` | yes |
| 15 | odd | `client_phone` | no |
| 16 | even | `from_name` | yes |
| 17 | odd | `client_address` | no |
| 18 | even | `client_name` | yes |
| 19 | odd | `tax` | no |
| 20 | even | `salt` | yes |
| 21 | odd | `discount` | no |
| 22 | even | `invoice_id` | yes |
| 24 | even | `total` | yes |
| 31 | odd | `domain_separator` | yes (special: odd, but the decoder requires it) |
| 35 | odd | `from_tax_id` | no |
| 37 | odd | `client_tax_id` | no |

That is 26 tags, matching `KNOWN_TAGS`.

## Unallocated Tags (spec range)

Free: 23, 25, 26, 28, 30, 32, 34, 36, 38, 40-127.

Any tag defined by the deployed TypeScript codec (`TlvType` in the voidpay app) is reserved forever in v1 and must never be reassigned, whether or not this crate emits it (perpetual-URL invariant; CTO ruling 2026-12-05). These are not free:

| Tag | Parity | Deployed name | Status |
|-----|--------|---------------|--------|
| 27 | odd | `MEMO` | reserved (deployed v1 oracle), never reassign |
| 29 | odd | `TTL` | reserved (deployed v1 oracle), never reassign |
| 33 | odd | `SIGNATURE` | reserved (deployed v1 oracle), never reassign |
| 39 | odd | `RECURRING` | reserved (deployed v1 oracle), never reassign |
| 253 | odd | `COMPRESSED_TEXT` | legacy, emitted by deployed links; decoding tracked in review card P1-4. Not free |

## Cross-references

- Allocation in code: `src/encode/tags.rs` (`KNOWN_TAGS`); decoder rules: `src/decode/mod.rs`
- Breaking-change policy: [REGISTRY.md](../REGISTRY.md)
- Contributor guide: [contributing-tlv-registry.md](../../../docs/contributing-tlv-registry.md)
