/** Display helpers. Indian digit grouping (₹12,34,567) and IST dates. */
const nf0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })
const nf2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf3 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const TZ = 'Asia/Kolkata'

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const inr = (n) => `₹${nf0.format(Math.round(n))}`
export const inr2 = (n) => `₹${nf2.format(n)}`
export const int = (n) => nf0.format(n)
export const grams = (n, digits = 3) => `${(digits === 3 ? nf3 : nf2).format(n)} g`
export const g1 = (n) => `${nf1.format(n)} g`

/** ₹3.06 Cr, ₹86.0 L, ₹12,400 */
export function inrShort(n) {
  const a = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(a >= 1e8 ? 1 : 2)}\u00A0Cr`
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(a >= 1e6 ? 1 : 2)}\u00A0L`
  return `${sign}₹${nf0.format(Math.round(a))}`
}
export const signed = (n, suffix = '%', digits = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}${suffix}`
export const arrow = (n) => (n > 0 ? '▲' : n < 0 ? '▼' : '–')

const dFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' })
const dyFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' })
const tFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
const wFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })
const mFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, month: 'short', year: '2-digit' })
export const dateShort = (iso) => dFmt.format(new Date(iso))
export const dateLong = (iso) => dyFmt.format(new Date(iso))
export const timeOf = (iso) => tFmt.format(new Date(iso))
export const dayTime = (iso) => `${dFmt.format(new Date(iso))}, ${tFmt.format(new Date(iso))}`
export const clockLabel = (ms = Date.now()) => `${wFmt.format(ms)} · ${tFmt.format(ms)} IST`
export const monthLabel = (key) => mFmt.format(new Date(`${key}-15T12:00:00Z`))
export const keyLabel = (key) => dFmt.format(new Date(`${key}T12:00:00+05:30`))

export const statusLabel = { booked: 'Booked', in_making: 'In making', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled', in_stock: 'In stock', reserved: 'Reserved', on_approval: 'On approval' }
export const modeLabel = (m) => m
export const stamp = (item) => (item.metal === 'silver' ? `<span class="stamp">${esc(item.karat)}</span>` : `<span class="stamp">${item.fineness ?? ''} · ${esc(item.karat)}</span>`)

export function debounce(fn, ms = 250) {
  let t
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) }
}
