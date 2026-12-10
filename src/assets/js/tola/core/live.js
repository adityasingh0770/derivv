/**
 * The rate board.
 *
 * A jeweller does not reprice every second. The counter works from a board
 * rate, set when the local bullion association publishes it in the morning
 * and revised a couple of times if the market moves. Separately the spot
 * market ticks all day. Tola models both:
 *
 *   spot(t)  a deterministic random walk per IST day, seeded by the date,
 *            so every client and every server instance sees the same tick
 *   board(t) the morning rate from data.json, revised at 13:30 and 16:30
 *            to the spot value at that moment
 *
 * Deterministic means "live" without a database or a websocket: any
 * caller that asks at the same minute gets the same answer.
 */
import { istDateKey, istMinutes, addDays } from './time.js'

export const SESSION = Object.freeze({ open: 9 * 60 + 30, close: 21 * 60 })
export const REVISIONS = Object.freeze([9 * 60 + 30, 13 * 60 + 30, 16 * 60 + 30])

const hashKey = (key) => {
  let h = 2166136261
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}
function* gaussianStream(seed) {
  let s = seed || 1
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), s | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (;;) yield Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
}

/** Minute-by-minute spot multipliers for one day, from open to close. */
const pathCache = new Map()
function dayPath(key) {
  if (pathCache.has(key)) return pathCache.get(key)
  const g = gaussianStream(hashKey(key))
  const gold = [1]
  const silver = [1]
  for (let m = 1; m <= SESSION.close - SESSION.open; m++) {
    // Mean-reverting so the day stays within about ±1.2% of the open.
    const pg = gold[m - 1], ps = silver[m - 1]
    gold.push(pg + (1 - pg) * 0.004 + g.next().value * 0.00022)
    silver.push(ps + (1 - ps) * 0.004 + g.next().value * 0.00045)
  }
  const path = { gold, silver }
  pathCache.set(key, path)
  if (pathCache.size > 8) pathCache.delete(pathCache.keys().next().value)
  return path
}

const clampMinute = (min) => Math.min(Math.max(min, SESSION.open), SESSION.close) - SESSION.open

function spotAt(base, key, minute) {
  const p = dayPath(key)
  const i = clampMinute(minute)
  return { k24: base.k24 * p.gold[i], silverKg: base.silverKg * p.silver[i] }
}

function boardAt(base, key, minute) {
  const revision = [...REVISIONS].reverse().find((r) => r <= minute) ?? REVISIONS[0]
  if (revision === REVISIONS[0]) return { ...base, revisedAt: revision }
  const s = spotAt(base, key, revision)
  const k24 = Math.round(s.k24)
  return {
    k24,
    k22: Math.round(k24 * (base.k22 / base.k24)),
    k18: Math.round(k24 * (base.k18 / base.k24)),
    silverKg: Math.round(s.silverKg / 10) * 10,
    revisedAt: revision,
  }
}

const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const change = (now, prev) => ({ abs: Math.round((now - prev) * 100) / 100, pct: prev ? Math.round(((now - prev) / prev) * 10000) / 100 : 0 })

/**
 * Rate snapshot for `now`. `history` is the rebased daily history, whose
 * entry for today is the morning board rate.
 */
export function liveRates(ds, now = Date.now()) {
  const today = istDateKey(now)
  const base = ds.index.rate.get(today) ?? ds.rates.history.at(-1)
  const prevDay = ds.index.rate.get(addDays(today, -1)) ?? base
  const minute = istMinutes(now)
  const session = minute < SESSION.open ? 'pre_open' : minute >= SESSION.close ? 'closed' : 'open'

  // Yesterday's close is its last board rate of the day.
  const prevClose = boardAt(prevDay, prevDay.date, SESSION.close)
  const board = boardAt(base, today, minute)
  const spot = spotAt(base, today, minute)
  const next = REVISIONS.find((r) => r > minute)

  const intraday = []
  const last = Math.min(Math.max(minute, SESSION.open), SESSION.close)
  for (let m = SESSION.open; m <= last; m += 5) {
    const s = spotAt(base, today, m)
    intraday.push({ t: hhmm(m), k24: Math.round(s.k24), silverKg: Math.round(s.silverKg) })
  }

  return {
    asOf: new Date(now).toISOString(),
    date: today,
    session,
    board: {
      k24: board.k24, k22: board.k22, k18: board.k18, silverKg: board.silverKg,
      revisedAt: hhmm(board.revisedAt),
      nextRevision: next && session !== 'closed' ? hhmm(next) : null,
    },
    spot: { k24: Math.round(spot.k24), silverKg: Math.round(spot.silverKg) },
    prevClose: { k24: prevClose.k24, k22: prevClose.k22, k18: prevClose.k18, silverKg: prevClose.silverKg },
    change: {
      k24: change(board.k24, prevClose.k24),
      k22: change(board.k22, prevClose.k22),
      k18: change(board.k18, prevClose.k18),
      silverKg: change(board.silverKg, prevClose.silverKg),
      spotK24: change(spot.k24, board.k24),
      spotSilver: change(spot.silverKg, board.silverKg),
    },
    intraday,
  }
}

/** Board rates a sale on `iso` was billed at (used to re-price old invoices). */
export function rateForTimestamp(ds, iso) {
  const ms = Date.parse(iso)
  const key = istDateKey(ms)
  const base = ds.index.rate.get(key)
  if (!base) return ds.rates.history.at(-1)
  // Past invoices in data.json were billed at the morning rate.
  return base
}

