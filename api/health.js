import { route } from './_lib/handler.js'

/** GET /api/health */
export default route('health', {
  cache: 'no-store',
  handler: ({ ds, now }) => ({
    ok: true,
    time: new Date(now).toISOString(),
    dataAsOf: ds.meta.asOf,
    shiftDays: ds.meta.shiftDays,
    counts: { orders: ds.orders.length, stock: ds.inventory.length, customers: ds.customers.length },
  }),
})
