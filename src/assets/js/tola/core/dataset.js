/**
 * Turns raw data.json into a query-ready dataset.
 *
 * Rebasing: data.json is a fixed year ending on meta.asOf. So that "today"
 * on the dashboard is always today, every date is shifted by whole days to
 * end on the current IST date. Weekday patterns shift with it, which is the
 * honest trade-off for a dashboard that never goes stale.
 */
import { addDays, daysBetween, istDateKey, toIstIso, DAY_MS } from './time.js'

const shiftIso = (iso, days) => (iso ? toIstIso(Date.parse(iso) + days * DAY_MS) : iso)
const shiftKey = (key, days) => (key ? addDays(key, days) : key)

export function prepare(raw, { now = Date.now() } = {}) {
  const today = istDateKey(now)
  const shift = daysBetween(raw.meta.asOf, today)
  const d = (k) => shiftKey(k, shift)
  const t = (iso) => shiftIso(iso, shift)

  const orders = raw.orders.map((o) => {
    const date = t(o.date)
    return { ...o, date, dueOn: d(o.dueOn), ms: Date.parse(date) }
  })
  const estimates = raw.estimates.map((e) => {
    const date = t(e.date)
    return { ...e, date, ms: Date.parse(date) }
  })

  const ds = {
    meta: { ...raw.meta, asOf: today, sourceAsOf: raw.meta.asOf, shiftDays: shift },
    store: raw.store,
    settings: raw.settings,
    categories: raw.categories,
    events: raw.events.map((e) => ({ ...e, date: d(e.date) })),
    seasons: raw.seasons.map((s) => ({ ...s, from: d(s.from), to: d(s.to) })),
    rates: { ...raw.rates, history: raw.rates.history.map((r) => ({ ...r, date: d(r.date) })) },
    staff: raw.staff,
    karigars: raw.karigars,
    customers: raw.customers.map((c) => ({ ...c, since: d(c.since) })),
    inventory: raw.inventory.map((i) => ({ ...i, addedOn: d(i.addedOn) })),
    orders,
    estimates,
    jobs: raw.jobs.map((j) => ({ ...j, issuedOn: d(j.issuedOn), dueOn: d(j.dueOn) })),
  }

  ds.index = {
    customer: new Map(ds.customers.map((c) => [c.id, c])),
    staff: new Map(ds.staff.map((s) => [s.id, s])),
    karigar: new Map(ds.karigars.map((k) => [k.id, k])),
    category: new Map(ds.categories.map((c) => [c.key, c])),
    rate: new Map(ds.rates.history.map((r) => [r.date, r])),
    order: new Map(ds.orders.map((o) => [o.id, o])),
    sku: new Map(ds.inventory.map((i) => [i.sku, i])),
  }
  return ds
}

/**
 * Cache one prepared dataset per IST day: the server and the browser both
 * call this on every request, and rebasing only changes at midnight.
 */
export function createDatasetCache(loadRaw) {
  let cached = null
  let cachedDay = null
  return async (now = Date.now()) => {
    const day = istDateKey(now)
    if (!cached || cachedDay !== day) {
      const raw = await loadRaw()
      cached = prepare(raw, { now })
      cachedDay = day
    }
    return cached
  }
}
