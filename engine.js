'use strict';
/*
 * MacroApp mobiel: alle logica in de browser.
 * - Opslag in IndexedDB op dit toestel
 * - Zoeken, herkennen (regels + optioneel Claude), coach, NEVO-import, backup
 * Biedt window.Local.api(pad, opties) met dezelfde paden als de pc-versie.
 */
(function () {
  const MEALS = ['Ontbijt', 'Lunch', 'Diner', 'Snack'];
  const WEEKDAYS = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
  const DEFAULT_SETTINGS = { kcal: 3050, protein: 125, carbs: 435, fat: 90, goal_rate: 0.25, protein_per_kg: 2.0 };
  const DEFAULT_MODEL = 'claude-haiku-5-5';

  /* ---------------------------------------------------------------- */
  /* Opslag                                                            */
  /* ---------------------------------------------------------------- */

  const STORES = { foods: 'id', entries: 'id', weights: 'day', favorites: 'id', meta: 'key' };
  const mem = { foods: [], entries: [], weights: [], favorites: [], meta: {} };
  let db = null;

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('macroapp', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const [name, key] of Object.entries(STORES)) {
          if (!d.objectStoreNames.contains(name)) {
            d.createObjectStore(name, key === 'id' ? { keyPath: 'id', autoIncrement: true } : { keyPath: key });
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function run(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Opslaan mislukt'));
    });
  }
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  async function add(store, obj) {
    const copy = { ...obj };
    if (STORES[store] === 'id') delete copy.id;
    const id = await run(store, 'readwrite', (s) => reqP(s.add(copy)));
    if (STORES[store] === 'id') obj.id = id;
    return obj;
  }
  const put = (store, obj) => run(store, 'readwrite', (s) => reqP(s.put(obj)));
  const del = (store, key) => run(store, 'readwrite', (s) => reqP(s.delete(key)));
  async function bulkPut(store, objs) {
    await run(store, 'readwrite', (s) => { objs.forEach((o) => s.put(o)); });
  }
  async function bulkAdd(store, objs) {
    // voegt toe en vult de id's in
    await run(store, 'readwrite', (s) => Promise.all(objs.map((o) => {
      const c = { ...o }; delete c.id;
      return reqP(s.add(c)).then((id) => { o.id = id; });
    })));
  }
  const clear = (store) => run(store, 'readwrite', (s) => reqP(s.clear()));
  const getAll = (store) => run(store, 'readonly', (s) => reqP(s.getAll()));

  async function setMeta(key, value) {
    mem.meta[key] = value;
    await put('meta', { key, value });
  }

  async function seedStart() {
    const hasNevo = mem.foods.some((f) => f.source === 'nevo');
    const rows = window.SEED_FOODS.map((f) => ({ ...f, source: 'start', nevo_code: null, active: !hasNevo }));
    await bulkAdd('foods', rows);
    mem.foods.push(...rows);
  }

  let ready = null;
  function init() {
    if (!ready) {
      ready = (async () => {
        db = await openDb();
        for (const name of ['foods', 'entries', 'weights', 'favorites']) mem[name] = await getAll(name);
        for (const m of await getAll('meta')) mem.meta[m.key] = m.value;
        if (!mem.meta.settings) await setMeta('settings', { ...DEFAULT_SETTINGS });
        if (!mem.foods.length) await seedStart();
        if (navigator.storage && navigator.storage.persist) {
          try { mem.persisted = await navigator.storage.persist(); } catch (_) { mem.persisted = false; }
        }
      })();
    }
    return ready;
  }

  /* ---------------------------------------------------------------- */
  /* Hulpjes                                                           */
  /* ---------------------------------------------------------------- */

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); };
  const today = () => iso(new Date());
  const r1 = (x) => Math.round(x * 10) / 10;
  const nl = (n) => new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 0 }).format(Math.round(n));

  function fail(msg) { throw new Error(msg); }
  function checkDay(s) {
    if (!s) return today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail('Ongeldige datum');
    return s;
  }
  function checkMeal(m) { if (!MEALS.includes(m)) fail(`Onbekende maaltijd: ${m}`); return m; }
  const foodById = (id) => mem.foods.find((f) => f.id === id) || null;
  const settings = () => ({ ...DEFAULT_SETTINGS, ...mem.meta.settings });

  function nutrients(food, grams) {
    const f = grams / 100;
    return { kcal: r1(food.kcal * f), protein: r1(food.protein * f), carbs: r1(food.carbs * f), fat: r1(food.fat * f) };
  }
  function publicFood(f) {
    return { id: f.id, name: f.name, source: f.source, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat,
      fiber: f.fiber || 0, portion_g: f.portion_g || null, portion_name: f.portion_name || null, synonyms: f.synonyms || '' };
  }

  /* ---------------------------------------------------------------- */
  /* Zoeken                                                            */
  /* ---------------------------------------------------------------- */

  function norm(text) {
    return String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9%+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function lev(a, b) {
    if (a === b) return 0;
    const n = a.length; const m = b.length;
    if (!n) return m; if (!m) return n;
    let prev = new Array(m + 1); let cur = new Array(m + 1);
    for (let j = 0; j <= m; j++) prev[j] = j;
    for (let i = 1; i <= n; i++) {
      cur[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= m; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      [prev, cur] = [cur, prev];
    }
    return prev[m];
  }
  const ratio = (a, b) => (!a.length && !b.length ? 100 : 100 * (1 - lev(a, b) / Math.max(a.length, b.length)));
  function partialRatio(a, b) {
    let s = a; let l = b;
    if (s.length > l.length) { s = b; l = a; }
    if (!s.length) return 0;
    if (l.includes(s)) return 100;
    let best = 0;
    for (let i = 0; i <= l.length - s.length; i++) {
      const r = ratio(s, l.substr(i, s.length));
      if (r > best) { best = r; if (best >= 99) break; }
    }
    return best;
  }
  const sortTokens = (s) => s.split(' ').sort().join(' ');
  function wratio(q, c) {
    if (!q || !c) return 0;
    const lr = Math.max(q.length, c.length) / Math.min(q.length, c.length);
    let best = ratio(q, c);
    if (lr < 1.5) return Math.max(best, ratio(sortTokens(q), sortTokens(c)) * 0.95);
    const scale = lr < 8 ? 0.9 : 0.6;
    best = Math.max(best, partialRatio(q, c) * scale, partialRatio(sortTokens(q), sortTokens(c)) * scale * 0.95);
    return best;
  }

  let index = null;
  function invalidate() { index = null; }
  function getIndex() {
    if (!index) {
      const foods = mem.foods.filter((f) => f.active);
      const choices = []; const owners = []; const syns = []; const names = [];
      foods.forEach((f, i) => {
        const s = (f.synonyms || '').split(',').map(norm).filter(Boolean);
        syns.push(new Set(s));
        const n = norm(f.name);
        names.push(n);
        for (const t of [n, ...s]) { choices.push(t); owners.push(i); }
      });
      index = { foods, choices, owners, syns, names };
    }
    return index;
  }

  const SOURCE_BONUS = { eigen: 8, nevo: 2, start: 0 };
  function singular(w) {
    for (const suf of ['eren', 'en', 's']) if (w.endsWith(suf) && w.length - suf.length >= 2) return w.slice(0, -suf.length);
    return w;
  }

  function searchFoods(query, limit = 8) {
    const idx = getIndex();
    const q = norm(query);
    if (!q || !idx.foods.length) return [];
    const variants = [...new Set([q, q.split(' ').map(singular).join(' ')])];
    const scores = new Map();
    for (const v of variants) {
      const vt = v.split(' ');
      const first = vt[0].slice(0, 2);
      for (let ci = 0; ci < idx.choices.length; ci++) {
        const c = idx.choices[ci];
        // snelle voorselectie: deelt de keuze iets met de zoekterm?
        if (!c.includes(first) && !vt.some((t) => c.includes(t.slice(0, 3)))) {
          if (Math.abs(c.length - v.length) > 3) continue;
        }
        const base = wratio(v, c);
        if (base < 50) continue;
        const i = idx.owners[ci];
        const f = idx.foods[i];
        const name = idx.names[i];
        const words = new Set(name.split(' '));
        let s = base;
        if (idx.syns[i].has(v) || v === name) s += 40;
        else if (vt.every((w) => words.has(w))) s += 12;
        else if (name.startsWith(v)) s += 6;
        else if (vt.every((w) => name.includes(w))) s += 4;
        s += SOURCE_BONUS[f.source] || 0;
        s -= Math.min(name.length / 12, 4);
        if (!scores.has(i) || scores.get(i) < s) scores.set(i, s);
      }
    }
    return [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit)
      .map(([i, s]) => ({ ...publicFood(idx.foods[i]), score: Math.round(s * 10) / 10 }));
  }

  /* ---------------------------------------------------------------- */
  /* Herkennen met regels                                              */
  /* ---------------------------------------------------------------- */

  const NUMBER_WORDS = {
    een: 1, 'één': 1, 'eén': 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10,
    paar: 2, half: 0.5, halve: 0.5, anderhalf: 1.5, anderhalve: 1.5, kwart: 0.25, '½': 0.5, '¼': 0.25, '¾': 0.75,
  };
  const UNITS = {
    kg: [1000], g: [1], gr: [1], gram: [1], grams: [1], ml: [1], cl: [10], dl: [100], l: [1000], liter: [1000],
    el: ['el'], eetlepel: ['el'], eetlepels: ['el'], tl: [5], theelepel: [5], theelepels: [5],
    stuk: [null], stuks: [null], stukken: [null],
    snee: [35, 'brood'], sneetje: [35, 'brood'], sneetjes: [35, 'brood'], sneden: [35, 'brood'], sneeen: [35, 'brood'],
    boterham: [35, 'boterham'], boterhammen: [35, 'boterham'],
    plak: [20], plakje: [20], plakjes: [20], plakken: [20], glas: [200], glazen: [200], glaasje: [150], glaasjes: [150],
    beker: [250], bekers: [250], bekertje: [200], kop: [150], kopje: [125], kopjes: [125], bord: [350], borden: [350],
    portie: [null], porties: [null], schaal: [200], schaaltje: [150], schaaltjes: [150], handje: [25], handjes: [25],
    handvol: [25], blik: [null], blikje: [330], blikjes: [330], scheut: [10], scheutje: [10], schep: [30], schepje: [30],
    schepjes: [30], scheppen: [30], zakje: [25], reep: [40], bakje: [null], flesje: [330],
  };
  const SINGULAR = {
    boterhammen: 'boterham', plakken: 'plak', plakjes: 'plakje', glazen: 'glas', glaasjes: 'glaasje', sneetjes: 'sneetje',
    sneden: 'snee', sneeen: 'snee', bekers: 'beker', borden: 'bord', eetlepels: 'eetlepel', theelepels: 'theelepel',
    kopjes: 'kopje', schaaltjes: 'schaaltje', handjes: 'handje', blikjes: 'blikje', schepjes: 'schepje', scheppen: 'schep',
    stuks: 'stuk', stukken: 'stuk', porties: 'portie',
  };
  const PIECE_WEIGHTS = [
    ['ei', 55], ['banaan', 120], ['appel', 150], ['peer', 160], ['sinaasappel', 160], ['mandarijn', 70], ['kiwi', 70],
    ['paprika', 160], ['tomaat', 90], ['ui', 80], ['avocado', 140], ['croissant', 50], ['krentenbol', 60],
    ['beschuit', 10], ['cracker', 10], ['rijstwafel', 8], ['wrap', 60], ['pita', 70], ['bolletje', 50], ['broodje', 60],
    ['kipfilet', 150], ['wortel', 70], ['komkommer', 350], ['brood', 35],
  ];
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const byLen = (a, b) => b.length - a.length;
  const UNIT_PATTERN = Object.keys(UNITS).sort(byLen).map(reEsc).join('|');
  const NUM_PATTERN = `\\d+/\\d+|\\d+(?:[.,]\\d+)?|(?:${Object.keys(NUMBER_WORDS).sort(byLen).map(reEsc).join('|')})(?![a-zë])`;
  const LEAD_RE = new RegExp(`^(${NUM_PATTERN})?\\s*(${UNIT_PATTERN})?(?![a-z])\\s*(?:(?:van|aan)\\s+)?(.*)$`);
  const TRAIL_RE = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gram|ml|l)$/;
  const SPLIT_RE = /\s*(?:,|;|\n|\+|\ben\b|\bmet\b|\bplus\b)\s*/;

  function toNumber(tok) {
    if (tok == null) return null;
    if (tok in NUMBER_WORDS) return NUMBER_WORDS[tok];
    if (tok.includes('/')) { const [a, b] = tok.split('/').map(Number); return b ? a / b : null; }
    return parseFloat(tok.replace(',', '.'));
  }
  const fmtNum = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

  function pieceWeight(food, query) {
    if (food && food.portion_g) return [food.portion_g, food.portion_name || 'portie'];
    const q = norm(query);
    for (const [key, g] of PIECE_WEIGHTS) if (q.includes(key)) return [g, 'stuk'];
    return [100, 'portie'];
  }

  function parseRules(text) {
    const items = [];
    const chunks = text.toLowerCase().trim().split(SPLIT_RE).map((p) => p.replace(/^[\s.]+|[\s.]+$/g, '')).filter(Boolean);
    for (const chunk of chunks) {
      let num = null; let unit = null; let rest = chunk;
      let m = chunk.match(TRAIL_RE);
      if (m) { rest = m[1]; num = toNumber(m[2]); unit = m[3]; } else {
        m = chunk.match(LEAD_RE);
        if (m) { num = toNumber(m[1]); unit = m[2] || null; rest = (m[3] || '').trim(); }
      }
      if (unit && !rest) rest = UNITS[unit][1] || unit;
      rest = rest.replace(/^(de|het|wat|een beetje|beetje|stukje)\s+/, '').trim();
      if (!rest) continue;
      const candidates = searchFoods(rest, 6);
      const food = candidates[0] || null;
      const count = num != null ? num : 1;
      let grams; let label; let assumption = '';
      if (unit) {
        let per = UNITS[unit][0];
        if (per === 'el') {
          per = food && /olie|boter/.test(norm(food.name)) ? 10 : 15;
          grams = count * per; label = `${fmtNum(count)} el`;
        } else if (per === null) {
          const [pw, pname] = pieceWeight(food, rest);
          grams = count * pw; label = `${fmtNum(count)} ${pname}`; assumption = `1 ${pname} ≈ ${fmtNum(pw)} g`;
        } else {
          grams = count * per; label = `${fmtNum(count)} ${unit}`;
          if (!['g', 'gr', 'gram', 'grams', 'kg', 'ml', 'l', 'cl', 'dl', 'liter'].includes(unit)) {
            assumption = `1 ${SINGULAR[unit] || unit} ≈ ${fmtNum(per)} g`;
          }
        }
      } else {
        const [pw, pname] = pieceWeight(food, rest);
        grams = count * pw; label = `${fmtNum(count)} ${pname}`;
        assumption = num == null ? `Geen hoeveelheid genoemd: 1 ${pname} ≈ ${fmtNum(pw)} g` : `1 ${pname} ≈ ${fmtNum(pw)} g`;
      }
      items.push({ query: rest, grams: r1(grams), amount_label: label, assumption, food, candidates });
    }
    return items;
  }

  /* ---------------------------------------------------------------- */
  /* Herkennen met Claude                                              */
  /* ---------------------------------------------------------------- */

  const PARSE_SYSTEM = `Je zet een Nederlandse beschrijving van wat iemand at of dronk om in losse producten.
Regels:
- Eén item per product. Een samengesteld gerecht zonder details (bv. 'een bord nasi') is één item.
- naam: korte, generieke productnaam zoals in een Nederlandse voedingstabel, met bereiding of toestand
  als die ertoe doet (bv. 'kipfilet rauw', 'rijst wit ongekookt', 'halfvolle melk', 'ei gekookt').
- gram: je beste schatting van het gewicht in gram (ml mag je als gram rekenen). Gebruik gangbare
  Nederlandse portiegroottes als er geen gewicht staat (1 ei ≈ 55 g, 1 snee brood ≈ 35 g,
  1 eetlepel olie ≈ 10 g, 1 glas ≈ 200 ml, 1 banaan ≈ 120 g zonder schil).
- Als iemand 'gram rijst/pasta' noemt zonder meer, neem aan dat het ongekookt (droog) gewogen is.
- hoeveelheid: hoe de gebruiker het noemde (bv. '2 stuks', '1 el', '200 g').
- aanname: kort, alleen als je iets moest aannemen (anders een lege string).
- zoektermen: 1 tot 3 alternatieve zoekwoorden voor in de database (bv. 'kip', 'kipfilet').`;
  const PARSE_TOOL = {
    name: 'producten', description: 'Geef de herkende producten terug.',
    input_schema: { type: 'object', required: ['items'], properties: { items: { type: 'array', items: {
      type: 'object', required: ['naam', 'gram', 'hoeveelheid', 'aanname', 'zoektermen'],
      properties: { naam: { type: 'string' }, gram: { type: 'number' }, hoeveelheid: { type: 'string' },
        aanname: { type: 'string' }, zoektermen: { type: 'array', items: { type: 'string' } } } } } } },
  };
  const CHOOSE_SYSTEM = `Je koppelt producten aan de beste regel uit een voedingsdatabase.
Kies per item het id van de kandidaat die het beste past bij wat bedoeld wordt (let op rauw/gekookt,
mager/vol, soort). Kies null als echt niets past. Als de gekozen kandidaat het gewicht verandert
(bv. gekookt i.p.v. ongekookt), pas gram aan; anders laat je gram gelijk.`;
  const CHOOSE_TOOL = {
    name: 'keuzes', description: 'Geef per item de gekozen kandidaat.',
    input_schema: { type: 'object', required: ['keuzes'], properties: { keuzes: { type: 'array', items: {
      type: 'object', required: ['index', 'id', 'gram'],
      properties: { index: { type: 'integer' }, id: { type: ['integer', 'null'] }, gram: { type: 'number' } } } } } },
  };

  async function callTool(system, tool, userText) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': mem.meta.ai_key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model: mem.meta.ai_model || DEFAULT_MODEL, max_tokens: 2000, system,
          tools: [tool], tool_choice: { type: 'tool', name: tool.name },
          messages: [{ role: 'user', content: userText }],
        }),
      });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try { const j = await res.json(); msg = j.error?.message || msg; } catch (_) { /* leeg */ }
        throw new Error(msg);
      }
      const data = await res.json();
      const block = (data.content || []).find((b) => b.type === 'tool_use');
      if (!block) throw new Error('Geen gestructureerd antwoord');
      return block.input;
    } finally { clearTimeout(timer); }
  }

  async function parseAi(text) {
    const parsed = (await callTool(PARSE_SYSTEM, PARSE_TOOL, text)).items || [];
    const items = [];
    for (const it of parsed) {
      const name = String(it.naam || '').trim();
      if (!name) continue;
      const seen = new Map();
      for (const q of [name, ...(it.zoektermen || []).slice(0, 3).map(String)]) {
        for (const c of searchFoods(q, 6)) if (!seen.has(c.id) || c.score > seen.get(c.id).score) seen.set(c.id, c);
      }
      const candidates = [...seen.values()].sort((a, b) => b.score - a.score).slice(0, 8);
      items.push({ query: name, grams: r1(Number(it.gram) || 100), amount_label: String(it.hoeveelheid || ''),
        assumption: String(it.aanname || ''), food: candidates[0] || null, candidates });
    }
    const lines = [];
    items.forEach((it, i) => {
      lines.push(`Item ${i}: ${it.query} — ${it.grams} g`);
      it.candidates.forEach((c) => lines.push(`  id ${c.id}: ${c.name} (${Math.round(c.kcal)} kcal/100 g)`));
    });
    if (lines.length) {
      try {
        const choices = (await callTool(CHOOSE_SYSTEM, CHOOSE_TOOL, lines.join('\n'))).keuzes || [];
        for (const ch of choices) {
          const it = items[ch.index];
          if (!it || ch.id == null) continue;
          const match = it.candidates.find((c) => c.id === ch.id);
          if (match) { it.food = match; if (Number(ch.gram) > 0) it.grams = r1(Number(ch.gram)); }
        }
      } catch (_) { /* de fuzzy-keuze blijft staan */ }
    }
    return items;
  }

  async function parseText(text) {
    text = String(text || '').trim();
    if (!text) return { engine: 'regels', items: [], warning: null };
    if (mem.meta.ai_key) {
      if (!navigator.onLine) return { engine: 'regels', items: parseRules(text), warning: 'Geen internet; simpele herkenning gebruikt.' };
      try { return { engine: 'ai', items: await parseAi(text), warning: null }; } catch (err) {
        return { engine: 'regels', items: parseRules(text), warning: `AI niet bereikbaar (${err.message}); simpele herkenning gebruikt.` };
      }
    }
    return { engine: 'regels', items: parseRules(text), warning: null };
  }

  /* ---------------------------------------------------------------- */
  /* Coach                                                             */
  /* ---------------------------------------------------------------- */

  const KCAL_PER_KG = 7700; const ALPHA = 0.1; const MIN_LOGGED = 7; const MIN_WEIGH = 5;

  function trendSeries(weights, until) {
    if (!weights.length) return [];
    const byDay = new Map(weights.map((w) => [w.day, w.kg]));
    let day = weights[0].day;
    const end = until > weights[weights.length - 1].day ? until : weights[weights.length - 1].day;
    let trend = weights[0].kg;
    const out = [];
    while (day <= end) {
      const kg = byDay.has(day) ? byDay.get(day) : null;
      if (kg != null) trend += ALPHA * (kg - trend);
      out.push({ day, kg, trend: Math.round(trend * 1000) / 1000 });
      day = addDays(day, 1);
    }
    return out;
  }

  function coachSummary(weights, intake, s, todayStr, windowDays = 21) {
    const series = trendSeries(weights, todayStr);
    const trendBy = new Map(series.map((p) => [p.day, p.trend]));
    const trendNow = series.length ? series[series.length - 1].trend : null;
    const rate = series.length >= 8 ? Math.round((series[series.length - 1].trend - series[series.length - 8].trend) * 1000) / 1000 : null;
    const start = addDays(todayStr, -windowDays);
    const days = []; for (let i = 1; i <= windowDays; i++) days.push(addDays(start, i));
    const logged = days.filter((d) => (intake[d] || 0) > 0);
    const weighIns = weights.filter((w) => w.day >= start);
    const res = {
      trend_now: trendNow, rate_per_week: rate, window_days: windowDays, days_logged: logged.length,
      weigh_ins: weighIns.length, intake_avg: logged.length ? Math.round(logged.reduce((a, d) => a + intake[d], 0) / logged.length) : null,
      expenditure: null, suggested: null, enough_data: false, message: '',
    };
    if (logged.length < MIN_LOGGED || weighIns.length < MIN_WEIGH) {
      res.message = `Nog te weinig data. Log minstens ${MIN_LOGGED} dagen eten en ${MIN_WEIGH} keer je gewicht in de afgelopen ${windowDays} dagen. Nu: ${logged.length} dagen eten, ${weighIns.length} wegingen.`;
      return res;
    }
    const first = logged[0]; const last = logged[logged.length - 1];
    const t0 = trendBy.get(first); const t1 = trendBy.get(last);
    const span = Math.round((parseIso(last) - parseIso(first)) / 86400000);
    if (t0 == null || t1 == null || span < 6) { res.message = 'Nog te weinig spreiding in je gegevens om je verbruik te schatten.'; return res; }
    const avgIn = logged.reduce((a, d) => a + intake[d], 0) / logged.length;
    const expenditure = avgIn - ((t1 - t0) * KCAL_PER_KG) / span;
    const kcal = Math.round((expenditure + (s.goal_rate * KCAL_PER_KG) / 7) / 10) * 10;
    const weight = trendNow || 70;
    const protein = Math.round((s.protein_per_kg * weight) / 5) * 5;
    const fat = Math.round((kcal * 0.25) / 9 / 5) * 5;
    const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4 / 5) * 5);
    const rateTxt = `${s.goal_rate >= 0 ? '+' : ''}${s.goal_rate.toFixed(2).replace('.', ',')}`;
    Object.assign(res, {
      expenditure: Math.round(expenditure / 10) * 10, enough_data: true, suggested: { kcal, protein, carbs, fat },
      message: `Gebaseerd op ${logged.length} gelogde dagen en ${weighIns.length} wegingen. Voor ${rateTxt} kg per week past ongeveer ${nl(kcal)} kcal per dag.`,
    });
    return res;
  }

  /* ---------------------------------------------------------------- */
  /* Endpoints (zelfde paden als de pc-versie)                         */
  /* ---------------------------------------------------------------- */

  function relativeDay(day, todayStr) {
    const diff = Math.round((parseIso(todayStr) - parseIso(day)) / 86400000);
    if (diff === 0) return 'vandaag';
    if (diff === 1) return 'gisteren';
    if (diff < 7) return WEEKDAYS[parseIso(day).getDay()];
    const d = parseIso(day); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}`;
  }

  function favoritesRich() {
    return [...mem.favorites].sort((a, b) => a.name.localeCompare(b.name, 'nl')).map((fav) => {
      const tot = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
      const items = [];
      for (const it of fav.items) {
        const food = foodById(it.food_id);
        if (!food) continue;
        const n = nutrients(food, it.grams);
        for (const k in tot) tot[k] += n[k];
        items.push({ food_id: food.id, name: food.name, grams: it.grams, ...n });
      }
      return { id: fav.id, name: fav.name, items, kcal: r1(tot.kcal), protein: r1(tot.protein), carbs: r1(tot.carbs), fat: r1(tot.fat) };
    });
  }

  async function addEntries(day, meal, items) {
    if (!items || !items.length) fail('Geen items');
    const group = Math.random().toString(36).slice(2, 14);
    const now = new Date();
    const created = `${iso(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const rows = items.map((it) => {
      const food = foodById(it.food_id);
      if (!food) fail(`Product ${it.food_id} bestaat niet`);
      if (!(it.grams > 0 && it.grams < 5000)) fail('Ongeldige hoeveelheid');
      return { day, meal, food_id: food.id, food_name: food.name, grams: r1(it.grams), ...nutrients(food, it.grams), group_id: group, created_at: created };
    });
    await bulkAdd('entries', rows);
    mem.entries.push(...rows);
    return { ids: rows.map((r) => r.id), group_id: group };
  }

  function foodFromBody(b) {
    if (!b.name || !String(b.name).trim()) fail('Vul een naam in');
    let f = 1;
    if (b.basis === 'portie') { if (!(b.portion_g > 0)) fail('Vul het gewicht van een portie in'); f = 100 / b.portion_g; }
    const v = {};
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
      const x = Number(b[k]);
      if (!(x >= 0)) fail('Vul alle waarden in');
      v[k] = Math.round(x * f * 100) / 100;
    }
    return { name: String(b.name).trim(), synonyms: b.synonyms || '', ...v,
      portion_g: b.portion_g || null, portion_name: b.portion_g ? (b.portion_name || 'portie') : null };
  }

  async function route(method, parts, q, body) {
    const [a, b, c] = parts;
    const key = `${method} /${a}${b !== undefined ? '/:' : ''}`;
    switch (key) {
      case 'GET /status': {
        const count = (src) => mem.foods.filter((f) => f.active && f.source === src).length;
        return { ai_enabled: !!mem.meta.ai_key, ai_model: mem.meta.ai_key ? (mem.meta.ai_model || DEFAULT_MODEL) : null,
          foods: { nevo: count('nevo'), start: count('start'), eigen: count('eigen') },
          persisted: !!mem.persisted, last_backup: mem.meta.last_backup || null, entries: mem.entries.length };
      }
      case 'GET /settings': return settings();
      case 'PUT /settings': {
        const s = settings();
        for (const k of Object.keys(DEFAULT_SETTINGS)) {
          if (body[k] === undefined || body[k] === null || Number.isNaN(Number(body[k]))) continue;
          s[k] = Number(body[k]);
        }
        if (!(s.kcal > 0)) fail('Ongeldig energiedoel');
        await setMeta('settings', s);
        return s;
      }
      case 'GET /day': {
        const day = checkDay(q.get('d'));
        const rows = mem.entries.filter((e) => e.day === day).sort((x, y) => (x.created_at < y.created_at ? -1 : x.created_at > y.created_at ? 1 : x.id - y.id));
        const meals = Object.fromEntries(MEALS.map((m) => [m, []]));
        const totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
        for (const e of rows) { (meals[e.meal] || (meals[e.meal] = [])).push({ ...e }); for (const k in totals) totals[k] += e[k]; }
        const w = mem.weights.find((x) => x.day === day);
        return {
          date: day, weekday: WEEKDAYS[parseIso(day).getDay()], targets: settings(),
          totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, r1(v)])),
          meals: Object.keys(meals).map((m) => ({ name: m, entries: meals[m], kcal: r1(meals[m].reduce((x, e) => x + e.kcal, 0)) })),
          weight: w ? w.kg : null,
        };
      }
      case 'POST /entries': return addEntries(checkDay(body.date), checkMeal(body.meal), body.items);
      case 'POST /entries/:': {
        if (b !== 'delete') break;
        const ids = new Set(body.ids || []);
        await run('entries', 'readwrite', (s) => { ids.forEach((id) => s.delete(id)); });
        mem.entries = mem.entries.filter((e) => !ids.has(e.id));
        return { ok: true };
      }
      case 'PATCH /entries/:': {
        const e = mem.entries.find((x) => x.id === Number(b));
        if (!e) fail('Regel niet gevonden');
        if (body.meal) e.meal = checkMeal(body.meal);
        if (body.grams) {
          if (!(body.grams > 0 && body.grams < 5000)) fail('Ongeldige hoeveelheid');
          const f = body.grams / e.grams;
          for (const k of ['kcal', 'protein', 'carbs', 'fat']) e[k] = r1(e[k] * f);
          e.grams = r1(body.grams);
        }
        await put('entries', e);
        return { ...e };
      }
      case 'DELETE /entries/:': {
        const id = Number(b);
        await del('entries', id);
        mem.entries = mem.entries.filter((e) => e.id !== id);
        return { ok: true };
      }
      case 'POST /parse': return parseText(body.text);
      case 'GET /foods': {
        const src = q.get('source');
        if (src) return mem.foods.filter((f) => f.active && f.source === src).sort((x, y) => x.name.localeCompare(y.name, 'nl')).map(publicFood);
        return searchFoods(q.get('q') || '', Math.max(1, Math.min(Number(q.get('limit') || 20), 50)));
      }
      case 'POST /foods': {
        const f = { ...foodFromBody(body), source: 'eigen', nevo_code: null, active: true, fiber: 0 };
        await add('foods', f); mem.foods.push(f); invalidate();
        return publicFood(f);
      }
      case 'PUT /foods/:': {
        const f = foodById(Number(b));
        if (!f || f.source !== 'eigen') fail('Alleen eigen producten kun je aanpassen');
        Object.assign(f, foodFromBody(body));
        await put('foods', f); invalidate();
        return publicFood(f);
      }
      case 'DELETE /foods/:': {
        const f = foodById(Number(b));
        if (f && f.source === 'eigen') { f.active = false; await put('foods', f); invalidate(); }
        return { ok: true };
      }
      case 'GET /suggestions': {
        const meal = checkMeal(q.get('meal') || 'Diner');
        const t = checkDay(q.get('d'));
        const since = addDays(t, -45);
        const byFood = new Map();
        for (const e of mem.entries) {
          if (e.meal !== meal || e.day < since || e.food_id == null) continue;
          const cur = byFood.get(e.food_id) || { n: 0, last: null };
          cur.n += 1;
          if (!cur.last || e.day > cur.last.day || (e.day === cur.last.day && e.id > cur.last.id)) cur.last = e;
          byFood.set(e.food_id, cur);
        }
        const frequent = [...byFood.entries()].sort((x, y) => y[1].n - x[1].n).slice(0, 8).map(([fid, v]) => {
          const food = foodById(fid);
          if (!food) return null;
          const grams = v.last.grams || food.portion_g || 100;
          return { food_id: fid, name: food.name, grams, count: v.n, ...nutrients(food, grams) };
        }).filter(Boolean);
        const groups = new Map();
        const from = addDays(t, -7);
        for (const e of [...mem.entries].sort((x, y) => x.id - y.id)) {
          if (!e.group_id || e.day < from || e.day > t) continue;
          const g = groups.get(e.group_id) || { group_id: e.group_id, day: e.day, meal: e.meal, kcal: 0, names: [], items: [], last: 0 };
          g.kcal += e.kcal; g.names.push(e.food_name); g.last = Math.max(g.last, e.id);
          if (e.food_id != null) g.items.push({ food_id: e.food_id, grams: e.grams });
          groups.set(e.group_id, g);
        }
        const sorted = [...groups.values()].sort((x, y) => ((y.meal === meal) - (x.meal === meal)) || (x.day < y.day ? 1 : x.day > y.day ? -1 : y.last - x.last));
        const copies = []; const seen = new Set();
        for (const g of sorted) {
          const names = g.names.join(', ');
          if (seen.has(names) || !g.items.length) continue;
          seen.add(names);
          copies.push({ group_id: g.group_id, label: `${g.meal} van ${relativeDay(g.day, t)}`, names, kcal: r1(g.kcal), items: g.items });
          if (copies.length >= 4) break;
        }
        return { frequent, copies, favorites: favoritesRich() };
      }
      case 'GET /favorites': return favoritesRich();
      case 'POST /favorites': {
        if (!body.name || !body.items || !body.items.length) fail('Een favoriet heeft een naam en minstens één product nodig');
        const fav = { name: String(body.name).trim(), items: body.items.map((i) => ({ food_id: i.food_id, grams: i.grams })) };
        await add('favorites', fav); mem.favorites.push(fav);
        return { id: fav.id };
      }
      case 'DELETE /favorites/:': {
        const id = Number(b);
        await del('favorites', id); mem.favorites = mem.favorites.filter((f) => f.id !== id);
        return { ok: true };
      }
      case 'POST /weights': {
        const day = checkDay(body.date);
        const kg = Number(body.kg);
        if (!(kg > 20 && kg < 400)) fail('Ongeldig gewicht');
        const w = { day, kg: Math.round(kg * 100) / 100 };
        await put('weights', w);
        mem.weights = mem.weights.filter((x) => x.day !== day).concat(w).sort((x, y) => (x.day < y.day ? -1 : 1));
        return { ok: true };
      }
      case 'DELETE /weights/:': {
        await del('weights', b); mem.weights = mem.weights.filter((x) => x.day !== b);
        return { ok: true };
      }
      case 'GET /trends': {
        const days = Math.max(7, Math.min(Number(q.get('days') || 30), 730));
        const t = today();
        const weights = [...mem.weights].sort((x, y) => (x.day < y.day ? -1 : 1));
        const intake = {};
        for (const e of mem.entries) intake[e.day] = (intake[e.day] || 0) + e.kcal;
        const series = trendSeries(weights, t);
        const start = addDays(t, -(days - 1));
        const week = []; for (let i = 0; i < 7; i++) { const d = addDays(t, -i); if (intake[d]) week.push(intake[d]); }
        return { series: series.filter((p) => p.day >= start), coach: coachSummary(weights, intake, settings(), t),
          targets: settings(), week: { days_logged: week.length, avg_kcal: week.length ? Math.round(week.reduce((x, y) => x + y, 0) / week.length) : null }, today: t };
      }
      default: break;
    }
    fail(`Onbekende actie: ${method} /${parts.join('/')}`);
    return null;
  }

  async function api(path, opts = {}) {
    await init();
    const [p, qs] = path.split('?');
    const parts = p.split('/').filter(Boolean);
    return route(opts.method || 'GET', parts, new URLSearchParams(qs || ''), opts.body || {});
  }

  /* ---------------------------------------------------------------- */
  /* AI-sleutel                                                        */
  /* ---------------------------------------------------------------- */

  async function setAiKey(keyValue, model) {
    await init();
    await setMeta('ai_key', (keyValue || '').trim() || null);
    if (model !== undefined) await setMeta('ai_model', (model || '').trim() || null);
  }

  /* ---------------------------------------------------------------- */
  /* NEVO-import                                                       */
  /* ---------------------------------------------------------------- */

  function decode(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); } catch (_) {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }
  function parseCsv(text) {
    const firstLine = text.slice(0, text.indexOf('\n') > 0 ? text.indexOf('\n') : text.length);
    const delim = ['|', ';', '\t', ','].sort((x, y) => firstLine.split(y).length - firstLine.split(x).length)[0];
    const rows = []; let row = []; let field = ''; let inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; } else field += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch !== '\r') field += ch;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  const cleanHeader = (h) => String(h || '').trim().replace(/^"|"$/g, '').toLowerCase().split('(')[0].trim();
  const FIELDS = {
    code: ['nevo-code', 'nevo code', 'nevocode'], name: ['voedingsmiddelnaam/dutch food name', 'voedingsmiddelnaam', 'dutch food name', 'naam'],
    synonyms: ['synoniem', 'synonym', 'synoniemen'], kcal: ['enercc'], protein: ['prot'], fat: ['fat'], carbs: ['cho'], fiber: ['fibt'],
  };
  const toNum = (v) => { const s = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.'); const x = parseFloat(s); return Number.isFinite(x) ? x : 0; };

  async function importNevo(file, keepStart = false) {
    await init();
    const buf = new Uint8Array(await file.arrayBuffer());
    let text;
    if (/\.zip$/i.test(file.name) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
      const files = window.fflate.unzipSync(buf);
      const csvs = Object.keys(files).filter((n) => /\.csv$/i.test(n));
      if (!csvs.length) fail('Geen CSV-bestand in de zip gevonden. Kies het CSV-bestand van NEVO.');
      const pick = csvs.sort((x, y) => files[y].length - files[x].length)[0];
      text = decode(files[pick]);
    } else if (/\.xlsx?$/i.test(file.name)) {
      fail('Excel wordt hier niet ondersteund. Kies de zip of het CSV-bestand van NEVO.');
    } else {
      text = decode(buf);
    }
    const rows = parseCsv(text);
    const h = rows.slice(0, 30).findIndex((r) => { const c = r.map(cleanHeader); return c.includes('enercc') && c.includes('prot'); });
    if (h < 0) fail('Dit lijkt geen NEVO-bestand: kolommen ENERCC en PROT ontbreken.');
    const header = rows[h].map(cleanHeader);
    const col = {};
    for (const [f, opts] of Object.entries(FIELDS)) {
      for (const o of opts) { const i = header.indexOf(o); if (i >= 0) { col[f] = i; break; } }
      if (col[f] === undefined && f === 'name') { const i = header.findIndex((x) => x.includes('voedingsmiddelnaam') || x.includes('dutch food name')); if (i >= 0) col.name = i; }
    }
    const missing = ['name', 'kcal', 'protein', 'fat', 'carbs'].filter((f) => col[f] === undefined);
    if (missing.length) fail(`Kolommen niet gevonden: ${missing.join(', ')}`);
    const existing = new Map(mem.foods.filter((f) => f.source === 'nevo' && f.nevo_code).map((f) => [f.nevo_code, f]));
    const toAdd = []; const toPut = []; let skipped = 0;
    for (const r of rows.slice(h + 1)) {
      const name = String(r[col.name] || '').trim();
      if (!name || String(r[col.kcal] ?? '').trim() === '') { skipped++; continue; }
      const code = col.code !== undefined ? String(r[col.code] || '').trim() || null : null;
      const vals = { name, synonyms: col.synonyms !== undefined ? String(r[col.synonyms] || '').trim() : '',
        kcal: toNum(r[col.kcal]), protein: toNum(r[col.protein]), carbs: toNum(r[col.carbs]), fat: toNum(r[col.fat]),
        fiber: col.fiber !== undefined ? toNum(r[col.fiber]) : 0 };
      const ex = code ? existing.get(code) : null;
      if (ex) { Object.assign(ex, vals, { active: true }); toPut.push(ex); } else {
        toAdd.push({ ...vals, source: 'nevo', nevo_code: code, portion_g: null, portion_name: null, active: true });
      }
    }
    if (toAdd.length) { await bulkAdd('foods', toAdd); mem.foods.push(...toAdd); }
    if (!keepStart) mem.foods.filter((f) => f.source === 'start' && f.active).forEach((f) => { f.active = false; toPut.push(f); });
    if (toPut.length) await bulkPut('foods', toPut);
    invalidate();
    return { inserted: toAdd.length, updated: toPut.filter((f) => f.source === 'nevo').length, skipped };
  }

  /* ---------------------------------------------------------------- */
  /* Backup                                                            */
  /* ---------------------------------------------------------------- */

  async function exportData() {
    await init();
    const data = {
      format: 'macroapp-1', exported_at: new Date().toISOString(), settings: settings(),
      entries: mem.entries.map((e) => ({ ...e })), weights: mem.weights.map((w) => ({ ...w })),
      own_foods: mem.foods.filter((f) => f.source === 'eigen').map((f) => ({ ...publicFood(f), active: f.active })),
      favorites: favoritesRich(),
    };
    await setMeta('last_backup', today());
    return data;
  }

  // Zet een backup terug (van deze app of een export van de pc-versie). Vervangt je logboek.
  async function importData(data) {
    await init();
    if (!data || !Array.isArray(data.entries) || !Array.isArray(data.weights)) fail('Dit is geen MacroApp-backup.');
    const idMap = new Map();
    // eigen producten: opnieuw aanmaken (oude eigen producten worden vervangen)
    const oldOwn = mem.foods.filter((f) => f.source === 'eigen');
    if (oldOwn.length) { await run('foods', 'readwrite', (s) => { oldOwn.forEach((f) => s.delete(f.id)); }); mem.foods = mem.foods.filter((f) => f.source !== 'eigen'); }
    const own = (data.own_foods || []).map((f) => ({ name: f.name, synonyms: f.synonyms || '', kcal: f.kcal, protein: f.protein, carbs: f.carbs,
      fat: f.fat, fiber: f.fiber || 0, portion_g: f.portion_g || null, portion_name: f.portion_name || null, source: 'eigen', nevo_code: null,
      active: f.active !== false && f.active !== 0, _old: f.id }));
    if (own.length) { await bulkAdd('foods', own); own.forEach((f) => { idMap.set(f._old, f.id); delete f._old; }); await bulkPut('foods', own); mem.foods.push(...own); }
    const byName = new Map();
    mem.foods.forEach((f) => { const k = norm(f.name); if (!byName.has(k) || f.active) byName.set(k, f.id); });
    const mapFood = (oldId, name) => (idMap.has(oldId) ? idMap.get(oldId) : (byName.get(norm(name)) ?? null));
    const entries = data.entries.map((e) => ({ day: e.day, meal: MEALS.includes(e.meal) ? e.meal : 'Snack', food_id: mapFood(e.food_id, e.food_name),
      food_name: e.food_name, grams: e.grams, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat,
      group_id: e.group_id || null, created_at: e.created_at || `${e.day} 12:00:00` }));
    const weights = data.weights.map((w) => ({ day: w.day, kg: w.kg }));
    const favorites = (data.favorites || []).map((f) => ({ name: f.name, items: (f.items || []).map((i) => ({ food_id: mapFood(i.food_id, i.name), grams: i.grams })).filter((i) => i.food_id != null) })).filter((f) => f.items.length);
    for (const s of ['entries', 'weights', 'favorites']) await clear(s);
    await bulkAdd('entries', entries); await bulkPut('weights', weights); await bulkAdd('favorites', favorites);
    mem.entries = entries; mem.weights = weights.sort((x, y) => (x.day < y.day ? -1 : 1)); mem.favorites = favorites;
    if (data.settings) {
      const s = settings();
      for (const k of Object.keys(DEFAULT_SETTINGS)) if (Number.isFinite(Number(data.settings[k]))) s[k] = Number(data.settings[k]);
      await setMeta('settings', s);
    }
    invalidate();
    return { entries: entries.length, weights: weights.length, own_foods: own.length, favorites: favorites.length,
      unmatched: entries.filter((e) => e.food_id == null).length };
  }

  window.Local = { api, init, setAiKey, importNevo, exportData, importData, _test: { parseRules, searchFoods, mem } };
}());
