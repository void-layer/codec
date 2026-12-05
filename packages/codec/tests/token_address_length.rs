//! Raw token-address TLV values of the wrong length must be rejected (P3-10: decode/hex.rs coverage).

#![cfg(not(target_arch = "wasm32"))]

mod common;
use common::*;

use tiny_keccak::{Hasher, Keccak};
use void_layer_codec::{CodecError, decode_invoice_canonical, encode_invoice_canonical};

const RAW_TOKEN: &str = "0x1111111111111111111111111111111111111111";

fn write_leb128(mut v: usize, out: &mut Vec<u8>) {
    loop {
        let byte = (v & 0x7F) as u8;
        v >>= 7;
        if v == 0 {
            out.push(byte);
            return;
        }
        out.push(byte | 0x80);
    }
}

fn serialize(records: &[(u8, Vec<u8>)], out: &mut Vec<u8>) {
    for (tlv_type, value) in records {
        out.push(*tlv_type);
        write_leb128(value.len(), out);
        out.extend_from_slice(value);
    }
}

/// Rebuild the canonical bytes with the raw token-address value shortened by one byte,
/// recomputing the domain separator so the payload reaches the address decoder.
fn shorten_raw_token_value(bytes: &[u8]) -> Vec<u8> {
    let mut records: Vec<(u8, Vec<u8>)> = Vec::new();
    let mut i = 3usize;
    while i < bytes.len() {
        let tlv_type = bytes[i];
        let (length, varint_n) = read_varint_from(bytes, i + 1);
        let value_start = i + 1 + varint_n;
        let value_end = value_start + length;
        let mut value = bytes[value_start..value_end].to_vec();
        if tlv_type == 1 {
            assert_eq!(value[0], 0x01, "fixture must use raw token form");
            value.pop();
        }
        records.push((tlv_type, value));
        i = value_end;
    }

    let mut body = b"VOIDPAY_INVOICE_V1".to_vec();
    let without_sep: Vec<(u8, Vec<u8>)> =
        records.iter().filter(|(t, _)| *t != 31).cloned().collect();
    serialize(&without_sep, &mut body);
    let mut digest = [0u8; 32];
    let mut keccak = Keccak::v256();
    keccak.update(&body);
    keccak.finalize(&mut digest);
    for (tlv_type, value) in &mut records {
        if *tlv_type == 31 {
            *value = digest.to_vec();
        }
    }

    let mut out = bytes[..3].to_vec();
    serialize(&records, &mut out);
    out
}

#[test]
fn raw_token_address_with_wrong_length_is_rejected() {
    let mut invoice = minimal_invoice();
    invoice.token_address = Some(RAW_TOKEN.to_string());
    let bytes = encode_invoice_canonical(&invoice).expect("encode with raw token_address");
    decode_invoice_canonical(&bytes).expect("unmodified payload must decode");

    let tampered = shorten_raw_token_value(&bytes);
    let err = decode_invoice_canonical(&tampered).expect_err("19-byte address must fail");
    assert!(
        matches!(
            err,
            CodecError::Truncated {
                needed: 20,
                had: 19
            }
        ),
        "expected Truncated {{ needed: 20, had: 19 }}, got {err:?}"
    );
}
