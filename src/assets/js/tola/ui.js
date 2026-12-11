import { esc } from './format.js'
import { get, onBusy } from './api.js'
import { debounce } from './format.js'

export const $ = (sel, root = document) => root.querySelector(sel)
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]

/** Phone-width check for chart label density. */
export const isNarrow = () => matchMedia('(max-width: 575.98px)').matches

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// ------------------------------------------------------------- intro screen
// Shown once per browser session (markup and the decision live in master.html).
// It stays until the page's first data has arrived, at least ~1 s so the
// animation reads, at most 3 s. Count-ups, bars and charts wait for it.
let introResolve
export const introDone = new Promise((resolve) => { introResolve = resolve })
function initIntro() {
  const sp = document.getElementById('splash')
  if (!sp) { introResolve(); return }
  const t0 = performance.now()
  let ended = false, seen = false, idleT
  const end = () => {
    if (ended) return
    ended = true
    setTimeout(() => {
      sp.classList.add('is-out')
      document.documentElement.classList.remove('is-intro')
      introResolve()
      setTimeout(() => sp.remove(), 800)
    }, Math.max(0, 1100 - (performance.now() - t0)))
  }
  onBusy((n) => {
    clearTimeout(idleT)
    if (n > 0) seen = true
    else if (seen) idleT = setTimeout(end, 120)
  })
  addEventListener('load', () => setTimeout(() => { if (!seen) end() }, 400))
  setTimeout(end, 3000)
}

// ------------------------------------------------------------- progress bar
// A thin gold bar at the top of the window while any request is in flight.
function initProgress() {
  const bar = document.createElement('div')
  bar.className = 't-progress'
  bar.setAttribute('aria-hidden', 'true')
  bar.innerHTML = '<i></i>'
  document.body.appendChild(bar)
  let showT = null, hideT = null
  onBusy((n) => {
    if (n > 0) {
      clearTimeout(hideT)
      if (bar.classList.contains('is-done')) bar.classList.remove('is-on', 'is-done')
      if (!bar.classList.contains('is-on') && !showT) {
        showT = setTimeout(() => { showT = null; void bar.offsetWidth; bar.classList.add('is-on') }, 120)
      }
    } else {
      clearTimeout(showT); showT = null
      if (bar.classList.contains('is-on')) {
        bar.classList.add('is-done')
        hideT = setTimeout(() => bar.classList.remove('is-on', 'is-done'), 500)
      }
    }
  })
}

// ------------------------------------------------------------- top bar lifts once the page scrolls
function initTopbar() {
  const tb = document.querySelector('.topbar')
  if (!tb) return
  const on = () => tb.classList.toggle('is-scrolled', scrollY > 4)
  on()
  addEventListener('scroll', on, { passive: true })
}

/** Placeholder lines for a drawer or panel while its data loads. */
export function skeletonBlock(rows = 6) {
  const widths = [62, 88, 74, 92, 55, 80, 68, 85]
  return `<div class="sk-block" aria-busy="true" aria-label="Loading"><span class="skeleton sk-title"></span>${Array.from({ length: rows }, (_, i) => `<span class="skeleton sk-line" style="width:${widths[i % widths.length]}%"></span>`).join('')}<span class="skeleton sk-card"></span></div>`
}


// ------------------------------------------------------------- toasts
// Slide in, show a countdown bar, pause on hover, close on click or swipe.
const TOAST_ICON = { info: 'info-circle-fill', success: 'check-circle-fill', error: 'exclamation-octagon-fill', warn: 'exclamation-triangle-fill' }
let toastHost
export function toast(text, { type = 'info', duration = 3600 } = {}) {
  if (!toastHost) {
    toastHost = document.createElement('div')
    toastHost.className = 'toast-host'
    document.body.appendChild(toastHost)
  }
  const el = document.createElement('div')
  el.className = `t-toast is-${type}`
  el.setAttribute('role', type === 'error' ? 'alert' : 'status')
  el.style.setProperty('--d', `${duration}ms`)
  el.innerHTML = `<span class="t-toast-icon" aria-hidden="true"><i class="bi bi-${TOAST_ICON[type] ?? TOAST_ICON.info}"></i></span><span class="t-toast-text"></span><button type="button" class="t-toast-x" aria-label="Dismiss"><i class="bi bi-x-lg"></i></button><span class="t-toast-bar" aria-hidden="true"></span>`
  el.querySelector('.t-toast-text').textContent = text
  toastHost.appendChild(el)
  while (toastHost.children.length > 3) toastHost.firstElementChild.remove()

  const close = () => {
    if (el.classList.contains('is-leaving')) return
    el.classList.add('is-leaving')
    if (reducedMotion()) return el.remove()
    el.addEventListener('animationend', () => el.remove(), { once: true })
    setTimeout(() => el.remove(), 600)
  }
  el.querySelector('.t-toast-bar').addEventListener('animationend', close)
  el.querySelector('.t-toast-x').addEventListener('click', close)

  // swipe sideways to dismiss
  let x0 = null
  el.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) { x0 = e.clientX; el.setPointerCapture(e.pointerId) } })
  el.addEventListener('pointermove', (e) => { if (x0 !== null) { el.style.translate = `${e.clientX - x0}px 0`; el.style.opacity = String(1 - Math.min(1, Math.abs(e.clientX - x0) / 160)) } })
  el.addEventListener('pointerup', (e) => {
    if (x0 === null) return
    const dx = e.clientX - x0; x0 = null
    if (Math.abs(dx) > 70) { el.style.setProperty('--out', `${dx > 0 ? 120 : -120}%`); close() } else { el.style.translate = ''; el.style.opacity = '' }
  })
}

// ------------------------------------------------------------- number motion
const easeOut = (t) => 1 - Math.pow(1 - t, 3)

/** Split "₹3.06 Cr" into a number and a formatter that rebuilds the same shape. */
function parseFigure(text) {
  const m = /\d[\d,]*(?:\.\d+)?/.exec(text)
  if (!m) return null
  const raw = m[0], decimals = (raw.split('.')[1] ?? '').length, grouped = raw.includes(',')
  const pre = text.slice(0, m.index), post = text.slice(m.index + raw.length)
  const fmt = (v) => pre + (grouped ? v.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals)) + post
  return { value: parseFloat(raw.replace(/,/g, '')), fmt }
}

/** Animate a text node (or element) from one number to another. */
export function tween(node, from, to, fmt, ms = 650) {
  if (!node) return
  cancelAnimationFrame(node._tw)
  if (reducedMotion() || from === to || !Number.isFinite(from)) { node.textContent = fmt(to); return }
  const t0 = performance.now()
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms)
    node.textContent = fmt(from + (to - from) * easeOut(k))
    if (k < 1) node._tw = requestAnimationFrame(step)
  }
  node._tw = requestAnimationFrame(step)
}

/**
 * Replace a container's HTML and count its figures up: from zero the first
 * time, from the previous value afterwards, with a green/red flash on change.
 */
export function swapFigures(el, html, sel = '.figure-num, .rb-fig') {
  const first = !el.dataset.counted
  const before = $$(sel, el).map((f) => parseFigure(f.firstChild?.nodeValue ?? '')?.value)
  el.innerHTML = html
  el.dataset.counted = '1'
  $$(sel, el).forEach((f, i) => {
    const node = f.firstChild
    if (!node || node.nodeType !== 3) return
    const p = parseFigure(node.nodeValue)
    if (!p) return
    const from = first ? 0 : before[i]
    if (from === undefined || from === p.value) return
    if (!first) { f.classList.remove('flash-up', 'flash-down'); void f.offsetWidth; f.classList.add(p.value > from ? 'flash-up' : 'flash-down') }
    if (first) { node.nodeValue = p.fmt(0); introDone.then(() => tween(node, 0, p.value, p.fmt, 900)) } else tween(node, from, p.value, p.fmt, 500)
  })
}

/** Grow `.bar-fill[data-w]` bars from zero on the next frame. */
export function growBars(root = document) {
  introDone.then(() => requestAnimationFrame(() => requestAnimationFrame(() => $$('.bar-fill[data-w]', root).forEach((b) => { b.style.width = `${b.dataset.w}%` }))))
}

// ------------------------------------------------------------- segmented controls: sliding thumb
function initSegs() {
  $$('.seg').forEach((seg) => {
    const thumb = document.createElement('span')
    thumb.className = 'seg-thumb'
    thumb.setAttribute('aria-hidden', 'true')
    seg.prepend(thumb)
    seg.classList.add('has-thumb')
    const place = () => {
      const b = seg.querySelector('button[aria-pressed="true"]')
      if (!b) { thumb.style.opacity = '0'; return }
      thumb.style.opacity = '1'
      thumb.style.transform = `translateX(${b.offsetLeft}px)`
      thumb.style.width = `${b.offsetWidth}px`
    }
    place()
    requestAnimationFrame(() => seg.classList.add('is-ready'))
    new MutationObserver(place).observe(seg, { attributes: true, subtree: true, attributeFilter: ['aria-pressed'] })
    addEventListener('resize', place)
    document.fonts?.ready.then(place)
  })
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
  el.innerHTML = `<div class="state-box is-error" role="alert"><span class="state-icon" aria-hidden="true"><i class="bi bi-wifi-off"></i></span><div class="state-title">Couldn't load this</div><div>${esc(err?.message ?? 'Unknown error')}</div>${retry ? '<button class="btn btn-outline-secondary mt-3" data-retry><i class="bi bi-arrow-clockwise"></i> Try again</button>' : ''}</div>`
  if (retry) el.querySelector('[data-retry]').addEventListener('click', retry)
}

// ------------------------------------------------------------- shell: store name, theme
function initShell() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const kbd = $('[data-kbd]'); if (kbd) kbd.textContent = mac ? '⌘ K' : 'Ctrl K'

  get('store').then((s) => {
    $$('[data-store-name]').forEach((el) => { el.textContent = s.store.name })
    $$('[data-store-branch]').forEach((el) => { el.textContent = s.store.branch })
  }).catch(() => {})

  $('[data-theme-toggle]')?.addEventListener('click', (ev) => {
    const root = document.documentElement
    const next = root.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'
    const apply = () => {
      root.setAttribute('data-bs-theme', next)
      try { localStorage.setItem('theme', next) } catch { /* storage blocked */ }
    }
    if (!document.startViewTransition || reducedMotion()) {
      root.classList.add('theme-anim'); apply()
      setTimeout(() => root.classList.remove('theme-anim'), 450)
      return
    }
    // New theme spreads out in a circle from the toggle button.
    const r = ev.currentTarget.getBoundingClientRect()
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    root.classList.add('vt-theme')
    const t = document.startViewTransition(apply)
    t.ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
      { duration: 600, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
    )).catch(() => {})
    t.finished.finally(() => root.classList.remove('vt-theme'))
  })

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

// ------------------------------------------------------------- scroll reveal
// Sections below the fold fade up as they scroll into view.
function initReveal() {
  if (reducedMotion() || !('IntersectionObserver' in window)) return
  const io = new IntersectionObserver((entries) => {
    let n = 0
    entries.forEach((e) => {
      if (!e.isIntersecting) return
      const el = e.target
      el.style.transitionDelay = `${n++ * 80}ms`
      el.classList.add('rv-in')
      io.unobserve(el)
      setTimeout(() => { el.style.transitionDelay = '' }, 1000)
    })
  }, { rootMargin: '0px 0px -6% 0px' })
  $$('#content .panel, #content .kpis, #content .rateboard').forEach((el) => {
    if (el.closest('.offcanvas') || el.getBoundingClientRect().top < innerHeight) return
    el.classList.add('rv')
    io.observe(el)
  })
}

initIntro()
initProgress()
initTopbar()
initShell()
initPalette()
initSegs()
initReveal()
