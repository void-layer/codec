# Contributing to the TLV Registry

## Overview

TLV Type IDs are **append-only forever**. Once allocated, never reused or reordered (Constitution IV: "Old URLs decode forever").

## Where the registry lives

The single source of truth is [`packages/codec/docs/tlv-type-ranges.md`](../packages/codec/docs/tlv-type-ranges.md). It holds the range partition, the allocated-tag table and the list of free tags. The code (`packages/codec/src/encode/tags.rs`, `KNOWN_TAGS`) must always match it. Summary:

| Range | Purpose | Status |
|-------|---------|--------|
| 0 | Forbidden | reserved |
| 1-127 | Spec-allocated fields (26 allocated today) | LOCKED at allocation |
| 128-255 | Experimental / third-party, no central registry | not stable |

The tag type is one byte (u8), so tag numbers above 255 cannot be encoded in schema v1.

## Odd/even rule (active in v1)

The BOLT-12 odd/even rule is implemented by the v1 decoder today (`packages/codec/src/decode/mod.rs`):

- An unknown **even** tag is rejected with `CodecError::UnknownExtension(tag)`.
- An unknown **odd** tag is ignored. Its bytes are kept only for the domain separator, and it must not be re-encoded.

Re-encoding is lossy: the `Invoice` struct has no field for unknown tags, so decode then encode drops them and produces different canonical bytes, a different content hash and a different ERC-3009 nonce. Integrators must treat the originally received canonical bytes as the invoice identity. See [`SECURITY.md#live-hazard-odd-tag-forward-compat-and-re-encode-lossiness-v10`](../SECURITY.md#live-hazard-odd-tag-forward-compat-and-re-encode-lossiness-v10) for the threat model.

Consequences for allocation:

- A new **optional** field gets an **odd** tag, so decoders that predate it keep working.
- A new field that every decoder must understand gets an **even** tag, so decoders that predate it fail loudly.

## How to Allocate

1. **Pick a free tag** in the spec range from the "Unallocated Tags" section of [`tlv-type-ranges.md`](../packages/codec/docs/tlv-type-ranges.md). Do not take a tag marked as reserved (27, 29, 33, 39, 253): the deployed v1 codec defines them and they are never reassigned.
2. **Open a PR** titled `[TLV] allocate <type-id> for <feature>`.
3. **PR body MUST include**:
   - Motivation (why this allocation, who uses it)
   - Encoding spec (byte-level layout: type, length, value)
   - Backward-compatibility statement (does it break v1 decoders?)
   - Test vector (encoded hex + decoded JSON example)
4. **The PR MUST change**: `src/encode/tags.rs` (constant, `KNOWN_TAGS`, `ALL_EMITTED_TAGS`), a new appended golden vector, and the table in `tlv-type-ranges.md`.
5. **Editor reviews the PR and merges** when it is well-formed.

Experimental range (128-255) needs no PR; see `tlv-type-ranges.md`.

## Editor Role

Editors are **administrative only** (as in EIP-1): they merge well-formed PRs that respect ranges and naming. They do NOT pass judgment on feature value.

The editors are the void-layer/codec maintainers. A dedicated forum is deferred until there are at least three external implementations.

## References

- [`packages/codec/docs/tlv-type-ranges.md`](../packages/codec/docs/tlv-type-ranges.md): registry (single source of truth)
- [`packages/codec/REGISTRY.md`](../packages/codec/REGISTRY.md): range summary and breaking-change policy
