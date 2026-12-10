/**
 * Jewellery pricing, the way an Indian billing counter computes it.
 *
 * Shared by three callers so a number never disagrees with itself:
 *   - scripts/generate-data.mjs  (prices every sample order line)
 *   - api/estimates.js           (server-side validation of an estimate)
 *   - the Estimator page         (live preview as the counter types)
 *
 * Pure functions only: no DOM, no fetch, no Node APIs.
 *
 * Per line:
 *   net weight   = gross weight - stone weight
 *   metal value  = net weight x rate for that purity
 *   VA (wastage) = metal value x VA %          (value addition)
 *   making       = per gram x net wt | % of metal value | flat
 *   stones       = declared stone value
 *   hallmark     = HUID fee x pieces           (gold only)
 *   taxable      = sum of the above
 * Per estimate:
 *   GST 3% on (taxable - discount), then old gold exchange is deducted,
 *   and the payable is rounded to the rupee with a visible round-off.
 */

export const DEFAULT_SETTINGS = Object.freeze({
  gstRate: 0.03,              // jewellery: 3% on the full value (metal + making + stones)
  hallmarkFeePerPiece: 45,    // BIS HUID hallmarking fee per article
  panThreshold: 200000,       // PAN must be quoted at or above ₹2,00,000
  cashLimit: 199999,          // Sec. 269ST: no cash receipt of ₹2,00,000 or more
  oldGoldDeductionPct: 2,     // melting / testing loss on exchange gold
})

/** Fineness in parts per thousand, as stamped in the hallmark. */
export const PURITIES = Object.freeze({
  gold: Object.freeze({ '24K': 999, '22K': 916, '18K': 750 }),
  silver: Object.freeze({ '999': 999, '925': 925 }),
})

export const MAKING_TYPES = Object.freeze(['per_gram', 'percent', 'flat'])

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const num = (v, fallback = 0) => {
  const n = typeof v === 'string' ? parseFloat(v) : v
  return Number.isFinite(n) ? n : fallback
}

/** Fineness for a metal + karat/grade, e.g. ('gold','22K') -> 916. */
export function finenessOf(metal, karat) {
  return PURITIES[metal]?.[karat] ?? null
}

/**
 * Selling rate per gram for a metal and purity.
 * `rates` = { k24, k22, k18 } in ₹/g and { silverKg } in ₹/kg (999 silver).
 */
export function ratePerGram(rates, metal, karat) {
  if (metal === 'silver') {
    const fine = (rates.silverKg ?? 0) / 1000
    return round2(karat === '925' ? (fine * 925) / 999 : fine)
  }
  const key = { '24K': 'k24', '22K': 'k22', '18K': 'k18' }[karat]
  return key ? num(rates[key]) : 0
}

/**
 * Validate one estimate line. Returns a list of { field, message }.
 * Messages are written for the person at the counter, not for a developer.
 */
export function validateLine(line = {}) {
  const errors = []
  const metal = line.metal ?? 'gold'
  if (!PURITIES[metal]) errors.push({ field: 'metal', message: 'Choose gold or silver.' })
  else if (!finenessOf(metal, line.karat)) errors.push({ field: 'karat', message: 'Choose a purity for this metal.' })

  const gross = num(line.grossWt, NaN)
  const stone = num(line.stoneWt, 0)
  if (!(gross > 0)) errors.push({ field: 'grossWt', message: 'Gross weight must be more than 0 g.' })
  else if (gross > 5000) errors.push({ field: 'grossWt', message: 'Gross weight looks too high (over 5 kg).' })
  if (stone < 0) errors.push({ field: 'stoneWt', message: 'Stone weight cannot be negative.' })
  if (gross > 0 && stone >= gross) errors.push({ field: 'stoneWt', message: 'Stone weight must be less than gross weight.' })

  const va = num(line.vaPct, 0)
  if (va < 0 || va > 40) errors.push({ field: 'vaPct', message: 'VA should be between 0% and 40%.' })

  const making = line.making ?? { type: 'per_gram', value: 0 }
  if (!MAKING_TYPES.includes(making.type)) errors.push({ field: 'making', message: 'Unknown making charge type.' })
  if (num(making.value, 0) < 0) errors.push({ field: 'making', message: 'Making charge cannot be negative.' })
  if (making.type === 'percent' && num(making.value, 0) > 50) errors.push({ field: 'making', message: 'Making % looks too high (over 50%).' })

  if (num(line.stoneValue, 0) < 0) errors.push({ field: 'stoneValue', message: 'Stone value cannot be negative.' })
  const pieces = num(line.pieces, 1)
  if (!Number.isInteger(pieces) || pieces < 1 || pieces > 100) errors.push({ field: 'pieces', message: 'Pieces must be a whole number from 1 to 100.' })
  return errors
}

/** Price one line. Assumes it passed validateLine. */
export function priceLine(line, rates, settings = DEFAULT_SETTINGS) {
  const metal = line.metal ?? 'gold'
  const karat = line.karat
  const grossWt = num(line.grossWt)
  const stoneWt = num(line.stoneWt)
  const netWt = Math.max(0, grossWt - stoneWt)
  const pieces = num(line.pieces, 1)
  const rate = ratePerGram(rates, metal, karat)

  const metalValue = netWt * rate
  const vaPct = num(line.vaPct)
  const vaWt = (netWt * vaPct) / 100
  const vaValue = vaWt * rate

  const making = line.making ?? { type: 'per_gram', value: 0 }
  const mv = num(making.value)
  const makingValue =
    making.type === 'percent' ? (metalValue * mv) / 100 :
    making.type === 'flat' ? mv :
    netWt * mv

  const stoneValue = num(line.stoneValue)
  const hallmarkValue = metal === 'gold' && line.hallmark !== false ? pieces * settings.hallmarkFeePerPiece : 0
  const taxable = metalValue + vaValue + makingValue + stoneValue + hallmarkValue

  return {
    metal,
    karat,
    fineness: finenessOf(metal, karat),
    pieces,
    grossWt: Math.round(grossWt * 1000) / 1000,
    stoneWt: Math.round(stoneWt * 1000) / 1000,
    netWt: Math.round(netWt * 1000) / 1000,
    vaWt: Math.round(vaWt * 1000) / 1000,
    rate,
    metalValue: round2(metalValue),
    vaPct,
    vaValue: round2(vaValue),
    making: { type: making.type, value: mv },
    makingValue: round2(makingValue),
    stoneValue: round2(stoneValue),
    hallmarkValue: round2(hallmarkValue),
    taxable: round2(taxable),
  }
}

/** Value of old gold taken in exchange, after the melting/testing deduction. */
export function priceOldGold(oldGold, rates, settings = DEFAULT_SETTINGS) {
  if (!oldGold || !(num(oldGold.weight) > 0)) return null
  const weight = num(oldGold.weight)
  const fineness = Math.min(999, Math.max(0, num(oldGold.fineness, 916)))
  const deductionPct = num(oldGold.deductionPct, settings.oldGoldDeductionPct)
  const ratePerGramAtPurity = (num(rates.k24) * fineness) / 999
  const gross = weight * ratePerGramAtPurity
  const deduction = (gross * deductionPct) / 100
  return {
    weight,
    fineness,
    deductionPct,
    rate: round2(ratePerGramAtPurity),
    gross: round2(gross),
    deduction: round2(deduction),
    value: round2(gross - deduction),
  }
}

/**
 * Price a whole estimate: lines, optional discount, optional old gold.
 * Returns priced lines, totals and counter flags (PAN, cash cap).
 */
export function priceEstimate({ lines = [], oldGold = null, discount = 0 } = {}, rates, settings = DEFAULT_SETTINGS) {
  const priced = lines.map((l) => priceLine(l, rates, settings))
  const sum = (k) => round2(priced.reduce((a, l) => a + l[k], 0))

  const metal = sum('metalValue')
  const va = sum('vaValue')
  const making = sum('makingValue')
  const stones = sum('stoneValue')
  const hallmark = sum('hallmarkValue')
  const subtotal = round2(metal + va + making + stones + hallmark)
  const disc = Math.min(Math.max(0, num(discount)), subtotal)
  const taxable = round2(subtotal - disc)
  const gst = round2(taxable * settings.gstRate)
  const gross = round2(taxable + gst)
  const old = priceOldGold(oldGold, rates, settings)
  const net = round2(gross - (old?.value ?? 0))
  const payable = Math.round(net)

  return {
    lines: priced,
    oldGold: old,
    totals: {
      metal, va, making, stones, hallmark,
      subtotal,
      discount: round2(disc),
      taxable,
      gst,
      gross,
      oldGold: old?.value ?? 0,
      roundOff: round2(payable - net),
      payable,
      netWt: Math.round(priced.reduce((a, l) => a + l.netWt, 0) * 1000) / 1000,
      pieces: priced.reduce((a, l) => a + l.pieces, 0),
    },
    flags: {
      panRequired: gross >= settings.panThreshold,
      cashCapExceeded: payable > settings.cashLimit,
      refund: payable < 0,
    },
  }
}
