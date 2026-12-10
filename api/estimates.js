import { route, HttpError } from './_lib/handler.js'
import { createEstimate } from '../src/assets/js/tola/core/queries.js'

/** POST /api/estimates  — validate and price; nothing is stored. */
export default route('estimates', {
  methods: ['POST'],
  handler: ({ ds, body, now }) => {
    const result = createEstimate(ds, body ?? {}, now)
    if (!result.ok) throw new HttpError(422, 'invalid_estimate', 'Some fields need attention.', result.errors)
    return result.estimate
  },
})
