import '../ui.js'
import { get } from '../api.js'
import { $, $$, errorBox, tokens, isNarrow } from '../ui.js'
import { esc, inr, inrShort, int, g1, signed, arrow, keyLabel, monthLabel, dateShort, statusLabel } from '../format.js'

const RANGE_NAME = { today: 'today', '7d': 'the last 7 days', '30d': 'the last 30 days', '90d': 'the last 90 days', '12m': 'the last 12 months' }
const PREV_NAME = { today: 'yesterday at this hour', '7d': 'the 7 days before', '30d': 'the 30 days before', '90d': 'the 90 days before', '12m': 'the year before' }
let range = new URLSearchParams(location.search).get('range') || '30d'
let last = null
let salesChart = null, rateChart = null

// ------------------------------------------------------------------ rate board
const RATES = [['k22', '22K gold', '916', 'g'], ['k24', '24K gold', '999', 'g'], ['k18', '18K gold', '750', 'g'], ['silverKg', 'Silver', '999', 'kg']]
const SESSION = { open: 'Market open', pre_open: 'Opens 09:30', closed: 'Closed for the day' }
async function loadRates() {
  try {
    const r = await get('rates')
    const cells = $$('#rateboard .rate')
    RATES.forEach(([key, label, fine, unit], i) => {
      const ch = r.change[key]
      cells[i].innerHTML = `<div class="rb-label">${label} <span class="stamp">${fine}</span></div>
        <span class="rb-fig tnum">${int(r.board[key])}<span class="rb-unit">₹/${unit}</span></span>
        <span class="rb-delta ${ch.abs > 0 ? 'up' : ch.abs < 0 ? 'down' : ''}">${arrow(ch.abs)} ${signed(ch.pct, '%', 2)} vs yesterday</span>`
    })
    const spot = r.change.spotK24
    $('#rateboard .rb-head').innerHTML = `<strong>Board rate</strong>
      <span class="rb-state" data-s="${r.session === 'open' ? 'open' : 'closed'}">${SESSION[r.session]}</span>
      ${r.session === 'open'
        ? `<span>Set ${esc(r.board.revisedAt)}${r.board.nextRevision ? `, next ${esc(r.board.nextRevision)}` : ''}</span>
      <span>Spot 24K ${int(r.spot.k24)} <span class="rb-delta ${spot.abs > 0 ? 'up' : spot.abs < 0 ? 'down' : ''}">(${signed(spot.abs, '', 0)})</span></span>`
        : `<span>${r.session === 'pre_open' ? "Today's morning rate" : `Closing rate, set ${esc(r.board.revisedAt)}`}</span>`}`
  } catch (e) { /* board keeps its skeleton; the chip shows the source state */ }
}

// ------------------------------------------------------------------ headline
function headline(d) {
  const k = d.kpis
  const sales = inrShort(k.sales.value)
  const peak = [...d.series].sort((a, b) => b.sales - a.sales)[0]
  const change = k.sales.changePct
  let title
  if (range === 'today') title = k.orders.value ? `${sales} sold so far today across ${k.orders.value} ${k.orders.value === 1 ? 'bill' : 'bills'}.` : 'No bills yet today.'
  else if (change === null) title = `${sales} sold in ${RANGE_NAME[range]}.`
  else title = `${sales} in sales over ${RANGE_NAME[range]}, ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% on ${PREV_NAME[range]}.`
  $('#finding').textContent = title
  const parts = []
  if (peak?.sales && range !== 'today') parts.push(`Best ${peak.unit}: ${peak.unit === 'month' ? monthLabel(peak.key) : keyLabel(peak.key)} at ${inrShort(peak.sales)}${peak.events?.length ? `, around ${peak.events.join(' and ')}` : ''}.`)
  if (k.conversion.value !== null) parts.push(`${k.conversion.value}% of estimates became bills.`)
  if (d.lowStock?.length) parts.push(`${d.lowStock.map((l) => l.label).join(' and ')} stock is below the reorder level.`)
  $('#lede').textContent = parts.join(' ')
}

// ------------------------------------------------------------------ kpis
function kpis(d) {
  const k = d.kpis
  const delta = (o, unit = '%') => (o.changePct === null ? `<span>no earlier period to compare</span>` : `${arrow(o.changePct)} ${signed(o.changePct, unit)} <span>vs ${PREV_NAME[range]}</span>`)
  const cls = (o) => (o.changePct > 0 ? 'up' : o.changePct < 0 ? 'down' : '')
  const items = [
    ['Sales', inrShort(k.sales.value), k.sales, ''],
    ['Bills', int(k.orders.value), k.orders, ''],
    ['Average bill', inrShort(k.avgTicket.value), k.avgTicket, ''],
    ['Gold sold', `${int(Math.round(k.goldGrams.value))}<small>g</small>`, k.goldGrams, ''],
    ['Estimate to bill', k.conversion.value === null ? '–' : `${k.conversion.value}<small>%</small>`, k.conversion, 'pts'],
  ]
  $('#kpis').innerHTML = items.map(([label, fig, o, unit]) => `<div class="kpi"><div class="kpi-label">${label}</div><span class="kpi-fig figure-num tnum">${fig}</span><div class="kpi-delta ${cls(o)}">${o.changePct === null && label === 'Estimate to bill' ? `<span>${range === '12m' ? 'estimates kept 120 days' : 'no earlier period'}</span>` : delta(o, unit === 'pts' ? ' pts' : '%')}</div></div>`).join('')
}

// ------------------------------------------------------------------ charts
const label = (b) => (b.unit === 'month' ? monthLabel(b.key) : b.unit === 'hour' ? `${b.key.slice(-2)}:00` : b.unit === 'week' ? `Wk ${keyLabel(b.key)}` : keyLabel(b.key))
const axisMoney = (v) => (v >= 1e7 ? `${(v / 1e7).toFixed(1).replace('.0', '')} Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(0)} L` : v === 0 ? '0' : `${(v / 1e3).toFixed(0)}k`)

function salesChartRender(d) {
  const t = tokens()
  const cats = d.series.map(label)
  const every = Math.max(1, Math.ceil(cats.length / (isNarrow() ? 5 : 10)))
  // Unique blank labels keep every bar addressable while only every nth date shows.
  const shown = cats.map((c, i) => (i % every === 0 ? c : '\u200b'.repeat(i + 1)))
  const ann = d.series.filter((b) => b.events?.length).map((b) => ({ x: shown[d.series.indexOf(b)], borderColor: t.line, strokeDashArray: 3, label: { text: b.events[0], orientation: 'horizontal', style: { color: t.ink2, background: t.surface, fontFamily: 'DM Sans Variable, DM Sans, sans-serif', fontSize: '11px', fontWeight: 500 }, borderColor: t.line, offsetY: -4 } }))
  const opts = {
    chart: { type: 'bar', height: isNarrow() ? 240 : 300, toolbar: { show: false }, animations: { enabled: !matchMedia('(prefers-reduced-motion: reduce)').matches, speed: 400 }, fontFamily: 'DM Sans Variable, DM Sans, sans-serif', foreColor: t.ink2, background: 'transparent', accessibility: { enabled: true } },
    series: [{ name: 'Sales', data: d.series.map((b) => b.sales) }],
    colors: [t.c1],
    plotOptions: { bar: { columnWidth: d.series.length > 40 ? '72%' : '56%', borderRadius: 3, borderRadiusApplication: 'end' } },
    dataLabels: { enabled: false },
    stroke: { show: true, width: 2, colors: ['transparent'] },
    grid: { borderColor: t.line, strokeDashArray: 3, xaxis: { lines: { show: false } }, padding: { left: 0, right: 4 } },
    xaxis: { categories: shown, labels: { rotate: 0, hideOverlappingLabels: false, trim: false, style: { fontSize: '11px' } }, axisBorder: { show: false }, axisTicks: { show: false }, tooltip: { enabled: false } },
    yaxis: { tickAmount: 4, labels: { formatter: (v) => axisMoney(v), style: { fontSize: '11px' } } },
    annotations: { xaxis: isNarrow() ? [] : ann },
    tooltip: { theme: document.documentElement.dataset.bsTheme === 'dark' ? 'dark' : 'light', y: { formatter: (v) => inr(v) }, custom: ({ dataPointIndex: i }) => { const b = d.series[i]; return `<div class="px-3 py-2" style="font-size:13px"><div style="color:${t.ink2}">${label(b)}${b.partial ? ' (so far)' : ''}</div><div style="font-size:15px;font-weight:600">${inr(b.sales)}</div><div style="color:${t.ink2}">${b.orders} bills · ${g1(b.goldGrams)} gold${b.events?.length ? `<br>${esc(b.events.join(', '))}` : ''}</div></div>` } },
    states: { hover: { filter: { type: 'lighten', value: 0.08 } } },
  }
  salesChart?.destroy()
  salesChart = new window.ApexCharts($('#sales-chart'), opts)
  salesChart.render()
  const total = d.series.reduce((a, b) => a + b.sales, 0)
  $('#sales-note').textContent = `${d.series.length} ${d.series[0]?.unit ?? 'day'}s · ${inrShort(total)} in all`
}

function rateChartRender(d) {
  const t = tokens()
  const pts = d.rateSeries
  const first = pts[0]?.k22, lastV = pts.at(-1)?.k22
  const chg = first ? ((lastV - first) / first) * 100 : 0
  $('#rate-note').textContent = pts.length > 1 ? `${int(lastV)} ₹/g, ${signed(chg, '%', 1)} over the period` : `${int(lastV)} ₹/g`
  const lo = Math.min(...pts.map((p) => p.k22)), hi = Math.max(...pts.map((p) => p.k22))
  const pad = Math.max(50, (hi - lo) * 0.25)
  const opts = {
    chart: { type: 'area', height: isNarrow() ? 200 : 240, toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: false }, fontFamily: 'DM Sans Variable, DM Sans, sans-serif', foreColor: t.ink2, background: 'transparent' },
    series: [{ name: '22K ₹/g', data: pts.map((p) => p.k22) }],
    colors: [t.c2],
    stroke: { width: 2, curve: 'smooth' },
    fill: { type: 'gradient', gradient: { shadeIntensity: 0, opacityFrom: 0.18, opacityTo: 0, stops: [0, 100] } },
    dataLabels: { enabled: false },
    markers: { size: 0, hover: { size: 5 } },
    grid: { borderColor: t.line, strokeDashArray: 3, xaxis: { lines: { show: false } }, padding: { left: 0, right: 4 } },
    xaxis: { categories: pts.map((p) => (p.key.length === 10 ? keyLabel(p.key) : p.key)), tickAmount: isNarrow() ? 4 : 6, labels: { rotate: 0, hideOverlappingLabels: true, style: { fontSize: '11px' } }, axisBorder: { show: false }, axisTicks: { show: false }, tooltip: { enabled: false } },
    yaxis: { min: Math.floor((lo - pad) / 50) * 50, max: Math.ceil((hi + pad) / 50) * 50, tickAmount: 4, labels: { formatter: (v) => int(v), style: { fontSize: '11px' } } },
    tooltip: { theme: document.documentElement.dataset.bsTheme === 'dark' ? 'dark' : 'light', y: { formatter: (v) => `₹${int(v)}/g` } },
  }
  rateChart?.destroy()
  rateChart = new window.ApexCharts($('#rate-chart'), opts)
  rateChart.render()
}

// ------------------------------------------------------------------ lists
const barRows = (rows, name, val, share, sub, color) => rows.map((r) => `<li class="bar-row"><div class="bar-top"><span class="bar-name" title="${esc(name(r))}">${esc(name(r))}</span><span class="bar-val tnum">${val(r)}${sub ? `<small>${sub(r)}</small>` : ''}</span></div><span class="bar-track"><span class="bar-fill" style="width:${Math.min(100, Math.max(0, share(r)))}%${color ? `;background:${color}` : ''}"></span></span></li>`).join('')

function lists(d) {
  const maxCat = Math.max(...d.categoryMix.map((c) => c.value), 1)
  $('#category-mix').innerHTML = barRows(d.categoryMix.filter((c) => c.value > 0), (c) => c.label, (c) => inrShort(c.value), (c) => (c.value / maxCat) * 100, (c) => `${c.share}%`) || '<li class="state-box">No sales in this period.</li>'

  const colors = { '22K': 'var(--t-c1)', '18K': 'var(--t-c3)', '24K': 'var(--t-c2)', Silver: 'var(--t-c4)' }
  const ks = d.karatMix.filter((k) => k.value > 0)
  $('#karat-mix').innerHTML = ks.length ? `<div class="segbar" role="img" aria-label="Value by purity: ${ks.map((k) => `${k.key} ${k.share}%`).join(', ')}">${ks.map((k) => `<i style="flex:${k.value};background:${colors[k.key]}">${k.share >= 12 ? `${Math.round(k.share)}%` : ''}</i>`).join('')}</div><ul class="legend">${ks.map((k) => `<li><i style="background:${colors[k.key]}"></i>${k.key} <b>${k.share}%</b> · ${int(Math.round(k.grams))} g</li>`).join('')}</ul>` : ''

  const maxPay = Math.max(...d.paymentMix.map((p) => p.value), 1)
  $('#payment-mix').innerHTML = barRows(d.paymentMix, (p) => p.mode, (p) => inrShort(p.value), (p) => (p.value / maxPay) * 100, (p) => `${p.orders} bills`, 'var(--t-c3)') || '<li class="state-box">No payments yet.</li>'

  $('#staff').innerHTML = d.staffBoard.map((s) => `<li class="person-row"><span class="avatar-i" aria-hidden="true">${esc(s.initials)}</span><span><span class="p-name">${esc(s.name)}</span><span class="p-sub d-block">${esc(s.role)} · ${s.orders} bills</span></span><span class="tnum fw-semibold">${inrShort(s.sales)}</span></li>`).join('') || '<li class="state-box">No sales yet.</li>'

  const tb = $('#open-orders tbody')
  tb.innerHTML = d.openOrders.length ? d.openOrders.slice(0, 7).map((o) => {
    const late = o.daysLeft < 0
    return `<tr class="clickable" data-id="${esc(o.id)}"><td><a class="open-link" href="orders.html?open=${encodeURIComponent(o.id)}">${esc(o.id)}</a></td><td>${esc(o.customer?.name ?? '')}<span class="sub">${esc(o.customer?.town ?? '')}</span></td><td>${esc(o.items[0])}${o.items.length > 1 ? ` +${o.items.length - 1}` : ''}</td><td class="num nowrap">${late ? `<span class="status overdue">${-o.daysLeft} d late</span>` : o.daysLeft === 0 ? 'Today' : `in ${o.daysLeft} d`}<span class="sub">${dateShort(o.dueOn + 'T12:00:00+05:30')}</span></td><td><span class="status ${o.status}">${statusLabel[o.status]}</span></td></tr>`
  }).join('') : '<tr><td colspan="5"><div class="state-box">No custom orders in progress.</div></td></tr>'
  tb.onclick = (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && !e.target.closest('a')) location.href = `orders.html?open=${encodeURIComponent(tr.dataset.id)}` }

  const out = d.karigars.reduce((a, k) => a + k.goldOut, 0)
  $('#k-note').textContent = `${g1(out)} out in all`
  $('#karigars').innerHTML = d.karigars.filter((k) => k.openJobs).map((k) => `<div class="karigar"><div><div class="k-name">${esc(k.name)}</div><div class="k-sub">${esc(k.craft)} · ${k.openJobs} ${k.openJobs === 1 ? 'job' : 'jobs'}${k.overdue ? ` · <span class="status overdue">${k.overdue} overdue</span>` : ''}</div>${k.lossPct !== null ? `<div class="k-sub">Average loss ${k.lossPct}%</div>` : ''}</div><div class="k-fig figure-num tnum">${g1(k.goldOut)}<small>${k.nextDue ? `next due ${dateShort(k.nextDue + 'T12:00:00+05:30')}` : ''}</small></div></div>`).join('') || '<div class="state-box">Nothing out with karigars.</div>'

  const low = d.lowStock
  $('#low-panel').hidden = !low.length
  $('#low-stock').innerHTML = barRows(low, (l) => l.label, (l) => `${l.inStock} of ${l.reorderLevel}`, (l) => (l.inStock / l.reorderLevel) * 100, null, 'var(--t-bad)')
}

// ------------------------------------------------------------------ load
async function load() {
  $$('#range-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.range === range)))
  document.querySelector('main').classList.add('is-loading')
  try {
    last = await get('dashboard', { range })
    headline(last); kpis(last); lists(last)
    salesChartRender(last); rateChartRender(last)
  } catch (e) {
    errorBox($('#kpis'), e, load)
  } finally {
    document.querySelector('main').classList.remove('is-loading')
  }
}
$('#range-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-range]'); if (!b || b.dataset.range === range) return
  range = b.dataset.range
  history.replaceState(null, '', `?range=${range}`)
  load()
})
new MutationObserver(() => { if (last) { salesChartRender(last); rateChartRender(last) } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] })
load()
loadRates()
setInterval(loadRates, 20000)
