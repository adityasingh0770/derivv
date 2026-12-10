import { route } from './_lib/handler.js'
import { liveRates } from '../src/assets/js/tola/core/live.js'

/** GET /api/rates?history=90 */
export default route('rates', {
  cache: 'public, max-age=0, s-maxage=10, stale-while-revalidate=20',
  handler: ({ ds, query, now }) => {
    const snapshot = liveRates(ds, now)
    const days = Math.min(365, Math.max(0, parseInt(query.history ?? '0', 10) || 0))
    return days ? { ...snapshot, history: ds.rates.history.slice(-days) } : snapshot
  },
})
