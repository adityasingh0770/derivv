import { route } from './_lib/handler.js'
import { storeInfo } from '../src/assets/js/tola/core/queries.js'

/** GET /api/store */
export default route('store', { cache: 'public, max-age=60, s-maxage=3600', handler: ({ ds }) => storeInfo(ds) })
