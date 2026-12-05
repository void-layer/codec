# @void-layer/codec

Canonical Invoice codec — TLV + Brotli wire format. v1 schema LOCKED (old invoice URLs decode forever).

## Install

```bash
npm install @void-layer/codec brotli-wasm
```

`brotli-wasm` is a required peer dependency (handles Brotli compression in the JS layer).

## API

### Wire format (async — includes Brotli compression)

```ts
import { encodeInvoiceWire, decodeInvoiceWire } from '@void-layer/codec';

// Invoice → compressed wire bytes (Brotli; falls back to canonical if Brotli expands)
const bytes: Uint8Array = await encodeInvoiceWire(invoice);

// Wire bytes → Invoice (handles both compressed and uncompressed)
const invoice: Invoice = await decodeInvoiceWire(bytes);
```

### Canonical TLV (sync — no compression)

```ts
import { encodeInvoiceCanonical, decodeInvoiceCanonical } from '@void-layer/codec';

// Invoice → canonical TLV bytes (pre-compression, used for payment identity)
const canonical: Uint8Array = encodeInvoiceCanonical(invoice);

// Canonical bytes → Invoice
const invoice: Invoice = decodeInvoiceCanonical(canonical);
```

### Content hash (ERC-3009 nonce)

```ts
import { encodeInvoiceCanonical, receiptHash } from '@void-layer/codec';

// ALWAYS hash the output of encodeInvoiceCanonical — never received bytes.
const canonical: Uint8Array = encodeInvoiceCanonical(invoice);
const hash: Uint8Array = receiptHash(canonical); // 32-byte Uint8Array
```

> [!IMPORTANT]
> **`receiptHash` accepts arbitrary bytes.** Pass only the output of `encodeInvoiceCanonical(invoice)`. If you have received bytes (from a URL), decode them and re-encode before hashing — never hash received bytes directly. The ERC-3009 nonce contract requires the hash over the canonical form; hashing received bytes makes the nonce dependent on the producer's encoder rather than the canonical form. A type-safe `receiptHash(invoice: Invoice)` surface is on the v0.2 roadmap.

## Wire format

```
[MAGIC 0x56][VERSION | COMPRESSED_FLAG][brotli([COUNT][TLV records...])]
```

- `COMPRESSED_FLAG = 0x80` — set when body is Brotli-compressed
- Falls back to uncompressed canonical bytes when Brotli would expand the payload
- v1 schema: LOCKED. Old invoice URLs decode forever.

## Decoder invariants

The v1 decoder is **fail-loud**: any `Ok(Invoice)` means every byte was read with exactly one interpretation. The following classes of input are rejected (an unknown odd tag is the one deliberate exception, see below) to prevent semantic divergence between readers (different readers extracting different invoices from the same accepted bytes would produce different `keccak256(canonical)` → different ERC-3009 nonces):

| Reject | Error variant |
|--------|---------------|
| Duplicate TLV tag | `InvalidData("duplicate TLV tag")` |
| Unknown **even** TLV tag (tag ∉ v1 set of 26, `tag & 1 == 0`) | `UnknownExtension(tag)` |
| Non-canonical LEB128 varint (redundant trailing zero group) | `InvalidData("non-canonical varint")` |
| Salt length ≠ 16 bytes | `ChecksumMismatch` |
| TLV value > 4096 bytes · TLV count > 64 · varint > 37 bytes | `Truncated` / `VarintOverflow` |
| Raw-form encoding of a dict-known chain ID (non-canonical) | `InvalidData("non-canonical chain encoding: …")` |
| Raw-form encoding of a dict-known currency symbol (non-canonical) | `InvalidData("non-canonical currency encoding: …")` |
| Unknown prefix byte (≠ 0x00/0x01) on currency or token-address TLV | `UnknownExtension(prefix)` |
| `TLV_DECIMALS` value length ≠ 1 byte | `InvalidData("non-canonical TLV_DECIMALS length: …")` |
| Per-item quantity scale > 9 (non-canonical; encoder cap is 9) | `InvalidData("non-canonical quantity scale …")` |

An unknown **odd** TLV tag is not rejected: it is ignored, and its bytes are kept only for the domain separator. It must not be re-encoded: decode then encode drops the tag, which changes the canonical bytes and the content hash. See the [odd-tag hazard in SECURITY.md](../../SECURITY.md#live-hazard-odd-tag-forward-compat-and-re-encode-lossiness-v10).

<details>
<summary><b>Full <code>CodecError</code> variants</b></summary>

| Variant | Signature | When emitted |
|---------|-----------|--------------|
| `BadMagic` | unit | First byte is not `0x56` |
| `UnsupportedVersion` | `(u8)` | Version byte is not a supported codec version |
| `Truncated` | `{ needed: usize, had: usize }` | Payload ended before a required number of bytes could be read |
| `VarintOverflow` | `(usize)` | LEB128 varint exceeded `MAX_BYTES = 37` at the given offset |
| `UnknownExtension` | `(u8)` | Unknown even TLV tag in a v1 payload; unknown dict code for chain/currency/token; or unknown prefix byte (≠ 0x00/0x01) on a prefixed TLV |
| `ChecksumMismatch` | unit | Domain separator (`keccak256`) validation failed, or salt length ≠ 16 bytes |
| `CompressionFailed` | `(String)` | Brotli compression or decompression failed |
| `DictionaryMismatch` | `{ expected: u8, actual: u8 }` | Dict hash in payload does not match compiled dict |
| `SignatureInvalid` | unit | Signature failed validation (reserved for future authenticated payloads) |
| `InvalidAmount` | `(String)` | Amount string exceeds `U256::MAX`, is not a valid decimal, `mantissa × 10^zeros` overflows U256, or `issued_at + due_delta` overflows `u32` |
| `InvalidAddress` | `(String)` | EVM address string is malformed — bad length or non-hex bytes |
| `MissingField` | `(u8)` | Required TLV field absent from the canonical payload |
| `Overflow` | `(String)` | Structural size or count limit exceeded (e.g. TLV count > 64, value > 4096 bytes) |
| `InvalidData` | `(String)` | Bytes structurally present but not valid — invalid UTF-8, duplicate TLV tag, non-canonical LEB128 varint, non-canonical dict encoding, compressed flag on canonical-decode input, etc. |

The 280-character notes limit is **not** enforced by the codec — it is an application-layer concern. The reference voidpay.xyz implementation validates in Unicode code points before encode; platforms adopting `@void-layer/codec` must apply equivalent validation.

</details>

See [docs/architecture-overview.md](../../docs/architecture-overview.md) for a Mermaid decode-flow diagram and rationale; [docs/architecture.canvas](../../docs/architecture.canvas) for an Obsidian Canvas view of the same.


## Runtimes and bundlers

The package ships two entry points, selected through the `exports` map in `package.json` (conditions are matched in the order `node`, `types`, `import`):

| Entry | Selected by | How WASM and Brotli are loaded |
|-------|-------------|--------------------------------|
| `dist/index.node.js` | `node` condition (plain Node ESM; also any resolver that targets Node) | wasm-pack `nodejs` build in `pkg-node/` loaded with `createRequire`; `brotli-wasm` is loaded through its `require` condition (reads the `.wasm` file with `fs`) |
| `dist/index.js` | `import` condition (bundlers that target the browser) | wasm-pack `bundler` build in `pkg/`, imported as an ES module that itself imports the `.wasm` file; `brotli-wasm` is loaded lazily with `import('brotli-wasm')` on the first wire call |

What each runtime needs today:

| Runtime | Status | Notes |
|---------|--------|-------|
| Plain Node (ESM, no bundler) | Works | Covered by the pack-and-import smoke test (`pnpm test:pack`). Requires `brotli-wasm` as a peer dependency. |
| Browser via a bundler | Needs WASM-as-ES-module support | webpack 5: enable `experiments.asyncWebAssembly`. Vite: add `vite-plugin-wasm` (and `vite-plugin-top-level-await` for older browser targets); this repo's own `vitest.config.ts` uses both. |
| Server-side rendering, pre-render, edge | Known issue, see below | Not supported yet. |
| Node loading `dist/index.js` directly (forcing the `import` condition) | Known issue, see below | Node's ES-module `.wasm` import is experimental and prints a warning. |

### Known issue: the ESM entry fails on the server

The `dist/index.js` entry resolves `brotli-wasm` through its `import` condition, which points at the web build. That build loads its `.wasm` with `fetch(new URL(..., import.meta.url))`, which fails in Node with `TypeError: fetch failed`. The error appears on the first call of `encodeInvoiceWire` or `decodeInvoiceWire`, not at import time, so a build can succeed and fail later at runtime. The canonical functions (`encodeInvoiceCanonical`, `decodeInvoiceCanonical`, `receiptHash`) do not use Brotli, so the Brotli `fetch` failure does not apply to them.

Related, not verified in a real framework build: a server bundler that matches the `node` condition receives `dist/index.node.js`, which loads `pkg-node/` through `createRequire` and `fs`, something a bundler cannot trace. The `exports` map also has no `default` condition and lists `types` after `node`.

Until this is fixed, call the wire functions only in a plain Node process or in browser code. This section describes the current behaviour and will change once the entry points are fixed.

## Packages

| Package | Description |
|---------|-------------|
| `@void-layer/codec` | This package — Rust/WASM codec |
| `@void-layer/types` | TypeScript types (`Invoice`, `InvoiceFrom`, `InvoiceClient`, `InvoiceItem`) |
| `@void-layer/networks` | Chain configs (5 EVM chains) |

## Links

- [TLV Registry](./REGISTRY.md)
- [Bundle Budget](./docs/bundle-budget.md)

## License

MIT
