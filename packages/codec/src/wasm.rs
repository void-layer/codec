//! WASM bindings — compiled only for `target_arch = "wasm32"`.
//!
//! Exports 3 functions to JS (Brotli lives in the JS shim, not in WASM):
//!   - `encodeInvoiceCanonical` — TLV canonical bytes (no Brotli)
//!   - `decodeInvoiceCanonical` — Invoice from canonical bytes
//!   - `receiptHash`            — keccak256 of canonical bytes (ERC-3009 nonce)
//!
//! Wire encoding (Brotli + COMPRESSED_FLAG) lives in the JS shim
//! (`src/wire.ts`, loaded by `src/index.ts` and `src/index.node.ts`) which wraps these and calls `brotli-wasm` as peerDep.

use serde::Serialize;
use serde_wasm_bindgen::Serializer;
use wasm_bindgen::prelude::*;

use crate::{Invoice, compute_content_hash, decode_invoice_canonical, encode_invoice_canonical};

/// BigInt-safe serializer: amounts like `u64::MAX` come back as JS BigInt, not lossy f64.
/// Without it, `serde-wasm-bindgen` returns an error for any `u64`/`u128` value.
fn ts_serializer() -> Serializer {
    Serializer::new().serialize_large_number_types_as_bigints(true)
}

/// Encode an Invoice to canonical TLV bytes (pre-compression, payment identity).
///
/// The COMPRESSED_FLAG (0x80) is never set on the output — Brotli compression
/// is the caller's responsibility via the JS shim and `brotli-wasm` peerDep.
///
/// Feed the output to `compute_content_hash()` for ERC-3009 nonce binding.
#[wasm_bindgen(js_name = encodeInvoiceCanonical)]
pub fn encode_invoice_canonical_js(invoice: JsValue) -> Result<Vec<u8>, JsError> {
    let invoice: Invoice =
        serde_wasm_bindgen::from_value(invoice).map_err(|e| JsError::new(&e.to_string()))?;
    encode_invoice_canonical(&invoice).map_err(|e| JsError::new(&e.to_string()))
}

/// Decode canonical TLV bytes into an Invoice object.
///
/// Input must NOT have the COMPRESSED_FLAG set — decompress first via the JS shim.
#[wasm_bindgen(js_name = decodeInvoiceCanonical)]
pub fn decode_invoice_canonical_js(bytes: &[u8]) -> Result<JsValue, JsError> {
    let invoice = decode_invoice_canonical(bytes).map_err(|e| JsError::new(&e.to_string()))?;
    invoice
        .serialize(&ts_serializer())
        .map_err(|e| JsError::new(&e.to_string()))
}

/// keccak-256 content hash for ERC-3009 nonce binding (spec §0.2).
///
/// Input MUST be the canonical pre-compression TLV bytes — the output of
/// `encodeInvoiceCanonical`. Returns a 32-byte Keccak-256 digest.
///
#[wasm_bindgen(js_name = receiptHash)]
pub fn receipt_hash_js(canonical_bytes: &[u8]) -> Vec<u8> {
    compute_content_hash(canonical_bytes).to_vec()
}

/// dlmalloc allocator — ~5 KB overhead, replaces the default (wee_alloc is forbidden per §3.8).
#[global_allocator]
static ALLOC: dlmalloc::GlobalDlmalloc = dlmalloc::GlobalDlmalloc;

#[cfg(test)]
mod tests {
    //! Boundary tests: call the real `#[wasm_bindgen]` exports with JS-shaped values
    //! (JSON.parse output, BigInt, hostile bytes). Run with `wasm-pack test --node`.

    use super::*;
    use wasm_bindgen_test::*;

    const VALID_INVOICE: &str = r#"{
        "invoice_id": "INV-001",
        "issued_at": 1700000000,
        "due_at": 1700604800,
        "network_id": 1,
        "currency": "USDC",
        "decimals": 6,
        "from": {"name": "Alice", "wallet_address": "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"},
        "client": {"name": "Bob"},
        "items": [{"description": "Consulting", "quantity": 1, "rate": "1000000"}],
        "total": "1000000",
        "salt": "deadbeefdeadbeefdeadbeefdeadbeef"
    }"#;

    fn js(json: &str) -> JsValue {
        js_sys::JSON::parse(json).expect("test fixture must be valid JSON")
    }

    fn with_field(field: &str, replacement: &str) -> JsValue {
        let obj = js(VALID_INVOICE);
        js_sys::Reflect::set(&obj, &field.into(), &js(replacement)).unwrap();
        obj
    }

    fn error_message(err: JsError) -> String {
        js_sys::Error::from(JsValue::from(err)).message().into()
    }

    fn get(obj: &JsValue, key: &str) -> JsValue {
        js_sys::Reflect::get(obj, &key.into()).unwrap()
    }

    #[wasm_bindgen_test]
    fn encode_export_round_trips_through_decode_export() {
        let bytes = encode_invoice_canonical_js(js(VALID_INVOICE)).expect("valid invoice encodes");
        assert_eq!(bytes[0], 0x56, "magic byte");
        assert_eq!(bytes[2] & 0x80, 0, "COMPRESSED_FLAG must never be set");

        let decoded = decode_invoice_canonical_js(&bytes).expect("own output decodes");
        assert_eq!(
            get(&decoded, "invoice_id").as_string().as_deref(),
            Some("INV-001")
        );
        assert_eq!(get(&decoded, "issued_at").as_f64(), Some(1_700_000_000.0));
        assert_eq!(
            get(&decoded, "total").as_string().as_deref(),
            Some("1000000")
        );
        assert_eq!(
            get(&get(&decoded, "from"), "name").as_string().as_deref(),
            Some("Alice")
        );
    }

    #[wasm_bindgen_test]
    fn encode_export_rejects_u32_overflow() {
        let err = encode_invoice_canonical_js(with_field("issued_at", "4294967296"))
            .expect_err("2^32 does not fit u32");
        assert!(!error_message(err).is_empty());
    }

    #[wasm_bindgen_test]
    fn encode_export_rejects_bigint_in_u32_slot() {
        let obj = js(VALID_INVOICE);
        let big = js_sys::BigInt::from(1_700_000_000_u32);
        js_sys::Reflect::set(&obj, &"issued_at".into(), &big).unwrap();
        assert!(encode_invoice_canonical_js(obj).is_err());
    }

    #[wasm_bindgen_test]
    fn encode_export_rejects_decimals_256() {
        assert!(encode_invoice_canonical_js(with_field("decimals", "256")).is_err());
    }

    #[wasm_bindgen_test]
    fn encode_export_rejects_negative_and_fractional_integers() {
        assert!(encode_invoice_canonical_js(with_field("due_at", "-1")).is_err());
        assert!(encode_invoice_canonical_js(with_field("network_id", "1.5")).is_err());
    }

    #[wasm_bindgen_test]
    fn encode_export_rejects_missing_required_field() {
        let obj = js(VALID_INVOICE);
        js_sys::Reflect::delete_property(obj.unchecked_ref::<js_sys::Object>(), &"salt".into())
            .unwrap();
        assert!(encode_invoice_canonical_js(obj).is_err());
    }

    #[wasm_bindgen_test]
    fn encode_export_rejects_non_object_input() {
        for bad in ["null", "42", "\"text\"", "[]"] {
            assert!(encode_invoice_canonical_js(js(bad)).is_err(), "input {bad}");
        }
        assert!(encode_invoice_canonical_js(JsValue::UNDEFINED).is_err());
    }

    #[wasm_bindgen_test]
    fn encode_export_unknown_keys_do_not_change_the_output() {
        let plain = encode_invoice_canonical_js(js(VALID_INVOICE)).unwrap();
        let obj = js(VALID_INVOICE);
        js_sys::Reflect::set(&obj, &"unexpected".into(), &"x".into()).unwrap();
        let with_extra = encode_invoice_canonical_js(obj).expect("unknown keys are ignored");
        assert_eq!(plain, with_extra);
    }

    #[wasm_bindgen_test]
    fn encode_export_surfaces_codec_error_text() {
        let err = encode_invoice_canonical_js(with_field("total", "\"not-a-number\""))
            .expect_err("non-numeric amount");
        assert!(error_message(err).contains("invalid amount"));
    }

    #[wasm_bindgen_test]
    fn decode_export_rejects_hostile_bytes_without_trapping() {
        let valid = encode_invoice_canonical_js(js(VALID_INVOICE)).unwrap();
        let mut flipped = valid.clone();
        let last = flipped.len() - 1;
        flipped[last] ^= 0xFF;

        let hostile: [&[u8]; 7] = [
            &[],
            &[0x56],
            &[0x00, 0x00, 0x00],
            &[0xFF; 64],
            &[
                0x56, 0x01, 0x00, 0x02, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
            ],
            &valid[..valid.len() / 2],
            &flipped,
        ];
        for bytes in hostile {
            assert!(
                decode_invoice_canonical_js(bytes).is_err(),
                "bytes {bytes:02x?}"
            );
        }
    }

    #[wasm_bindgen_test]
    fn decode_export_rejects_compressed_flag_input() {
        let mut bytes = encode_invoice_canonical_js(js(VALID_INVOICE)).unwrap();
        bytes[2] |= 0x80;
        assert!(decode_invoice_canonical_js(&bytes).is_err());
    }

    #[wasm_bindgen_test]
    fn receipt_hash_export_matches_known_keccak256_vectors() {
        let empty = receipt_hash_js(&[]);
        assert_eq!(
            empty,
            [
                0xc5, 0xd2, 0x46, 0x01, 0x86, 0xf7, 0x23, 0x3c, 0x92, 0x7e, 0x7d, 0xb2, 0xdc, 0xc7,
                0x03, 0xc0, 0xe5, 0x00, 0xb6, 0x53, 0xca, 0x82, 0x27, 0x3b, 0x7b, 0xfa, 0xd8, 0x04,
                0x5d, 0x85, 0xa4, 0x70,
            ]
        );
    }

    #[wasm_bindgen_test]
    fn receipt_hash_export_binds_to_encoded_invoice() {
        let bytes = encode_invoice_canonical_js(js(VALID_INVOICE)).unwrap();
        let digest = receipt_hash_js(&bytes);
        assert_eq!(digest.len(), 32);
        assert_eq!(digest, receipt_hash_js(&bytes), "deterministic");
        assert_eq!(digest, compute_content_hash(&bytes).to_vec());
        assert_ne!(digest, receipt_hash_js(&bytes[1..]));
    }
}
