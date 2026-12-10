import { route, HttpError } from './_lib/handler.js'
import { dashboard, RANGES } from '../src/assets/js/tola/core/queries.js'

/** GET /api/dashboard?range=30d */
export default route('dashboard', {
  handler: ({ ds, query, now }) => {
    const range = query.range ?? '30d'
    if (!RANGES[range]) throw new HttpError(400, 'invalid_range', `range must be one of ${Object.keys(RANGES).join(', ')}.`)
    return dashboard(ds, { range }, now)
  },
})
