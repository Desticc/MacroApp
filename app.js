'use strict';

/* ------------------------------------------------------------------ */
/* Basis                                                               */
/* ------------------------------------------------------------------ */

const MEALS = ['Ontbijt', 'Lunch', 'Diner', 'Snack'];
const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const SOURCE_LABEL = { nevo: 'NEVO', start: 'Startlijst (benadering)', eigen: 'Eigen product' };

const ICON = {
  chevL: '<path d="M15 18l-6-6 6-6"/>',
  chevR: '<path d="M9 18l6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  box: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
};
const icon = (name) => `<svg aria-hidden="true" viewBox="0 0 24 24">${ICON[name]}</svg>`;

const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf0 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt = (n) => nf0.format(Math.round(n || 0));
const fmtKg = (n) => nf1.format(n);
const nf2 = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmtRate = (r) => `${r > 0 ? '+' : ''}${nf2.format(r)}`;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const todayIso = () => iso(new Date());

function guessMeal() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  if (h < 10.5) return 'Ontbijt';
  if (h < 14.5) return 'Lunch';
  if (h < 17) return 'Snack';
  if (h < 21) return 'Diner';
  return 'Snack';
}

function dateLabel(day) {
  const diff = Math.round((parseIso(todayIso()) - parseIso(day)) / 86400000);
  if (diff === 0) return 'vandaag';
  if (diff === 1) return 'gisteren';
  if (diff === -1) return 'morgen';
  const d = parseIso(day);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

const S = {
  date: todayIso(),
  meal: guessMeal(),
  draft: '',
  review: null,
  trendsDays: 30,
  favMeal: guessMeal(),
  day: null,
  sug: null,
  favs: [],
  ownFoods: [],
};

const api = (path, opts) => window.Local.api(path, opts);

/* ------------------------------------------------------------------ */
/* Toast en sheets                                                     */
/* ------------------------------------------------------------------ */

let toastTimer;
function toast(msg, actionLabel, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${actionLabel ? `<button type="button">${esc(actionLabel)}</button>` : ''}`;
  if (actionLabel) {
    el.querySelector('button').onclick = async () => { el.classList.remove('show'); await action(); };
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), actionLabel ? 5000 : 2600);
}

let sheetCleanup = null;
function openSheet(html, onMount) {
  closeSheet();
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-backdrop"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div></div>`;
  const backdrop = root.firstElementChild;
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeSheet(); });
  const onKey = (e) => { if (e.key === 'Escape') closeSheet(); };
  document.addEventListener('keydown', onKey);
  sheetCleanup = () => document.removeEventListener('keydown', onKey);
  const sheet = backdrop.firstElementChild;
  if (onMount) onMount(sheet);
  return sheet;
}
function closeSheet() {
  $('#sheet-root').innerHTML = '';
  if (sheetCleanup) { sheetCleanup(); sheetCleanup = null; }
}

function stepFor(g) { return g < 30 ? 5 : g < 150 ? 10 : 25; }

function stepperHtml(grams, attrs = '') {
  return `<div class="stepper">
    <button type="button" data-act="step" data-dir="-1" ${attrs} aria-label="Minder">${icon('minus')}</button>
    <input type="number" inputmode="decimal" min="0" step="any" value="${Math.round(grams * 10) / 10}" data-act-input="grams" ${attrs} aria-label="Gram">
    <span class="unit">g</span>
    <button type="button" data-act="step" data-dir="1" ${attrs} aria-label="Meer">${icon('plus')}</button>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

const routes = {
  vandaag: viewToday,
  toevoegen: viewAdd,
  controleer: viewReview,
  trends: viewTrends,
  favorieten: viewFavorites,
  profiel: viewProfile,
};

function currentRoute() {
  const name = location.hash.replace(/^#\/?/, '').split('?')[0];
  return routes[name] ? name : 'vandaag';
}

async function render(scrollTop = false) {
  const name = currentRoute();
  document.querySelectorAll('#tabbar a').forEach((a) => {
    const active = a.dataset.tab === name || (name === 'controleer' && a.dataset.tab === 'toevoegen');
    a.classList.toggle('active', active);
    if (active && !a.classList.contains('plus')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  try {
    await routes[name]();
  } catch (err) {
    app.innerHTML = `<div class="card stack"><h2>Er ging iets mis</h2><p class="muted small">${esc(err.message)}</p>
      <button class="btn" type="button" data-act="reload">Opnieuw proberen</button></div>`;
  }
  if (scrollTop) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => render(true));
const go = (route) => { if (location.hash === '#/' + route) render(true); else location.hash = '#/' + route; };

/* ------------------------------------------------------------------ */
/* Vandaag                                                             */
/* ------------------------------------------------------------------ */

async function viewToday() {
  const day = await api(`/day?d=${S.date}`);
  S.day = day;
  const t = day.targets;
  const tot = day.totals;
  const left = t.kcal - tot.kcal;
  const C = 2 * Math.PI * 43;
  const frac = Math.max(0, Math.min(1, tot.kcal / (t.kcal || 1)));
  const d = parseIso(day.date);
  const isToday = day.date === todayIso();
  const rel = dateLabel(day.date);
  const title = isToday ? 'Vandaag' : (rel === 'gisteren' ? 'Gisteren' : cap(day.weekday));
  const rate = t.goal_rate;
  const goalPill = rate > 0 ? `Bulk · ${fmtRate(rate)} kg/week`
    : rate < 0 ? `Cut · ${fmtRate(rate)} kg/week` : 'Op gewicht blijven';
  const loggedMeals = day.meals.filter((m) => m.entries.length).length;
  const st = await api('/status');
  const backupAge = st.last_backup ? Math.round((parseIso(todayIso()) - parseIso(st.last_backup)) / 86400000) : null;
  const needBackup = st.entries >= 30 && (backupAge === null || backupAge >= 14);

  const macro = (name, color, val, target) => `
    <div class="macro">
      <div class="head"><span class="name"><span class="dot" style="background:${color}"></span>${name}</span>
      <span class="muted"><b class="num" style="color:var(--ink)">${fmt(val)}</b> / ${fmt(target)} g</span></div>
      <div class="bar"><div style="width:${Math.min(100, (val / (target || 1)) * 100)}%;background:${color}"></div></div>
    </div>`;

  const mealCard = (m) => {
    const rows = m.entries.map((e) => `
      <button type="button" class="list-row" data-act="edit-entry" data-id="${e.id}">
        <div class="grow"><div class="title ellipsis">${esc(e.food_name)}</div>
        <div class="sub">${fmt(e.grams)} g</div></div>
        <div style="text-align:right;flex:none"><div class="num" style="font-size:16px">${fmt(e.kcal)}</div>
        <div class="tiny muted">E ${fmt(e.protein)} · K ${fmt(e.carbs)} · V ${fmt(e.fat)}</div></div>
      </button>`).join('');
    return `
      <section class="card list" aria-label="${m.name}">
        <div class="between" style="padding:12px 0 ${m.entries.length ? '4px' : '12px'}">
          <div><div style="font-size:15px;font-weight:700">${m.name}</div>
          <div class="sub small muted">${m.entries.length ? `${fmt(m.kcal)} kcal` : 'Nog niets gelogd'}</div></div>
          <div class="row" style="gap:8px">
            ${m.entries.length ? `<button type="button" class="icon-btn soft" data-act="meal-fav" data-meal="${m.name}" aria-label="${m.name} bewaren als favoriet">${icon('star')}</button>` : ''}
            <button type="button" class="icon-btn dark" data-act="add-to-meal" data-meal="${m.name}" aria-label="Toevoegen aan ${m.name}">${icon('plus')}</button>
          </div>
        </div>
        ${rows}
      </section>`;
  };

  app.innerHTML = `
    <div class="between" style="align-items:flex-end">
      <div>
        <p class="eyebrow">${cap(day.weekday)} ${d.getDate()} ${MONTHS[d.getMonth()]}</p>
        <h1 style="margin-top:2px">${title}</h1>
      </div>
      <div class="row" style="gap:8px">
        ${isToday ? '' : '<button type="button" class="chip" data-act="day-today">Vandaag</button>'}
        <button type="button" class="icon-btn" data-act="day" data-delta="-1" aria-label="Vorige dag">${icon('chevL')}</button>
        <button type="button" class="icon-btn" data-act="day" data-delta="1" aria-label="Volgende dag">${icon('chevR')}</button>
      </div>
    </div>

    <section class="card stack" style="gap:14px">
      <div class="row" style="gap:18px">
        <div class="ring-wrap">
          <svg viewBox="0 0 100 100" role="img" aria-label="${Math.round(frac * 100)} procent van je caloriedoel">
            <circle cx="50" cy="50" r="43" fill="none" stroke="var(--track)" stroke-width="10"/>
            <circle cx="50" cy="50" r="43" fill="none" stroke="${left < 0 ? 'var(--carbs)' : 'var(--ink)'}" stroke-width="10" stroke-linecap="round"
              stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 50 50)"/>
          </svg>
          <div class="ring-center"><span class="big">${fmt(Math.abs(left))}</span><span class="lbl">${left >= 0 ? 'kcal te gaan' : 'kcal boven doel'}</span></div>
        </div>
        <div class="grow stack" style="gap:9px">
          <div class="between small"><span class="muted">Gegeten</span><span class="num">${fmt(tot.kcal)} kcal</span></div>
          <div class="between small"><span class="muted">Dagdoel</span><span class="num">${fmt(t.kcal)} kcal</span></div>
          <span class="pill" style="align-self:flex-start">${goalPill}</span>
        </div>
      </div>
      <div class="stack" style="gap:12px">
        ${macro('Eiwit', 'var(--protein)', tot.protein, t.protein)}
        ${macro('Koolhydraten', 'var(--carbs)', tot.carbs, t.carbs)}
        ${macro('Vet', 'var(--fat)', tot.fat, t.fat)}
      </div>
    </section>

    ${needBackup ? `<a href="#/profiel" class="card row" style="padding:12px 14px;border-radius:16px;background:var(--warn-bg)">
      <span class="grow small" style="color:var(--warn);font-weight:600">${backupAge === null ? 'Je hebt nog geen backup gemaakt.' : `Je laatste backup is ${backupAge} dagen oud.`} Tik om er een te maken.</span>${icon('chevR').replace('<svg', '<svg style="width:18px;height:18px;fill:none;stroke:var(--warn);stroke-width:2"')}</a>` : ''}

    <a href="#/toevoegen" class="card outlined row" style="padding:0 6px 0 16px;height:54px;border-radius:16px" data-act="add-to-meal" data-meal="${isToday ? guessMeal() : 'Diner'}">
      <span class="grow muted" style="font-size:15px">Wat heb je gegeten?</span>
      <span class="icon-btn soft" style="width:42px;height:42px">${icon('mic')}</span>
    </a>

    <div class="between"><h2>Maaltijden</h2><span class="small muted">${loggedMeals} van 4 gelogd</span></div>
    ${day.meals.map(mealCard).join('')}
  `;
}

function openEntrySheet(entry) {
  let grams = entry.grams;
  let meal = entry.meal;
  const per = (k) => (entry.grams ? entry[k] / entry.grams : 0);
  const totals = () => `${fmt(per('kcal') * grams)} kcal · E ${fmt(per('protein') * grams)} · K ${fmt(per('carbs') * grams)} · V ${fmt(per('fat') * grams)}`;
  const sheet = openSheet(`
    <div class="between"><h2 style="font-size:18px">${esc(entry.food_name)}</h2>
      <button type="button" class="icon-btn" data-act="close-sheet" aria-label="Sluiten">${icon('close')}</button></div>
    <div class="card stack">
      ${stepperHtml(grams, 'data-scope="entry"').replace('class="stepper"', 'class="stepper" style="align-self:flex-start"')}
      <div class="small muted" id="entry-tot">${totals()}</div>
      <div class="label">Maaltijd</div>
      <div class="segmented" id="entry-meal">${MEALS.map((m) => `<button type="button" aria-pressed="${m === meal}" data-meal="${m}">${m}</button>`).join('')}</div>
    </div>
    <div class="grid2">
      <button type="button" class="btn danger" id="entry-del">${icon('trash')} Verwijderen</button>
      <button type="button" class="btn" id="entry-save">Opslaan</button>
    </div>`);
  const input = sheet.querySelector('input[data-act-input="grams"]');
  const update = () => { sheet.querySelector('#entry-tot').textContent = totals(); };
  sheet.addEventListener('stepper-change', (e) => { grams = e.detail; update(); });
  input.addEventListener('input', () => { grams = parseFloat(input.value.replace(',', '.')) || 0; update(); });
  sheet.querySelector('#entry-meal').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-meal]');
    if (!b) return;
    meal = b.dataset.meal;
    sheet.querySelectorAll('#entry-meal button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  sheet.querySelector('#entry-save').onclick = async () => {
    if (!(grams > 0)) { toast('Vul een hoeveelheid in'); return; }
    await api(`/entries/${entry.id}`, { method: 'PATCH', body: { grams, meal } });
    closeSheet(); toast('Opgeslagen'); render();
  };
  sheet.querySelector('#entry-del').onclick = async () => {
    await api(`/entries/${entry.id}`, { method: 'DELETE' });
    closeSheet(); render();
    toast(`${entry.food_name} verwijderd`, 'Ongedaan maken', async () => {
      await api('/entries', { method: 'POST', body: { date: entry.day, meal: entry.meal, items: [{ food_id: entry.food_id, grams: entry.grams }] } });
      render();
    });
  };
}

function openNameSheet(title, placeholder, onSave) {
  const sheet = openSheet(`
    <h2 style="font-size:18px">${esc(title)}</h2>
    <div class="field"><label for="fav-name">Naam</label><input id="fav-name" class="input" maxlength="80" placeholder="${esc(placeholder)}"></div>
    <button type="button" class="btn block" id="name-save">Opslaan</button>`);
  const input = sheet.querySelector('#fav-name');
  input.focus();
  const save = async () => {
    const name = input.value.trim() || placeholder;
    await onSave(name);
    closeSheet();
  };
  sheet.querySelector('#name-save').onclick = save;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
}

/* ------------------------------------------------------------------ */
/* Toevoegen                                                           */
/* ------------------------------------------------------------------ */

async function viewAdd() {
  const sug = await api(`/suggestions?meal=${encodeURIComponent(S.meal)}&d=${S.date}`);
  S.sug = sug;
  const row = (title, sub, kcal, act, i) => `
    <div class="list-row">
      <div class="grow"><div class="title ellipsis">${esc(title)}</div><div class="sub ellipsis">${esc(sub)}</div></div>
      <span class="num" style="font-size:15px;flex:none">${fmt(kcal)}</span>
      <button type="button" class="icon-btn dark" data-act="${act}" data-i="${i}" aria-label="Toevoegen: ${esc(title)}">${icon('plus')}</button>
    </div>`;
  const freq = sug.frequent.map((f, i) => row(f.name, `${fmt(f.grams)} g · E ${fmt(f.protein)} · K ${fmt(f.carbs)} · V ${fmt(f.fat)}`, f.kcal, 'quick-food', i)).join('');
  const favs = sug.favorites.map((f, i) => row(f.name, f.items.map((x) => x.name).join(', '), f.kcal, 'quick-fav', i)).join('');
  const copies = sug.copies.map((c, i) => row(cap(c.label), c.names, c.kcal, 'quick-copy', i)).join('');
  const notToday = S.date !== todayIso();

  app.innerHTML = `
    <div class="between">
      <div><h1 style="font-size:26px">Toevoegen</h1>${notToday ? `<p class="eyebrow">aan ${esc(dateLabel(S.date))}</p>` : ''}</div>
      <a href="#/vandaag" class="icon-btn" aria-label="Sluiten">${icon('close')}</a>
    </div>
    <div class="segmented" role="group" aria-label="Maaltijd">
      ${MEALS.map((m) => `<button type="button" data-act="pick-meal" data-meal="${m}" aria-pressed="${m === S.meal}">${m}</button>`).join('')}
    </div>
    <section class="card outlined stack" style="gap:0">
      <label for="describe" class="label">Beschrijf wat je at: typen of inspreken</label>
      <textarea id="describe" class="plain" rows="3" style="margin-top:6px" placeholder="bv. 200 g kipfilet, 100 g rijst, halve paprika en een eetlepel olijfolie">${esc(S.draft)}</textarea>
      <div class="row" style="margin-top:12px;gap:8px">
        <button type="button" class="icon-btn soft" data-act="mic" aria-label="Inspreken">${icon('mic')}</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-act="parse" id="parse-btn">Verwerk ${icon('arrow')}</button>
      </div>
    </section>
    <div class="chips">
      <button type="button" class="chip" data-act="open-search">${icon('search')}Zoeken</button>
      <button type="button" class="chip" data-act="new-food">${icon('box')}Eigen product</button>
      <a href="#/favorieten" class="chip">${icon('star')}Favorieten</a>
    </div>
    ${freq ? `<div class="stack" style="gap:8px"><div class="between"><h2 style="font-size:15px">Vaak bij ${S.meal.toLowerCase()}</h2><span class="tiny muted">1 tik = gelogd</span></div><section class="card list">${freq}</section></div>` : ''}
    ${favs ? `<div class="stack" style="gap:8px"><h2 style="font-size:15px">Favorieten</h2><section class="card list">${favs}</section></div>` : ''}
    ${copies ? `<div class="stack" style="gap:8px"><h2 style="font-size:15px">Kopieer een maaltijd</h2><section class="card list">${copies}</section></div>` : ''}
    ${!freq && !favs && !copies ? `<div class="card empty">Hier komen je vaste dingen te staan zodra je een paar dagen hebt gelogd. Begin met een beschrijving hierboven.</div>` : ''}
  `;
  const ta = $('#describe');
  ta.addEventListener('input', () => { S.draft = ta.value; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doParse(); });
}

async function quickLog(items, label, btn) {
  const res = await api('/entries', { method: 'POST', body: { date: S.date, meal: S.meal, items } });
  if (btn) { btn.classList.remove('dark'); btn.classList.add('done'); btn.innerHTML = icon('check'); btn.disabled = true; }
  toast(`${label} → ${S.meal}`, 'Ongedaan maken', async () => {
    await api('/entries/delete', { method: 'POST', body: { ids: res.ids } });
    if (btn) { btn.classList.add('dark'); btn.classList.remove('done'); btn.innerHTML = icon('plus'); btn.disabled = false; }
  });
}

async function doParse() {
  const ta = $('#describe');
  const text = (ta?.value || '').trim();
  if (!text) { ta?.focus(); toast('Beschrijf eerst wat je at'); return; }
  S.draft = text;
  const btn = $('#parse-btn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner" style="border-top-color:#fff;border-color:rgba(255,255,255,.3)"></span> Bezig'; }
  try {
    const res = await api('/parse', { method: 'POST', body: { text } });
    S.review = { items: res.items, engine: res.engine, warning: res.warning, text, meal: S.meal, date: S.date, saveFav: false, favName: '' };
    go('controleer');
  } catch (err) {
    toast(err.message);
    if (btn) { btn.disabled = false; btn.innerHTML = `Verwerk ${icon('arrow')}`; }
  }
}

function startReviewWithFood(food) {
  const grams = food.portion_g || 100;
  const label = food.portion_g ? `1 ${food.portion_name || 'portie'}` : '100 g';
  S.review = { items: [{ query: food.name, grams, amount_label: label, assumption: '', food, candidates: [food] }],
    engine: 'handmatig', warning: null, text: '', meal: S.meal, date: S.date, saveFav: false, favName: '' };
  go('controleer');
}

let recognition = null;
function toggleMic(btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Inspreken werkt niet in deze browser. Gebruik de microfoon op je toetsenbord.'); return; }
  if (recognition) { recognition.stop(); return; }
  const ta = $('#describe');
  const base = ta.value ? ta.value.trim() + ', ' : '';
  recognition = new SR();
  recognition.lang = 'nl-NL';
  recognition.interimResults = true;
  recognition.onresult = (e) => {
    const text = Array.from(e.results).map((r) => r[0].transcript).join(' ');
    ta.value = base + text; S.draft = ta.value;
  };
  recognition.onerror = (e) => {
    toast(e.error === 'not-allowed' ? 'Geen toegang tot de microfoon. Sta het toe bij de site-instellingen van Chrome.' : 'Inspreken mislukt');
  };
  recognition.onend = () => { recognition = null; btn.classList.remove('dark'); btn.classList.add('soft'); };
  btn.classList.add('dark'); btn.classList.remove('soft');
  recognition.start();
}

/* ------------------------------------------------------------------ */
/* Controleren                                                         */
/* ------------------------------------------------------------------ */

function itemNutrients(it) {
  const f = it.food;
  if (!f) return { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const m = (it.grams || 0) / 100;
  return { kcal: f.kcal * m, protein: f.protein * m, carbs: f.carbs * m, fat: f.fat * m };
}

function reviewTotals() {
  return S.review.items.reduce((a, it) => {
    const n = itemNutrients(it);
    a.kcal += n.kcal; a.protein += n.protein; a.carbs += n.carbs; a.fat += n.fat;
    return a;
  }, { kcal: 0, protein: 0, carbs: 0, fat: 0 });
}

async function viewReview() {
  const R = S.review;
  if (!R) { go('toevoegen'); return; }
  if (!S.day || S.day.date !== R.date) S.day = await api(`/day?d=${R.date}`);
  const n = R.items.length;
  const engineText = R.engine === 'ai' ? `${n} ${n === 1 ? 'item' : 'items'} herkend met AI · waarden uit je database`
    : R.engine === 'handmatig' ? 'Kies de hoeveelheid'
      : `${n} ${n === 1 ? 'item' : 'items'} herkend · check de hoeveelheden`;

  const itemHtml = (it, i) => {
    const nut = itemNutrients(it);
    const options = (it.candidates || []).map((c) => `<option value="${c.id}" ${it.food && c.id === it.food.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    return `
      <div class="item" data-item="${i}">
        <div class="between" style="align-items:flex-start;gap:12px">
          <div class="grow">
            ${it.food ? `<select data-act-input="food" data-i="${i}" aria-label="Product voor ${esc(it.query)}">${options}<option value="__search">Ander product zoeken…</option></select>`
    : `<div style="font-size:15px;font-weight:600">${esc(it.query)}</div>`}
            <div class="src">${it.food ? `${SOURCE_LABEL[it.food.source] || ''}${it.amount_label ? ' · ' + esc(it.amount_label) : ''}` : 'Geen product gevonden'}</div>
            ${it.assumption ? `<div class="note">${esc(it.assumption)}</div>` : ''}
          </div>
          <div class="row" style="gap:6px;flex:none">
            <span><span class="num" style="font-size:17px" data-kcal="${i}">${fmt(nut.kcal)}</span> <span class="tiny muted">kcal</span></span>
            <button type="button" class="icon-btn soft" style="width:36px;height:36px" data-act="rm-item" data-i="${i}" aria-label="Verwijder ${esc(it.query)}">${icon('close')}</button>
          </div>
        </div>
        ${it.food ? `<div class="between">${stepperHtml(it.grams, `data-i="${i}" data-scope="review"`)}
          <span class="tiny muted" data-macros="${i}">E ${fmt(nut.protein)} · K ${fmt(nut.carbs)} · V ${fmt(nut.fat)}</span></div>`
    : `<button type="button" class="btn soft" data-act="review-pick" data-i="${i}">${icon('search')} Product kiezen</button>`}
      </div>`;
  };

  app.innerHTML = `
    <div class="row" style="gap:12px">
      <button type="button" class="icon-btn" data-act="back-add" aria-label="Terug">${icon('chevL')}</button>
      <div><p class="eyebrow">${esc(R.meal)} · ${esc(dateLabel(R.date))}</p><h1 style="font-size:24px;margin-top:1px">Controleer</h1></div>
    </div>
    ${R.text ? `<section class="card row" style="padding:12px 12px 12px 14px;align-items:flex-start;border-radius:16px">
      <p class="grow" style="margin:0;font-size:14px;line-height:20px">“${esc(R.text)}”</p>
      <button type="button" class="icon-btn soft" style="width:36px;height:36px" data-act="back-add" aria-label="Tekst bewerken">${icon('edit')}</button></section>` : ''}
    <div class="row small muted" style="gap:8px">
      <span class="pill" style="padding:3px 6px">${icon('check').replace('<svg', '<svg style="width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:3"')}</span>${esc(engineText)}
    </div>
    ${R.warning ? `<div class="pill warn" style="border-radius:12px;padding:10px 12px;line-height:18px">${esc(R.warning)}</div>` : ''}
    <div class="stack" style="gap:8px">${R.items.map(itemHtml).join('') || '<div class="card empty">Niets herkend. Ga terug en probeer het anders te omschrijven, of zoek een product.</div>'}</div>
    <button type="button" class="btn soft block" data-act="review-add">${icon('plus')} Product toevoegen</button>
    <label class="card row" style="padding:12px 14px;border-radius:16px;cursor:pointer">
      <input type="checkbox" id="save-fav" ${R.saveFav ? 'checked' : ''} style="width:20px;height:20px">
      <span class="grow small" style="font-weight:600">Ook bewaren als favoriet</span>
    </label>
    <div id="fav-name-wrap" class="field" style="display:${R.saveFav ? 'flex' : 'none'}">
      <label for="fav-name-review">Naam van de favoriet</label>
      <input id="fav-name-review" class="input" maxlength="80" value="${esc(R.favName)}" placeholder="bv. Mijn ontbijt">
    </div>
    <section class="card dark stack" style="gap:10px">
      <div class="between" style="align-items:baseline"><span class="small" style="color:#C9CED6">Totaal ${esc(R.meal.toLowerCase())}</span>
        <span><b class="num" style="font-size:26px" id="tot-kcal"></b> <span class="small" style="color:#C9CED6">kcal</span></span></div>
      <div class="between small" style="color:#C9CED6"><span id="tot-macros"></span><span id="tot-left"></span></div>
      <button type="button" class="btn light block" data-act="log-review" id="log-btn"></button>
    </section>
  `;
  updateReviewNumbers();
  $('#save-fav').addEventListener('change', (e) => {
    R.saveFav = e.target.checked;
    $('#fav-name-wrap').style.display = R.saveFav ? 'flex' : 'none';
    if (R.saveFav) $('#fav-name-review').focus();
  });
  $('#fav-name-review').addEventListener('input', (e) => { R.favName = e.target.value; });
}

function updateReviewNumbers() {
  const R = S.review;
  R.items.forEach((it, i) => {
    const n = itemNutrients(it);
    const k = document.querySelector(`[data-kcal="${i}"]`);
    if (k) k.textContent = fmt(n.kcal);
    const m = document.querySelector(`[data-macros="${i}"]`);
    if (m) m.textContent = `E ${fmt(n.protein)} · K ${fmt(n.carbs)} · V ${fmt(n.fat)}`;
  });
  const t = reviewTotals();
  const valid = R.items.filter((it) => it.food && it.grams > 0).length;
  const eaten = S.day && S.day.date === R.date ? S.day.totals.kcal : 0;
  const goal = S.day ? S.day.targets.kcal : 0;
  const left = goal - eaten - t.kcal;
  if ($('#tot-kcal')) {
    $('#tot-kcal').textContent = fmt(t.kcal);
    $('#tot-macros').textContent = `E ${fmt(t.protein)} g · K ${fmt(t.carbs)} g · V ${fmt(t.fat)} g`;
    $('#tot-left').textContent = goal ? (left >= 0 ? `daarna nog ${fmt(left)} kcal` : `${fmt(-left)} kcal boven doel`) : '';
    const btn = $('#log-btn');
    btn.textContent = valid ? `Log ${valid} ${valid === 1 ? 'item' : 'items'}` : 'Niets om te loggen';
    btn.disabled = !valid;
  }
}

async function logReview(btn) {
  const R = S.review;
  const items = R.items.filter((it) => it.food && it.grams > 0).map((it) => ({ food_id: it.food.id, grams: Math.round(it.grams * 10) / 10 }));
  if (!items.length) return;
  btn.disabled = true;
  await api('/entries', { method: 'POST', body: { date: R.date, meal: R.meal, items } });
  if (R.saveFav) {
    await api('/favorites', { method: 'POST', body: { name: (R.favName || '').trim() || `${R.meal} favoriet`, items } });
  }
  const kcal = reviewTotals().kcal;
  S.review = null; S.draft = ''; S.date = R.date;
  go('vandaag');
  toast(`${fmt(kcal)} kcal toegevoegd aan ${R.meal.toLowerCase()}${R.saveFav ? ' · favoriet bewaard' : ''}`);
}

/* ------------------------------------------------------------------ */
/* Zoeken en eigen producten                                           */
/* ------------------------------------------------------------------ */

function openSearch(onPick, initial = '') {
  let results = [];
  let timer;
  const sheet = openSheet(`
    <div class="between"><h2 style="font-size:18px">Product zoeken</h2>
      <button type="button" class="icon-btn" data-act="close-sheet" aria-label="Sluiten">${icon('close')}</button></div>
    <div class="field"><label for="search-q" class="visually-hidden">Zoek</label>
      <input id="search-q" class="input" type="search" placeholder="bv. kwark, kipfilet, havermout" value="${esc(initial)}" autocomplete="off"></div>
    <section class="card list" id="search-results"><div class="empty">Typ om te zoeken</div></section>
    <button type="button" class="btn soft block" id="search-new">${icon('box')} Eigen product maken</button>`);
  const input = sheet.querySelector('#search-q');
  const box = sheet.querySelector('#search-results');
  const run = async () => {
    const q = input.value.trim();
    if (!q) { box.innerHTML = '<div class="empty">Typ om te zoeken</div>'; return; }
    results = await api(`/foods?q=${encodeURIComponent(q)}&limit=20`);
    box.innerHTML = results.length ? results.map((f, i) => `
      <button type="button" class="list-row" data-pick="${i}">
        <div class="grow"><div class="title ellipsis">${esc(f.name)}</div>
        <div class="sub">${SOURCE_LABEL[f.source] || ''} · per 100 g: ${fmt(f.kcal)} kcal · E ${fmt(f.protein)} · K ${fmt(f.carbs)} · V ${fmt(f.fat)}</div></div>
      </button>`).join('') : '<div class="empty">Niets gevonden. Maak een eigen product.</div>';
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 180); });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    const food = results[Number(b.dataset.pick)];
    closeSheet();
    onPick(food);
  });
  sheet.querySelector('#search-new').onclick = () => openFoodForm(null, onPick, input.value.trim());
  input.focus();
  if (initial) run();
}

function openFoodForm(food, onSaved, presetName = '') {
  const perPortion = !!(food && food.portion_g);
  const val = (k) => {
    if (!food) return '';
    const v = perPortion ? food[k] * food.portion_g / 100 : food[k];
    return Math.round(v * 10) / 10;
  };
  let basis = perPortion ? 'portie' : '100g';
  const sheet = openSheet(`
    <div class="between"><h2 style="font-size:18px">${food ? 'Product aanpassen' : 'Eigen product'}</h2>
      <button type="button" class="icon-btn" data-act="close-sheet" aria-label="Sluiten">${icon('close')}</button></div>
    <form id="food-form" class="stack" style="gap:12px">
      <div class="field"><label for="ff-name">Naam</label><input id="ff-name" class="input" required maxlength="120" value="${esc(food ? food.name : presetName)}" placeholder="bv. Weight gainer shake"></div>
      <div class="label">Waarden per</div>
      <div class="segmented" id="ff-basis">
        <button type="button" data-basis="100g" aria-pressed="${basis === '100g'}">100 g</button>
        <button type="button" data-basis="portie" aria-pressed="${basis === 'portie'}">Portie</button>
      </div>
      <div class="grid2" id="ff-portion" style="display:${basis === 'portie' ? 'grid' : 'none'}">
        <div class="field"><label for="ff-pg">Portie in gram</label><input id="ff-pg" class="input" type="number" inputmode="decimal" step="any" min="1" value="${food && food.portion_g ? food.portion_g : ''}" placeholder="bv. 300"></div>
        <div class="field"><label for="ff-pn">Naam portie</label><input id="ff-pn" class="input" maxlength="40" value="${esc(food && food.portion_name ? food.portion_name : '')}" placeholder="bv. shake"></div>
      </div>
      <div class="grid2">
        <div class="field"><label for="ff-kcal">Energie (kcal)</label><input id="ff-kcal" class="input" type="number" inputmode="decimal" step="any" min="0" required value="${val('kcal')}"></div>
        <div class="field"><label for="ff-p">Eiwit (g)</label><input id="ff-p" class="input" type="number" inputmode="decimal" step="any" min="0" required value="${val('protein')}"></div>
        <div class="field"><label for="ff-c">Koolhydraten (g)</label><input id="ff-c" class="input" type="number" inputmode="decimal" step="any" min="0" required value="${val('carbs')}"></div>
        <div class="field"><label for="ff-f">Vet (g)</label><input id="ff-f" class="input" type="number" inputmode="decimal" step="any" min="0" required value="${val('fat')}"></div>
      </div>
      <div class="field"><label for="ff-syn">Andere namen (optioneel, met komma's)</label><input id="ff-syn" class="input" maxlength="200" value="${esc(food ? food.synonyms : '')}" placeholder="bv. shake, gainer"></div>
      <p class="tiny muted" style="margin:0">Tip: neem de waarden over van het etiket.</p>
      <button type="submit" class="btn block">Opslaan</button>
    </form>`);
  sheet.querySelector('#ff-basis').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-basis]');
    if (!b) return;
    basis = b.dataset.basis;
    sheet.querySelectorAll('#ff-basis button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    sheet.querySelector('#ff-portion').style.display = basis === 'portie' ? 'grid' : 'none';
  });
  sheet.querySelector('#food-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const num = (id) => parseFloat(String(sheet.querySelector(id).value).replace(',', '.'));
    const body = {
      name: sheet.querySelector('#ff-name').value.trim(),
      basis,
      portion_g: basis === 'portie' ? num('#ff-pg') : (num('#ff-pg') || null),
      portion_name: sheet.querySelector('#ff-pn').value.trim() || null,
      kcal: num('#ff-kcal'), protein: num('#ff-p'), carbs: num('#ff-c'), fat: num('#ff-f'),
      synonyms: sheet.querySelector('#ff-syn').value.trim(),
    };
    if (basis === 'portie' && !(body.portion_g > 0)) { toast('Vul het gewicht van een portie in'); return; }
    if (basis === '100g') { body.portion_g = null; body.portion_name = null; }
    try {
      const saved = await api(food ? `/foods/${food.id}` : '/foods', { method: food ? 'PUT' : 'POST', body });
      closeSheet();
      toast(food ? 'Product bijgewerkt' : 'Product bewaard');
      if (onSaved) onSaved(saved); else render();
    } catch (err) { toast(err.message); }
  });
}

/* ------------------------------------------------------------------ */
/* Trends                                                              */
/* ------------------------------------------------------------------ */

function chartSvg(series) {
  const pts = series.filter((p) => p.kg != null);
  if (pts.length < 2) return '<div class="empty">Weeg jezelf een paar dagen, dan verschijnt hier je trend.</div>';
  const W = 320; const H = 150; const padL = 6; const padR = 34; const padT = 8; const padB = 8;
  const vals = series.flatMap((p) => (p.kg != null ? [p.kg, p.trend] : [p.trend]));
  let lo = Math.min(...vals); let hi = Math.max(...vals);
  if (hi - lo < 1) { const mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
  lo -= 0.15; hi += 0.15;
  const x = (i) => padL + (i / Math.max(1, series.length - 1)) * (W - padL - padR);
  const y = (v) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);
  const step = hi - lo > 4 ? 1 : 0.5;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const grid = ticks.map((v) => `<line x1="0" x2="${W - padR + 4}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 4"/>
    <text x="${W}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${fmtKg(v)}</text>`).join('');
  const dots = series.map((p, i) => (p.kg != null ? `<circle cx="${x(i).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="3" fill="#AEB6C2"/>` : '')).join('');
  const path = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.trend).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gewicht: dagelijkse metingen en trendlijn">${grid}${dots}
    <path d="${path}" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

async function viewTrends() {
  const tr = await api(`/trends?days=${S.trendsDays}`);
  const c = tr.coach;
  const t = tr.targets;
  const todayW = tr.series.find((p) => p.day === tr.today && p.kg != null);
  const rate = c.rate_per_week;
  const ranges = [[30, '1M'], [90, '3M'], [365, '1J']];
  const first = tr.series[0];
  const last = tr.series[tr.series.length - 1];
  const fmtDay = (s) => { const d = parseIso(s); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
  const recent = tr.series.filter((p) => p.kg != null).slice(-5).reverse();
  const sug = c.suggested;
  const changed = sug && (Math.abs(sug.kcal - t.kcal) >= 10 || sug.protein !== t.protein || sug.carbs !== t.carbs || sug.fat !== t.fat);

  app.innerHTML = `
    <div class="between">
      <h1>Trends</h1>
      <div class="segmented" role="group" aria-label="Periode">
        ${ranges.map(([d, l]) => `<button type="button" data-act="trend-range" data-days="${d}" aria-pressed="${S.trendsDays === d}">${l}</button>`).join('')}
      </div>
    </div>

    <form class="card row" id="weight-form" style="gap:10px">
      <div class="grow field"><label for="w-in">Gewicht vandaag</label>
        <input id="w-in" class="input" type="number" inputmode="decimal" step="0.1" min="20" max="400" placeholder="kg" value="${todayW ? todayW.kg : ''}"></div>
      <button type="submit" class="btn" style="align-self:flex-end">${todayW ? 'Bijwerken' : 'Opslaan'}</button>
    </form>

    <section class="card stack">
      <div class="between" style="align-items:flex-start">
        <div><div class="small muted" style="font-weight:500">Trendgewicht</div>
          <div class="num" style="font-size:30px;font-weight:700;line-height:1.15">${c.trend_now ? fmtKg(c.trend_now) : '–'} <span style="font-size:16px;color:var(--muted)">kg</span></div></div>
        <div class="stack" style="align-items:flex-end;gap:5px">
          ${rate != null ? `<span class="pill ${Math.sign(rate) !== Math.sign(t.goal_rate) && t.goal_rate !== 0 ? 'warn' : ''}">${rate >= 0 ? '+' : ''}${new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(rate)} kg/week</span>` : ''}
          <span class="tiny muted">doel ${t.goal_rate === 0 ? 'stabiel' : fmtRate(t.goal_rate) + ' kg/week'}</span>
        </div>
      </div>
      ${chartSvg(tr.series)}
      ${first ? `<div class="between tiny muted" style="margin-top:-4px"><span>${fmtDay(first.day)}</span><span>${fmtDay(last.day)}</span></div>` : ''}
    </section>

    <section class="card stack" style="gap:6px">
      <div class="small muted" style="font-weight:500">Geschat verbruik</div>
      ${c.enough_data ? `<div class="num" style="font-size:24px;font-weight:700">${fmt(c.expenditure)} <span style="font-size:14px;color:var(--muted)">kcal / dag</span></div>
        <p class="small muted" style="margin:0;line-height:18px">Gemiddeld at je ${fmt(c.intake_avg)} kcal over ${c.days_logged} gelogde dagen. Berekend uit je trendgewicht en wat je logt.</p>`
    : `<p class="small muted" style="margin:0;line-height:18px">${esc(c.message)}</p>`}
    </section>

    ${sug ? `<section class="card stack" style="gap:8px">
      <h2 style="font-size:15px">Voorstel voor je dagdoel</h2>
      <div class="num" style="font-size:21px;font-weight:700">${fmt(t.kcal)} → ${fmt(sug.kcal)} kcal</div>
      <p class="small muted" style="margin:0;line-height:18px">${esc(c.message)}</p>
      <div class="grid3">
        <div style="background:#EAF0FE;border-radius:12px;padding:8px 10px"><div class="tiny" style="font-weight:600;color:#1F3FA8">Eiwit</div><div class="num">${fmt(sug.protein)} g</div></div>
        <div style="background:#FDF0E1;border-radius:12px;padding:8px 10px"><div class="tiny" style="font-weight:600;color:#8A4A06">Koolhydraten</div><div class="num">${fmt(sug.carbs)} g</div></div>
        <div style="background:#E1F5F1;border-radius:12px;padding:8px 10px"><div class="tiny" style="font-weight:600;color:#0B6B5A">Vet</div><div class="num">${fmt(sug.fat)} g</div></div>
      </div>
      ${changed ? '<button type="button" class="btn block" data-act="apply-coach">Toepassen</button>' : '<span class="pill" style="align-self:flex-start">Je doelen kloppen al</span>'}
    </section>` : ''}

    <section class="card between">
      <div><div class="small muted" style="font-weight:500">Afgelopen 7 dagen</div>
        <div style="font-weight:600;margin-top:2px">${tr.week.days_logged} van 7 dagen gelogd</div></div>
      <div style="text-align:right"><div class="num" style="font-size:18px">${tr.week.avg_kcal ? fmt(tr.week.avg_kcal) : '–'}</div><div class="tiny muted">gem. kcal</div></div>
    </section>

    ${recent.length ? `<section class="card list">${recent.map((p) => `
      <div class="list-row"><div class="grow"><div class="title">${fmtKg(p.kg)} kg</div><div class="sub">${esc(cap(dateLabel(p.day)))}</div></div>
      <button type="button" class="icon-btn soft" style="width:36px;height:36px" data-act="del-weight" data-day="${p.day}" aria-label="Weging van ${esc(dateLabel(p.day))} verwijderen">${icon('trash')}</button></div>`).join('')}</section>` : ''}
  `;
  S.coach = c;
  $('#weight-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const kg = parseFloat($('#w-in').value.replace(',', '.'));
    if (!(kg > 20 && kg < 400)) { toast('Vul een geldig gewicht in'); return; }
    await api('/weights', { method: 'POST', body: { kg } });
    toast('Gewicht opgeslagen');
    render();
  });
}

/* ------------------------------------------------------------------ */
/* Favorieten                                                          */
/* ------------------------------------------------------------------ */

async function viewFavorites() {
  const favs = await api('/favorites');
  S.favs = favs;
  app.innerHTML = `
    <h1>Favorieten</h1>
    <div class="stack" style="gap:8px">
      <div class="label">Loggen bij</div>
      <div class="segmented" role="group" aria-label="Maaltijd">
        ${MEALS.map((m) => `<button type="button" data-act="fav-meal" data-meal="${m}" aria-pressed="${m === S.favMeal}">${m}</button>`).join('')}
      </div>
    </div>
    ${favs.length ? favs.map((f, i) => `
      <section class="card stack" style="gap:8px">
        <div class="between" style="align-items:flex-start">
          <div class="grow"><div style="font-size:16px;font-weight:700">${esc(f.name)}</div>
            <div class="small muted" style="margin-top:2px">${f.items.map((x) => `${esc(x.name)} (${fmt(x.grams)} g)`).join(', ')}</div></div>
          <div style="text-align:right;flex:none"><div class="num" style="font-size:17px">${fmt(f.kcal)}</div><div class="tiny muted">kcal</div></div>
        </div>
        <div class="between">
          <span class="tiny muted">E ${fmt(f.protein)} · K ${fmt(f.carbs)} · V ${fmt(f.fat)}</span>
          <div class="row" style="gap:8px">
            <button type="button" class="icon-btn soft" data-act="fav-del" data-i="${i}" aria-label="${esc(f.name)} verwijderen">${icon('trash')}</button>
            <button type="button" class="icon-btn dark" data-act="fav-log" data-i="${i}" aria-label="${esc(f.name)} loggen">${icon('plus')}</button>
          </div>
        </div>
      </section>`).join('')
    : `<div class="card empty">Nog geen favorieten. Bewaar een maaltijd via de ster bij een maaltijd op Vandaag, of vink 'Ook bewaren als favoriet' aan bij het controleren.</div>`}
  `;
}

/* ------------------------------------------------------------------ */
/* Profiel                                                             */
/* ------------------------------------------------------------------ */

async function viewProfile() {
  const [st, set, own] = await Promise.all([api('/status'), api('/settings'), api('/foods?source=eigen')]);
  S.ownFoods = own;
  const rates = [-0.5, -0.25, 0, 0.1, 0.25, 0.5];
  const rateLabel = (r) => (r === 0 ? 'Op gewicht blijven' : `${fmtRate(r)} kg per week`);
  const backupText = st.last_backup ? `Laatste backup: ${dateLabel(st.last_backup)}.` : 'Je hebt nog geen backup gemaakt.';
  app.innerHTML = `
    <h1>Profiel</h1>
    <form class="card stack" id="goals-form" style="gap:12px">
      <h2 style="font-size:15px">Dagdoelen</h2>
      <div class="grid2">
        <div class="field"><label for="g-kcal">Energie (kcal)</label><input id="g-kcal" class="input" type="number" inputmode="numeric" min="800" max="9999" value="${set.kcal}"></div>
        <div class="field"><label for="g-p">Eiwit (g)</label><input id="g-p" class="input" type="number" inputmode="numeric" min="0" value="${set.protein}"></div>
        <div class="field"><label for="g-c">Koolhydraten (g)</label><input id="g-c" class="input" type="number" inputmode="numeric" min="0" value="${set.carbs}"></div>
        <div class="field"><label for="g-f">Vet (g)</label><input id="g-f" class="input" type="number" inputmode="numeric" min="0" value="${set.fat}"></div>
      </div>
      <p class="tiny muted" style="margin:0" id="g-check"></p>
      <div class="field"><label for="g-rate">Doel</label>
        <select id="g-rate" class="input">${rates.map((r) => `<option value="${r}" ${r === set.goal_rate ? 'selected' : ''}>${rateLabel(r)}</option>`).join('')}</select></div>
      <div class="field"><label for="g-ppk">Eiwit per kg lichaamsgewicht (voor voorstellen)</label>
        <input id="g-ppk" class="input" type="number" inputmode="decimal" step="0.1" min="0" max="4" value="${set.protein_per_kg}"></div>
      <button type="submit" class="btn block">Opslaan</button>
    </form>

    <section class="card stack" style="gap:8px">
      <h2 style="font-size:15px">Invoer met AI</h2>
      ${st.ai_enabled ? `<span class="pill" style="align-self:flex-start">Aan · ${esc(st.ai_model)}</span>`
    : '<span class="pill warn" style="align-self:flex-start">Uit · simpele herkenning</span>'}
      <p class="small muted" style="margin:0;line-height:18px">Met een Anthropic API-sleutel begrijpt de app vrijere zinnen. De voedingswaarden komen altijd uit je database. De sleutel blijft op dit toestel.</p>
      <form id="ai-form" class="stack" style="gap:8px">
        <div class="field"><label for="ai-key">API-sleutel</label>
          <input id="ai-key" class="input" type="password" autocomplete="off" spellcheck="false" placeholder="${st.ai_enabled ? '•••••••• (opgeslagen)' : 'sk-ant-…'}"></div>
        <div class="${st.ai_enabled ? 'grid2' : 'stack'}">
          <button type="submit" class="btn">Opslaan</button>
          ${st.ai_enabled ? '<button type="button" class="btn soft" data-act="ai-off">Uitzetten</button>' : ''}
        </div>
      </form>
    </section>

    <section class="card stack" style="gap:8px">
      <h2 style="font-size:15px">Productdatabase</h2>
      <div class="small">NEVO: <b>${fmt(st.foods.nevo)}</b> · Startlijst: <b>${fmt(st.foods.start)}</b> · Eigen: <b>${fmt(st.foods.eigen)}</b></div>
      ${st.foods.nevo ? '<p class="tiny muted" style="margin:0">Bron: NEVO-online versie 2025/9.0, RIVM, Bilthoven.</p>'
    : '<p class="small muted" style="margin:0;line-height:18px">Je gebruikt nu de benaderde startlijst. Download de NEVO-dataset op rivm.nl/nevo-online (gratis, na akkoord met de voorwaarden) en kies het bestand hieronder.</p>'}
      <label class="btn soft block" for="nevo-file" id="nevo-label">${icon('box')} NEVO-bestand kiezen (zip of csv)</label>
      <input id="nevo-file" type="file" accept=".zip,.csv,text/csv,application/zip" class="visually-hidden">
    </section>

    <section class="stack" style="gap:8px">
      <div class="between"><h2 style="font-size:15px">Eigen producten</h2>
        <button type="button" class="chip" data-act="new-food">${icon('plus')}Nieuw</button></div>
      ${own.length ? `<section class="card list">${own.map((f, i) => `
        <div class="list-row">
          <div class="grow"><div class="title ellipsis">${esc(f.name)}</div>
            <div class="sub">${f.portion_g ? `1 ${esc(f.portion_name || 'portie')} (${fmt(f.portion_g)} g): ${fmt(f.kcal * f.portion_g / 100)} kcal` : `per 100 g: ${fmt(f.kcal)} kcal`}</div></div>
          <button type="button" class="icon-btn soft" style="width:36px;height:36px" data-act="edit-food" data-i="${i}" aria-label="${esc(f.name)} aanpassen">${icon('edit')}</button>
          <button type="button" class="icon-btn soft" style="width:36px;height:36px" data-act="del-food" data-i="${i}" aria-label="${esc(f.name)} verwijderen">${icon('trash')}</button>
        </div>`).join('')}</section>`
    : '<div class="card empty">Voeg hier producten toe die je vaak eet, zoals je weight gainer of eiwitreep. Neem de waarden over van het etiket.</div>'}
    </section>

    <section class="card stack" style="gap:8px">
      <h2 style="font-size:15px">Backup</h2>
      <p class="small muted" style="margin:0;line-height:18px">Je gegevens staan alleen op deze telefoon. ${backupText}
        ${st.persisted ? '' : ' Je browser mag opslag opruimen als je telefoon vol raakt, dus maak regelmatig een backup.'}</p>
      <div class="grid2">
        <button type="button" class="btn" data-act="backup">Backup maken</button>
        <label class="btn soft" for="restore-file">Terugzetten</label>
      </div>
      <input id="restore-file" type="file" accept=".json,application/json" class="visually-hidden">
      <p class="tiny muted" style="margin:0">Tip: bewaar de backup in Google Drive. Terugzetten werkt ook met een export van de pc-versie.</p>
    </section>
  `;
  const check = () => {
    const v = (id) => parseFloat($(id).value) || 0;
    const sum = v('#g-p') * 4 + v('#g-c') * 4 + v('#g-f') * 9;
    $('#g-check').textContent = `Je macro's samen: ${fmt(sum)} kcal (${sum >= v('#g-kcal') ? '+' : ''}${fmt(sum - v('#g-kcal'))} t.o.v. je energiedoel)`;
  };
  ['#g-kcal', '#g-p', '#g-c', '#g-f'].forEach((id) => $(id).addEventListener('input', check));
  check();
  $('#goals-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => parseFloat(String($(id).value).replace(',', '.'));
    try {
      await api('/settings', { method: 'PUT', body: { kcal: v('#g-kcal'), protein: v('#g-p'), carbs: v('#g-c'), fat: v('#g-f'), goal_rate: v('#g-rate'), protein_per_kg: v('#g-ppk') } });
      toast('Doelen opgeslagen');
    } catch (err) { toast(err.message); }
  });
  $('#ai-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = $('#ai-key').value.trim();
    if (!key) { toast('Plak eerst je API-sleutel'); return; }
    await window.Local.setAiKey(key);
    toast('AI-invoer staat aan');
    render();
  });
  $('#nevo-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const label = $('#nevo-label');
    label.innerHTML = '<span class="spinner"></span> Bezig met importeren…';
    try {
      const r = await window.Local.importNevo(file);
      toast(`NEVO geïmporteerd: ${fmt(r.inserted)} nieuw, ${fmt(r.updated)} bijgewerkt`);
      render();
    } catch (err) {
      toast(err.message);
      label.innerHTML = `${icon('box')} NEVO-bestand kiezen (zip of csv)`;
    }
    e.target.value = '';
  });
  $('#restore-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch (_) { toast('Dit bestand kan ik niet lezen'); return; }
    const n = Array.isArray(data.entries) ? data.entries.length : 0;
    if (!confirm(`Backup terugzetten? Dit vervangt je huidige logboek, gewichten, favorieten en eigen producten door die uit de backup (${n} logregels).`)) return;
    try {
      const r = await window.Local.importData(data);
      toast(`Teruggezet: ${fmt(r.entries)} logregels, ${fmt(r.weights)} wegingen`);
      render();
    } catch (err) { toast(err.message); }
  });
}

async function makeBackup() {
  const data = await window.Local.exportData();
  const name = `macroapp-backup-${todayIso()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = typeof File === 'function' ? new File([blob], name, { type: 'application/json' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'MacroApp-backup' });
      toast('Backup gemaakt');
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Backup gedownload');
}

/* ------------------------------------------------------------------ */
/* Acties                                                              */
/* ------------------------------------------------------------------ */

const ACTIONS = {
  reload: () => render(),
  backup: async () => { await makeBackup(); if (currentRoute() === 'profiel') render(); },
  'ai-off': async () => { await window.Local.setAiKey(''); toast('AI-invoer staat uit'); render(); },
  'close-sheet': () => closeSheet(),
  day: (el) => {
    const d = parseIso(S.date);
    d.setDate(d.getDate() + Number(el.dataset.delta));
    S.date = iso(d);
    render();
  },
  'day-today': () => { S.date = todayIso(); render(); },
  'add-to-meal': (el, e) => { e.preventDefault(); S.meal = el.dataset.meal; go('toevoegen'); },
  'edit-entry': (el) => {
    const id = Number(el.dataset.id);
    const entry = S.day.meals.flatMap((m) => m.entries).find((x) => x.id === id);
    if (entry) openEntrySheet(entry);
  },
  'meal-fav': (el) => {
    const meal = S.day.meals.find((m) => m.name === el.dataset.meal);
    if (!meal || !meal.entries.length) return;
    openNameSheet(`${meal.name} bewaren als favoriet`, `Mijn ${meal.name.toLowerCase()}`, async (name) => {
      await api('/favorites', { method: 'POST', body: { name, items: meal.entries.filter((x) => x.food_id).map((x) => ({ food_id: x.food_id, grams: x.grams })) } });
      toast('Favoriet bewaard');
    });
  },
  'pick-meal': (el) => { S.meal = el.dataset.meal; render(); },
  parse: () => doParse(),
  mic: (el) => toggleMic(el),
  'open-search': () => openSearch(startReviewWithFood),
  'new-food': () => openFoodForm(null, currentRoute() === 'toevoegen' ? startReviewWithFood : null),
  'quick-food': (el) => {
    const f = S.sug.frequent[Number(el.dataset.i)];
    quickLog([{ food_id: f.food_id, grams: f.grams }], `${f.name} (${fmt(f.kcal)} kcal)`, el);
  },
  'quick-fav': (el) => {
    const f = S.sug.favorites[Number(el.dataset.i)];
    quickLog(f.items.map((x) => ({ food_id: x.food_id, grams: x.grams })), `${f.name} (${fmt(f.kcal)} kcal)`, el);
  },
  'quick-copy': (el) => {
    const c = S.sug.copies[Number(el.dataset.i)];
    quickLog(c.items, `${cap(c.label)} (${fmt(c.kcal)} kcal)`, el);
  },
  'back-add': () => { if (S.review) S.meal = S.review.meal; go('toevoegen'); },
  'rm-item': (el) => { S.review.items.splice(Number(el.dataset.i), 1); render(); },
  'review-add': () => openSearch((food) => {
    S.review.items.push({ query: food.name, grams: food.portion_g || 100, amount_label: food.portion_g ? `1 ${food.portion_name || 'portie'}` : '100 g', assumption: '', food, candidates: [food] });
    render();
  }),
  'review-pick': (el) => {
    const it = S.review.items[Number(el.dataset.i)];
    openSearch((food) => { it.food = food; it.candidates = [food, ...(it.candidates || []).filter((c) => c.id !== food.id)]; render(); }, it.query);
  },
  'log-review': (el) => logReview(el).catch((err) => { el.disabled = false; toast(err.message); }),
  step: (el) => {
    const wrap = el.closest('.stepper');
    const input = wrap.querySelector('input');
    const cur = parseFloat(input.value.replace(',', '.')) || 0;
    const dir = Number(el.dataset.dir);
    const st = stepFor(dir > 0 ? cur : Math.max(0, cur - 1));
    let next = dir > 0 ? Math.floor(cur / st) * st + st : Math.ceil(cur / st) * st - st;
    next = Math.max(0, Math.round(next * 10) / 10);
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    el.closest('.sheet')?.dispatchEvent(new CustomEvent('stepper-change', { detail: next }));
  },
  'trend-range': (el) => { S.trendsDays = Number(el.dataset.days); render(); },
  'apply-coach': async () => {
    const s = S.coach.suggested;
    await api('/settings', { method: 'PUT', body: { kcal: s.kcal, protein: s.protein, carbs: s.carbs, fat: s.fat } });
    toast('Nieuwe dagdoelen toegepast');
    render();
  },
  'del-weight': async (el) => { await api(`/weights/${el.dataset.day}`, { method: 'DELETE' }); render(); },
  'fav-meal': (el) => { S.favMeal = el.dataset.meal; render(); },
  'fav-log': async (el) => {
    const f = S.favs[Number(el.dataset.i)];
    const res = await api('/entries', { method: 'POST', body: { date: todayIso(), meal: S.favMeal, items: f.items.map((x) => ({ food_id: x.food_id, grams: x.grams })) } });
    el.classList.remove('dark'); el.classList.add('done'); el.innerHTML = icon('check');
    toast(`${f.name} → ${S.favMeal.toLowerCase()} vandaag`, 'Ongedaan maken', async () => {
      await api('/entries/delete', { method: 'POST', body: { ids: res.ids } });
      render();
    });
  },
  'fav-del': async (el) => {
    const f = S.favs[Number(el.dataset.i)];
    if (!confirm(`Favoriet "${f.name}" verwijderen?`)) return;
    await api(`/favorites/${f.id}`, { method: 'DELETE' });
    render();
  },
  'edit-food': (el) => openFoodForm(S.ownFoods[Number(el.dataset.i)], null),
  'del-food': async (el) => {
    const f = S.ownFoods[Number(el.dataset.i)];
    if (!confirm(`"${f.name}" verwijderen? Je oude logregels blijven staan.`)) return;
    await api(`/foods/${f.id}`, { method: 'DELETE' });
    render();
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (!fn) return;
  Promise.resolve(fn(el, e)).catch((err) => toast(err.message));
});

// Grammen typen in de controle-lijst
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.actInput === 'grams' && el.dataset.scope === 'review' && S.review) {
    const it = S.review.items[Number(el.dataset.i)];
    if (it) { it.grams = parseFloat(String(el.value).replace(',', '.')) || 0; updateReviewNumbers(); }
  }
});

// Ander product kiezen in de controle-lijst
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.actInput !== 'food' || !S.review) return;
  const it = S.review.items[Number(el.dataset.i)];
  if (!it) return;
  if (el.value === '__search') {
    el.value = it.food ? String(it.food.id) : '';
    ACTIONS['review-pick']({ dataset: { i: el.dataset.i } });
    return;
  }
  const food = (it.candidates || []).find((c) => String(c.id) === el.value);
  if (food) { it.food = food; render(); }
});

// De +-knop in de tabbalk kiest de maaltijd bij het tijdstip
document.querySelector('#tabbar a.plus').addEventListener('click', () => {
  if (S.date === todayIso()) S.meal = guessMeal();
});

render(true);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* offline werkt dan niet, de app wel */ });
}
