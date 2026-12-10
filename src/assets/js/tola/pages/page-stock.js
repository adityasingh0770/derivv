import '../ui.js'
import { get } from '../api.js'
import { $, $$, errorBox, swapFigures } from '../ui.js'
import { esc, inr, inrShort, g1, grams, int, stamp, statusLabel, dateShort } from '../format.js'

const url = new URLSearchParams(location.search)
const state = { category: url.get('category') ?? '', karat: '', status: '', aged: false }
let table = null, data = null, canvas

const makingText = (m) => (m.type === 'percent' ? `${m.value}%` : m.type === 'flat' ? inr(m.value) : m.value ? `${inr(m.value)}/g` : 'in VA')

async function load() {
  $('#stock-mount').classList.add('is-loading')
  try {
    data = await get('inventory', { category: state.category, karat: state.karat, status: state.status, aged: state.aged ? 'true' : '', limit: 'all', sort: 'addedOn:desc' })
    kpis(); chips(); mount()
  } catch (e) { errorBox($('#stock-mount'), e, load) }
  finally { $('#stock-mount').classList.remove('is-loading') }
}

function kpis() {
  const t = data.totals
  $('#stock-title').textContent = 'Stock'
  $('#stock-lede').textContent = `${int(t.pieces)} pieces, ${inrShort(t.tagValue)} at tag value. ${g1(t.goldNetWt)} of gold (${g1(t.fineGold)} fine) valued at the ${data.board.revisedAt} board rate, 22K ${inr(data.board.k22)}/g.${t.aged ? ` ${t.aged} ${t.aged === 1 ? 'piece has' : 'pieces have'} sat for over six months.` : ''}`
  const items = [['Pieces', int(t.pieces), ''], ['Gold on hand', `${int(Math.round(t.goldNetWt))}<small>g</small>`, `${g1(t.fineGold)} fine`], ['Metal value', inrShort(t.metalValue), 'at board rate'], ['Tag value', inrShort(t.tagValue), 'with VA, making, GST'], ['Over 6 months', int(t.aged), 'pieces to push']]
  swapFigures($('#stock-kpis'), items.map(([l, f, s]) => `<div class="kpi"><div class="kpi-label">${l}</div><span class="kpi-fig figure-num tnum">${f}</span><div class="kpi-delta"><span>${s}</span></div></div>`).join(''), '.kpi-fig')
}
let allFacets = null
function chips() {
  allFacets ??= data.facets.category
  const cats = data.categories
  $('#cat-chips').innerHTML = `<button type="button" class="chip" data-cat="" aria-pressed="${state.category === ''}">All</button>` + cats.map((c) => `<button type="button" class="chip" data-cat="${c.key}" aria-pressed="${state.category === c.key}">${esc(c.label)} <span class="count">${allFacets[c.key] ?? 0}</span></button>`).join('')
}

function mount() {
  table?.destroy()
  $('#stock-mount').innerHTML = `<table class="tbl" id="stock-table"><thead><tr><th>SKU</th><th>Item</th><th>Purity</th><th class="num">Gross</th><th class="num">Net</th><th class="num">VA</th><th>Making</th><th>Tray</th><th class="num">Age</th><th>Status</th><th class="num">Tag value</th></tr></thead><tbody>${data.items.map((i) => `<tr>
    <td><button class="open-link" data-sku="${esc(i.sku)}">${esc(i.sku)}</button></td>
    <td>${esc(i.name)}${i.stoneDesc ? `<span class="sub">${esc(i.stoneDesc)}</span>` : ''}</td>
    <td data-order="${i.fineness}">${stamp(i)}</td>
    <td class="num" data-order="${i.grossWt}">${grams(i.grossWt)}</td><td class="num" data-order="${i.netWt}">${grams(i.netWt)}</td>
    <td class="num" data-order="${i.vaPct}">${i.vaPct}%</td><td class="nowrap">${makingText(i.making)}</td><td class="nowrap">${esc(i.tray)}</td>
    <td class="num" data-order="${i.ageDays}">${i.ageDays} d</td><td><span class="status ${i.status}">${statusLabel[i.status]}</span></td>
    <td class="num fw-semibold" data-order="${i.tagValue}">${inr(i.tagValue)}</td></tr>`).join('')}</tbody></table>`
  table = new window.simpleDatatables.DataTable('#stock-table', { perPage: 15, perPageSelect: [15, 30, 50, 100], searchable: true, sortable: true, labels: { placeholder: 'Search this list', perPage: '{select} per page', noRows: 'No stock matches', info: 'Showing {start} to {end} of {rows} pieces' } })
}

$('#cat-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; state.category = b.dataset.cat; history.replaceState(null, '', state.category ? `?category=${state.category}` : location.pathname); load() })
$('#karat').addEventListener('change', (e) => { state.karat = e.target.value; load() })
$('#status').addEventListener('change', (e) => { state.status = e.target.value; load() })
$('#aged').addEventListener('change', (e) => { state.aged = e.target.checked; load() })
$('#stock-mount').addEventListener('click', (e) => { const b = e.target.closest('[data-sku]'); if (b) openItem(b.dataset.sku) })

async function openItem(sku) {
  canvas ??= new window.bootstrap.Offcanvas($('#detail'))
  $('#detail-title').textContent = sku; $('#detail-body').innerHTML = '<div class="state-box">Loading…</div>'; canvas.show()
  try {
    const i = await get(`inventory/${encodeURIComponent(sku)}`)
    $('#detail-body').innerHTML = `<h3 class="h4 mb-1">${esc(i.name)}</h3><p class="text-ink-2">${esc(i.categoryLabel)}${i.stoneDesc ? ` · ${esc(i.stoneDesc)}` : ''}</p>
      <dl class="kv"><dt>Purity</dt><dd>${stamp(i)}</dd>${i.huid ? `<dt>HUID</dt><dd><span class="huid">${esc(i.huid)}</span></dd>` : ''}
      <dt>Gross weight</dt><dd>${grams(i.grossWt)}</dd><dt>Stone weight</dt><dd>${grams(i.stoneWt ?? 0)}</dd><dt>Net weight</dt><dd><strong>${grams(i.netWt)}</strong></dd>
      <dt>Wastage (VA)</dt><dd>${i.vaPct}%</dd><dt>Making</dt><dd>${makingText(i.making)}</dd><dt>Tray</dt><dd>${esc(i.tray)}</dd><dt>Source</dt><dd>${esc(i.source)}</dd>
      <dt>Added</dt><dd>${dateShort(i.addedOn + 'T12:00:00+05:30')} (${i.ageDays} days ago)</dd><dt>Status</dt><dd><span class="status ${i.status}">${statusLabel[i.status]}</span></dd></dl>
      <hr><dl class="kv"><dt>Rate used</dt><dd>${inr(i.rate)}/g</dd><dt>Metal value</dt><dd>${inr(i.metalValue)}</dd><dt>Tag value</dt><dd><strong>${inr(i.tagValue)}</strong> with VA, making, hallmark and 3% GST</dd></dl>
      <a class="btn btn-outline-secondary mt-3" href="orders.html?q=${encodeURIComponent(i.sku.slice(0, 2))}">Find similar sales</a>`
  } catch (e) { errorBox($('#detail-body'), e) }
}
if (url.get('open')) openItem(url.get('open'))
$('#aged').checked = false
load()
