/**
 * Shared plumbing for the mock REST API.
 *
 * Each file in /api is one Vercel Node function; files under /api/_lib are
 * not deployed as routes. The same handlers also run inside the Vite dev
 * and preview servers (see the tolaApi plugin in vite.config.js), so the
 * API behaves identically in `npm run dev` and in production.
 *
 * Handlers are written against plain Node req/res (statusCode, setHeader,
 * end) and never rely on Vercel-only helpers such as res.json().
 */
import raw from '../../src/assets/static/data/data.json' with { type: 'json' }
import { createDatasetCache } from '../../src/assets/js/tola/core/dataset.js'

const getDataset = createDatasetCache(async () => raw)

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

function send(res, status, body, cache) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', cache)
  res.setHeader('X-Data-Source', 'tola-mock-api')
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  // Vercel pre-parses JSON bodies; plain Node (Vite dev server) does not.
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 64 * 1024) throw new HttpError(413, 'payload_too_large', 'Request body is over 64 KB.')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body is not valid JSON.')
  }
}

/** Last path segment after /api/<name>/, for /api/orders/INV-2612-0001 style URLs. */
function pathParam(url, name) {
  const rest = url.pathname.replace(new RegExp(`^/api/${name}/?`), '')
  return rest ? decodeURIComponent(rest.split('/')[0]) : undefined
}

/**
 * Wrap a handler: CORS, method check, query/body parsing, dataset loading,
 * error shaping. `handler` receives { ds, query, body, now } and returns
 * the JSON body (or throws HttpError).
 */
export function route(name, { methods = ['GET'], cache = 'public, max-age=0, s-maxage=30, stale-while-revalidate=60', handler }) {
  return async function tolaRoute(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', [...methods, 'OPTIONS'].join(', '))
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      return res.end()
    }
    try {
      if (!methods.includes(req.method)) {
        res.setHeader('Allow', methods.join(', '))
        throw new HttpError(405, 'method_not_allowed', `Use ${methods.join(' or ')} for /api/${name}.`)
      }
      const url = new URL(req.url, 'http://localhost')
      const query = Object.fromEntries(url.searchParams)
      const id = query.id ?? pathParam(url, name)
      if (id) query.id = id
      const body = req.method === 'POST' ? await readJson(req) : undefined
      const now = Date.now()
      const ds = await getDataset(now)
      const result = await handler({ ds, query, body, now })
      send(res, 200, result, req.method === 'GET' ? cache : 'no-store')
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500
      if (status === 500) console.error(`[api/${name}]`, err)
      send(res, status, {
        error: err.code ?? 'internal_error',
        message: status === 500 ? 'Something went wrong on the server.' : err.message,
        ...(err.details ? { details: err.details } : {}),
      }, 'no-store')
    }
  }
}
