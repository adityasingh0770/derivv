import { route, HttpError } from './_lib/handler.js'
import { queryOrders, getOrder } from '../src/assets/js/tola/core/queries.js'

/** GET /api/orders?q=&status=&page=   ·   GET /api/orders/{id} */
export default route('orders', {
  handler: ({ ds, query, now }) => {
    if (query.id) {
      const order = getOrder(ds, query.id)
      if (!order || Date.parse(order.date) > now) throw new HttpError(404, 'not_found', `No order ${query.id}.`)
      return order
    }
    return queryOrders(ds, query, now)
  },
})
