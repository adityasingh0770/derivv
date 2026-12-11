import '../ui.js'
import { get, post, ApiError } from '../api.js'
import { $, $$, toast, tween } from '../ui.js'
import { esc, inr, dateShort, timeOf } from '../format.js'
import { priceEstimate, validateLine, DEFAULT_SETTINGS, PURITIES } from '../core/pricing.js'
import { renderSlip } from '../slip.js'

const PRESETS = [
  { label: 'Plain chain, 22K', line: { name: 'Rope chain', metal: 'gold', karat: '22K', grossWt: 12, vaPct: 9, making: { type: 'per_gram', value: 0 } } },
  { label: 'Temple haram, 22K', line: { name: 'Lakshmi haram', metal: 'gold', karat: '22K', grossWt: 38, stoneWt: 1.6, vaPct: 15, making: { type: 'per_gram', value: 0 }, stoneValue: 3200 } },
  { label: 'Bangle pair, 22K', line: { name: 'Nakshi bangles (pair)', metal: 'gold', karat: '22K', grossWt: 24, vaPct: 11, making: { type: 'per_gram', value: 0 }, pieces: 2 } },
  { label: 'Diamond ring, 18K', line: { name: 'Solitaire ring', metal: 'gold', karat: '18K', grossWt: 4.2, stoneWt: 0.1, vaPct: 13, making: { type: 'percent', value: 14 }, stoneValue: 38000 } },
  { label: 'Lakshmi coin, 24K', line: { name: 'Lakshmi coin 5 g', metal: 'gold', karat: '24K', grossWt: 5, vaPct: 0, making: { type: 'flat', value: 275 } } },
  { label: 'Silver pooja set', line: { name: 'Pooja thali set', metal: 'silver', karat: '925', grossWt: 180, vaPct: 6, making: { type: 'per_gram', value: 20 } } },
]
const blank = () => ({ name: '', metal: 'gold', karat: '22K', grossWt: '', stoneWt: '', vaPct: '10', making: { type: 'per_gram', value: '' }, stoneValue: '', pieces: '1' })
const fromPreset = (p) => ({ ...blank(), ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, k === 'making' ? { type: v.type, value: String(v.value || '') } : String(v)])) })

let state = { lines: [fromPreset(PRESETS[0].line)], oldGold: { weight: '', fineness: '916', deductionPct: '2' }, discount: '', customer: '' }
let board = null, locked = null
let lastPriced = null, lastErrors = [], lastPay = null, lastFlagKey = '', lastBad = false

const num = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) ? n : 0 }
const rates = () => locked ?? board

// ------------------------------------------------------------------ form
function lineHtml(l, i) {
  const purities = Object.keys(PURITIES[l.metal])
  const id = (f) => `l${i}-${f}`
  return `<section class="line-card" data-i="${i}" aria-label="Item ${i + 1}">
    <div class="line-top"><span>Item ${i + 1}</span><span class="d-flex align-items-center gap-3"><span class="net" data-net>Net <strong>0 g</strong></span>${state.lines.length > 1 ? `<button type="button" class="btn btn-outline-secondary btn-sm" data-remove aria-label="Remove item ${i + 1}"><i class="bi bi-x-lg"></i></button>` : ''}</span></div>
    <div class="line-grid">
      <div class="span-3"><label class="form-label" for="${id('name')}">Item</label><input class="form-control" id="${id('name')}" data-f="name" value="${esc(l.name)}" maxlength="60" placeholder="e.g. Rope chain"></div>
      <div class="span-2"><label class="form-label" for="${id('metal')}">Metal</label><select class="form-select" id="${id('metal')}" data-f="metal"><option value="gold" ${l.metal === 'gold' ? 'selected' : ''}>Gold</option><option value="silver" ${l.metal === 'silver' ? 'selected' : ''}>Silver</option></select></div>
      <div><label class="form-label" for="${id('karat')}">Purity</label><select class="form-select" id="${id('karat')}" data-f="karat">${purities.map((k) => `<option ${k === l.karat ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div class="span-2"><label class="form-label" for="${id('grossWt')}">Gross weight</label><div class="input-affix"><input class="form-control" id="${id('grossWt')}" data-f="grossWt" inputmode="decimal" value="${esc(l.grossWt)}" placeholder="0.000"><span class="affix">g</span></div></div>
      <div class="span-2"><label class="form-label" for="${id('stoneWt')}">Stone weight</label><div class="input-affix"><input class="form-control" id="${id('stoneWt')}" data-f="stoneWt" inputmode="decimal" value="${esc(l.stoneWt)}" placeholder="0"><span class="affix">g</span></div></div>
      <div class="span-2"><label class="form-label" for="${id('vaPct')}">Wastage (VA)</label><div class="input-affix"><input class="form-control" id="${id('vaPct')}" data-f="vaPct" inputmode="decimal" value="${esc(l.vaPct)}"><span class="affix">%</span></div></div>
      <div class="span-2"><label class="form-label" for="${id('mt')}">Making charge</label><select class="form-select" id="${id('mt')}" data-f="making.type"><option value="per_gram" ${l.making.type === 'per_gram' ? 'selected' : ''}>₹ per gram</option><option value="percent" ${l.making.type === 'percent' ? 'selected' : ''}>% of metal</option><option value="flat" ${l.making.type === 'flat' ? 'selected' : ''}>Flat ₹</option></select></div>
      <div class="span-2"><label class="form-label" for="${id('mv')}">Making value</label><input class="form-control" id="${id('mv')}" data-f="making.value" inputmode="decimal" value="${esc(l.making.value)}" placeholder="0"></div>
      <div class="span-2"><label class="form-label" for="${id('sv')}">Stone value</label><div class="input-affix"><input class="form-control" id="${id('sv')}" data-f="stoneValue" inputmode="decimal" value="${esc(l.stoneValue)}" placeholder="0"><span class="affix">₹</span></div></div>
      <div><label class="form-label" for="${id('pcs')}">Pieces</label><input class="form-control" id="${id('pcs')}" data-f="pieces" inputmode="numeric" value="${esc(l.pieces)}"></div>
    </div>
    <div class="field-error" data-err hidden role="alert"></div>
  </section>`
}
const renderLines = () => { $('#lines').innerHTML = state.lines.map(lineHtml).join('') }

const toInput = (l) => ({ name: l.name, metal: l.metal, karat: l.karat, grossWt: num(l.grossWt), stoneWt: num(l.stoneWt), vaPct: num(l.vaPct), making: { type: l.making.type, value: num(l.making.value) }, stoneValue: num(l.stoneValue), pieces: l.pieces === '' ? 1 : num(l.pieces) })

// ------------------------------------------------------------------ compute + paint
function compute() {
  const r = rates()
  if (!r) return
  const inputs = state.lines.map(toInput)
  const errs = inputs.map((l) => (l.grossWt === 0 && state.lines.length === 1 && !state.lines[0].grossWt ? [] : validateLine(l)))
  lastErrors = errs
  // Per-card feedback
  $$('.line-card').forEach((card, i) => {
    const e = errs[i] ?? []
    $$('[data-f]', card).forEach((inp) => inp.classList.toggle('is-invalid', e.some((x) => inp.dataset.f.startsWith(x.field))))
    const box = $('[data-err]', card); box.hidden = !e.length; box.textContent = e.map((x) => x.message).join(' ')
    const net = Math.max(0, inputs[i].grossWt - inputs[i].stoneWt)
    $('[data-net] strong', card).textContent = `${net.toFixed(3)} g`
  })
  const og = num(state.oldGold.weight) > 0 ? { weight: num(state.oldGold.weight), fineness: num(state.oldGold.fineness), deductionPct: num(state.oldGold.deductionPct) } : null
  const ready = inputs.filter((l, i) => l.grossWt > 0 && !(errs[i]?.length))
  const priced = priceEstimate({ lines: ready, oldGold: og, discount: num(state.discount) }, r, DEFAULT_SETTINGS)
  priced.lines.forEach((pl, i) => { pl.name = ready[i].name })
  lastPriced = { priced, ready }
  const bad = errs.some((e) => e.length)
  $('#slip').innerHTML = (bad ? '<div class="invalid-box" role="alert"><i class="bi bi-exclamation-circle-fill" aria-hidden="true"></i><span>Fix the highlighted fields. Items with errors are left out of the slip.</span></div>' : '') + renderSlip(priced, { id: 'Estimate', when: Date.now(), customer: state.customer, rates: { ...r, revisedAt: r.revisedAt }, footer: `Valid today at the ${r.revisedAt} board rate. Prices change when the board rate does.` })
  // Roll the payable figure instead of jumping, and animate alerts only when they first appear.
  const pay = priced.totals.payable
  tween($('#slip .pay-fig'), lastPay === null ? pay : Math.abs(lastPay), Math.abs(pay), (v) => inr(Math.round(v)), 380)
  tween($('#sticky-fig'), lastPay === null ? pay : lastPay, pay, (v) => inr(Math.round(v)), 380)
  lastPay = pay
  const flagKey = $$('#slip .slip-flags li').map((li) => li.textContent).join('|')
  if (flagKey && flagKey !== lastFlagKey) $('#slip .slip-flags')?.classList.add('anim-in')
  lastFlagKey = flagKey
  if (bad && !lastBad) $('#slip .invalid-box')?.classList.add('anim-in')
  lastBad = bad
  $('#save').disabled = !ready.length
}

// ------------------------------------------------------------------ events
const setPath = (obj, path, v) => { const [a, b] = path.split('.'); if (b) obj[a][b] = v; else obj[a] = v }
$('#lines').addEventListener('input', (e) => {
  const f = e.target.dataset.f; if (!f) return
  const i = +e.target.closest('.line-card').dataset.i
  setPath(state.lines[i], f, e.target.value)
  compute()
})
$('#lines').addEventListener('change', (e) => {
  const f = e.target.dataset.f; if (!f) return
  const i = +e.target.closest('.line-card').dataset.i
  if (f === 'metal') { const l = state.lines[i]; l.karat = l.metal === 'gold' ? '22K' : '925'; if (l.metal === 'silver') l.vaPct = '6'; renderLines(); compute() }
})
$('#lines').addEventListener('click', (e) => { const b = e.target.closest('[data-remove]'); if (!b) return; state.lines.splice(+b.closest('.line-card').dataset.i, 1); renderLines(); compute() })
$('#add-line').addEventListener('click', () => { state.lines.push(blank()); renderLines(); compute(); $$('.line-card').at(-1).querySelector('input').focus() })
$('#presets').innerHTML = PRESETS.map((p, i) => `<button type="button" class="chip" data-p="${i}">${esc(p.label)}</button>`).join('')
$('#presets').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; state.lines = [fromPreset(PRESETS[+b.dataset.p].line)]; renderLines(); compute() })
const bind = (sel, fn) => $(sel).addEventListener('input', (e) => { fn(e.target.value); compute() })
bind('#og-wt', (v) => (state.oldGold.weight = v)); bind('#og-fine', (v) => (state.oldGold.fineness = v)); bind('#og-ded', (v) => (state.oldGold.deductionPct = v)); bind('#discount', (v) => (state.discount = v)); bind('#cust', (v) => (state.customer = v))
$('#og-fine').addEventListener('change', (e) => { state.oldGold.fineness = e.target.value; compute() })
$('#reset').addEventListener('click', () => { state = { lines: [blank()], oldGold: { weight: '', fineness: '916', deductionPct: '2' }, discount: '', customer: '' }; $('#est-form').reset(); $('#og-ded').value = '2'; renderLines(); compute(); toast('Estimate cleared.') })
$('#print').addEventListener('click', () => window.print())
$('#lock-rate').addEventListener('change', (e) => { locked = e.target.checked ? { ...board } : null; $('#lock-label').textContent = locked ? `Rate locked at ${locked.revisedAt}` : 'Lock this rate'; compute() })

$('#copy').addEventListener('click', async () => {
  if (!lastPriced?.ready.length) return toast('Add an item first.', { type: 'warn' })
  const { priced } = lastPriced, t = priced.totals, r = rates()
  const text = [`Estimate · Kanaka Jewellers${state.customer ? ` · ${state.customer}` : ''}`, ...priced.lines.map((l) => `${l.name || l.karat}: net ${l.netWt} g @ ${inr(l.rate)} = ${inr(l.taxable)}`), `Taxable ${inr(t.taxable)} + GST ${inr(t.gst)}${t.oldGold ? ` − old gold ${inr(t.oldGold)}` : ''}`, `Payable ${inr(t.payable)}`, `Board ${r.revisedAt}, 22K ${inr(r.k22)}/g`].join('\n')
  try { await navigator.clipboard.writeText(text); toast('Summary copied to clipboard.', { type: 'success' }) } catch { toast('Your browser blocked copying.', { type: 'error' }) }
})

// ------------------------------------------------------------------ saved estimates
const KEY = 'tola.estimates.v1'
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] } }
function drawSaved() {
  const list = saved()
  $('#saved').innerHTML = list.length ? list.map((s, i) => `<li><span><strong>${esc(s.id)}</strong>${s.customerName ? ` · ${esc(s.customerName)}` : ''}<span class="s-sub">${dateShort(s.createdAt)}, ${timeOf(s.createdAt)} · ${s.lines.length} ${s.lines.length === 1 ? 'item' : 'items'}</span></span><strong class="tnum">${inr(s.totals.payable)}</strong><button type="button" class="btn btn-outline-secondary btn-sm" data-load="${i}">Open</button></li>`).join('') : '<li class="state-box" style="display:block;border:0">Nothing saved yet. Saved estimates are checked by the API and kept in this browser.</li>'
}
$('#save').addEventListener('click', async () => {
  if (!lastPriced?.ready.length) return
  $('#save').disabled = true
  $('#save').classList.add('is-busy')
  try {
    const est = await post('estimates', { lines: lastPriced.ready, oldGold: lastPriced.priced.oldGold && { weight: lastPriced.priced.oldGold.weight, fineness: lastPriced.priced.oldGold.fineness, deductionPct: lastPriced.priced.oldGold.deductionPct }, discount: num(state.discount), customerName: state.customer || null, lockRate: !!locked, rates: locked ?? undefined })
    const keep = { ...est, formState: JSON.parse(JSON.stringify(state)) }
    localStorage.setItem(KEY, JSON.stringify([keep, ...saved()].slice(0, 8)))
    drawSaved(); toast(`Saved ${est.id} at ${inr(est.totals.payable)}.`, { type: 'success' })
  } catch (e) {
    toast(e instanceof ApiError && e.details ? `Not saved: ${e.details.map((d) => d.message).join(' ')}` : `Not saved: ${e.message}`, { type: 'error' })
  } finally { $('#save').disabled = false; $('#save').classList.remove('is-busy') }
})
$('#saved').addEventListener('click', (e) => { const b = e.target.closest('[data-load]'); if (!b) return; const s = saved()[+b.dataset.load]; if (!s?.formState) return; state = s.formState; renderLines(); $('#og-wt').value = state.oldGold.weight; $('#og-fine').value = state.oldGold.fineness; $('#og-ded').value = state.oldGold.deductionPct; $('#discount').value = state.discount; $('#cust').value = state.customer; compute(); scrollTo({ top: 0, behavior: 'smooth' }) })

// ------------------------------------------------------------------ boot
async function loadRates(quiet = false) { try { const r = await get('rates', {}, { quiet }); board = { ...r.board, date: undefined }; if (!locked) compute() } catch { /* keep last board */ } }
renderLines(); drawSaved()
loadRates().then(() => compute())
setInterval(() => loadRates(true), 30000)
