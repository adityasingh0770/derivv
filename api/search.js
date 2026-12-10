import { route } from './_lib/handler.js'
import { search } from '../src/assets/js/tola/core/queries.js'

/** GET /api/search?q=lakshmi */
export default route('search', { cache: 'public, max-age=0, s-maxage=30', handler: ({ ds, query, now }) => search(ds, query.q ?? '', now) })
