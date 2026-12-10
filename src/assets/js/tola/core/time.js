/**
 * Store time. The store is in India, so every date in the data and on
 * screen is Indian Standard Time (UTC+05:30, no daylight saving) no matter
 * where the viewer or the server is. IST has a fixed offset, so plain
 * arithmetic is exact and cheaper than Intl in hot loops.
 */

export const TZ = 'Asia/Kolkata'
export const DAY_MS = 86400000
const IST_OFFSET_MS = 330 * 60000

/** 'YYYY-MM-DD' for the IST calendar day containing `ms`. */
export function istDateKey(ms = Date.now()) {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10)
}

/** Minutes since IST midnight for `ms`. */
export function istMinutes(ms = Date.now()) {
  const d = new Date(ms + IST_OFFSET_MS)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

/** Epoch ms of IST midnight for a date key. */
export function keyToMs(key) {
  return Date.parse(`${key}T00:00:00+05:30`)
}

export function addDays(key, n) {
  return istDateKey(keyToMs(key) + n * DAY_MS + 12 * 3600000)
}

/** Whole days from date key a to date key b (b - a). */
export function daysBetween(a, b) {
  return Math.round((keyToMs(b) - keyToMs(a)) / DAY_MS)
}

/** ISO string with the +05:30 offset, e.g. 2026-12-11T18:42:00+05:30. */
export function toIstIso(ms) {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 19) + '+05:30'
}

/** Day of week for a date key, 0 = Sunday. */
export function weekday(key) {
  return new Date(`${key}T12:00:00Z`).getUTCDay()
}

/** Monday-start week key for a date key. */
export function weekKey(key) {
  const wd = weekday(key)
  return addDays(key, -((wd + 6) % 7))
}

export function monthKey(key) {
  return key.slice(0, 7)
}
