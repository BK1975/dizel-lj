(() => {
'use strict';

// ---------- nastavitve ----------
// goriva.si ne dovoli klicev iz brskalnika (ni CORS), zato beremo javno kopijo, ki se osveži vsako uro.
const SRC = 'https://raw.githubusercontent.com/stefanb/goriva-data/HEAD/';
const CENTER = [46.0569, 14.5058], REGION_KM = 45, HIST_DAYS = 56, REFRESH_MS = 30 * 60 * 1000;
const DEREG = '2026-12-16'; // konec regulacije cen dizla izven avtocest
const PLACES = [
  ['Ljubljana, center', 46.0514, 14.5060], ['Bežigrad', 46.0710, 14.5100], ['Šiška', 46.0700, 14.4880],
  ['Vič', 46.0420, 14.4870], ['Moste', 46.0560, 14.5330], ['BTC', 46.0660, 14.5440], ['Rudnik', 46.0290, 14.5250],
  ['Domžale', 46.1370, 14.5940], ['Kamnik', 46.2250, 14.6120], ['Medvode', 46.1420, 14.4110],
  ['Vrhnika', 45.9660, 14.2960], ['Logatec', 45.9170, 14.2290], ['Grosuplje', 45.9550, 14.6580],
  ['Škofljica', 45.9840, 14.5760], ['Litija', 46.0580, 14.8230], ['Trzin', 46.1330, 14.5560]
];
const SHORT = {1: 'Petrol', 2: 'MOL', 3: 'Maxen', 4: 'MOL', 5: 'Shell', 6: 'EKO-NAFTA', 12: 'INA'};
// Avtocestne servise prepoznamo po imenu, ne po ceni (Petrol jih označuje z "AC").
const MOL_AC = /CIKAVA|LUKOVICA|RADOVLJICA|RAVBARKOMANDA/i;
const isMotorway = s => /\bAC\b|AVTOCEST/i.test(s.name) || ((s.franchise === 2 || s.franchise === 4) && MOL_AC.test(s.name));

// ---------- pomožne ----------
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const eur = (v, d = 3) => v.toLocaleString('sl-SI', {minimumFractionDigits: d, maximumFractionDigits: d});
const km = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
const median = a => { const v = a.filter(x => x != null).sort((x, y) => x - y), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; };
const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const cnt = c => c % 1 ? 'centa' : c === 1 ? 'cent' : c === 2 ? 'centa' : c < 5 ? 'cente' : 'centov';
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const when = ts => { const d = new Date(ts), t = d.toLocaleTimeString('sl-SI', {hour: '2-digit', minute: '2-digit'}).replace(':', '.'); return ymd(d) === ymd(new Date()) ? `danes ob ${t}` : `${d.getDate()}. ${d.getMonth() + 1}. ob ${t}`; };
const nav = s => `https://www.google.com/maps/dir/?api=1&destination=${s.la},${s.lo}`;
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const cssColor = v => { const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.appendChild(e); const c = getComputedStyle(e).color; e.remove(); return c; };

// ---------- stanje ----------
let DATA = LS.get('dizel-data', null);   // {ts, stations:[...]}
let HIST = LS.get('dizel-hist', null);   // {day, days:[...], s:{id:[cene v tisočinkah]}}
const favs = new Set(LS.get('dizel-favs', []));
const seen = LS.get('dizel-seen', {});   // zadnja videna cena priljubljenih postaj
const st = Object.assign({o: 0, me: null, r: 10, sort: 'p', l: 50, noac: false, q: '', br: [], onlyFav: false}, LS.get('dizel-st', {}), {sel: null});
let rows = [], MED = null, online = navigator.onLine, loading = false, lastFit = '';
const save = () => { LS.set('dizel-st', st); LS.set('dizel-favs', [...favs]); LS.set('dizel-seen', seen); };

// ---------- podatki ----------
async function getJSON(url) { const r = await fetch(url, {cache: 'no-cache'}); if (!r.ok) throw new Error(r.status); return r.json(); }

async function loadLatest() {
  const [search, fr] = await Promise.all([getJSON(SRC + 'data/search.json'), getJSON(SRC + 'data/franchise.json')]);
  const frn = Object.fromEntries(fr.map(f => [f.pk, f.name]));
  const stations = [];
  for (const s of (search.results || search)) {
    const p = s.prices && s.prices.dizel;
    if (!p || !(s.lat > 45 && s.lat < 47 && s.lng > 13 && s.lng < 17)) continue;
    if (km(CENTER[0], CENTER[1], s.lat, s.lng) > REGION_KM) continue;
    stations.push({
      id: s.pk, n: s.name, a: s.address || '', z: s.zip_code || '', la: s.lat, lo: s.lng, p, m: isMotorway(s) ? 1 : 0,
      b: SHORT[s.franchise] || String(frn[s.franchise] || 'Drugo').replace(/,? d\.o\.o\.$/i, '').trim(),
      h: String(s.open_hours || '').trim().slice(0, 300)
    });
  }
  if (stations.length < 50) throw new Error('premalo postaj');
  DATA = {ts: Date.now(), stations};
  LS.set('dizel-data', DATA);
  checkDrops();
}

async function loadHistory() {
  const today = ymd(new Date());
  if (HIST && HIST.day === today) return;
  const y = new Date().getFullYear(), doy = (Date.now() - new Date(y, 0, 1)) / 864e5;
  const years = doy < HIST_DAYS + 14 ? [y - 1, y] : [y];
  const texts = await Promise.all(years.map(yy => fetch(SRC + `history/daily/${yy}.csv`).then(r => r.ok ? r.text() : '')));
  const ids = new Set(DATA.stations.map(s => s.id)), ev = {};
  for (const t of texts) for (const line of t.split('\n')) {
    if (!line.includes(',dizel,')) continue;
    const [d, id, , p] = line.split(',');
    if (!ids.has(+id)) continue;
    (ev[id] = ev[id] || []).push([d, p === '' ? null : Math.round(+p * 1000)]);
  }
  const days = [];
  for (let i = HIST_DAYS; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(ymd(d)); }
  const s = {};
  for (const id in ev) {
    const e = ev[id]; let j = 0, cur = null;
    s[id] = days.map(d => { while (j < e.length && e[j][0] <= d) cur = e[j++][1]; return cur; });
  }
  HIST = {day: today, days, s};
  LS.set('dizel-hist', HIST);
}

async function refresh(manual) {
  if (loading) return; loading = true; status();
  try { await loadLatest(); } catch (e) { if (manual) toast('Cen ni bilo mogoče osvežiti. Prikazujem zadnje shranjene.'); }
  loading = false; render(); status();
  if (DATA) loadHistory().then(chart).catch(() => { $('histnote').textContent = HIST ? 'Zgodovina ni osvežena (brez povezave).' : 'Zgodovine trenutno ni mogoče naložiti.'; });
}

function status() {
  $('status').textContent = loading && !DATA ? 'Nalagam cene …'
    : !DATA ? 'Ni podatkov. Preveri povezavo.'
    : `${online ? '' : 'Brez povezave · '}cene ${when(DATA.ts)}${loading ? ' · osvežujem …' : ''}`;
}

// ---------- priljubljene in opozorila ----------
function checkDrops() {
  const drops = [];
  for (const s of DATA.stations) if (favs.has(s.id)) {
    const old = seen[s.id];
    if (old != null && s.p < old - 0.0005) drops.push([s, old]);
    seen[s.id] = s.p;
  }
  save();
  for (const [s, old] of drops) {
    const c = Math.round((old - s.p) * 1000) / 10;
    toast(`Cena je padla: ${s.n} zdaj ${eur(s.p)} €/l (−${eur(c, c % 1 ? 1 : 0)} ${cnt(c)}).`, true);
    notify('Dizel je cenejši', `${s.n}: ${eur(s.p)} €/l, prej ${eur(old)} €/l`);
  }
}
function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  navigator.serviceWorker?.ready.then(r => r.showNotification(title, {body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'dizel-' + body})).catch(() => { try { new Notification(title, {body}); } catch (e) {} });
}
function toggleFav(id) {
  const s = DATA.stations.find(x => x.id === id); if (!s) return;
  if (favs.has(id)) { favs.delete(id); delete seen[id]; }
  else { favs.add(id); seen[id] = s.p; askNotify(); }
  save(); render();
}
function askNotify() {
  if (!('Notification' in window) || Notification.permission !== 'default' || $('alerts').querySelector('.ask')) return;
  const d = document.createElement('div');
  d.className = 'alert ask';
  d.innerHTML = '<span>Želiš obvestilo, ko cena na priljubljeni postaji pade? Preverim ob vsakem odprtju aplikacije in vsakih 30 minut, ko je odprta.</span><span><button type="button" class="yes" style="width:auto;color:var(--teal);font-size:15px;font-weight:600">Vklopi</button><button type="button" class="x" aria-label="Zapri">×</button></span>';
  d.querySelector('.yes').onclick = () => { Notification.requestPermission().finally(() => d.remove()); };
  d.querySelector('.x').onclick = () => d.remove();
  $('alerts').prepend(d);
}
function toast(text, keep) {
  const d = document.createElement('div');
  d.className = 'alert'; d.setAttribute('role', 'status');
  d.innerHTML = `<span></span><button type="button" aria-label="Zapri">×</button>`;
  d.firstChild.textContent = text;
  d.querySelector('button').onclick = () => d.remove();
  $('alerts').appendChild(d);
  if (!keep) setTimeout(() => d.remove(), 6000);
}

// ---------- izhodišče in lokacija ----------
const origin = () => st.o === 'me' && st.me ? ['Moja lokacija', st.me[0], st.me[1]] : PLACES[st.o] || PLACES[0];
function locate(auto) {
  if (!navigator.geolocation) { if (!auto) toast('Ta naprava ne podpira lokacije.'); return; }
  $('locate').setAttribute('aria-busy', 'true');
  navigator.geolocation.getCurrentPosition(p => {
    $('locate').removeAttribute('aria-busy');
    st.me = [p.coords.latitude, p.coords.longitude]; st.o = 'me'; st.sel = null;
    if (km(CENTER[0], CENTER[1], st.me[0], st.me[1]) > REGION_KM + 10) toast('Si izven ljubljanske regije. Prikazujem le postaje v regiji.');
    syncCtl(); render();
  }, err => {
    $('locate').removeAttribute('aria-busy');
    if (!auto) toast(err.code === 1 ? 'Dostop do lokacije je zavrnjen. Dovoli ga v nastavitvah brskalnika.' : 'Lokacije ni bilo mogoče določiti.');
    if (st.o === 'me' && !st.me) { st.o = 0; syncCtl(); render(); }
  }, {enableHighAccuracy: false, timeout: 12000, maximumAge: 120000});
}

// ---------- izris ----------
const tier = p => MED == null ? 'reg' : p < MED - 0.0005 ? 'cheap' : p > MED + 0.0005 ? 'dear' : 'reg';
function compute() {
  const [, la, lo] = origin(), q = norm(st.q.trim());
  const all = DATA.stations.map(s => Object.assign({}, s, {d: km(la, lo, s.la, s.lo)})).filter(s => s.d <= st.r);
  MED = median(all.filter(s => !s.m).map(s => s.p)) ?? median(all.map(s => s.p));
  all.forEach(s => s.t = tier(s.p));
  rows = all.filter(s => (!st.noac || !s.m) && (!st.br.length || st.br.includes(s.b)) && (!st.onlyFav || favs.has(s.id)) &&
    (!q || norm(s.n + ' ' + s.b + ' ' + s.a + ' ' + s.z + ' ' + (ZIP[s.z] || '')).includes(q)))
    .sort((a, b) => st.sort === 'd' ? a.d - b.d : a.p - b.p || a.d - b.d);
  return all;
}

function head(all) {
  if (!all.length) { $('h1').textContent = 'V tem krogu ni postaj z dizlom'; $('figs').innerHTML = ''; return; }
  const ps = all.map(s => s.p), min = Math.min(...ps), max = Math.max(...ps);
  const best = all.filter(s => s.p === min).sort((a, b) => a.d - b.d)[0];
  const ac = all.filter(s => s.m).map(s => s.p), c = Math.round((MED - min) * 1000) / 10;
  $('h1').textContent = c > 0 ? `Najcenejši dizel je ${eur(min)} €/l, ${eur(c, c % 1 ? 1 : 0)} ${cnt(c)} pod mediano okolice` : `Dizel je ${eur(min)} €/l, enako kot mediana okolice`;
  $('figs').innerHTML = [
    ['lo', eur(min) + ' €', 'najnižja · ' + esc(best.n)],
    ['', eur(MED) + ' €', 'mediana brez avtocest'],
    ['hi', eur(max) + ' €', ac.length ? `najvišja · avtoceste povprečno ${eur(ac.reduce((a, b) => a + b, 0) / ac.length)} €` : 'najvišja'],
    ['', eur((max - min) * st.l, 2) + ' €', `razlika za ${st.l} l`]
  ].map(([k, b, s]) => `<div class="${k}"><b>${b}</b><span>${s}</span></div>`).join('');
}

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>';
function list() {
  const ps = rows.map(s => s.p), min = Math.min(...ps), max = Math.max(...ps);
  $('count').textContent = `${rows.length} postaj v ${st.r} km od izhodišča ${origin()[0]}`;
  $('list').innerHTML = rows.map(s => {
    const diff = (s.p - min) * st.l, w = max > min ? 8 + 92 * (s.p - min) / (max - min) : 8;
    const trend = trendOf(s);
    const tag = (s.t === 'cheap' ? '<span class="tag c">pod mediano</span>' : '') + (s.m ? '<span class="tag d">avtocesta</span>' : '');
    return `<li class="st ${s.t}${st.sel === s.id ? ' sel' : ''}" data-id="${s.id}" tabindex="0">
      <div class="pr">${eur(s.p)}<small>€/l</small></div>
      <div class="nm">${esc(s.n)}${tag}</div>
      <div class="side"><button type="button" class="star" data-fav="${s.id}" aria-pressed="${favs.has(s.id)}" aria-label="Priljubljena">${STAR}</button><span class="diff">${diff > 0.005 ? '+' + eur(diff, 2) + ' €' : 'najceneje'}</span></div>
      <div class="meta">${esc(s.b)} · ${esc(s.a)}${s.z ? ', ' + esc(s.z) : ''} · ${eur(s.d, 1)} km${trend}</div>
      <div class="bar2"><i style="width:${w}%"></i></div>
      <div class="more"><a href="${nav(s)}" target="_blank" rel="noopener">Navigacija do postaje</a>${s.h ? '\n' + esc(s.h) : ''}</div>
    </li>`;
  }).join('') || '<li class="hint">Ni postaj, ki ustrezajo filtrom.</li>';
}
function trendOf(s) {
  const h = HIST && HIST.s[s.id]; if (!h) return '';
  const wk = h[h.length - 8]; if (wk == null) return '';
  const c = Math.round(s.p * 1000 - wk) / 10;
  return Math.abs(c) < 0.05 ? ' · v tednu brez spremembe' : ` · v tednu <span class="${c < 0 ? 'drop' : ''}">${c > 0 ? '+' : '−'}${eur(Math.abs(c), 1)} c</span>`;
}

function carview(all) {
  const R = Math.min(st.r, 10), near = all.filter(s => !s.m && s.d <= R).sort((a, b) => a.p - b.p || a.d - b.d).slice(0, 4);
  $('carhead').textContent = near.length ? `${origin()[0]} · najceneje do ${R} km, pri enaki ceni najbližje · mediana ${eur(MED)} €/l` : 'V bližini ni postaj. Povečaj polmer.';
  $('carlist').innerHTML = near.map(s => `<li class="${s.t}"><span class="cp">${eur(s.p)}</span><span class="cn">${esc(s.n)}</span><span class="cd">${eur(s.d, 1)} km · ${esc(s.a)}</span><a href="${nav(s)}" target="_blank" rel="noopener">Pelji</a></li>`).join('');
}

// zemljevid
let map, layer, ring, me, markers = {};
function initMap() {
  if (!window.L) { $('map').innerHTML = '<p class="hint" style="padding:12px">Zemljevida ni bilo mogoče naložiti.</p>'; return; }
  map = L.map('map', {zoomControl: true}).setView(CENTER, 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '© OpenStreetMap'}).addTo(map);
  layer = L.layerGroup().addTo(map);
}
function drawMap() {
  if (!map) return;
  const col = {cheap: cssColor('--teal'), reg: cssColor('--mute'), dear: cssColor('--dear')}, gold = cssColor('--gold'), bg = cssColor('--bg');
  const [name, la, lo] = origin();
  layer.clearLayers(); markers = {};
  ring = L.circle([la, lo], {radius: st.r * 1000, color: col.reg, weight: 1, fill: false, dashArray: '4 4', interactive: false}).addTo(layer);
  L.circleMarker([la, lo], {radius: 7, color: bg, weight: 3, fillColor: cssColor('--ink'), fillOpacity: 1, interactive: false}).bindTooltip(name).addTo(layer);
  const order = rows.slice().sort((a, b) => (a.t === 'cheap') - (b.t === 'cheap') || favs.has(a.id) - favs.has(b.id));
  for (const s of order) {
    const f = favs.has(s.id), sel = s.id === st.sel;
    const m = L.circleMarker([s.la, s.lo], {
      radius: sel ? 11 : f ? 9 : s.t === 'cheap' ? 8 : 6,
      color: s.m ? col[s.t] : f ? gold : bg, weight: s.m ? 3 : f ? 3 : 1.5,
      fillColor: s.m ? bg : col[s.t], fillOpacity: 1
    }).addTo(layer);
    m.bindPopup(`<b>${eur(s.p)} €/l</b><br>${esc(s.n)}<br>${esc(s.a)} · ${eur(s.d, 1)} km<br><a href="${nav(s)}" target="_blank" rel="noopener">Navigacija</a>`);
    m.on('click', () => pick(s.id, true, false)); markers[s.id] = m;
  }
  const key = `${la},${lo},${st.r}`;
  if (key !== lastFit) { lastFit = key; map.fitBounds(ring.getBounds(), {padding: [10, 10]}); }
}

// graf zgodovine
function chart() {
  const svg = $('chart'), W = svg.clientWidth || 600, H = svg.clientHeight || 220;
  if (!HIST || !DATA) return;
  const [, la, lo] = origin();
  const inR = DATA.stations.filter(s => !s.m && km(la, lo, s.la, s.lo) <= st.r);
  const days = HIST.days, n = days.length;
  const med = days.map((_, i) => median(inR.map(s => HIST.s[s.id]?.[i] ?? null)));
  const min = days.map((_, i) => { const v = inR.map(s => HIST.s[s.id]?.[i]).filter(x => x != null); return v.length ? Math.min(...v) : null; });
  med[n - 1] = Math.round(MED * 1000); min[n - 1] = Math.round(Math.min(...inR.map(s => s.p)) * 1000);
  const focusId = st.sel ?? [...favs].find(id => HIST.s[id]);
  const focus = focusId != null && HIST.s[focusId] ? HIST.s[focusId].slice() : null;
  const fs = focusId != null && DATA.stations.find(s => s.id === focusId);
  if (focus && fs) focus[n - 1] = Math.round(fs.p * 1000);
  const all = [...med, ...min, ...(focus || [])].filter(x => x != null);
  if (!all.length) { $('histnote').textContent = 'Za ta krog ni zgodovinskih podatkov.'; svg.innerHTML = ''; return; }
  const lo2 = Math.floor(Math.min(...all) / 10) * 10 - 5, hi2 = Math.ceil(Math.max(...all) / 10) * 10 + 5;
  const L0 = 44, R0 = 10, T0 = 10, B0 = 24;
  const x = i => L0 + (W - L0 - R0) * i / (n - 1), y = v => T0 + (H - T0 - B0) * (1 - (v - lo2) / (hi2 - lo2));
  const path = a => { let d = '', pen = false; a.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); return d; };
  const step = Math.max(10, Math.ceil((hi2 - lo2) / 4 / 10) * 10);
  let g = '';
  for (let v = Math.ceil(lo2 / step) * step; v <= hi2; v += step) g += `<line x1="${L0}" x2="${W - R0}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L0 - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${eur(v / 1000, 2)}</text>`;
  for (let i = n - 1; i >= 0; i -= 14) { const d = days[i].split('-'); g += `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === n - 1 ? 'end' : 'middle'}" font-size="11" fill="var(--mute)">${+d[2]}. ${+d[1]}.</text>`; }
  const di = days.indexOf(DEREG);
  if (di > 0) g += `<line x1="${x(di)}" x2="${x(di)}" y1="${T0}" y2="${H - B0}" stroke="var(--mute)" stroke-dasharray="3 3"/><text x="${x(di) - 4}" y="${T0 + 10}" text-anchor="end" font-size="11" fill="var(--mute)">konec regulacije</text>`;
  g += `<path d="${path(med)}" fill="none" stroke="var(--mute)" stroke-width="2"/>`;
  g += `<path d="${path(min)}" fill="none" stroke="var(--teal)" stroke-width="2.5"/>`;
  if (focus) g += `<path d="${path(focus)}" fill="none" stroke="var(--gold)" stroke-width="2.5"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = g;
  $('histh').textContent = `Gibanje cene dizla, zadnjih ${Math.round(HIST_DAYS / 7)} tednov`;
  $('histnote').innerHTML = `<span style="color:var(--teal);font-weight:600">najnižja v krogu</span> · <span style="font-weight:600">mediana brez avtocest</span>` + (fs ? ` · <span style="color:var(--gold);font-weight:600">${esc(fs.n)}</span>` : ' · izberi postajo ali dodaj priljubljeno za njeno krivuljo');
}

function chips() {
  const brands = [...new Set(DATA.stations.map(s => s.b))].sort((a, b) => DATA.stations.filter(s => s.b === b).length - DATA.stations.filter(s => s.b === a).length);
  $('chips').innerHTML = `<button aria-pressed="${!st.br.length && !st.onlyFav}" data-b="">Vse postaje</button><button aria-pressed="${st.onlyFav}" data-f="1">Priljubljene (${favs.size})</button>` +
    brands.map(b => `<button aria-pressed="${st.br.includes(b)}" data-b="${esc(b)}">${esc(b)}</button>`).join('');
}

function render() {
  if (!DATA) return;
  const all = compute();
  chips(); head(all); list(); carview(all); drawMap(); chart(); save();
}

// ---------- kontrolniki ----------
function syncCtl() {
  $('origin').innerHTML = (st.me ? '<option value="me">Moja lokacija</option>' : '') + PLACES.map((p, i) => `<option value="${i}">${esc(p[0])}</option>`).join('');
  $('origin').value = String(st.o === 'me' && !st.me ? 0 : st.o);
  $('radius').value = String(st.r); $('sort').value = st.sort; $('litres').value = st.l; $('noac').checked = st.noac; $('q').value = st.q;
  $('carbtn').setAttribute('aria-pressed', document.documentElement.classList.contains('car'));
  const t = document.documentElement.dataset.theme; $('themelbl').textContent = t === 'dark' ? 'Temno' : t === 'light' ? 'Svetlo' : 'Sistem';
}
function pick(id, scroll, toggle = true) {
  st.sel = toggle && st.sel === id ? null : id; render();
  if (scroll) document.querySelector(`li.st[data-id="${id}"]`)?.scrollIntoView({block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
}
$('origin').addEventListener('change', e => { st.o = e.target.value === 'me' ? 'me' : +e.target.value; st.sel = null; render(); });
$('radius').addEventListener('change', e => { st.r = +e.target.value; render(); });
$('sort').addEventListener('change', e => { st.sort = e.target.value; render(); });
$('litres').addEventListener('input', e => { const v = +e.target.value; if (v > 0) { st.l = Math.min(v, 500); render(); } });
$('noac').addEventListener('change', e => { st.noac = e.target.checked; render(); });
$('q').addEventListener('input', e => { st.q = e.target.value; render(); suggest(); });

// ---------- predlogi pri iskanju: po 3 znakih vse postaje v regiji, ne glede na polmer in filtre ----------
// Poštne številke v regiji -> kraj, da najde tudi po imenu kraja.
const ZIP = {'1000': 'Ljubljana', '1210': 'Ljubljana Šentvid', '1211': 'Ljubljana Šmartno', '1231': 'Ljubljana Črnuče', '1260': 'Ljubljana Polje', '1261': 'Ljubljana Dobrunje',
  '1215': 'Medvode', '1217': 'Vodice', '1218': 'Komenda', '1230': 'Domžale', '1233': 'Dob', '1234': 'Mengeš', '1235': 'Radomlje', '1236': 'Trzin', '1240': 'Kamnik', '1241': 'Kamnik',
  '1251': 'Moravče', '1252': 'Vače', '1262': 'Dol pri Ljubljani', '1270': 'Litija', '1275': 'Šmartno pri Litiji', '1290': 'Grosuplje', '1291': 'Škofljica', '1292': 'Ig',
  '1293': 'Šmarje - Sap', '1295': 'Ivančna Gorica', '1301': 'Krka', '1310': 'Ribnica', '1351': 'Brezovica', '1352': 'Preserje', '1353': 'Borovnica', '1354': 'Horjul',
  '1355': 'Polhov Gradec', '1356': 'Dobrova', '1360': 'Vrhnika', '1370': 'Logatec', '1380': 'Cerknica', '1381': 'Rakek', '4000': 'Kranj', '4220': 'Škofja Loka', '4208': 'Šenčur', '4209': 'Žabnica', '4211': 'Mavčiče', '4212': 'Visoko', '1410': 'Zagorje ob Savi', '1420': 'Trbovlje', '1330': 'Kočevje'};
let acItems = [], acIdx = -1;
function suggest() {
  const raw = $('q').value.trim(), q = norm(raw), box = $('ac');
  if (q.length < 3 || !DATA) { closeAc(); return; }
  const [, la, lo] = origin(), words = q.split(/\s+/);
  acItems = DATA.stations.map(s => {
    const hay = norm(`${s.n} ${s.b} ${s.a} ${s.z} ${ZIP[s.z] || ''}`);
    if (!words.every(w => hay.includes(w))) return null;
    const nm = norm(s.n), score = nm.startsWith(q) || nm.includes(' ' + words[0]) ? 0 : norm(ZIP[s.z] || '').startsWith(words[0]) ? 1 : norm(s.a).startsWith(q) ? 2 : 3;
    return Object.assign({}, s, {d: km(la, lo, s.la, s.lo), score});
  }).filter(Boolean).sort((a, b) => a.score - b.score || a.d - b.d).slice(0, 8);
  const hl = t => { let h = esc(t); for (const w of words) { const i = norm(t).indexOf(w); if (i >= 0) { const part = t.slice(i, i + w.length); h = h.replace(esc(part), `<mark>${esc(part)}</mark>`); } } return h; };
  box.innerHTML = acItems.length ? acItems.map((s, i) => `<li role="option" id="ac${i}" data-i="${i}" class="${tier(s.p)}" aria-selected="false"><span class="an">${hl(s.n)}</span><span class="ap">${eur(s.p)}</span><span class="aa">${esc(s.b)} · ${hl(s.a)}${s.z ? ', ' + esc(s.z) + ' ' + esc(ZIP[s.z] || '') : ''} · ${eur(s.d, 1)} km</span></li>`).join('')
    : '<li class="none">Ni postaje s tem imenom ali naslovom v regiji.</li>';
  acIdx = -1; box.hidden = false; $('q').setAttribute('aria-expanded', 'true');
}
function closeAc() { $('ac').hidden = true; $('q').setAttribute('aria-expanded', 'false'); $('q').removeAttribute('aria-activedescendant'); acIdx = -1; }
function acMove(d) {
  if ($('ac').hidden || !acItems.length) return;
  acIdx = (acIdx + d + acItems.length) % acItems.length;
  [...$('ac').children].forEach((li, i) => li.setAttribute('aria-selected', i === acIdx));
  $('q').setAttribute('aria-activedescendant', 'ac' + acIdx);
  $('ac' + acIdx).scrollIntoView({block: 'nearest'});
}
function choose(s) {
  closeAc(); $('q').value = ''; st.q = ''; st.br = []; st.onlyFav = false;
  if (s.m) st.noac = false;
  const R = [3, 5, 10, 15, 20, 30, 45];
  if (s.d > st.r) st.r = R.find(r => r >= s.d) || 45;
  st.sel = s.id; syncCtl(); render();
  document.querySelector(`li.st[data-id="${s.id}"]`)?.scrollIntoView({block: 'center', behavior: 'auto'});
  if (map && markers[s.id]) { map.setView([s.la, s.lo], Math.max(map.getZoom(), 14)); markers[s.id].openPopup(); }
}
$('q').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); acMove(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); acMove(-1); }
  else if (e.key === 'Enter' && acIdx >= 0) { e.preventDefault(); choose(acItems[acIdx]); }
  else if (e.key === 'Escape') closeAc();
});
$('q').addEventListener('focus', suggest);
$('ac').addEventListener('mousedown', e => e.preventDefault());
$('ac').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) choose(acItems[+li.dataset.i]); });
document.addEventListener('click', e => { if (!e.target.closest('.acwrap')) closeAc(); });
$('chips').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.f) st.onlyFav = !st.onlyFav;
  else { const v = b.dataset.b; if (!v) { st.br = []; st.onlyFav = false; } else st.br = st.br.includes(v) ? st.br.filter(x => x !== v) : st.br.concat(v); }
  render();
});
$('list').addEventListener('click', e => {
  const f = e.target.closest('[data-fav]'); if (f) return toggleFav(+f.dataset.fav);
  if (e.target.closest('a')) return;
  const li = e.target.closest('li.st'); if (li) pick(+li.dataset.id, false);
});
$('list').addEventListener('keydown', e => { const li = e.target.closest('li.st'); if (li && e.target === li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(+li.dataset.id, false); } });
$('locate').addEventListener('click', () => locate(false));
$('carbtn').addEventListener('click', () => {
  const on = document.documentElement.classList.toggle('car');
  try { localStorage.setItem('dizel-car', on ? '1' : '0'); } catch (e) {}
  syncCtl(); if (!on && map) setTimeout(() => map.invalidateSize(), 50);
});
$('themebtn').addEventListener('click', () => {
  const r = document.documentElement, t = r.dataset.theme, next = !t ? 'dark' : t === 'dark' ? 'light' : '';
  if (next) r.dataset.theme = next; else delete r.dataset.theme;
  try { next ? localStorage.setItem('dizel-theme', next) : localStorage.removeItem('dizel-theme'); } catch (e) {}
  syncCtl(); render();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', render);
addEventListener('online', () => { online = true; refresh(false); });
addEventListener('offline', () => { online = false; status(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && DATA && Date.now() - DATA.ts > REFRESH_MS) refresh(false); });
setInterval(() => { if (!document.hidden) refresh(false); }, REFRESH_MS);
const chartRO = new ResizeObserver(() => chart()); chartRO.observe($('chart'));

// ---------- zagon ----------
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
initMap(); syncCtl(); status(); render();
if (st.o === 'me') locate(true);
refresh(false);
})();
