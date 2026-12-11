/**
 * Data layer. One call, two sources:
 *
 *   1. REST    GET/POST /api/<name>   (Vercel functions, or the Vite plugin locally)
 *   2. JSON    assets/static/data/data.json, answered in the browser by the
 *              very same query functions the API runs on the server
 *
 * It tries REST first. Network errors, timeouts, 404s without a JSON body and
 * 5xx responses fall back to data.json; a JSON error body (a 400 for a bad
 * range, a 422 for an invalid estimate) is a real answer and is thrown.
 * Every call is counted while in flight so the shell can show a progress bar;
 * background polls pass { quiet: true } to stay out of that count.
 */
import { createDatasetCache } from './core/dataset.js'
import * as Q from './core/queries.js'
import { liveRates } from './core/live.js'

const listeners = new Set()
let source = 'unknown'
let forceJson = new URLSearchParams(location.search).get('source') === 'json'
export const getSource = () => (forceJson ? 'json' : source)
export const onSource = (fn) => { listeners.add(fn); fn(getSource()); return () => listeners.delete(fn) }
const setSource = (s) => { if (s !== source) { source = s; listeners.forEach((f) => f(getSource())) } }

const busyListeners = new Set()
let busy = 0
export const onBusy = (fn) => { busyListeners.add(fn); return () => busyListeners.delete(fn) }
const setBusy = (d) => { busy += d; busyListeners.forEach((f) => f(busy)) }

export class ApiError extends Error {
  constructor(status, body) { super(body?.message ?? `Request failed (${status})`); this.status = status; this.code = body?.error; this.details = body?.details }
}

const dataset = createDatasetCache(async () => {
  const res = await fetch('assets/static/data/data.json')
  if (!res.ok) throw new Error(`data.json: ${res.status}`)
  return res.json()
})

const local = {
  store: (ds) => Q.storeInfo(ds),
  rates: (ds, q, now) => { const s = liveRates(ds, now); const d = Math.min(365, Math.max(0, parseInt(q.history ?? '0', 10) || 0)); return d ? { ...s, history: ds.rates.history.slice(-d) } : s },
  dashboard: (ds, q, now) => { if (q.range && !Q.RANGES[q.range]) throw new ApiError(400, { error: 'invalid_range', message: 'Unknown range.' }); return Q.dashboard(ds, q, now) },
  orders: (ds, q, now) => { if (q.id) { const o = Q.getOrder(ds, q.id); if (!o) throw new ApiError(404, { error: 'not_found', message: `No order ${q.id}.` }); return o } return Q.queryOrders(ds, q, now) },
  inventory: (ds, q, now) => { if (q.id) { const i = Q.queryInventory(ds, { q: q.id, limit: 'all' }, now).items.find((x) => x.sku === q.id); if (!i) throw new ApiError(404, { error: 'not_found', message: `No stock item ${q.id}.` }); return i } return Q.queryInventory(ds, q, now) },
  search: (ds, q, now) => Q.search(ds, q.q ?? '', now),
  estimates: (ds, q, now, body) => { const r = Q.createEstimate(ds, body, now); if (!r.ok) throw new ApiError(422, { error: 'invalid_estimate', message: 'Some fields need attention.', details: r.errors }); return r.estimate },
}

async function viaJson(name, query, body) {
  const ds = await dataset()
  const [base, id] = name.split('/')
  const q = { ...query, ...(id ? { id: decodeURIComponent(id) } : {}) }
  return local[base](ds, q, Date.now(), body)
}

async function viaRest(name, query, body) {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '' && v !== null)).toString()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 6000)
  try {
    const res = await fetch(`/api/${name}${qs ? `?${qs}` : ''}`, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal })
    const isJson = (res.headers.get('content-type') ?? '').includes('application/json')
    if (res.ok && isJson) return { ok: true, data: await res.json() }
    if (isJson && res.status < 500) throw new ApiError(res.status, await res.json())
    return { ok: false }
  } catch (e) {
    if (e instanceof ApiError) throw e
    return { ok: false }
  } finally {
    clearTimeout(timer)
  }
}

async function call(name, query = {}, body, quiet = false) {
  if (!quiet) setBusy(1)
  try {
    if (!forceJson) {
      const r = await viaRest(name, query, body)
      if (r.ok) { setSource('api'); return r.data }
    }
    const data = await viaJson(name, query, body)
    setSource('json')
    return data
  } finally {
    if (!quiet) setBusy(-1)
  }
}

export const get = (name, query = {}, opts = {}) => call(name, query, undefined, opts.quiet)
export const post = (name, body) => call(name, {}, body)
export const useJsonOnly = (v) => { forceJson = v; listeners.forEach((f) => f(getSource())) }
export const retryApi = async () => { forceJson = false; source = 'unknown'; await call('rates'); return getSource() }
