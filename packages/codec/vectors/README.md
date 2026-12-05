# Vectors

Two independent kinds of fixtures live here. Only the first one is evidence that
the Rust codec matches the deployed TypeScript codec.

| File | Produced by | What it proves |
| ---- | ----------- | -------------- |
| `ts-oracle.json` | the DEPLOYED vl/app TS codec (`scripts/generate-ts-oracle.test.ts`) | Rust output is byte-identical to production (checked by `tests/ts-oracle.test.ts`) |
| `v4-codec.json` | this crate (`pnpm check-vectors -- --write`) | Rust output did not change since the last reviewed re-capture (self-consistency only) |
| `corpus.json` | this crate (`scripts/generate-corpus.ts`) | property corpus for the Rust tests |

## `ts-oracle.json`

Frozen oracle. Each case holds the input invoice, the canonical bytes and the wire
bytes that vl/app's `encodeInvoice` produced for it, and what the TS decoder yields.
The `source` header records the vl/app release tag and commit it was captured from.
Cases: all non-malformed `v4-codec.json` invoices, fractional-quantity probes
(`0.07`, `19.99`, `1.005`, `0.1+0.2`, ...), and 300 seeded random invoices
(fixed PRNG seed, so regeneration is byte-for-byte reproducible).

Never regenerate it from the Rust build. CI needs no secrets or network: it only
reads the committed file. `tests/ts-oracle.test.ts` runs in the `ts-rust-parity` CI job
and in `pnpm test` (not in `vector-parity`, which runs only `tests/parity.test.ts`).

Known gaps against the oracle are listed in `tests/ts-oracle-known-divergences.ts`
and are asserted to still fail. Fixing a divergence means deleting its entry.

### Regenerate (local, deliberate, needs review)

Needed only when vl/app ships a codec change, or to extend the case set.

```bash
# 1. Export the release you want to capture (read-only) and give it dependencies.
VOIDPAY=/path/to/voidpay
mkdir -p /tmp/voidpay-oracle
git -C "$VOIDPAY" archive v1.1.5 src | tar -x -C /tmp/voidpay-oracle
ln -s "$VOIDPAY/node_modules" /tmp/voidpay-oracle/node_modules   # @noble/hashes, viem, brotli-wasm

# 2. Build the Rust package and generate (from packages/codec).
pnpm build
VOIDPAY_SRC=/tmp/voidpay-oracle/src \
VOIDPAY_REF=v1.1.5 \
VOIDPAY_COMMIT="$(git -C "$VOIDPAY" rev-parse v1.1.5^{commit})" \
  pnpm generate-ts-oracle

# 3. Run the gate.
pnpm exec vitest run tests/ts-oracle.test.ts --coverage.enabled=false
```

The generator refuses to run without `VOIDPAY_REF` and `VOIDPAY_COMMIT`, and fails if
vl/app's encoder rejects any generated input.

## `v4-codec.json`

Self-consistency snapshot used by `pnpm check-vectors` and `tests/parity.test.ts`.
See `PROVENANCE.md` and `docs/golden-vectors.md`. It is derived from the Rust
build, so it cannot detect a Rust-vs-TS divergence; use `ts-oracle.json` for that.
