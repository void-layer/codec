# TLV Registry - @void-layer/codec

> The TLV tag allocation table lives in one place:
> [docs/tlv-type-ranges.md](https://github.com/void-layer/codec/blob/main/packages/codec/docs/tlv-type-ranges.md).
> This file only summarises the ranges and holds the breaking-change policy.

## Ranges (codec v1, tag type is u8)

| Range | Purpose | Stability |
|-------|---------|-----------|
| 0 | Forbidden | reserved |
| 1-127 | Spec-allocated fields. 26 tags are allocated today (1-22, 24, 31, 35, 37). 27, 29, 33 and 39 are reserved forever (deployed v1 oracle). | LOCKED at allocation |
| 128-255 | Experimental / third-party, no central registry (253 is reserved: legacy `COMPRESSED_TEXT`) | not stable |

Odd/even rule: an unknown even tag is rejected; an unknown odd tag is ignored, its bytes are kept only for the domain separator, and it must not be re-encoded.

Tag numbers above 255 (for example a 1000+ vendor namespace) cannot be encoded in schema v1. The v2 tag-space design is an open question.

## Breaking-change Policy

The following surfaces are **semver-locked** — changing them is a breaking
change requiring a major-version bump:

- **Wire format** — the canonical TLV byte layout (`[MAGIC][VERSION][COUNT][records…]`),
  the allocated v1 TLV type numbers (1-22, 24, 31, 35, 37), and the dictionary code values. v1 is LOCKED
  forever (Constitution IV); old links must keep decoding.
- **`CodecError` display strings** — the `#[error("…")]` format strings on the
  `CodecError` variants. The TS↔Rust parity test (`tests/parity.test.ts`)
  matches error substrings (`ERROR_SUBSTRINGS`) as a stable public contract.
  Renaming a variant or editing its display string breaks downstream consumers
  that assert on error messages, so it is treated as a breaking change.

Adding a *new* `CodecError` variant or a new odd (optional) TLV type taken from the unallocated spec range
is backward-compatible and does not require a major bump.
