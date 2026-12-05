/**
 * Generates vectors/ts-oracle.json: golden vectors captured from the DEPLOYED
 * vl/app TypeScript codec (not from this crate).
 *
 * Every case is encoded by vl/app's `encodeInvoice` with an explicit salt; the
 * canonical bytes are recovered with vl/app's `decompressPayload`. The Rust codec
 * is then compared against these bytes by tests/ts-oracle.test.ts.
 *
 * Run (from packages/codec), see vectors/README.md for the full procedure:
 *   VOIDPAY_SRC=/path/to/voidpay/src VOIDPAY_REF=v1.1.5 VOIDPAY_COMMIT=<sha> \
 *     pnpm generate-ts-oracle
 *
 * Deterministic: fixed seed, fixed timestamps, fixed salts. Re-running against
 * the same vl/app revision must reproduce the file byte for byte.
 */
import { test } from 'vitest'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import { encodeInvoice } from '@/features/invoice-codec/lib/encode'
import { encodeCurrency, decodeCurrency } from '@/features/invoice-codec/lib/tlv-map'
import {
  decompressPayload,
  decodeBase64url,
  writeQuantity,
  readQuantity,
} from '@/shared/lib/tlv-codec/index'

const VECTORS_DIR = new URL('../vectors/', import.meta.url).pathname
const OUT_PATH = VECTORS_DIR + 'ts-oracle.json'
const V4_PATH = VECTORS_DIR + 'v4-codec.json'

const PRNG_SEED = 0x5eed0b2
const PROPERTY_CASES = 300

type Json = Record<string, unknown>

interface OracleCase {
  id: string
  group: 'v4' | 'quantity' | 'property'
  invoice: Json
  /** What the deployed TS decoder yields for this invoice (lower-cased addresses, quantities after the scale round trip). */
  decoded: Json
  canonical_hex: string
  wire_hex: string
}

// --- deterministic PRNG (xorshift32, NOT crypto-random) ---------------------

function xorshift32(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 0x100000000
  }
}

const rng = xorshift32(PRNG_SEED)
const int = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1))
const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]!
const chance = (p: number): boolean => rng() < p

// --- invoice builders --------------------------------------------------------

const hex = (bytes: number[]): string => bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
const randomHex = (n: number): string => hex(Array.from({ length: n }, () => int(0, 255)))

const CHAINS = [1, 8453, 42161, 10, 137] as const
const CURRENCIES = [
  'USDC',
  'USDT',
  'DAI',
  'ETH',
  'WETH',
  'MATIC',
  'POL',
  'WBTC',
  'USDC.e',
  'EURC',
  'USDT0',
  'EUR',
  'XYZ',
  'ABCDEFGH',
]
const KNOWN_TOKENS: Record<number, string[]> = {
  1: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', '0x6b175474e89094c44da98b954eedeac495271d0f'],
  42161: ['0xaf88d065e77c8cc2239327c5edb3a432268e5831'],
  10: ['0x0b2c639c533813f4aa9d7837caf62653d097ff85'],
  137: ['0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'],
  8453: ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'],
}
const WORDS = [
  'Software',
  'consulting',
  'development',
  'Invoice',
  'Payment',
  'services',
  'design',
  'audit',
  'Алиса',
  'Разработка',
  '软件开发',
  '咨询服务',
  'خدمات',
  'emoji 🚀',
  'Zoë',
  'naïve',
  'a/b',
  '#42',
  '&',
  '"quoted"',
]
const MAIL = ['@gmail.com', '@yahoo.com', '@outlook.com', '@hotmail.com', '@example.org', '.com']

function text(maxWords: number): string {
  const n = int(1, maxWords)
  return Array.from({ length: n }, () => pick(WORDS)).join(' ')
}

function address(): string {
  const a = '0x' + randomHex(20)
  return chance(0.5) ? a : a.replace(/[a-f]/g, (c) => (chance(0.5) ? c.toUpperCase() : c))
}

function bigAmount(): string {
  if (chance(0.1)) return '0'
  const digits = int(1, 30)
  let s = String(int(1, 9))
  for (let i = 1; i < digits; i++) s += String(int(0, 9))
  if (chance(0.5)) s += '0'.repeat(int(1, 12))
  return s
}

function quantity(): number {
  const r = rng()
  if (r < 0.45) return int(1, 100)
  if (r < 0.7) return int(1, 999) / pick([10, 100, 1000])
  if (r < 0.8) return int(1, 1999) / 100 + 0.1 * 0.2 * int(0, 1)
  if (r < 0.9) return 0.1 + 0.2 * int(1, 5)
  return int(1, 1_000_000)
}

function baseInvoice(overrides: Json): Json {
  return {
    invoice_id: 'INV-001',
    issued_at: 1_700_000_000,
    due_at: 1_700_086_400,
    network_id: 1,
    currency: 'USDC',
    decimals: 6,
    from: { name: 'Alice', wallet_address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' },
    client: { name: 'Bob' },
    items: [{ description: 'Consulting', quantity: 1, rate: '1000000' }],
    total: '1000000',
    salt: 'deadbeefdeadbeefdeadbeefdeadbeef',
    ...overrides,
  }
}

function randomInvoice(i: number): Json {
  const network_id = pick(CHAINS)
  const issued_at = int(1_500_000_000, 1_900_000_000)
  const from: Json = { name: text(3), wallet_address: address() }
  const client: Json = { name: text(3) }
  if (chance(0.4)) from['email'] = 'user' + int(0, 999) + pick(MAIL)
  if (chance(0.3)) from['phone'] = '+' + int(1, 99) + ' ' + int(100, 999) + ' ' + int(1000, 9999)
  if (chance(0.3)) from['physical_address'] = text(6) + '\n' + text(4)
  if (chance(0.3)) from['tax_id'] = 'TX-' + int(1000, 99999)
  if (chance(0.5)) client['wallet_address'] = address()
  if (chance(0.4)) client['email'] = 'client' + int(0, 999) + pick(MAIL)
  if (chance(0.3)) client['phone'] = '+' + int(1, 99) + ' ' + int(100, 999) + ' ' + int(1000, 9999)
  if (chance(0.3)) client['physical_address'] = text(6)
  if (chance(0.3)) client['tax_id'] = 'CL-' + int(1000, 99999)
  const items = Array.from({ length: int(1, 5) }, () => ({
    description: text(5),
    quantity: quantity(),
    rate: bigAmount(),
  }))
  const invoice: Json = {
    invoice_id: (chance(0.5) ? 'INV-' : '') + 'PROP-' + i + '-' + int(0, 99999),
    issued_at,
    due_at: issued_at + int(0, 40_000_000),
    network_id,
    currency: pick(CURRENCIES),
    decimals: int(0, 18),
    from,
    client,
    items,
    total: bigAmount(),
    salt: randomHex(16),
  }
  if (chance(0.5)) {
    const known = KNOWN_TOKENS[network_id]!
    invoice['token_address'] = chance(0.5) ? pick(known) : address()
  }
  if (chance(0.5)) invoice['notes'] = text(40).slice(0, 280)
  if (chance(0.3)) invoice['tax'] = String(int(1, 30)) + (chance(0.3) ? '.5' : '')
  if (chance(0.3)) invoice['discount'] = String(int(1, 30))
  return invoice
}

// --- case lists --------------------------------------------------------------

// Fractional quantities. 0.07, 19.99, 1.005 and 0.1+0.2 are the documented
// real-world values; the rest probe scale boundaries (1..9) and float noise.
const QUANTITY_VALUES: Array<[string, number]> = [
  ['0.07', 0.07],
  ['19.99', 19.99],
  ['1.005', 1.005],
  ['0.1+0.2', 0.1 + 0.2],
  ['0.5', 0.5],
  ['1.5', 1.5],
  ['2.25', 2.25],
  ['0.1', 0.1],
  ['0.01', 0.01],
  ['0.001', 0.001],
  ['33.33', 33.33],
  ['12.5', 12.5],
  ['123456.789', 123456.789],
  ['0.000000001', 0.000000001],
  ['1', 1],
  ['7', 7],
  ['100', 100],
  ['4294967295', 4294967295],
]

function quantityInvoices(): Array<[string, Json]> {
  return QUANTITY_VALUES.map(([label, q]) => [
    'quantity-' + label,
    baseInvoice({
      invoice_id: 'INV-QTY-' + label,
      items: [{ description: 'Consulting', quantity: q, rate: '1000000' }],
    }),
  ])
}

function v4Invoices(): Array<[string, Json]> {
  const v4 = JSON.parse(fs.readFileSync(V4_PATH, 'utf-8')) as {
    vectors: Array<{
      name: string
      decoded?: Json | null
      diagnostic?: string
      roundtrip?: boolean
      canonical_hex?: string
    }>
  }
  return v4.vectors
    .filter(
      (v) =>
        v.decoded &&
        v.canonical_hex &&
        !v.diagnostic?.startsWith('malformed') &&
        v.roundtrip !== false,
    )
    .map((v) => ['v4-' + v.name, v.decoded!])
}

// --- snake_case codec Invoice -> camelCase vl/app Invoice --------------------

function toAppInvoice(d: Json): never {
  const from = d['from'] as Json
  const client = d['client'] as Json
  const items = d['items'] as Json[]
  return {
    invoiceId: d['invoice_id'],
    issuedAt: d['issued_at'],
    dueAt: d['due_at'],
    networkId: d['network_id'],
    currency: d['currency'],
    decimals: d['decimals'],
    tokenAddress: d['token_address'],
    from: {
      name: from['name'],
      walletAddress: from['wallet_address'],
      email: from['email'],
      phone: from['phone'],
      physicalAddress: from['physical_address'],
      taxId: from['tax_id'],
    },
    client: {
      name: client['name'],
      walletAddress: client['wallet_address'],
      email: client['email'],
      phone: client['phone'],
      physicalAddress: client['physical_address'],
      taxId: client['tax_id'],
    },
    items: items.map((i) => ({
      description: i['description'],
      quantity: i['quantity'],
      rate: i['rate'],
    })),
    notes: d['notes'],
    tax: d['tax'],
    discount: d['discount'],
    total: d['total'],
  } as never
}

function expectedDecoded(invoice: Json): Json {
  const out = structuredClone(invoice)
  const lower = (o: Json, key: string): void => {
    if (typeof o[key] === 'string') o[key] = (o[key] as string).toLowerCase()
  }
  lower(out['from'] as Json, 'wallet_address')
  lower(out['client'] as Json, 'wallet_address')
  lower(out, 'token_address')
  // Dictionary currencies come back in their canonical spelling (e.g. 'USDC.e' -> 'USDC.E').
  const code = encodeCurrency(out['currency'] as string)
  if (code !== null) out['currency'] = decodeCurrency(code) ?? out['currency']
  for (const item of out['items'] as Json[]) {
    const buf: number[] = []
    writeQuantity(buf, item['quantity'] as number)
    item['quantity'] = readQuantity(new Uint8Array(buf), 0).value
  }
  return out
}

const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex')
const fromHex = (h: string): Uint8Array => new Uint8Array(Buffer.from(h, 'hex'))

test('generate vectors/ts-oracle.json from the deployed vl/app codec', async () => {
  const ref = process.env['VOIDPAY_REF']
  const commit = process.env['VOIDPAY_COMMIT']
  if (!ref || !commit)
    throw new Error('VOIDPAY_REF and VOIDPAY_COMMIT must name the vl/app release being captured')

  const inputs: Array<[string, OracleCase['group'], Json]> = [
    ...v4Invoices().map(([id, inv]) => [id, 'v4', inv] as [string, 'v4', Json]),
    ...quantityInvoices().map(([id, inv]) => [id, 'quantity', inv] as [string, 'quantity', Json]),
    ...Array.from(
      { length: PROPERTY_CASES },
      (_, i) =>
        ['property-' + String(i).padStart(4, '0'), 'property', randomInvoice(i)] as [
          string,
          'property',
          Json,
        ],
    ),
  ]

  const cases: OracleCase[] = []
  const rejected: string[] = []
  for (const [id, group, invoice] of inputs) {
    try {
      const wire = decodeBase64url(
        await encodeInvoice(toAppInvoice(invoice), fromHex(invoice['salt'] as string)),
      )
      const canonical = await decompressPayload(wire)
      cases.push({
        id,
        group,
        invoice,
        decoded: expectedDecoded(invoice),
        canonical_hex: toHex(canonical),
        wire_hex: toHex(wire),
      })
    } catch (err) {
      rejected.push(id + ': ' + (err instanceof Error ? err.message : String(err)))
    }
  }
  if (rejected.length > 0) {
    throw new Error(
      'vl/app encoder rejected generated inputs (fix the generator):\n' + rejected.join('\n'),
    )
  }

  const ids = new Set(cases.map((c) => c.id))
  if (ids.size !== cases.length) throw new Error('duplicate oracle case ids')

  const body = JSON.stringify(cases)
  const out = {
    schema_version: 1,
    frozen: true,
    source: { repo: 'ignromanov/voidpay', ref, commit },
    generator: 'packages/codec/scripts/generate-ts-oracle.test.ts',
    prng_seed: PRNG_SEED,
    case_count: cases.length,
    content_hash: crypto.createHash('sha256').update(body).digest('hex'),
    cases,
  }
  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + '\n')
  console.log('[ts-oracle] wrote ' + cases.length + ' cases -> ' + OUT_PATH)
}, 300_000)
