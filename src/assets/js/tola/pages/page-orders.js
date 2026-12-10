import '../ui.js'
import { get } from '../api.js'
import { $, $$, errorBox } from '../ui.js'
import { esc, inr, inr2, inrShort, g1, grams, int, dayTime, dateShort, statusLabel, debounce, stamp, dateLong, timeOf } from '../format.js'
import { renderSlip } from '../slip.js'

const url = new URLSearchParams(location.search)
const state = { q: url.get('q') ?? '', range: url.get('range') ?? '12m', status: url.get('status') ?? '', channel: url.get('channel') ?? '', mode: '', sort: 'date:desc', page: 1 }
const CHIPS = [['', 'All'], ['delivered', 'Delivered'], ['booked,in_making,ready', 'In progress'], ['cancelled', 'Cancelled']]
let seq = 0

const paintFilters = () => {
  $('#q').value = state.q; $('#channel').value = state.channel; $('#mode').value = state.mode
  $$('#range-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === state.range)))
  $('#status-chips').innerHTML = CHIPS.map(([v, l]) => `<button type="button" class="chip" data-status="${v}" aria-pressed="${state.status === v}">${l}</button>`).join('')
  const [f, d] = state.sort.split(':')
  $$('#orders-table th').forEach((th) => th.removeAttribute('aria-sort'))
  const btn = $(`#orders-table [data-sort="${f}"]`); if (btn) btn.closest('th').setAttribute('aria-sort', d === 'asc' ? 'ascending' : 'descending')
}

async function load() {
  const my = ++seq
  $('#orders-wrap').classList.add('is-loading')
  try {
    const r = await get('orders', { q: state.q, range: state.range, status: state.status, channel: state.channel, mode: state.mode, sort: state.sort, page: state.page, limit: 20 })
    if (my !== seq) return
    $('#orders-table tbody').innerHTML = r.items.length ? r.items.map((o) => `<tr class="clickable" data-id="${esc(o.id)}">
      <td><button class="open-link" data-open="${esc(o.id)}">${esc(o.id)}</button><span class="sub">${dayTime(o.date)}${o.channel === 'custom' ? ' · custom' : ''}</span></td>
      <td>${esc(o.customer?.name ?? 'Walk-in')}<span class="sub">${esc(o.customer?.town ?? '')}</span></td>
      <td>${esc(o.items[0])}${o.items.length > 1 ? ` <span class="sub d-inline">+${o.items.length - 1} more</span>` : ''}<span class="sub">${o.karats.map(esc).join(', ')}</span></td>
      <td class="num nowrap">${grams(o.netWt)}</td><td class="num nowrap">${inr(o.invoiceValue)}</td>
      <td class="num nowrap">${o.oldGoldWt ? grams(o.oldGoldWt) : '–'}</td><td class="num nowrap fw-semibold">${inr(o.payable)}</td>
      <td class="nowrap">${esc(o.mode)}</td><td><span class="status ${o.status}">${statusLabel[o.status]}</span></td></tr>`).join('')
      : `<tr><td colspan="9"><div class="state-box"><div class="state-title">No orders match</div>Try a wider period or clear the filters.</div></td></tr>`
    $('#orders-totals').innerHTML = `<span><strong>${int(r.total)}</strong> orders</span><span>Invoiced <strong>${inrShort(r.totals.invoiceValue)}</strong></span><span>Gold <strong>${g1(r.totals.netWt)}</strong></span>${r.totals.oldGoldWt ? `<span>Old gold taken <strong>${g1(r.totals.oldGoldWt)}</strong></span>` : ''}`
    $('#orders-title').textContent = state.q ? `Orders matching “${state.q}”` : 'Orders'
    // pager: first, window, last
    const pages = r.pages, p = r.page, set = new Set([1, pages, p - 1, p, p + 1].filter((n) => n >= 1 && n <= pages))
    let prev = 0, out = ''
    for (const n of [...set].sort((a, b) => a - b)) { if (n - prev > 1) out += '<li class="page-item disabled"><span class="page-link">…</span></li>'; out += `<li class="page-item ${n === p ? 'active' : ''}"><button class="page-link" data-page="${n}" ${n === p ? 'aria-current="page"' : ''}>${n}</button></li>`; prev = n }
    $('#pager').innerHTML = pages > 1 ? `<li class="page-item ${p === 1 ? 'disabled' : ''}"><button class="page-link" data-page="${p - 1}" aria-label="Previous page">‹</button></li>${out}<li class="page-item ${p === pages ? 'disabled' : ''}"><button class="page-link" data-page="${p + 1}" aria-label="Next page">›</button></li>` : ''
  } catch (e) { errorBox($('#orders-table tbody').closest('.tbl-wrap'), e, load) }
  finally { $('#orders-wrap').classList.remove('is-loading') }
}
const sync = () => { const u = new URLSearchParams(); for (const k of ['q', 'status', 'channel']) if (state[k]) u.set(k, state[k]); if (state.range !== '12m') u.set('range', state.range); history.replaceState(null, '', u.size ? `?${u}` : location.pathname) }
const refresh = (resetPage = true) => { if (resetPage) state.page = 1; sync(); paintFilters(); load() }

$('#q').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); refresh() }, 250))
$('#range-seg').addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (b) { state.range = b.dataset.range; refresh() } })
$('#status-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) { state.status = b.dataset.status; refresh() } })
$('#channel').addEventListener('change', (e) => { state.channel = e.target.value; refresh() })
$('#mode').addEventListener('change', (e) => { state.mode = e.target.value; refresh() })
$('#pager').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) { state.page = +b.dataset.page; refresh(false); $('#orders-table').scrollIntoView({ block: 'start', behavior: 'smooth' }) } })
$('#orders-table thead').addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (!b) return; const [f, d] = state.sort.split(':'); state.sort = `${b.dataset.sort}:${f === b.dataset.sort && d === 'desc' ? 'asc' : 'desc'}`; refresh() })

// ------------------------------------------------------------------ detail drawer
let canvas
async function openOrder(id) {
  canvas ??= new window.bootstrap.Offcanvas($('#detail'))
  $('#detail-title').textContent = id
  $('#detail-body').innerHTML = '<div class="state-box">Loading…</div>'
  canvas.show()
  try {
    const o = await get(`orders/${encodeURIComponent(id)}`)
    const c = o.customer
    $('#detail-body').innerHTML = `
      <dl class="kv mb-3"><dt>Client</dt><dd><strong>${esc(c?.name ?? 'Walk-in')}</strong>${c ? `, ${esc(c.town)} · ${esc(c.phone)}<br><span class="text-ink-2">${c.orders} orders, ${inrShort(c.lifetimeValue)} in the year</span>` : ''}</dd>
      <dt>Sold by</dt><dd>${esc(o.staff?.name ?? '')}</dd><dt>Status</dt><dd><span class="status ${o.status}">${statusLabel[o.status]}</span>${o.dueOn ? ` · due ${dateShort(o.dueOn + 'T12:00:00+05:30')}` : ''}</dd>
      <dt>Paid by</dt><dd>${esc(o.payment.mode)}${o.payment.panQuoted ? ' · PAN quoted' : ''}</dd>
      ${o.job ? `<dt>Job work</dt><dd>${esc(o.job.id)} · ${g1(o.job.goldIssued)} issued, ${o.job.goldReturned ? `${g1(o.job.goldReturned)} returned` : 'with the karigar'}</dd>` : ''}</dl>
      ${renderSlip(o, { id: o.id, when: o.date, customer: c?.name, rates: o.rates, reconciled: o.reconciled, footer: 'Re-priced from the stored line inputs at that day\'s board rate.' })}`
  } catch (e) { errorBox($('#detail-body'), e) }
}
$('#orders-table tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) { openOrder(tr.dataset.id); history.replaceState(null, '', `?open=${encodeURIComponent(tr.dataset.id)}`) } })
$('#detail').addEventListener('hidden.bs.offcanvas', sync)

paintFilters(); load()
if (url.get('open')) openOrder(url.get('open'))
