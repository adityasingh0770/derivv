/** The estimate / invoice slip, shared by the Estimator and the order detail drawer. */
import { esc, inr, inr2, grams, dateLong, timeOf } from './format.js'

const SEGMENTS = [
  ['metal', 'Metal', 'var(--t-c2)'],
  ['va', 'Wastage (VA)', 'var(--t-c1)'],
  ['making', 'Making', 'var(--t-c3)'],
  ['stones', 'Stones', 'var(--t-c4)'],
  ['other', 'Hallmark + GST', '#8E7C80'],
]

export function buildup(t) {
  const parts = SEGMENTS.map(([k, name, color]) => ({ name, color, v: k === 'other' ? t.hallmark + t.gst : t[k] }))
  const total = parts.reduce((a, p) => a + Math.max(0, p.v), 0) || 1
  return `<div class="buildup" role="img" aria-label="Price build-up: ${parts.map((p) => `${p.name} ${Math.round((p.v / total) * 100)}%`).join(', ')}">
    <div class="segbar">${parts.filter((p) => p.v > 0).map((p) => `<i style="flex:${p.v};background:${p.color}" title="${esc(p.name)} ${inr(p.v)}"></i>`).join('')}</div>
    <ul class="legend">${parts.filter((p) => p.v > 0).map((p) => `<li><i style="background:${p.color}"></i>${esc(p.name)} <b>${Math.round((p.v / total) * 100)}%</b></li>`).join('')}</ul></div>`
}

const making = (m) => (m.type === 'percent' ? `${m.value}% making` : m.type === 'flat' ? `${inr(m.value)} making` : `${inr(m.value)}/g making`)

/**
 * @param priced  result of priceEstimate() (or getOrder(): lines + totals + oldGold)
 * @param opts    { id, when, customer, rates, validUntil, footer, reconciled }
 */
export function renderSlip(priced, opts = {}) {
  const { lines, totals: t, oldGold, flags } = priced
  const rows = lines.map((l) => `
    <div class="slip-line">
      <div class="l-top"><span>${esc(l.name || `${l.metal === 'silver' ? 'Silver' : 'Gold'} ${l.karat}`)}</span><span class="tnum">${inr2(l.taxable)}</span></div>
      <div class="l-sub">${l.fineness} · ${esc(l.karat)}${l.pieces > 1 ? ` · ${l.pieces} pcs` : ''} · gross ${grams(l.grossWt)}${l.stoneWt ? ` − stone ${grams(l.stoneWt)}` : ''} = <strong>net ${grams(l.netWt)}</strong></div>
      <div class="l-sub">${grams(l.netWt)} × ${inr(l.rate)} = ${inr2(l.metalValue)}${l.vaValue ? ` · VA ${l.vaPct}% ${inr2(l.vaValue)}` : ''}${l.makingValue ? ` · ${making(l.making)} ${inr2(l.makingValue)}` : ''}${l.stoneValue ? ` · stones ${inr2(l.stoneValue)}` : ''}${l.hallmarkValue ? ` · hallmark ${inr2(l.hallmarkValue)}` : ''}${l.huid ? ` · <span class="huid">HUID ${esc(l.huid)}</span>` : ''}</div>
    </div>`).join('')

  const flagItems = []
  if (flags?.panRequired) flagItems.push(['', 'Invoice is ₹2,00,000 or more: quote the customer\'s PAN.'])
  if (flags?.cashCapExceeded) flagItems.push(['bad', 'Payable is above ₹1,99,999: cash cannot be accepted in full (Sec. 269ST). Take it by UPI, card or bank transfer.'])
  if (opts.reconciled === true) flagItems.push(['ok', 'Re-priced from the line inputs at that day\'s rate: matches the stored total.'])
  if (opts.reconciled === false) flagItems.push(['bad', 'Re-priced total differs from the stored total.'])

  return `<article class="slip" aria-label="${esc(opts.id ?? 'Estimate')}">
    <div class="slip-head">
      <div><div class="slip-store">${esc(opts.store ?? 'Kanaka Jewellers')}</div><div class="slip-meta" style="text-align:left">${esc(opts.branch ?? 'Labbipet, Vijayawada')}</div></div>
      <div class="slip-meta"><div><strong>${esc(opts.id ?? 'Estimate')}</strong></div>${opts.when ? `<div>${dateLong(opts.when)}, ${timeOf(opts.when)}</div>` : ''}${opts.customer ? `<div>${esc(opts.customer)}</div>` : ''}${opts.rates ? `<div>${opts.rates.date ? `Rates of ${dateLong(opts.rates.date + 'T12:00:00+05:30')}` : `Board ${esc(opts.rates.revisedAt ?? '')}`} · 22K ${inr(opts.rates.k22)}/g</div>` : ''}</div>
    </div>
    ${rows || '<div class="slip-empty">Add an item to see the estimate.</div>'}
    ${lines.length ? `
    <div class="slip-row"><span>Metal</span><span>${inr2(t.metal)}</span></div>
    ${t.va ? `<div class="slip-row"><span>Wastage (VA)</span><span>${inr2(t.va)}</span></div>` : ''}
    ${t.making ? `<div class="slip-row"><span>Making charges</span><span>${inr2(t.making)}</span></div>` : ''}
    ${t.stones ? `<div class="slip-row"><span>Stones</span><span>${inr2(t.stones)}</span></div>` : ''}
    ${t.hallmark ? `<div class="slip-row"><span>Hallmark (HUID)</span><span>${inr2(t.hallmark)}</span></div>` : ''}
    ${t.discount ? `<div class="slip-row less"><span>Discount</span><span>− ${inr2(t.discount)}</span></div>` : ''}
    <div class="slip-row sub-total"><span>Taxable value</span><span>${inr2(t.taxable)}</span></div>
    <div class="slip-row"><span>GST 3%</span><span>${inr2(t.gst)}</span></div>
    ${oldGold ? `<div class="slip-row less"><span>Old gold ${grams(oldGold.weight)} at ${oldGold.fineness} (less ${oldGold.deductionPct}%)</span><span>− ${inr2(oldGold.value)}</span></div>` : ''}
    ${t.roundOff ? `<div class="slip-row"><span>Round off</span><span>${t.roundOff > 0 ? '+' : '−'} ${inr2(Math.abs(t.roundOff))}</span></div>` : ''}
    <div class="slip-pay"><span class="pay-label">${t.payable < 0 ? 'We pay you' : 'Payable'}</span><span class="pay-fig tnum">${inr(Math.abs(t.payable))}</span></div>
    ${buildup(t)}
    ${flagItems.length ? `<ul class="slip-flags">${flagItems.map(([c, m]) => `<li class="${c}"><i class="bi bi-${c === 'ok' ? 'check-circle-fill' : c === 'bad' ? 'x-octagon-fill' : 'exclamation-triangle-fill'}" aria-hidden="true"></i><span>${esc(m)}</span></li>`).join('')}</ul>` : ''}` : ''}
    ${opts.footer ? `<p class="slip-note">${esc(opts.footer)}</p>` : ''}
  </article>`
}
