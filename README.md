# Tola: a jewellery back office built on Mazer

**Live:** https://tola-mazer.vercel.app  ·  **API index:** https://tola-mazer.vercel.app/api
**Repo:** a fork of [zuramai/mazer](https://github.com/zuramai/mazer) (MIT), the Bootstrap 5 admin template.

This is my answer to the front-end skill assessment: take Mazer, adapt its UI and structure, and bind the components to external data (a `data.json` file and a REST API). The brief did not ship a layout or a data file, so I chose a domain and generated the data.

**Why jewellery.** KeshavSoft's own product list includes a Gold Estimation tool, and a jeweller's counter is a good test of data binding: prices move with a daily board rate, every bill has a visible build-up (metal, wastage, making, stones, hallmark, GST, old-gold exchange), and stock is weighed, not counted. "Tola" is the traditional Indian unit of gold weight (తులం in Telugu).

All people, the store (Kanaka Jewellers, Vijayawada) and transactions are fictional. Gold rates follow published Indian retail rates for 10 Dec 2026 (22K ₹12,025/g, 24K ₹13,118/g); the rest is a seeded simulation.

---

## What is in it

| Page | What it does | Bound to |
|---|---|---|
| **Dashboard** (`/`) | Board-rate strip, five KPIs with change vs the previous period, sales chart with festival markers, category and purity mix, 22K rate chart, payment mix, team, custom orders in progress, gold out with artisans, low-stock list. Range: today / 7d / 30d / 90d / 12m. The title states the finding. | `GET /api/dashboard`, `GET /api/rates` (refreshes every 20 s) |
| **Estimator** (`/estimator`) | Counter calculator with a live printable slip: net weight, wastage, making (per gram, percent or flat), stones, HUID fee, 3% GST, old-gold exchange with melting loss, discount, PAN and cash-limit warnings. Presets, rate lock, print, copy, save. | `GET /api/rates`, `POST /api/estimates` |
| **Orders** (`/orders`) | 1,400+ invoices. Search by invoice, customer, phone digits, SKU or HUID; filter by period, status, channel and payment mode; sort; paginate. Opening a row re-prices the invoice from its stored line inputs and shows whether it matches the stored total. | `GET /api/orders`, `GET /api/orders/{id}` |
| **Stock** (`/stock`) | 232 tagged items (280 pieces, since pairs and sets carry one tag). Every tagged item valued at the current board rate, with Mazer's bundled simple-datatables for search, sort and paging. Item drawer. | `GET /api/inventory`, `GET /api/inventory/{sku}` |
| **Search** (Ctrl/Cmd + K) | Command palette across orders, customers and stock. | `GET /api/search` |
| **404** | Branded (`src/404.html`, served by Vercel for unknown paths). | n/a |

Light and dark themes. On phones the sidebar becomes a bottom tab bar, tables drop secondary columns and charts thin their date labels; layouts work down to 360 px.

---

## Setup

```bash
git clone https://github.com/luffy-taro-106/tola-mazer.git
cd tola-mazer
yarn install        # use yarn: the repo ships yarn.lock
yarn dev            # http://localhost:5173, API included at /api
yarn build          # static site in dist/
yarn preview        # serves dist/ AND /api, like production
yarn data           # regenerate data.json (SEED=7 yarn data for another store)
```

Needs Node 20.10 or newer. The `/api` routes run inside Vite's dev and preview servers (a small plugin in `vite.config.js`), so the API works locally exactly as it does on Vercel.

**Deploy:** `vercel.json` sets the build and rewrites. Each file in `api/` becomes a serverless function; `dist/` is served as static files.

---

## How the data flows

```
data.json (generated)                          browser
        │                                         │
        ├──► api/*.js (Vercel functions) ◄── fetch('/api/…')  ── primary
        │         │                               │
        │         └── src/assets/js/tola/core ◄───┤
        │              pricing · queries · live   │
        └──► assets/static/data/data.json ◄── fallback: the same core runs in the browser
```

- **One query core, two runtimes.** `src/assets/js/tola/core/` is pure JavaScript with no DOM or Node APIs. The Vercel functions call it on the server; if `/api` is unreachable (a static host, an outage), `src/assets/js/tola/api.js` loads `data.json` and calls the same functions in the browser. Both paths give identical answers, and the **chip in the top bar** shows which one is live ("Live API" or "data.json"). Click it to retry the API. Add `?source=json` to any page to force the fallback.
- **Fallback rules.** Network errors, timeouts (6 s), non-JSON 404s and 5xx fall back. A JSON error body (400 bad range, 422 invalid estimate) is a real answer and is shown, not retried.
- **Dates never go stale.** `data.json` is a fixed year that ends on 11 Dec 2026. `core/dataset.js` shifts every date by whole days so the year always ends today (IST). Festival markers and invoice dates move with it.
- **Everything is IST.** `core/time.js` does date arithmetic against the fixed +05:30 offset, so a viewer in London and a server in Virginia agree on what "today" is.
- **A board rate that moves.** `core/live.js` models how a jeweller actually works: a morning board rate revised at 13:30 and 16:30, plus a spot price that ticks. The spot path is a deterministic random walk seeded by the date, so every client and server instance sees the same value at the same minute, without a database or websocket. It is a simulation and is labelled as such.
- **Invoices re-price themselves.** Order lines store inputs (weights, VA, making, stones), not computed totals. `GET /api/orders/{id}` recomputes from those inputs at that day's rate and returns `reconciled: true` when it matches the stored payable. All 1,421 invoices reconcile.

### Pricing logic (`core/pricing.js`, shared by generator, API and Estimator)

```
net weight   = gross weight − stone weight
metal value  = net weight × rate for that purity (22K = 916, 18K = 750, 24K = 999)
VA (wastage) = metal value × VA %
making       = ₹/g × net weight  |  % of metal value  |  flat ₹
hallmark     = ₹45 × pieces (gold only)
taxable      = metal + VA + making + stones + hallmark − discount
GST          = 3% of taxable
payable      = round(taxable + GST − old gold)    // old gold = weight × purity rate × (1 − melting loss)
```

Counter rules surfaced as warnings: PAN at ₹2,00,000 and above; no cash receipt of ₹2,00,000 or more (Income Tax Act s.269ST). Sources disagree on whether separately billed making charges attract 5% instead of 3%; I followed the position that the whole jewellery value is taxed at 3%, and the rate is a setting in `data.json`.

---

## API

Base: `/api`. JSON only. CORS open. `GET` responses are cacheable at the edge for a few seconds; `POST` is `no-store`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api` | Self-describing index |
| GET | `/api/health` | Liveness and counts |
| GET | `/api/store` | Store, settings, categories, staff, karigars |
| GET | `/api/rates?history=90` | Board rate, spot, change vs yesterday's close, intraday points, optional daily history |
| GET | `/api/dashboard?range=30d` | `today｜7d｜30d｜90d｜12m`. KPIs with previous period, series, mixes, lists |
| GET | `/api/orders?q=&status=&channel=&mode=&category=&range=&from=&to=&sort=&page=&limit=` | Server-side filter, sort (`date｜payable｜invoiceValue｜netWt` + `:asc｜:desc`), pagination |
| GET | `/api/orders/{id}` | One invoice, re-priced, with `reconciled` |
| GET | `/api/inventory?q=&category=&karat=&status=&aged=&sort=&page=&limit=` | Valued at the current board rate; `limit=all` allowed |
| GET | `/api/inventory/{sku}` | One item |
| GET | `/api/search?q=` | Orders, customers, stock; at least 2 characters |
| POST | `/api/estimates` | Validates and prices an estimate. **Stateless:** nothing is stored. The Estimator keeps saved estimates in `localStorage` |

Errors: `{ "error": "invalid_range", "message": "…", "details": […] }` with 400, 404, 405, 413, 422 or 500.

## Data schema (`src/assets/static/data/data.json`)

`meta` (asOf, schemaVersion) · `store` · `settings` (GST, hallmark fee, PAN and cash limits) · `categories` (with reorder levels) · `events`, `seasons` (festival and wedding calendar) · `rates.history[]` (daily k24/k22/k18/silverKg) · `staff` · `karigars` · `customers` · `inventory[]` · `orders[]` (lines of inputs, old gold, payment) · `estimates[]` · `jobs[]` (gold issued to and returned by artisans).

~1.3 MB, 181 KB gzipped. Regenerated byte-identically from a seed (`yarn data`).

---

## What I changed in Mazer, and why

Mazer's structure is kept: Vite + Nunjucks pages extending `layouts/master.html`, the sidebar driven by `sidebar-items.json`, SCSS variables as the theming mechanism, and the bundled libraries (Bootstrap 5.3, ApexCharts, simple-datatables, Toastify, perfect-scrollbar, bootstrap-icons).

| Upstream file | Change |
|---|---|
| `src/assets/scss/_variables.scss` | Added a brand block *before* Mazer's `!default` declarations: `$primary`, semantic colours, `$body-bg`, radii, input focus, sidebar colours, `$theme-colors-light`. Every Mazer component picks the brand up without markup changes. `$font-family-base` is now DM Sans. |
| `src/assets/scss/themes/dark/_variables-dark.scss` | Re-tuned dark theme: neutral warm-grey ground instead of Mazer's blue-grey, borders, inputs, dropdowns, pagination. `app-dark.scss` re-imports the Tola partials so they win over Bootstrap's dark layer. |
| `src/assets/scss/components/_sidebar.scss` | Sidebar width is now `$sidebar-width`; icon and active-item colours use design tokens (two lines marked `// Tola:`). |
| `src/assets/scss/layouts/main.scss`, `app.scss`, `_fonts.scss` | Width variable; imports for the new partials; fonts replaced (Nunito → DM Sans variable, self-hosted, plus a 7 KB Telugu subset for the wordmark). |
| `src/layouts/master.html`, `sidebar.html` | Top bar (store, clock, search, data-source chip), new brand mark, sidebar footer. The menu loop and the dark-mode toggle are Mazer's. |
| `src/sidebar-items.json` | Four real routes, no placeholders. |
| `src/assets/js/app.js`, `vite.config.js` | Dropped Feather icons and 30+ unused libraries from `modulesToCopy`; added a plugin that serves `/api` in dev and preview; removed the horizontal-menu variable. |
| `package.json` | 35 dependencies removed, name/scripts updated. `dist` fell from 105 MB to 9 MB. |
| **Removed** | 70 demo pages, four alternative layouts, page scripts, sample images, upstream workflows, Dockerfile, translated docs. |
| **Added** | `src/assets/scss/tola/*` (tokens, shell, components), `src/assets/js/tola/**` (core, data layer, pages), `api/*`, `scripts/generate-data.mjs`, `vercel.json`. |

## Design notes

- **Look:** a plain working tool. Warm off-white ground, white panels with hairline borders, one dark ink colour for selected states and primary buttons, a deep maroon accent kept to icons and chart series, small gold purity stamps. No gradients or glow.
- **Type:** DM Sans (OFL), one variable file with weight and optical-size axes, tabular figures for every number.
- **Mobile:** bottom tab bar instead of a slide-out menu, full-width range selector, horizontal chip rows, sticky payable bar on the estimator, full-screen detail drawers.
- **Chart palette** (ruby, gold, sapphire, emerald) was run through a colour-vision and contrast validator in both themes; legends and direct labels carry identity so colour is never the only cue. Status colours always come with a word.
- **Accessibility:** keyboard-reachable controls, visible focus, `aria-sort` on sortable headers, `role="alert"` on errors, a skip link, reduced-motion respected.

## Verification

Done: production build passes from a clean install; every API endpoint exercised on the live deployment, including 400, 404, 405 and 422 paths; 1,421 of 1,421 invoices reconcile; search by invoice, name, SKU, HUID and the last digits of a phone number; all four pages checked in the browser at 375, 768 and 1280 px, light and dark, with no console errors and no page-level horizontal scroll (wide tables scroll inside their panel).
Not done: no automated test suite, and I did not test in Safari or Firefox. The API is stateless by design, so there is no authentication and no persistence beyond the browser.

## Credits and licence

MIT. Built on [Mazer](https://github.com/zuramai/mazer) © Saugi (MIT, see `LICENSE`). Typeface [DM Sans](https://github.com/googlefonts/dm-fonts) © The DM Sans Project Authors (SIL OFL 1.1). Telugu wordmark subset from [Anek Telugu](https://github.com/EkType/Anek) (SIL OFL 1.1, `src/assets/static/fonts/OFL-Anek.txt`).
