import { route } from './_lib/handler.js'

/** GET /api: a self-describing index of the mock API. */
export default route('index', {
  cache: 'public, max-age=300',
  handler: ({ ds }) => ({
    name: 'Tola mock API',
    description: 'Read models over data.json for the Tola jewellery back office. Stateless; dates are rebased so the data always ends today (IST).',
    dataAsOf: ds.meta.asOf,
    endpoints: [
      { method: 'GET', path: '/api/health', description: 'Liveness and dataset counts' },
      { method: 'GET', path: '/api/store', description: 'Store, settings, categories, staff and karigars' },
      { method: 'GET', path: '/api/rates', description: 'Live board and spot rates (deterministic simulation)', query: { history: 'days of daily history to include, 0–365' } },
      { method: 'GET', path: '/api/dashboard', description: 'KPIs, series and lists for one range', query: { range: 'today | 7d | 30d | 90d | 12m' } },
      { method: 'GET', path: '/api/orders', description: 'Order book, filtered and paginated server-side', query: { q: 'invoice, customer, phone digits, SKU or HUID', status: 'booked,in_making,ready,delivered,cancelled', channel: 'counter | custom', mode: 'payment mode', category: 'category key', range: 'today | 7d | 30d | 90d | 12m', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', sort: 'date|payable|invoiceValue|netWt:asc|desc', page: 'number', limit: '1–100' } },
      { method: 'GET', path: '/api/orders/{id}', description: 'One invoice, re-priced from its lines at that day\'s rate' },
      { method: 'GET', path: '/api/inventory', description: 'Stock ledger valued at the current board rate', query: { q: 'SKU, name, HUID or tray', category: 'category key', karat: '22K | 18K | 24K | Silver', status: 'in_stock | reserved | on_approval', aged: 'true for items over 180 days', sort: 'addedOn|netWt|grossWt|tagValue|sku:asc|desc', page: 'number', limit: '1–500 or all' } },
      { method: 'GET', path: '/api/inventory/{sku}', description: 'One stock item' },
      { method: 'GET', path: '/api/search', description: 'Mixed search across orders, customers and stock', query: { q: 'at least 2 characters' } },
      { method: 'POST', path: '/api/estimates', description: 'Validate and price an estimate (not stored)', body: '{ lines: [{ metal, karat, grossWt, stoneWt, vaPct, making: { type, value }, stoneValue, pieces }], oldGold?: { weight, fineness, deductionPct }, discount?, customerName? }' },
    ],
  }),
})
