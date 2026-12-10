import { esc, clockLabel } from './format.js'
import { get, onSource, getSource, retryApi } from './api.js'
import { debounce } from './format.js'

export const $ = (sel, root = document) => root.querySelector(sel)
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

/** Phone-width check for chart label density. */
export const isNarrow = () => matchMedia('(max-width: 575.98px)').matches

export function toast(text, { duration = 3200 } = {}) {
  if (window.Toastify) window.Toastify({ text, duration, gravity: 'bottom', position: 'right', stopOnFocus: true, escapeMarkup: true }).showToast()
}

/** Resolve the design tokens for libraries that need real colour strings (ApexCharts). */
export function tokens() {
  const cs = getComputedStyle(document.documentElement)
  const v = (n) => cs.getPropertyValue(n).trim()
  return { ink: v('--t-ink'), ink2: v('--t-ink-2'), line: v('--t-line'), surface: v('--t-surface'), c1: v('--t-c1'), c2: v('--t-c2'), c3: v('--t-c3'), c4: v('--t-c4'), gold: v('--t-gold'), goldInk: v('--t-gold-ink'), velvet: v('--t-velvet'), good: v('--t-good'), bad: v('--t-bad') }
}
/** Run `fn` now and whenever the theme toggles, so charts repaint in the right palette. */
export function onTheme(fn) {
  fn()
  new MutationObserver(() => fn()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] })
}

export function errorBox(el, err, retry) {
  el.innerHTML = `<div class="state-box" role="alert"><div class="state-title">Could not load this</div><div>${esc(err?.message ?? 'Unknown error')}</div>${retry ? '<button class="btn btn-outline-secondary mt-3" data-retry>Try again</button>' : ''}</div>`
  if (retry) el.querySelector('[data-retry]').addEventListener('click', retry)
}

// ------------------------------------------------------------- shell: clock, store, source chip
function initShell() {
  const clock = $('[data-clock]')
  const tick = () => { if (clock) clock.textContent = clockLabel() }
  tick(); setInterval(tick, 20000)

  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const kbd = $('[data-kbd]'); if (kbd) kbd.textContent = mac ? '⌘ K' : 'Ctrl K'

  get('store').then((s) => {
    $$('[data-store-name]').forEach((el) => { el.textContent = s.store.name })
    $$('[data-store-branch]').forEach((el) => { el.textContent = s.store.branch })
  }).catch(() => {})

  const chip = $('[data-source-chip]'), label = $('[data-source-label]')
  onSource((s) => {
    chip.dataset.source = s
    label.textContent = s === 'api' ? 'Live' : s === 'json' ? 'Offline copy' : 'Connecting'
    chip.title = s === 'api' ? 'Data comes from the REST API (/api). Click to re-check.' : s === 'json' ? 'The API is not reachable here, so the page reads data.json directly. Click to retry the API.' : ''
  })
  chip.addEventListener('click', async () => {
    const s = await retryApi()
    toast(s === 'api' ? 'Connected to the REST API.' : 'API not reachable. Reading data.json in the browser.')
  })
  $('[data-theme-toggle]')?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-bs-theme', next)
    try { localStorage.setItem('theme', next) } catch { /* storage blocked */ }
  })

  // Prime the source chip even on pages whose first call is slow.
  get('rates').catch(() => {})
}

// ------------------------------------------------------------- command palette
function initPalette() {
  const wrap = document.createElement('div')
  wrap.className = 'modal fade palette-modal'
  wrap.tabIndex = -1
  wrap.setAttribute('aria-label', 'Search')
  wrap.innerHTML = `<div class="modal-dialog"><div class="modal-content">
    <input class="palette-input" type="search" placeholder="Invoice, customer, phone digits, SKU or HUID" aria-label="Search" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="palette-list">
    <ul class="palette-list" id="palette-list" role="listbox"></ul>
    <div class="palette-hint">Type at least two characters. Try a customer's name or a SKU like RG-22.</div>
    <div class="palette-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> move</span><span><span class="kbd">Enter</span> open</span><span><span class="kbd">Esc</span> close</span></div>
  </div></div>`
  document.body.appendChild(wrap)
  const input = $('.palette-input', wrap), list = $('.palette-list', wrap), hint = $('.palette-hint', wrap)
  let modal, results = [], sel = 0, seq = 0
  const typeLabel = { order: 'Order', customer: 'Customer', stock: 'Stock' }
  const href = (r) => (r.type === 'order' ? `orders.html?open=${encodeURIComponent(r.id)}` : r.type === 'customer' ? `orders.html?q=${encodeURIComponent(r.title)}` : `stock.html?open=${encodeURIComponent(r.id)}`)
  const draw = () => {
    list.innerHTML = results.map((r, i) => `<li role="option" aria-selected="${i === sel}" data-i="${i}"><span class="p-type">${typeLabel[r.type]}</span><span><strong>${esc(r.title)}</strong><span class="p-sub">${esc(r.subtitle)}</span></span><span class="tnum">${r.value ? `₹${Math.round(r.value).toLocaleString('en-IN')}` : ''}</span></li>`).join('')
    hint.style.display = results.length ? 'none' : 'block'
  }
  const run = debounce(async () => {
    const q = input.value.trim(), my = ++seq
    if (q.length < 2) { results = []; hint.textContent = 'Type at least two characters. Try a customer\'s name or a SKU like RG-22.'; return draw() }
    try {
      const r = await get('search', { q })
      if (my !== seq) return
      results = r.results; sel = 0
      hint.textContent = `Nothing found for “${q}”.`
      draw()
    } catch { hint.textContent = 'Search is unavailable right now.'; results = []; draw() }
  }, 160)
  const go = (r) => { if (r) location.href = href(r) }
  input.addEventListener('input', run)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(results.length - 1, sel + 1); draw(); e.preventDefault() }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault() }
    else if (e.key === 'Enter') go(results[sel])
  })
  list.addEventListener('click', (e) => { const li = e.target.closest('li'); if (li) go(results[+li.dataset.i]) })
  wrap.addEventListener('shown.bs.modal', () => input.focus())
  const open = () => { modal ??= new window.bootstrap.Modal(wrap); input.value = ''; results = []; draw(); modal.show() }
  $$('[data-open-search]').forEach((b) => b.addEventListener('click', open))
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open() } })
}

initShell()
initPalette()
