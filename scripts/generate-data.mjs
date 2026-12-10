#!/usr/bin/env node
/**
 * Generates src/assets/static/data/data.json, the sample dataset Tola runs on.
 *
 *   npm run data            # same seed -> byte-identical file
 *   SEED=7 npm run data     # a different but equally plausible store
 *
 * The store, people and transactions are fictional. Gold rates follow the
 * published Indian retail rate (about ₹13,118/g 24K and ₹12,025/g 22K on
 * 10 Dec 2026) and the year's real festival calendar; everything else is a
 * seeded simulation. Every order line is priced with the same pricing
 * module the Estimator and the API use, so totals always reconcile.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { priceEstimate, DEFAULT_SETTINGS } from '../src/assets/js/tola/core/pricing.js'
import { addDays, daysBetween, keyToMs, toIstIso, weekday } from '../src/assets/js/tola/core/time.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/assets/static/data/data.json')

const AS_OF = '2026-12-11'
const DAYS = 365
const START = addDays(AS_OF, -(DAYS - 1))

// ---------------------------------------------------------------- random
let seed = Number(process.env.SEED ?? 20261211) >>> 0
const rand = () => {
  // mulberry32
  seed = (seed + 0x6d2b79f5) >>> 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (a, b) => a + (b - a) * rand()
const int = (a, b) => Math.floor(between(a, b + 1))
const pick = (arr) => arr[Math.floor(rand() * arr.length)]
const chance = (p) => rand() < p
const weighted = (pairs) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0)
  let r = rand() * total
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v
  return pairs[pairs.length - 1][0]
}
const gaussian = () => {
  const u = 1 - rand()
  const v = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
const poisson = (lambda) => {
  let L = Math.exp(-lambda), k = 0, p = 1
  do { k++; p *= rand() } while (p > L)
  return k - 1
}
const r3 = (n) => Math.round(n * 1000) / 1000
/** Drop null/zero-default keys so the JSON stays lean. */
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== null && v !== undefined && !(k === 'stoneWt' && v === 0) && !(k === 'stoneValue' && v === 0) && !(k === 'pieces' && v === 1)))
const pad = (n, w) => String(n).padStart(w, '0')
const HUID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'
const huid = () => Array.from({ length: 6 }, () => pick(HUID_CHARS)).join('')

// ---------------------------------------------------------------- calendar
// Real 2026 dates that move jewellery sales in Andhra Pradesh.
const EVENTS = [
  { date: '2026-01-14', name: 'Sankranti', lift: 2.2 },
  { date: '2026-04-19', name: 'Akshaya Tritiya', lift: 4.6, coins: true },
  { date: '2026-11-06', name: 'Dhanteras', lift: 5.2, coins: true },
  { date: '2026-11-08', name: 'Deepavali', lift: 1.6 },
]
// Wedding (muhurtham) seasons lift demand; Ashadam is avoided for gold and weddings.
const SEASONS = [
  { from: '2026-01-20', to: '2026-03-25', name: 'Magha–Phalguna weddings', lift: 1.25 },
  { from: '2026-04-20', to: '2026-06-10', name: 'Vaisakha weddings', lift: 1.35 },
  { from: '2026-06-26', to: '2026-07-24', name: 'Ashadam', lift: 0.55 },
  { from: '2026-08-01', to: '2026-08-31', name: 'Shravanam', lift: 1.22 },
  { from: '2026-11-15', to: '2026-12-31', name: 'Karthika–Margashira weddings', lift: 1.3 },
  { from: '2025-12-12', to: '2025-12-31', name: 'Margashira weddings', lift: 1.2 },
]
const eventOn = (key) => EVENTS.find((e) => e.date === key)
const seasonLift = (key) => SEASONS.filter((s) => key >= s.from && key <= s.to).reduce((m, s) => m * s.lift, 1)

// ---------------------------------------------------------------- rates
// Piecewise anchors for 24K ₹/g; daily noise is an AR(1) process on top.
const GOLD_ANCHORS = [
  ['2025-12-12', 12940], ['2026-01-20', 13180], ['2026-03-01', 13460],
  ['2026-04-19', 13920], ['2026-06-15', 13280], ['2026-07-25', 12610],
  ['2026-09-10', 12880], ['2026-11-06', 13360], ['2026-12-11', 13118],
]
const SILVER_ANCHORS = [
  ['2025-12-12', 162400], ['2026-03-01', 171800], ['2026-05-10', 178900],
  ['2026-07-25', 158300], ['2026-10-01', 169500], ['2026-12-11', 172600],
]
const interp = (anchors, key) => {
  for (let i = 0; i < anchors.length - 1; i++) {
    const [a, va] = anchors[i], [b, vb] = anchors[i + 1]
    if (key >= a && key <= b) {
      const t = daysBetween(a, key) / Math.max(1, daysBetween(a, b))
      const s = t * t * (3 - 2 * t) // smoothstep between anchors
      return va + (vb - va) * s
    }
  }
  return anchors[anchors.length - 1][1]
}

const rateHistory = []
let goldNoise = 0, silverNoise = 0
for (let i = 0; i < DAYS; i++) {
  const key = addDays(START, i)
  goldNoise = goldNoise * 0.82 + gaussian() * 0.0032
  silverNoise = silverNoise * 0.8 + gaussian() * 0.0065
  const last = key === AS_OF
  const k24 = last ? 13118 : Math.round(interp(GOLD_ANCHORS, key) * (1 + goldNoise))
  const silverKg = last ? 172600 : Math.round((interp(SILVER_ANCHORS, key) * (1 + silverNoise)) / 10) * 10
  rateHistory.push({
    date: key,
    k24,
    k22: last ? 12025 : Math.round(k24 * 0.91668),
    k18: last ? 9839 : Math.round(k24 * 0.75),
    silverKg,
  })
}
const rateOn = new Map(rateHistory.map((r) => [r.date, r]))

// ---------------------------------------------------------------- people
const STAFF = [
  { id: 'S01', name: 'Sravani Kolli', role: 'Senior sales', initials: 'SK' },
  { id: 'S02', name: 'Venkat Rao', role: 'Sales', initials: 'VR' },
  { id: 'S03', name: 'Harika Pothula', role: 'Sales', initials: 'HP' },
  { id: 'S04', name: 'Imran Shaik', role: 'Floor manager', initials: 'IS' },
  { id: 'S05', name: 'Ramesh Babu', role: 'Cashier', initials: 'RB' },
]
const SELLERS = [['S01', 0.32], ['S02', 0.26], ['S03', 0.27], ['S04', 0.15]]

const KARIGARS = [
  { id: 'K01', name: 'Bapi Das', craft: 'Bengali work, stone setting', town: 'Vijayawada' },
  { id: 'K02', name: 'Srinu Achari', craft: 'Temple jewellery', town: 'Machilipatnam' },
  { id: 'K03', name: 'Ramana Chary', craft: 'Chains', town: 'Proddatur' },
  { id: 'K04', name: 'Subrata Manna', craft: 'Nakshi work', town: 'Vijayawada' },
  { id: 'K05', name: 'Mahesh Kumar', craft: 'Repairs and polish', town: 'Vijayawada' },
]

const FEMALE = ['Sravani', 'Lakshmi', 'Padma', 'Swathi', 'Divya', 'Harika', 'Keerthi', 'Anusha', 'Bhavani', 'Sirisha', 'Madhavi', 'Sowmya', 'Pavani', 'Ramya', 'Tejaswi', 'Jyothi', 'Kavya', 'Sailaja', 'Vani', 'Aruna', 'Haritha', 'Mounika', 'Nagamani', 'Durga', 'Saritha', 'Fathima', 'Ayesha', 'Mary']
const MALE = ['Venkatesh', 'Srinivas', 'Ramesh', 'Suresh', 'Ravi Teja', 'Kiran', 'Naveen', 'Prasad', 'Mahesh', 'Sai Kumar', 'Chandra', 'Murali', 'Vamsi', 'Pavan', 'Anil', 'Raghu', 'Satish', 'Harsha', 'Gopi', 'Nagaraju', 'Rafi', 'Joseph']
const SURNAMES = ['Reddy', 'Rao', 'Naidu', 'Chowdary', 'Varma', 'Sharma', 'Raju', 'Kumar', 'Prasad', 'Murthy', 'Sastry', 'Gupta', 'Shaik', 'Syed', 'Kolli', 'Pothula', 'Gadde', 'Yarlagadda', 'Vemuri', 'Bandaru', 'Kancharla', 'Nallamothu']
const TOWNS = [['Vijayawada', 0.6], ['Guntur', 0.12], ['Eluru', 0.07], ['Machilipatnam', 0.06], ['Tenali', 0.06], ['Gudivada', 0.05], ['Amaravati', 0.04]]

const customers = []
const newCustomer = (sinceKey) => {
  const female = chance(0.62)
  const c = {
    id: `C-${1001 + customers.length}`,
    name: `${pick(female ? FEMALE : MALE)} ${pick(SURNAMES)}`,
    phone: `${pick(['98', '99', '94', '90', '70', '81', '63'])}••• ••${pad(int(0, 999), 3)}`,
    town: weighted(TOWNS),
    since: sinceKey,
  }
  customers.push(c)
  return c
}
// Customers who had already bought before the data window starts.
for (let i = 0; i < 240; i++) newCustomer(addDays(START, -int(30, 2200)))
const customerWeight = new Map(customers.map((c) => [c.id, between(0.2, 1) ** 2]))

// ---------------------------------------------------------------- catalogue
// Weights are grams; VA is value addition (wastage) %; making is ₹ per gram.
const CATALOGUE = {
  necklace: {
    label: 'Necklaces', code: 'NK', weight: 0.08,
    names: ['Kasulaperu (coin necklace)', 'Lakshmi haram', 'Temple choker', 'Guttapusalu necklace', 'Mango mala', 'Kemp stone haram', 'Antique kundan choker', 'Pearl-drop necklace'],
    gross: [14, 46], va: [12, 18], making: [0, 0], stone: 0.45,
  },
  chain: {
    label: 'Chains', code: 'CH', weight: 0.22,
    names: ['Rope chain', 'Box chain', 'Figaro chain', 'Curb chain', 'Singapore chain', 'Twisted machine chain', 'Anchor chain', 'Ball chain'],
    gross: [4, 24], va: [7, 12], making: [0, 0], stone: 0,
  },
  ring: {
    label: 'Rings', code: 'RG', weight: 0.2,
    names: ['Plain band', 'Navaratna ring', "Men's signet ring", 'Cocktail ring', 'Couple bands (pair)', 'Solitaire ring'],
    gross: [2.2, 8], va: [10, 14], making: [0, 300], stone: 0.35,
  },
  earring: {
    label: 'Earrings', code: 'ER', weight: 0.18,
    names: ['Temple jhumkas', 'Chandbali', 'Kemp studs', 'Hoop bali', 'Buttalu', 'Diamond studs'],
    gross: [3, 14], va: [12, 16], making: [0, 350], stone: 0.4,
  },
  bangle: {
    label: 'Bangles', code: 'BG', weight: 0.12,
    names: ['Nakshi bangles (pair)', 'Plain kada', 'Antique bangles (pair)', 'Kemp bangles (pair)', 'Machine-cut bangles (set of 4)'],
    gross: [10, 36], va: [9, 13], making: [0, 0], stone: 0.15,
  },
  mangalsutra: {
    label: 'Mangalsutra', code: 'MS', weight: 0.07,
    names: ['Nallapusalu, short', 'Nallapusalu, long', 'Mangalsutra with pustelu', 'Thali chain'],
    gross: [6, 24], va: [10, 14], making: [0, 0], stone: 0.9,
  },
  coin: {
    label: 'Coins & bars', code: 'CN', weight: 0.08,
    names: ['Lakshmi coin', 'Plain coin', 'Gold bar'],
    gross: [1, 20], va: [0, 0], making: [0, 0], stone: 0,
  },
  silver: {
    label: 'Silver', code: 'SV', weight: 0.05,
    names: ['Pooja thali set', 'Kamakshi deepam (pair)', 'Anklets (pair)', 'Kumkum bharani', 'Silver glass', 'Silver plate'],
    gross: [20, 420], va: [5, 8], making: [10, 40], stone: 0,
  },
}
const CATEGORY_KEYS = Object.keys(CATALOGUE)
const COIN_WEIGHTS = [1, 2, 4, 5, 8, 10, 20]

/** One piece of jewellery, specified the way the counter writes it up. */
function makePiece(category) {
  const spec = CATALOGUE[category]
  const name = pick(spec.names)
  let metal = 'gold'
  let karat = '22K'
  let grossWt = between(...spec.gross)
  let stoneWt = 0
  let stoneValue = 0
  let stoneDesc = null
  let making = { type: 'per_gram', value: Math.round(between(...spec.making) / 10) * 10 }

  if (category === 'coin') {
    karat = '24K'
    grossWt = pick(COIN_WEIGHTS)
    making = { type: 'flat', value: grossWt >= 10 ? 450 : 150 + grossWt * 25 }
  } else if (category === 'silver') {
    metal = 'silver'
    karat = chance(0.7) ? '925' : '999'
  } else if (name.includes('Solitaire') || name.includes('Diamond') || (category === 'ring' && chance(0.18))) {
    karat = '18K'
    stoneWt = r3(between(0.06, 0.4))
    stoneValue = Math.round(between(9000, 68000) / 100) * 100
    stoneDesc = `${(stoneWt * 5).toFixed(2)} ct diamonds, VS-GH`
    making = { type: 'percent', value: Math.round(between(10, 16)) }
  } else if (chance(spec.stone)) {
    const kemp = name.toLowerCase().includes('kemp') || name.includes('Temple') || name.includes('Navaratna')
    stoneWt = r3(between(0.3, category === 'mangalsutra' ? 3.5 : 2.4))
    stoneValue = Math.round((stoneWt * between(kemp ? 1800 : 1200, kemp ? 3600 : 2600)) / 10) * 10
    stoneDesc = category === 'mangalsutra' ? 'Black beads' : kemp ? 'Kemp stones' : name.includes('Pearl') ? 'South Sea pearls' : 'CZ and rubies'
  }

  return {
    category,
    name,
    metal,
    karat,
    grossWt: r3(grossWt),
    stoneWt,
    vaPct: category === 'coin' ? 0 : Math.round(between(...spec.va) * 2) / 2,
    making,
    stoneValue,
    stoneDesc,
    pieces: name.includes('(pair)') ? 2 : name.includes('set of 4') ? 4 : 1,
  }
}

// ---------------------------------------------------------------- orders
const orders = []
const estimates = []
const jobs = []
let invoiceSeq = 0
let estimateSeq = 0
const ESTIMATE_WINDOW = 120 // estimates are kept for the last 120 days

const daySerial = new Map()
const docId = (prefix, key, seq) => `${prefix}-${key.slice(2, 4)}${key.slice(5, 7)}-${pad(seq, 4)}`

for (let i = 0; i < DAYS; i++) {
  const key = addDays(START, i)
  const rates = rateOn.get(key)
  const ev = eventOn(key)
  const wd = weekday(key)
  let lambda = 3.1 * seasonLift(key) * (ev?.lift ?? 1)
  if (wd === 0 || wd === 6) lambda *= 1.35
  if (wd === 2) lambda *= 0.82
  const n = poisson(lambda)
  const isRecent = daysBetween(key, AS_OF) < ESTIMATE_WINDOW

  for (let j = 0; j < n; j++) {
    // Store hours 10:00–21:00, busiest in the evening.
    const minute = Math.round(Math.min(20 * 60 + 50, Math.max(10 * 60 + 10, 15.5 * 60 + gaussian() * 150 + (chance(0.4) ? 150 : 0))))
    const atMs = keyToMs(key) + minute * 60000 + int(0, 59) * 1000

    const repeat = chance(0.68)
    let customer
    if (repeat) {
      const pool = customers.filter((c) => c.since <= key)
      customer = weighted(pool.map((c) => [c, customerWeight.get(c.id) ?? 0.5]))
    } else {
      customer = newCustomer(key)
      customerWeight.set(customer.id, between(0.1, 0.6))
    }

    const lineCount = weighted([[1, 0.68], [2, 0.25], [3, 0.07]])
    const lines = []
    for (let l = 0; l < lineCount; l++) {
      const category = ev?.coins && chance(0.55) ? 'coin' : weighted(CATEGORY_KEYS.map((k) => [k, CATALOGUE[k].weight]))
      const piece = makePiece(category)
      const seq = (daySerial.get(category) ?? 0) + 1
      daySerial.set(category, seq)
      lines.push({
        ...piece,
        sku: `${CATALOGUE[category].code}-${piece.karat.replace('K', '')}-${pad(seq, 4)}`,
        huid: piece.metal === 'gold' ? huid() : null,
      })
    }

    // Exchange gold is usually less than what is being bought, so the
    // customer still pays a balance; cap it at 85% of the new gold weight.
    const newGoldWt = lines.filter((l) => l.metal === 'gold' && l.karat !== '24K').reduce((s, l) => s + l.grossWt - l.stoneWt, 0)
    const oldGold = newGoldWt > 4 && chance(0.21)
      ? { weight: r3(newGoldWt * between(0.2, 0.85)), fineness: weighted([[916, 0.55], [875, 0.25], [833, 0.12], [750, 0.08]]), deductionPct: weighted([[2, 0.6], [3, 0.3], [4, 0.1]]) }
      : null
    const discount = chance(0.12) ? Math.round(between(500, 6000) / 100) * 100 : 0
    const priced = priceEstimate({ lines, oldGold, discount }, rates, DEFAULT_SETTINGS)
    const custom = chance(0.09) && !ev
    const age = daysBetween(key, AS_OF)

    let status = 'delivered'
    let dueOn = null
    if (custom) {
      dueOn = addDays(key, int(10, 24))
      const left = daysBetween(AS_OF, dueOn)
      status = left > 8 ? 'booked' : left > 2 ? 'in_making' : left >= 0 ? 'ready' : age < 40 && chance(0.25) ? 'ready' : 'delivered'
    }
    if (chance(0.012)) status = 'cancelled'

    const payable = priced.totals.payable
    const mode = payable <= 0 ? 'Exchange'
      : payable >= 300000 ? weighted([['Bank transfer', 0.7], ['Card', 0.1], ['Split', 0.2]])
      : payable > DEFAULT_SETTINGS.cashLimit ? weighted([['UPI', 0.3], ['Card', 0.3], ['Bank transfer', 0.25], ['Split', 0.15]])
      : weighted([['UPI', 0.42], ['Card', 0.22], ['Cash', 0.24], ['Split', 0.12]])

    invoiceSeq++
    const order = {
      id: docId('INV', key, invoiceSeq),
      date: toIstIso(atMs),
      customerId: customer.id,
      staffId: weighted(SELLERS),
      channel: custom ? 'custom' : 'counter',
      status,
      dueOn,
      // Lines keep the counter's inputs plus two derived numbers used in
      // aggregation (netWt, amount). The full breakdown is re-priced from
      // the inputs and that day's rate with the shared pricing module.
      lines: lines.map((l, idx) => compact({
        sku: l.sku, name: l.name, category: l.category, metal: l.metal, karat: l.karat,
        grossWt: l.grossWt, stoneWt: l.stoneWt, vaPct: l.vaPct, making: l.making,
        stoneValue: l.stoneValue, pieces: l.pieces, huid: l.huid, stoneDesc: l.stoneDesc,
        netWt: priced.lines[idx].netWt, amount: priced.lines[idx].taxable,
      })),
      oldGold: priced.oldGold && { weight: priced.oldGold.weight, fineness: priced.oldGold.fineness, deductionPct: priced.oldGold.deductionPct, value: priced.oldGold.value },
      discount,
      totals: {
        taxable: priced.totals.taxable, gst: priced.totals.gst, oldGold: priced.totals.oldGold,
        roundOff: priced.totals.roundOff, payable: priced.totals.payable,
        netWt: priced.totals.netWt, pieces: priced.totals.pieces,
      },
      payment: { mode, panQuoted: priced.flags.panRequired },
    }
    orders.push(order)

    // Custom orders go to a karigar as job work.
    if (custom && status !== 'cancelled') {
      const karigar = pick(KARIGARS.slice(0, 4))
      const issued = r3(order.totals.netWt * between(1.02, 1.08))
      const done = ['ready', 'delivered'].includes(status)
      jobs.push({
        id: `JW-${pad(jobs.length + 101, 4)}`,
        karigarId: karigar.id,
        orderId: order.id,
        item: lines[0].name,
        issuedOn: addDays(key, 1),
        dueOn: addDays(dueOn, -2),
        goldIssued: issued,
        goldReturned: done ? r3(order.totals.netWt) : 0,
        status: done ? 'returned' : 'with_karigar',
      })
    }

    // Most sales start as a printed estimate.
    if (isRecent && chance(0.72)) {
      estimateSeq++
      estimates.push({
        id: docId('EST', key, estimateSeq),
        date: toIstIso(atMs - int(8, 95) * 60000),
        customerId: customer.id,
        staffId: order.staffId,
        value: priced.totals.payable,
        netWt: priced.totals.netWt,
        convertedTo: order.id,
      })
    }
  }

  // Walk-ins who took an estimate and left.
  if (isRecent) {
    const walkaways = poisson(lambda * 1.25)
    for (let w = 0; w < walkaways; w++) {
      const piece = makePiece(weighted(CATEGORY_KEYS.map((k) => [k, CATALOGUE[k].weight])))
      const priced = priceEstimate({ lines: [piece] }, rates, DEFAULT_SETTINGS)
      estimateSeq++
      const minute = int(10 * 60 + 15, 20 * 60 + 40)
      estimates.push({
        id: docId('EST', key, estimateSeq),
        date: toIstIso(keyToMs(key) + minute * 60000),
        customerId: chance(0.4) ? pick(customers).id : null,
        staffId: weighted(SELLERS),
        value: priced.totals.payable,
        netWt: priced.totals.netWt,
        convertedTo: null,
      })
    }
  }
}
estimates.sort((a, b) => a.date.localeCompare(b.date))

// Repairs and stock replenishment keep karigars busy beyond custom orders.
for (let i = 0; i < 26; i++) {
  const issuedOn = addDays(AS_OF, -int(1, 75))
  const karigar = pick(KARIGARS)
  const issued = r3(between(8, 120))
  const dueOn = addDays(issuedOn, int(7, 30))
  const done = dueOn < AS_OF ? chance(0.82) : chance(0.15)
  jobs.push({
    id: `JW-${pad(jobs.length + 101, 4)}`,
    karigarId: karigar.id,
    orderId: null,
    item: karigar.id === 'K05' ? pick(['Polish and repair lot', 'Clasp repairs', 'Re-sizing rings']) : `Stock: ${pick(CATALOGUE[pick(['chain', 'earring', 'ring', 'necklace', 'bangle'])].names)}`,
    issuedOn,
    dueOn,
    goldIssued: issued,
    goldReturned: done ? r3(issued * between(0.955, 0.985)) : 0,
    status: done ? 'returned' : 'with_karigar',
  })
}
jobs.sort((a, b) => a.issuedOn.localeCompare(b.issuedOn))

// ---------------------------------------------------------------- stock
const TARGET_STOCK = { necklace: 22, chain: 48, ring: 54, earring: 46, bangle: 28, mangalsutra: 16, coin: 26, silver: 22 }
const REORDER_LEVEL = { necklace: 15, chain: 30, ring: 35, earring: 30, bangle: 18, mangalsutra: 10, coin: 20, silver: 12 }
const inventory = []
let trayNo = 0
const traysFor = {}
for (const category of CATEGORY_KEYS) {
  traysFor[category] = [`T-${pad(++trayNo, 2)}`, `T-${pad(++trayNo, 2)}`]
  // A few categories run below their reorder level, as real stock does after a festival.
  const shortfall = { necklace: 0.62, coin: 0.5, mangalsutra: 0.85 }[category] ?? between(0.9, 1.08)
  const count = Math.round(TARGET_STOCK[category] * shortfall)
  for (let i = 0; i < count; i++) {
    const piece = makePiece(category)
    const status = weighted([['in_stock', 0.86], ['reserved', 0.08], ['on_approval', 0.06]])
    inventory.push(compact({
      sku: `${CATALOGUE[category].code}-${piece.karat.replace('K', '')}-${pad(5000 + inventory.length, 4)}`,
      name: piece.name,
      category,
      metal: piece.metal,
      karat: piece.karat,
      fineness: piece.metal === 'gold' ? { '24K': 999, '22K': 916, '18K': 750 }[piece.karat] : Number(piece.karat),
      grossWt: piece.grossWt,
      stoneWt: piece.stoneWt,
      netWt: r3(piece.grossWt - piece.stoneWt),
      vaPct: piece.vaPct,
      making: piece.making,
      stoneValue: piece.stoneValue,
      stoneDesc: piece.stoneDesc,
      pieces: piece.pieces,
      huid: piece.metal === 'gold' ? huid() : null,
      tray: pick(traysFor[category]),
      source: chance(0.55) ? pick(KARIGARS.slice(0, 4)).id : 'Wholesale',
      addedOn: addDays(AS_OF, -Math.floor(between(0, 1) ** 1.8 * 330)),
      status,
    }))
  }
}

// ---------------------------------------------------------------- write
const data = {
  meta: {
    schemaVersion: 1,
    asOf: AS_OF,
    generatedBy: 'scripts/generate-data.mjs',
    note: 'Sample data. Store, people and transactions are fictional; gold rates follow published Indian retail rates.',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
  },
  store: {
    name: 'Kanaka Jewellers',
    branch: 'Labbipet, Vijayawada',
    gstin: '37ABCDE1234F1Z5',
    hours: { open: '10:00', close: '21:00' },
  },
  settings: DEFAULT_SETTINGS,
  categories: CATEGORY_KEYS.map((key) => ({ key, label: CATALOGUE[key].label, code: CATALOGUE[key].code, reorderLevel: REORDER_LEVEL[key] })),
  events: EVENTS.map(({ date, name }) => ({ date, name })),
  seasons: SEASONS.map(({ from, to, name }) => ({ from, to, name })),
  rates: { unit: 'INR per gram (silver per kg)', history: rateHistory },
  staff: STAFF,
  karigars: KARIGARS,
  customers,
  inventory,
  orders,
  estimates,
  jobs,
}

// One record per line: readable in a diff and in an editor, ~40% smaller than indent=2.
const serialize = (value) => {
  const parts = Object.entries(value).map(([k, v]) => {
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') {
      return `  ${JSON.stringify(k)}: [\n${v.map((r) => '    ' + JSON.stringify(r)).join(',\n')}\n  ]`
    }
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).some((x) => Array.isArray(x) && x.length > 3)) {
      return `  ${JSON.stringify(k)}: {\n${Object.entries(v).map(([ik, iv]) => Array.isArray(iv)
        ? `    ${JSON.stringify(ik)}: [\n${iv.map((r) => '      ' + JSON.stringify(r)).join(',\n')}\n    ]`
        : `    ${JSON.stringify(ik)}: ${JSON.stringify(iv)}`).join(',\n')}\n  }`
    }
    return `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`
  })
  return `{\n${parts.join(',\n')}\n}\n`
}

mkdirSync(dirname(OUT), { recursive: true })
const text = serialize(data)
JSON.parse(text) // fail loudly if the serializer ever produces invalid JSON
writeFileSync(OUT, text)

const revenue = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totals.payable, 0)
console.log(`data.json: ${(text.length / 1024).toFixed(0)} KB · ${orders.length} orders · ${estimates.length} estimates · ${inventory.length} stock items · ${customers.length} customers · ${jobs.length} karigar jobs`)
console.log(`year revenue ₹${(revenue / 1e7).toFixed(2)} Cr · last rate 24K ₹${rateHistory.at(-1).k24}/g`)
