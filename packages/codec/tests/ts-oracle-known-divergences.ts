/**
 * Oracle cases whose Rust canonical bytes are KNOWN to differ from the deployed
 * TS codec. Each entry is an expected failure: tests/ts-oracle.test.ts asserts
 * the bytes STILL differ, and turns red as soon as one starts to match.
 *
 * All entries below are review finding B1 (docs: ops/reviews/2026-12-05-codec-full-review.md):
 * Rust picks a different fractional-quantity scale than the deployed TS
 * `writeQuantity`, so the same invoice gets other bytes and another hash.
 *
 * WHEN B1 IS FIXED: delete the entries (or the whole list). The xfail test for
 * each fixed id fails with "delete its KNOWN_DIVERGENCES entry" until you do.
 * Do NOT add new ids here without a review finding behind them.
 */
const B1_QUANTITY_SCALE =
  'B1: fractional quantity scale differs from deployed TS (e.g. 0.07 -> Rust [2,7], TS [3,70])'

const B1_IDS = [
  'property-0000',
  'property-0004',
  'property-0006',
  'property-0007',
  'property-0016',
  'property-0017',
  'property-0022',
  'property-0026',
  'property-0029',
  'property-0032',
  'property-0033',
  'property-0041',
  'property-0046',
  'property-0050',
  'property-0057',
  'property-0069',
  'property-0080',
  'property-0084',
  'property-0097',
  'property-0098',
  'property-0099',
  'property-0104',
  'property-0111',
  'property-0114',
  'property-0117',
  'property-0125',
  'property-0128',
  'property-0137',
  'property-0139',
  'property-0142',
  'property-0149',
  'property-0152',
  'property-0156',
  'property-0168',
  'property-0172',
  'property-0177',
  'property-0186',
  'property-0188',
  'property-0207',
  'property-0214',
  'property-0219',
  'property-0222',
  'property-0223',
  'property-0228',
  'property-0235',
  'property-0239',
  'property-0241',
  'property-0256',
  'property-0261',
  'property-0263',
  'property-0277',
  'property-0296',
  'quantity-0.000000001',
  'quantity-0.07',
  'quantity-0.1+0.2',
  'quantity-1.005',
  'quantity-19.99',
] as const

export const KNOWN_DIVERGENCES: Readonly<Record<string, string>> = Object.fromEntries(
  B1_IDS.map((id) => [id, B1_QUANTITY_SCALE]),
)
