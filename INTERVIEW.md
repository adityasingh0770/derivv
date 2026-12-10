# INTERVIEW.md: Tola, explained for an interview

Everything about this project in one place: what it is, how it works, why each decision was made, the questions an interviewer is likely to ask, and how a professional engineer uses AI to build something like this without losing ownership of it.

> **Be upfront about AI.** This project was built with an AI coding assistant (Claude Code) directing the work, with research, design checks and browser testing in the loop. Say so. Interviewers care less about whether you used AI than whether you can explain every decision and change any line. Section 6 is how to make that true.

---

## 1. The 60-second pitch

"The assessment was to take Mazer, an open-source Bootstrap 5 admin template, adapt it, and bind it to JSON or an API. I didn't want to re-skin the demo, so I picked a real domain: a jeweller's back office, which fits KeshavSoft's own Gold Estimation product. I kept Mazer's architecture (Vite, Nunjucks layouts, SCSS variables, `sidebar-items.json`, its bundled libraries) and replaced the demo with four working pages: a dashboard, an estimator, an order book and a stock ledger. All of them read from a REST API I wrote as Vercel functions, and if the API is down the browser runs the same query code over `data.json`. The part I'm proudest of is that pricing is one shared module, so the generator, the API and the UI can't disagree, and every invoice re-prices itself to prove it."

---

## 2. What it is

A back office for a fictional jewellery store, **Kanaka Jewellers, Vijayawada**. Name: *tola* is the traditional Indian unit of gold weight (తులం).

| Page | The job it does |
|---|---|
| Dashboard | "How is the store doing, and what needs attention?" Board rates, KPIs vs the previous period, sales chart with festival markers, what sold, payments, team, custom orders in progress, gold out with artisans (karigars), low stock. |
| Estimator | "What does this piece cost?" Live slip with net weight, wastage (VA), making, stones, hallmark fee, 3% GST, old-gold exchange. Print, copy, save. |
| Orders | "Find a bill." Server-side search/filter/sort/paginate over 1,400+ invoices; a drawer that re-prices the invoice. |
| Stock | "What is on the shelf and what is it worth today?" simple-datatables ledger valued at the current board rate. |
| Search (Ctrl/Cmd+K) | Jump to an order, customer or SKU. |

---

## 3. How it works

### 3.1 Architecture

```
scripts/generate-data.mjs ──► src/assets/static/data/data.json   (seeded, reproducible)
                                      │
        src/assets/js/tola/core/  (pure JS: pricing · time · dataset · live · queries)
              ▲                                   ▲
   api/*.js (Vercel functions)          src/assets/js/tola/api.js  (browser data layer)
              ▲                                   │
              └──── fetch('/api/…') ◄─────────────┘   falls back to running core/* over data.json
                                      │
              pages: dashboard · estimator · orders · stock  (+ ui.js shell, palette, slip.js)
```

The key idea: **`core/` has no DOM and no Node APIs**, so the same functions run on the server and in the browser. That is what makes the fallback trustworthy.

### 3.2 Pricing (the domain logic)

`core/pricing.js`, pure functions:

```
net = gross − stone
metal = net × rate(purity)             22K=916, 18K=750, 24K=999
VA = metal × VA%                       value addition, "wastage"
making = ₹/g × net | % × metal | flat
taxable = metal + VA + making + stones + hallmark(₹45/pc) − discount
GST = 3% × taxable
payable = round(taxable + GST − oldGold)     oldGold = weight × (24K rate × fineness/999) × (1 − loss%)
```

Flags: PAN required at ₹2,00,000+; cash cap (s.269ST). Validation messages are written for the person at the counter.

### 3.3 The data

- `generate-data.mjs` uses a seeded PRNG (mulberry32), so the file is **byte-identical** each run (`yarn data`). Different seed, different but plausible store.
- It simulates a year: Poisson daily bills with weekday, wedding-season and festival lifts (Sankranti, Akshaya Tritiya 19 Apr, Dhanteras 6 Nov, Deepavali); an AR(1) price process around real anchor rates; 700 customers with repeat-buyer weighting; custom orders that go to karigars as job work with gold issued and returned; estimates (about 72% of bills start as one, and roughly 39% of all estimates become bills).
- Orders store **inputs, not totals**. That is why re-pricing works.

### 3.4 Time

- `core/time.js` does IST arithmetic with the fixed +05:30 offset (no DST), so the server and any viewer agree on "today".
- `core/dataset.js` **rebases** every date by whole days so the fixed year always ends today. Without this, a dashboard built on static data is empty the moment the date moves on.

### 3.5 The live board rate

`core/live.js`. A jeweller doesn't reprice every second: there is a morning **board rate**, revised at 13:30 and 16:30, and a separate **spot** price that ticks. I model both. Spot is a deterministic random walk seeded by the date, so every client and server instance returns the same value for the same minute: it feels live with no database or websocket. It's a simulation, and the README says so.

### 3.6 API and fallback

Ten endpoints, one `route()` wrapper (`api/_lib/handler.js`) that does CORS, method checks, body parsing (64 KB cap), error shaping and cache headers. The browser data layer (`api.js`) tries `/api` first; network errors, timeouts, non-JSON 404s and 5xx fall back to `data.json`; a JSON error body (400/422) is shown, not retried. A chip in the top bar tells the user which source is live.

### 3.7 UI and design system

- Mazer's variables are overridden *before* its `!default`s, so buttons, forms, tables and the sidebar re-theme without markup changes. New code uses CSS custom properties so one stylesheet serves both themes.
- **Idea:** the counter. Velvet tray rail, board-rate strip with purity stamps, perforated tear-off slip. Gold for marks, never small text on white (fails contrast).
- Charts: ApexCharts, repainted on theme toggle via a `MutationObserver` on `data-bs-theme`. Four-colour palette validated for colour-vision separation and contrast in both themes.
- Typeface: Anek Latin variable (weight and width axes) + a 7 KB Telugu subset for the wordmark.

---

## 4. Decisions and the reasoning behind them

| Decision | Why | Trade-off |
|---|---|---|
| Domain-specific app instead of re-skinning Mazer | Shows adaptation and data binding, not colours. Ties to the company. | More work; the brief didn't specify a domain, so I documented my assumption. |
| Keep Mazer's architecture, remove 70 demo pages | The brief grades "understanding and modifying existing code". Leaving demo pages is noise and 105 MB. | Lost examples. They're in upstream history. |
| One shared `core/` for server and browser | Single source of truth; a trustworthy fallback. | Must stay free of Node/DOM APIs. |
| Store inputs, derive totals | Totals can be re-verified (`reconciled`). | Slightly more compute per read. |
| Stateless API | Vercel functions have no durable disk; honest about it. Saved estimates go in `localStorage`. | No real persistence or auth. |
| Rebase dates to "today" | The dashboard is never stale. | Weekday patterns shift with it. |
| Deterministic "live" rates | Same value everywhere, no infra. | A simulation, labelled as one. |
| `yarn` not `npm` | The repo ships `yarn.lock`; `.gitignore` excludes `package-lock.json`. Mixing them would make Vercel install stale versions. | None. |
| Gold as marks, darker ink for gold text | #C08A1E on white is about 2.9:1 and fails; #8A6410 is 5.4:1. | Two golds to manage. |
| Re-render charts on theme change | ApexCharts needs real colour strings, not CSS vars. | A small observer. |

**Things I'd do next:** automated tests for `core/` (it is pure, so cheap to test); a real persistence layer (Vercel KV or Postgres) with auth; a service worker so the fallback works offline; Playwright visual checks at 375/768/1280 in both themes; a proper GST review with a chartered accountant (sources disagree on making charges billed separately: 3% vs 5%).

---

## 5. Likely interview questions

**Why jewellery?** KeshavSoft ships a Gold Estimation tool. The domain has real rules (purity, VA, making, GST, exchange), so data binding is non-trivial and checkable.

**How do you know the numbers are right?** The same `pricing.js` prices the generated data and the live UI, and every invoice is re-priced from its inputs at its day's rate and compared with the stored total: 1,421 of 1,421 match. I also spot-checked a 12 g 22K chain by hand: 12 × 12,025 = 1,44,300 metal; +9% VA = 12,987; +₹45 hallmark = 1,57,332; GST 3% = 4,719.96; total 1,62,052 after round-off.

**What happens if the API fails?** The data layer falls back to `data.json` and runs the same query functions in the browser. The top-bar chip shows "data.json". Clicking it retries the API. `?source=json` forces it.

**Why is the API stateless?** Serverless functions don't keep state. I didn't want to fake persistence, so saved estimates live in `localStorage`, and `POST /api/estimates` validates and prices only.

**How would you add auth/persistence?** Auth at the edge (session cookie), a Postgres table per entity, and move `core/queries` calls behind repository functions. The pages wouldn't change because they only know the endpoints.

**How did you theme Mazer without forking its components?** Override its SCSS variables before the `!default`s; add CSS custom properties for new components; re-skin the sidebar in two lines marked `// Tola:`.

**What would break at 100× the data?** A filtered, sorted query over 1,421 orders takes about 0.3 ms in Node, but `queryInventory` re-prices every item per request and the browser fallback loads the whole JSON. At scale: server-side pagination in the database, precomputed aggregates, and no JSON fallback.

**Biggest risk you found?** Lockfile/tooling traps: upstream ignores `package-lock.json` but ships `yarn.lock`, so adding packages with npm would have deployed stale versions. Also `modulesToCopy` in `vite.config.js` breaks the build if you remove a dependency but leave its entry.

**What did you verify, and what didn't you?** Build from clean install, every API path including error paths, reconciliation, browser checks of all four pages at 375, 768 and 1280 px in both themes with no console errors. Not done: automated tests, Safari/Firefox, real persistence.

---

## 6. How a professional SWE uses AI to build an app like this

The aim is to **stay the engineer**: you own the requirements, the architecture and the verification; the AI does the typing and the research legwork. The prompts below are a pattern, not magic words.

### 6.1 The workflow

1. **Frame the outcome, not the code.** Who is it for, what does "done" look like, what are the hard constraints (deadline, stack, licence, deployment target)?
2. **Give it context it can't guess.** The brief (paste or attach it), the existing repo, the company, the grader's criteria.
3. **Make it research before building.** Existing code structure, the company's product, real-world domain rules. Ask for sources.
4. **Ask it to challenge itself.** "Question each decision, list alternatives, say what would change your mind."
5. **Plan, then build in thin slices.** Skeleton and deploy first, then data, then one page at a time.
6. **Close the loop with real checks.** Build, run, hit endpoints, open a browser, read the console, test at three widths and both themes. Don't accept "should work".
7. **Review every diff like a colleague's PR.** Small, logical commits make that possible.
8. **Capture decisions in docs** (README, this file) so you can defend them.

### 6.2 The master prompt (template)

```text
ROLE: You are a senior front-end engineer pairing with me.

GOAL: <one sentence outcome>. Audience: <who reviews it and what they grade on>.
Deliverables: public GitHub repo + live URL + README (changes, setup, logic).

CONTEXT
- Brief: <paste/attach>. Base project: <repo URL, licence>.
- Company/domain: <URL>. Read it first and tell me what it implies for the product.

CONSTRAINTS
- Must keep the base project's architecture and bundled libraries; this is
  adaptation, not a rewrite. Data-driven from JSON or an API.
- Stack/tooling: <Vite, Bootstrap 5, vanilla ES modules>. Deploy: Vercel.
- Quality bar: responsive 375/768/1280, light + dark, WCAG AA contrast,
  no console errors, every link works.

PROCESS
1. Research first: inspect the repo and the company site. Report findings.
2. Propose 2–3 product directions; recommend one and say why. Challenge
   your own choice: what could go wrong, what would you change?
3. Before building, de-risk: deploy a near-empty fork to confirm the pipeline.
4. Build in thin slices with atomic commits (strip, theme, data, API, pages, docs).
5. Verify each slice for real: build from clean, curl the API, open the pages,
   read the console, check widths and themes. Report what you did NOT verify.

STYLE: Ask me only for decisions that are truly mine. Don't invent facts
(rates, dates, laws): look them up and cite. Say when sources disagree.
```

### 6.3 Prompts for each stage (examples)

| Stage | Prompt |
|---|---|
| Research | "Read the repo and list the extension points (theme variables, layouts, nav config, build steps) and the traps (lockfiles, copy lists, dev vs prod paths)." |
| Direction | "Give me three product concepts that suit this company. For each: the data model, the 4 pages, the risk. Recommend one, then argue against your pick." |
| Design | "Design for a jeweller's counter. What would a printed, physical version of this look like? Palette must pass a colour-blind and contrast check: run the validator, don't eyeball it. Avoid generic dashboard look: no purple gradients, no cards-with-accent-bars." |
| Data | "Write a seeded generator so output is reproducible. Use real public rates and real festival dates; mark everything else as sample. Store inputs, not derived totals." |
| API | "Implement endpoints as plain Node handlers so they run in Vercel and in the dev server. Cover 400/404/405/422 and cache headers. Then call every endpoint and show me the output." |
| UI | "Build the page against the API only. Loading, empty and error states. Charts must repaint on theme change. No horizontal scroll at 375 px." |
| Review | "Review this diff as a sceptical senior: correctness, a11y, security (XSS, untrusted data), performance. List what you would block the PR on." |
| Verify | "Run a clean install and build, serve `dist`, open each page in the browser, check the console, and test 375/768/1280 in both themes. Tell me what you could not test." |
| Docs | "Write the README so a grader can run it in five minutes: live URL, setup, data schema, endpoint table, data flow, and a table of upstream files changed and why." |

### 6.4 Habits that separate professionals from "prompt and pray"

- **Constrain, don't micromanage.** State outcome and limits; let the model propose the how, then you choose.
- **Demand evidence.** "Show the command output." "Cite the source." "What did you not check?"
- **Keep the model honest about uncertainty.** In this project the sources disagreed on GST for separately billed making charges; the right output was to say so, pick one, and make it a setting.
- **Own the architecture.** The decision to share one `core/` between server and browser was the engineering call; the AI wrote it, but I could explain and defend it.
- **Small commits, readable history.** It's your audit trail and your interview script.
- **Verify in the real runtime.** Many AI bugs only show in a browser (CSS overflow, a chart that doesn't repaint) or in production (a stale lockfile).
- **Treat generated text as untrusted.** Escape data before putting it in HTML, validate request bodies, cap sizes.
- **Check licences and attribution.** Keep `LICENSE`, credit upstream and fonts.
- **Don't paste secrets.** Keep keys and personal data out of prompts.
- **Be able to turn it off.** If the AI vanished tomorrow, could you change the pricing rule, add an endpoint, fix a layout bug? If not, read the code until you can.

### 6.5 A short drill before any interview

Pick three files (`core/pricing.js`, `api/_lib/handler.js`, `api.js`). For each: explain the purpose in one sentence, change one behaviour live (e.g. a different GST rate, a new query parameter), and say what breaks if you remove it. If you can do that, the project is yours.

---

## 7. Cheat sheet

- **Repo:** https://github.com/luffy-taro-106/tola-mazer · **Live:** https://tola-mazer.vercel.app
- **Stack:** Vite 5, Nunjucks, Bootstrap 5.3, SCSS, ES modules, ApexCharts, simple-datatables, Toastify, Vercel functions.
- **Numbers:** 4 pages, 10 endpoints, 1,421 invoices (all reconcile), 232 tagged stock items (280 pieces), 708 customers; data 1.3 MB (181 KB gzip); `dist` 9 MB vs 105 MB upstream.
- **Rates used:** 22K ₹12,025/g, 24K ₹13,118/g (published Indian retail rates, 10 Dec 2026).
- **Run:** `yarn install && yarn dev` · `yarn build && yarn preview` · `yarn data`.
