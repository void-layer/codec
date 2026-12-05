/**
 * Wire encode/decode for the vector scripts.
 *
 * Thin adapter over the shipped wire logic in src/wire.ts (single source of truth),
 * bound to the Node-target WASM build and the node brotli-wasm entry.
 */

import {
  encodeInvoiceCanonical,
  decodeInvoiceCanonical,
} from '../../pkg-node/void_layer_codec.js'
import brotliWasmInit from 'brotli-wasm'
import type { Invoice } from '@void-layer/types'
import { COMPRESSED_FLAG, encodeWire, decodeWire } from '../../src/wire.js'

export { COMPRESSED_FLAG }

export async function wireEncode(invoice: unknown): Promise<Uint8Array> {
  return encodeWire(invoice as Invoice, encodeInvoiceCanonical, () => brotliWasmInit)
}

export async function wireDecode(bytes: Uint8Array): Promise<unknown> {
  return decodeWire(bytes, decodeInvoiceCanonical, () => brotliWasmInit)
}
