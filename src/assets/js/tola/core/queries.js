/**
 * Read models over the prepared dataset. Every function is pure, taking
 * (dataset, params, now) and returning plain JSON. The Vercel API handlers
 * call these, and so does the browser when it falls back to data.json, so
 * both paths answer every question identically.
 */
import { addDays, istDateKey, keyToMs, DAY_MS, weekKey, monthKey, istMinutes } from './time.js'
import { priceEstimate, validateLine, DEFAULT_SETTINGS } from './pricing.js'
import { liveRates, rateForTimestamp } from './live.js'

export const RANGES = Object.freeze({ today: 1, '7d': 7, '30d': 30, '90d': 90, '12m': 365 })
export const ORDER_STATUSES = Object.freeze(['booked', 'in_making', 'ready', 'delivered', 'cancelled'])
export const STOCK_STATUSES = Object.freeze(['in_stock', 'reserved', 'on_approval'])
const ESTIMATE_RETENTION_DAYS = 120

const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0)
const r1 = (n) => Math.round(n * 10) / 10
const r2 = (n) => Math.round(n * 100) / 100
const r3 = (n) => Math.round(n * 1000) / 1000
const pctChange = (cur, prev) => (prev ? r1(((cur - prev) / prev) * 100) : null)
const norm = (s) => String(s ?? '').toLowerCase()
const isLive = (o) => o.status !== 'cancelled'

/** Invoice value: what the jewellery sold for, before old gold is set off. */
export const invoiceValue = (o) => r2(o.totals.taxable + o.totals.gst)
const goldGrams = (o) => sum(o.lines.filter((l) => l.metal === 'gold'), (l) => l.netWt)

/**
 * Current and previous windows for a range. The previous window ends at the
 * same time of day, so "today vs yesterday" compares like with like.
 */
export function rangeWindow(range, now = Date.now()) {
  const days = RANGES[range] ?? RANGES['30d']
  const today = istDateKey(now)
  const startKey = addDays(today, -(days - 1))
  const startMs = keyToMs(startKey)
  const span = days * DAY_MS
  return {
    range: RANGES[range] ? range : '30d',
    days, today, startKey, startMs, endMs: now,
    prevStartMs: startMs - span, prevEndMs: now - span,
  }
}

const ordersBetween = (ds, a, b) => ds.orders.filter((o) => o.ms >= a && o.ms <= b)

function periodKpis(ds, a, b) {
  const all = ordersBetween(ds, a, b)
  const orders = all.filter(isLive)
  const sales = sum(orders, invoiceValue)
  const ests = ds.estimates.filter((e) => e.ms >= a && e.ms <= b)
  const converted = ests.filter((e) => e.convertedTo).length
  return {
    sales: r2(sales),
    orders: orders.length,
    avgTicket: orders.length ? Math.round(sales / orders.length) : 0,
    goldGrams: r3(sum(orders, goldGrams)),
    oldGoldGrams: r3(sum(orders, (o) => o.oldGold?.weight ?? 0)),
    estimates: ests.length,
    conversion: ests.length ? r1((converted / ests.length) * 100) : null,
    cancelled: all.length - orders.length,
  }
}

function bucketsFor(win, now) {
  if (win.range === 'today') {
    const hourNow = Math.floor(istMinutes(now) / 60)
    return Array.from({ length: 11 }, (_, i) => {
      const h = 10 + i
      const from = win.startMs + h * 3600000
      return { key: `${win.today}T${String(h).padStart(2, '0')}`, from, to: from + 3600000 - 1, future: h > hourNow, unit: 'hour' }
    })
  }
  const keys = []
  for (let k = win.startKey; k <= win.today; k = addDays(k, 1)) keys.push(k)
  const group = win.range === '90d' ? weekKey : win.range === '12m' ? monthKey : (k) => k
  const unit = win.range === '90d' ? 'week' : win.range === '12m' ? 'month' : 'day'
  const map = new Map()
  for (const k of keys) {
    const g = group(k)
    const from = keyToMs(k)
    const b = map.get(g) ?? { key: g, from, to: from, unit }
    b.to = from + DAY_MS - 1
    map.set(g, b)
  }
  return [...map.values()]
}

/** Everything the dashboard needs for one range, in one response. */
export function dashboard(ds, { range = '30d' } = {}, now = Date.now()) {
  const win = rangeWindow(range, now)
  const cur = periodKpis(ds, win.startMs, win.endMs)
  const prev = periodKpis(ds, win.prevStartMs, win.prevEndMs)
  const kpis = Object.fromEntries(Object.keys(cur).map((k) => [k, { value: cur[k], previous: prev[k], changePct: cur[k] === null || prev[k] === null ? null : pctChange(cur[k], prev[k]) }]))
  if (kpis.conversion.value !== null) kpis.conversion.changePct = prev.conversion === null ? null : r1(cur.conversion - prev.conversion) // points, not %

  const orders = ordersBetween(ds, win.startMs, win.endMs).filter(isLive)

  // Sales over time.
  const buckets = bucketsFor(win, now)
  for (const b of buckets) {
    const inB = orders.filter((o) => o.ms >= b.from && o.ms <= b.to)
    b.sales = r2(sum(inB, invoiceValue))
    b.orders = inB.length
    b.goldGrams = r3(sum(inB, goldGrams))
    b.partial = now >= b.from && now <= b.to
    const fromKey = istDateKey(b.from), toKey = istDateKey(b.to)
    b.events = ds.events.filter((e) => e.date >= fromKey && e.date <= toKey).map((e) => e.name)
  }

  // Board rate over the same window (intraday spot for "today").
  const live = liveRates(ds, now)
  const rateSeries = win.range === 'today'
    ? live.intraday.map((p) => ({ key: p.t, k22: Math.round(p.k24 * (live.board.k22 / live.board.k24)), k24: p.k24 }))
    : ds.rates.history.filter((r) => r.date >= win.startKey && r.date <= win.today).map((r) => ({ key: r.date, k22: r.k22, k24: r.k24 }))

  // What sold.
  const lines = orders.flatMap((o) => o.lines)
  const lineTotal = sum(lines, (l) => l.amount) || 1
  const categoryMix = ds.categories.map((c) => {
    const ls = lines.filter((l) => l.category === c.key)
    return { key: c.key, label: c.label, value: r2(sum(ls, (l) => l.amount)), grams: r3(sum(ls, (l) => l.netWt)), pieces: sum(ls, (l) => l.pieces ?? 1), share: r1((sum(ls, (l) => l.amount) / lineTotal) * 100) }
  }).sort((a, b) => b.value - a.value)

  const purityKey = (l) => (l.metal === 'silver' ? 'Silver' : l.karat)
  const karatMix = ['22K', '18K', '24K', 'Silver'].map((key) => {
    const ls = lines.filter((l) => purityKey(l) === key)
    return { key, value: r2(sum(ls, (l) => l.amount)), grams: r3(sum(ls, (l) => l.netWt)), share: r1((sum(ls, (l) => l.amount) / lineTotal) * 100) }
  })

  const modes = [...new Set(orders.map((o) => o.payment.mode))]
  const paymentMix = modes.map((mode) => {
    const os = orders.filter((o) => o.payment.mode === mode)
    return { mode, orders: os.length, value: r2(sum(os, (o) => o.totals.payable)) }
  }).sort((a, b) => b.value - a.value)

  const staffBoard = ds.staff.map((s) => {
    const os = orders.filter((o) => o.staffId === s.id)
    return { id: s.id, name: s.name, role: s.role, initials: s.initials, orders: os.length, sales: r2(sum(os, invoiceValue)) }
  }).filter((s) => s.orders).sort((a, b) => b.sales - a.sales)

  // Work in progress, independent of the range.
  const visible = ds.orders.filter((o) => o.ms <= now)
  const recentOrders = visible.slice(-7).reverse().map((o) => orderRow(ds, o))
  const openOrders = visible
    .filter((o) => ['booked', 'in_making', 'ready'].includes(o.status))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    .map((o) => ({ ...orderRow(ds, o), daysLeft: Math.round((keyToMs(o.dueOn) - keyToMs(win.today)) / DAY_MS) }))

  return {
    range: win.range,
    window: { from: win.startKey, to: win.today, days: win.days, estimatesSince: addDays(win.today, -(ESTIMATE_RETENTION_DAYS - 1)) },
    kpis,
    series: buckets.map(({ from, to, ...b }) => b),
    rateSeries,
    categoryMix,
    karatMix,
    paymentMix,
    staffBoard,
    recentOrders,
    openOrders,
    karigars: karigarDesk(ds, win.today),
    lowStock: lowStock(ds),
    events: ds.events.filter((e) => e.date >= win.startKey && e.date <= win.today),
  }
}

/** Gold out with each artisan, what is overdue, and their historic loss. */
export function karigarDesk(ds, today) {
  return ds.karigars.map((k) => {
    const jobs = ds.jobs.filter((j) => j.karigarId === k.id && j.issuedOn <= today)
    const open = jobs.filter((j) => j.status !== 'returned')
    const done = jobs.filter((j) => j.status === 'returned' && !j.orderId)
    const issuedDone = sum(done, (j) => j.goldIssued)
    return {
      id: k.id, name: k.name, craft: k.craft, town: k.town,
      openJobs: open.length,
      goldOut: r3(sum(open, (j) => j.goldIssued - j.goldReturned)),
      overdue: open.filter((j) => j.dueOn < today).length,
      nextDue: open.map((j) => j.dueOn).sort()[0] ?? null,
      lossPct: issuedDone ? r2(((issuedDone - sum(done, (j) => j.goldReturned)) / issuedDone) * 100) : null,
      jobs: open.sort((a, b) => a.dueOn.localeCompare(b.dueOn)).map((j) => ({ id: j.id, item: j.item, orderId: j.orderId, issuedOn: j.issuedOn, dueOn: j.dueOn, goldIssued: j.goldIssued, overdue: j.dueOn < today })),
    }
  }).sort((a, b) => b.goldOut - a.goldOut)
}

export function lowStock(ds) {
  return ds.categories.map((c) => {
    const items = ds.inventory.filter((i) => i.category === c.key && i.status === 'in_stock')
    return { key: c.key, label: c.label, inStock: items.length, reorderLevel: c.reorderLevel, short: Math.max(0, c.reorderLevel - items.length) }
  }).filter((c) => c.short > 0).sort((a, b) => b.short / b.reorderLevel - a.short / a.reorderLevel)
}

/** Compact row for tables and lists. */
export function orderRow(ds, o) {
  const c = ds.index.customer.get(o.customerId)
  const s = ds.index.staff.get(o.staffId)
  return {
    id: o.id,
    date: o.date,
    customer: c ? { id: c.id, name: c.name, town: c.town } : null,
    staff: s ? { id: s.id, name: s.name, initials: s.initials } : null,
    items: o.lines.map((l) => l.name),
    categories: [...new Set(o.lines.map((l) => l.category))],
    karats: [...new Set(o.lines.map((l) => (l.metal === 'silver' ? `Silver ${l.karat}` : l.karat)))],
    pieces: o.totals.pieces,
    netWt: o.totals.netWt,
    invoiceValue: invoiceValue(o),
    oldGoldWt: o.oldGold?.weight ?? 0,
    payable: o.totals.payable,
    mode: o.payment.mode,
    status: o.status,
    channel: o.channel,
    dueOn: o.dueOn,
  }
}

const SORTERS = {
  date: (o) => o.ms,
  payable: (o) => o.totals.payable,
  invoiceValue: (o) => invoiceValue(o),
  netWt: (o) => o.totals.netWt,
}
const parseSort = (sort, allowed, fallback) => {
  const [field, dir] = String(sort ?? '').split(':')
  return allowed.includes(field) ? { field, dir: dir === 'asc' ? 1 : -1 } : fallback
}
const clampInt = (v, min, max, fallback) => {
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** Server-side filtered, sorted, paginated order book. */
export function queryOrders(ds, p = {}, now = Date.now()) {
  let rows = ds.orders.filter((o) => o.ms <= now)
  if (p.range && RANGES[p.range]) {
    const win = rangeWindow(p.range, now)
    rows = rows.filter((o) => o.ms >= win.startMs)
  }
  if (p.from) rows = rows.filter((o) => o.date.slice(0, 10) >= p.from)
  if (p.to) rows = rows.filter((o) => o.date.slice(0, 10) <= p.to)
  if (p.status) {
    const set = new Set(String(p.status).split(','))
    rows = rows.filter((o) => set.has(o.status))
  }
  if (p.channel) rows = rows.filter((o) => o.channel === p.channel)
  if (p.mode) rows = rows.filter((o) => o.payment.mode === p.mode)
  if (p.category) rows = rows.filter((o) => o.lines.some((l) => l.category === p.category))
  if (p.q) {
    const q = norm(p.q).trim()
    const digits = q.replace(/\D/g, '')
    rows = rows.filter((o) => {
      if (norm(o.id).includes(q)) return true
      const c = ds.index.customer.get(o.customerId)
      if (c && (norm(c.name).includes(q) || (digits.length >= 3 && c.phone.replace(/\D/g, '').endsWith(digits)))) return true
      return o.lines.some((l) => norm(l.sku).includes(q) || norm(l.huid).includes(q) || norm(l.name).includes(q))
    })
  }

  const sort = parseSort(p.sort, Object.keys(SORTERS), { field: 'date', dir: -1 })
  const key = SORTERS[sort.field]
  rows = [...rows].sort((a, b) => (key(a) - key(b)) * sort.dir)

  const live = rows.filter(isLive)
  const limit = clampInt(p.limit, 1, 100, 20)
  const pages = Math.max(1, Math.ceil(rows.length / limit))
  const page = clampInt(p.page, 1, pages, 1)
  const statusCounts = Object.fromEntries(ORDER_STATUSES.map((s) => [s, rows.filter((o) => o.status === s).length]))

  return {
    page, pages, limit, total: rows.length,
    sort: `${sort.field}:${sort.dir === 1 ? 'asc' : 'desc'}`,
    totals: {
      invoiceValue: r2(sum(live, invoiceValue)),
      payable: r2(sum(live, (o) => o.totals.payable)),
      netWt: r3(sum(live, (o) => o.totals.netWt)),
      oldGoldWt: r3(sum(live, (o) => o.oldGold?.weight ?? 0)),
    },
    statusCounts,
    items: rows.slice((page - 1) * limit, page * limit).map((o) => orderRow(ds, o)),
  }
}

/**
 * One invoice, re-priced from its line inputs at the rate of its day. The
 * stored payable and the re-priced payable must match; `reconciled` says so.
 */
export function getOrder(ds, id) {
  const o = ds.index.order.get(id)
  if (!o) return null
  const rates = rateForTimestamp(ds, o.date)
  const priced = priceEstimate({ lines: o.lines, oldGold: o.oldGold, discount: o.discount }, rates, ds.settings)
  const c = ds.index.customer.get(o.customerId)
  const history = c ? ds.orders.filter((x) => x.customerId === c.id && isLive(x)) : []
  return {
    ...orderRow(ds, o),
    customer: c ? { ...c, orders: history.length, lifetimeValue: r2(sum(history, invoiceValue)) } : null,
    rates: { date: rates.date, k24: rates.k24, k22: rates.k22, k18: rates.k18, silverKg: rates.silverKg },
    lines: priced.lines.map((pl, i) => ({ sku: o.lines[i].sku, name: o.lines[i].name, category: o.lines[i].category, huid: o.lines[i].huid ?? null, stoneDesc: o.lines[i].stoneDesc ?? null, ...pl })),
    oldGold: priced.oldGold,
    totals: priced.totals,
    payment: o.payment,
    reconciled: priced.totals.payable === o.totals.payable,
    job: ds.jobs.find((j) => j.orderId === o.id) ?? null,
  }
}

const STOCK_SORTS = ['addedOn', 'netWt', 'grossWt', 'tagValue', 'sku']

/** Stock ledger, valued at the current board rate. */
export function queryInventory(ds, p = {}, now = Date.now()) {
  const board = liveRates(ds, now).board
  const valued = ds.inventory.map((i) => {
    const priced = priceEstimate({ lines: [i] }, board, ds.settings)
    return {
      ...i,
      category: i.category,
      categoryLabel: ds.index.category.get(i.category)?.label ?? i.category,
      source: ds.index.karigar.get(i.source)?.name ?? i.source,
      metalValue: priced.totals.metal,
      tagValue: priced.totals.gross,
      rate: priced.lines[0].rate,
      ageDays: Math.round((keyToMs(ds.meta.asOf) - keyToMs(i.addedOn)) / DAY_MS),
    }
  })

  let rows = valued
  if (p.q) {
    const q = norm(p.q).trim()
    rows = rows.filter((i) => [i.sku, i.name, i.huid, i.tray, i.stoneDesc, i.categoryLabel].some((v) => norm(v).includes(q)))
  }
  const facetBase = rows
  if (p.category) rows = rows.filter((i) => i.category === p.category)
  if (p.karat) rows = rows.filter((i) => (i.metal === 'silver' ? 'Silver' : i.karat) === p.karat)
  if (p.status) rows = rows.filter((i) => i.status === p.status)
  if (p.aged === 'true') rows = rows.filter((i) => i.ageDays > 180)

  const sort = parseSort(p.sort, STOCK_SORTS, { field: 'addedOn', dir: -1 })
  rows = [...rows].sort((a, b) => {
    const va = a[sort.field], vb = b[sort.field]
    return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * sort.dir
  })

  const limit = p.limit === 'all' ? Math.max(1, rows.length) : clampInt(p.limit, 1, 500, 25)
  const pages = Math.max(1, Math.ceil(rows.length / limit))
  const page = clampInt(p.page, 1, pages, 1)
  const gold = rows.filter((i) => i.metal === 'gold')
  const count = (arr, key) => arr.reduce((m, i) => ((m[i[key]] = (m[i[key]] ?? 0) + 1), m), {})

  return {
    page, pages, limit, total: rows.length,
    sort: `${sort.field}:${sort.dir === 1 ? 'asc' : 'desc'}`,
    board: { k24: board.k24, k22: board.k22, k18: board.k18, silverKg: board.silverKg, revisedAt: board.revisedAt },
    totals: {
      pieces: sum(rows, (i) => i.pieces ?? 1),
      goldNetWt: r3(sum(gold, (i) => i.netWt)),
      fineGold: r3(sum(gold, (i) => (i.netWt * i.fineness) / 1000)),
      silverNetWt: r3(sum(rows.filter((i) => i.metal === 'silver'), (i) => i.netWt)),
      metalValue: r2(sum(rows, (i) => i.metalValue)),
      tagValue: r2(sum(rows, (i) => i.tagValue)),
      aged: rows.filter((i) => i.ageDays > 180).length,
    },
    facets: {
      category: count(facetBase, 'category'),
      karat: facetBase.reduce((m, i) => { const k = i.metal === 'silver' ? 'Silver' : i.karat; m[k] = (m[k] ?? 0) + 1; return m }, {}),
      status: count(facetBase, 'status'),
    },
    categories: ds.categories,
    items: rows.slice((page - 1) * limit, page * limit),
  }
}

/** Quick search for the command palette. */
export function search(ds, q, now = Date.now()) {
  const query = norm(q).trim()
  if (query.length < 2) return { query, results: [] }
  const digits = query.replace(/\D/g, '')
  const results = []
  for (const o of ds.orders) {
    if (o.ms <= now && norm(o.id).includes(query)) results.push({ type: 'order', id: o.id, title: o.id, subtitle: `${ds.index.customer.get(o.customerId)?.name ?? ''} · ${o.date.slice(0, 10)}`, value: o.totals.payable })
    if (results.length >= 5) break
  }
  for (const c of ds.customers) {
    if (norm(c.name).includes(query) || (digits.length >= 3 && c.phone.replace(/\D/g, '').endsWith(digits))) {
      const n = ds.orders.filter((o) => o.customerId === c.id && o.ms <= now).length
      results.push({ type: 'customer', id: c.id, title: c.name, subtitle: n ? `${c.town} · ${n} ${n === 1 ? 'order' : 'orders'} this year` : `${c.town} · no orders this year` })
    }
    if (results.filter((r) => r.type === 'customer').length >= 5) break
  }
  for (const i of ds.inventory) {
    if ([i.sku, i.name, i.huid].some((v) => norm(v).includes(query))) results.push({ type: 'stock', id: i.sku, title: i.name, subtitle: `${i.sku} · ${i.metal === 'silver' ? 'Silver' : i.karat} · ${i.netWt} g` })
    if (results.filter((r) => r.type === 'stock').length >= 6) break
  }
  return { query, results }
}

/**
 * Validate and price an estimate posted by the counter. Not persisted:
 * the API is a stateless mock, so the browser keeps saved estimates.
 */
export function createEstimate(ds, body = {}, now = Date.now()) {
  const lines = Array.isArray(body.lines) ? body.lines.slice(0, 20) : []
  const errors = []
  if (!lines.length) errors.push({ field: 'lines', message: 'Add at least one item.' })
  lines.forEach((l, i) => validateLine(l).forEach((e) => errors.push({ ...e, line: i })))
  if (errors.length) return { ok: false, errors }

  const live = liveRates(ds, now)
  const rates = body.rates && body.lockRate ? body.rates : live.board
  const priced = priceEstimate({ lines, oldGold: body.oldGold, discount: body.discount }, rates, ds.settings ?? DEFAULT_SETTINGS)
  const today = istDateKey(now)
  return {
    ok: true,
    estimate: {
      id: `EST-${today.slice(2, 4)}${today.slice(5, 7)}-${String(now % 10000).padStart(4, '0')}`,
      createdAt: new Date(now).toISOString(),
      validUntil: addDays(today, 0),
      customerName: typeof body.customerName === 'string' ? body.customerName.slice(0, 80) : null,
      rates: { k24: rates.k24, k22: rates.k22, k18: rates.k18, silverKg: rates.silverKg, revisedAt: live.board.revisedAt },
      ...priced,
    },
  }
}

export function storeInfo(ds) {
  return {
    meta: ds.meta,
    store: ds.store,
    settings: ds.settings,
    categories: ds.categories,
    staff: ds.staff,
    karigars: ds.karigars,
    counts: { orders: ds.orders.length, customers: ds.customers.length, stock: ds.inventory.length, estimates: ds.estimates.length },
  }
}
