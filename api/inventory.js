import { route, HttpError } from './_lib/handler.js'
import { queryInventory } from '../src/assets/js/tola/core/queries.js'

/** GET /api/inventory?category=&karat=&page=   ·   GET /api/inventory/{sku} */
export default route('inventory', {
  cache: 'public, max-age=0, s-maxage=10, stale-while-revalidate=20',
  handler: ({ ds, query, now }) => {
    if (query.id) {
      const item = queryInventory(ds, { q: query.id, limit: 'all' }, now).items.find((i) => i.sku === query.id)
      if (!item) throw new HttpError(404, 'not_found', `No stock item ${query.id}.`)
      return item
    }
    return queryInventory(ds, query, now)
  },
})
