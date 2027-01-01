(() => {
  'use strict';

  /* ---------- Майда ёрдамчилар ---------- */

  const $ = (s) => document.querySelector(s);
  const NBSP = '\u00a0';

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = window.ICONS[name] || window.ICONS.other;
    return svg;
  }

  /** Матн фақат textContent орқали қўйилади: жадвалдан келган ёзув HTML бўлиб кетмайди. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return el;
  }

  const store = {
    get(key) {
      try { return JSON.parse(localStorage.getItem('hx.' + key)); } catch (err) { return null; }
    },
    set(key, value) {
      try {
        if (value === null) localStorage.removeItem('hx.' + key);
        else localStorage.setItem('hx.' + key, JSON.stringify(value));
      } catch (err) { /* хотира ёпиқ бўлса, илова барибир ишлайверади */ }
    }
  };

  const money = (n) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+$)/g, NBSP);
  const signed = (n) => (n < 0 ? '−' : '') + money(n);
  const digits = (s) => Number(String(s).replace(/\D/g, '').slice(0, 12)) || 0;
  const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

  const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const WEEKDAYS = ['якшанба', 'душанба', 'сешанба', 'чоршанба', 'пайшанба', 'жума', 'шанба'];
  const pad = (n) => String(n).padStart(2, '0');
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const monthName = (m) => MONTHS[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
  const shiftMonth = (m, by) => {
    const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
  };
  const shiftDay = (day, by) => new Date(Date.parse(day + 'T00:00:00Z') + by * 864e5).toISOString().slice(0, 10);
  const dayShort = (day) => Number(day.slice(8)) + ' ' + MONTHS[Number(day.slice(5, 7)) - 1].toLowerCase();
  function dayName(day, today) {
    if (!day) return 'Санасиз';
    if (day === today) return 'Бугун';
    if (day === shiftDay(today, -1)) return 'Кеча';
    return dayShort(day) + ', ' + WEEKDAYS[new Date(day + 'T00:00:00Z').getUTCDay()];
  }

  const CATEGORY_ICONS = {
    'Озиқ-овқат': 'basket', 'Кафе ва ресторан': 'food', 'Транспорт': 'car', 'Уй-жой ва коммунал': 'house',
    'Алоқа ва интернет': 'wifi', 'Соғлиқ': 'health', 'Кийим-кечак': 'shirt', 'Таълим': 'study',
    'Кўнгилочар': 'fun', 'Оила ва совғалар': 'gift', 'Қарз ва кредит': 'bank'
  };
  const categoryIcon = (name, kind) => h('span', { class: 'cat' }, icon(kind === 'income' ? 'income' : CATEGORY_ICONS[name] || 'other'));

  const ERRORS = {
    offline: 'Интернет йўқ. Алоқа тиклангач, қайта юборинг.',
    network: 'Жадвал жавоб бермади. Интернетни текшириб, қайта уриниб кўринг.',
    auth: 'Улаш коди эскирган. Жадвалдаги «Телефонни улаш» орқали қайта уланг.',
    busy: 'Жадвал банд экан. Бир оздан кейин қайта юборинг.',
    not_found: 'Бу ёзув жадвалда топилмади. Балки у ўзгартирилган ёки ўчирилган.',
    no_tab: 'Жадвалда керакли варақ топилмади. Унинг номи ўзгармаганини текширинг: ',
    gemini_key: 'Gemini калити ишламаяпти. Жадвалдаги «Gemini калитини алмаштириш»дан янгисини киритинг.',
    gemini_limit: 'Gemini’нинг бепул лимити ҳозирча тугади. Кейинроқ уриниб кўринг ёки харажатни қўлда қўшинг.',
    gemini_busy: 'Gemini ҳозир банд. Бир оздан кейин қайта юборинг.',
    gemini: 'Gemini сўровни қабул қилмади. ',
    too_long: 'Овоз жуда узун. Қисқароқ айтинг.',
    bad_request: 'Маълумот тўлиқ эмас. ',
    server: 'Жадвалдаги скриптда хато чиқди. '
  };
  const explain = (err) => {
    const text = ERRORS[err.code] || ERRORS.server;
    return /[ :]$/.test(text) ? (text + (err.detail || '')).trim() : text;
  };

  /* ---------- Ҳолат ---------- */

  let conn = store.get('conn');
  let latest = store.get('state');      // охирги маълум ҳолат
  let months = latest ? { [latest.month]: latest } : {};
  let chosen = null;                    // null: жорий ой
  let filter = null;                    // Тарихдаги тоифа
  let side = 'expense';                 // Тарихда нима кўринади: expense ёки income
  let view = 'home';
  let loading = false;
  let loadError = '';
  let settingsTouched = false;
  let thread = store.get('chat') || [];
  // Жавоби келмаган хабарлар: id → сўров. Саҳифа янгиланса ҳам йўқолмайди.
  const unsent = new Map(store.get('unsent') || []);
  const HOUR = 3600 * 1000;

  thread.forEach((m) => {
    // Жадвал сўров рақамини 6 соат эслаб туради. Ундан кейин қайта юборилса, харажат икки марта ёзилиб қолиши мумкин.
    if (Date.now() - (m.at || 0) > 5 * HOUR) unsent.delete(m.id);
    if (m.status !== 'sending') return;
    m.status = 'error';
    m.error = 'Юборилмай қолди.';
    m.resume = unsent.has(m.id);
  });

  const today = () => (latest ? latest.today : localToday());
  const shownMonth = () => chosen || today().slice(0, 7);
  const shown = () => months[shownMonth()] || null;

  /* ---------- Жадвал билан алоқа ---------- */

  function readCode(text) {
    const m = /(?:#c=|^)([\w-]{40,})$/.exec(String(text || '').trim());
    if (!m) return null;
    try {
      const o = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
      const good = /^https:\/\/script\.google\.com\/[\w./-]+\/exec$/.test(o.u) && /^\w{20,}$/.test(o.k);
      return good ? { u: o.u, k: o.k } : null;
    } catch (err) {
      return null;
    }
  }
  const makeLink = () =>
    location.origin + location.pathname + '#c=' +
    btoa(JSON.stringify(conn)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  async function api(body) {
    if (!conn) throw { code: 'auth' };
    const used = conn;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 100000);
    let data;
    try {
      const res = await fetch(used.u, {
        method: 'POST',
        // text/plain: Apps Script OPTIONS сўровига жавоб бермайди, бу тур эса уни талаб қилмайди.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ month: shownMonth(), ...body, k: used.k }),
        signal: ctl.signal
      });
      data = await res.json();
    } catch (err) {
      throw { code: navigator.onLine === false ? 'offline' : 'network' };
    } finally {
      clearTimeout(timer);
    }
    if (used !== conn) throw { code: 'auth' };
    if (!data.ok) throw { code: data.code, detail: data.detail };
    if (data.state) {
      if (body.a !== 'state') months = {};
      months[data.state.month] = data.state;
      latest = data.state;
      loadError = '';
      if (data.state.month === data.state.today.slice(0, 7)) store.set('state', data.state);
    }
    return data;
  }

  async function refresh() {
    if (!conn) return;
    loading = true;
    renderPages();
    try {
      await api({ a: 'state' });
      // Ой алмашган бўлса, янги ойни кўрсатамиз.
      if (!chosen && !shown()) await api({ a: 'state' });
    } catch (err) {
      loadError = explain(err);
    }
    loading = false;
    renderPages();
  }

  // Жавоб келмай қолган амал айнан такрорланса, ўша рақам билан кетади ва икки марта ёзилмайди.
  let failed = null;
  async function apply(actions) {
    const key = JSON.stringify(actions);
    const rid = failed && failed.key === key ? failed.rid : uid();
    try {
      const data = await api({ a: 'apply', rid, actions });
      failed = null;
      return data;
    } catch (err) {
      failed = { key, rid };
      throw err;
    }
  }

  /* ---------- Умумий бўлаклар ---------- */

  let toastTimer = 0;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 5000);
  }

  function ask(title, text, yes) {
    const box = $('#confirm');
    $('#cf-title').textContent = title;
    $('#cf-text').textContent = text;
    $('#cf-yes').textContent = yes;
    return new Promise((done) => {
      const close = (answer) => { box.close(); done(answer); };
      $('#cf-yes').onclick = () => close(true);
      $('#cf-no').onclick = () => close(false);
      box.oncancel = () => done(false);
      box.showModal();
    });
  }

  async function copy(text, okText) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okText);
    } catch (err) {
      toast('Нусхалаб бўлмади.');
    }
  }

  function monthBar(note) {
    const m = shownMonth();
    const now = today().slice(0, 7);
    const known = latest ? Object.keys(latest.months) : [];
    const first = known.concat(now).sort()[0];
    const move = (by) => () => {
      const next = shiftMonth(shownMonth(), by);
      chosen = next === today().slice(0, 7) ? null : next;
      picked = null;
      if (shown()) renderPages(); else refresh();
    };
    return h('div', { class: 'month' },
      h('button', { type: 'button', class: 'round ghost', 'aria-label': 'Олдинги ой', disabled: m <= first, onclick: move(-1) }, icon('left')),
      h('h1', {}, monthName(m), note ? h('small', {}, note) : null),
      h('button', { type: 'button', class: 'round ghost', 'aria-label': 'Кейинги ой', disabled: m >= now, onclick: move(1) }, icon('right'))
    );
  }

  function entry(row, sub) {
    return h('button', { type: 'button', class: 'row', onclick: () => openEditor(row) },
      categoryIcon(row.category, row.kind),
      h('span', { class: 'what' },
        h('b', {}, row.note || row.category || 'Изоҳсиз'),
        h('small', {}, sub.filter(Boolean).join(' · '))),
      h('span', { class: row.kind === 'income' ? 'sum in' : 'sum' }, (row.kind === 'income' ? '+' : '') + money(row.amount))
    );
  }

  const byNewest = (a, b) => (a.date === b.date ? b.n - a.n : a.date < b.date ? 1 : -1);
  const total = (rows) => rows.reduce((s, r) => s + r.amount, 0);

  function problem() {
    if (!loadError) return null;
    return h('div', { class: 'notice bad' }, icon('alert'),
      h('p', {}, loadError),
      h('button', { type: 'button', class: 'plain', onclick: refresh }, 'Қайта уриниш'));
  }

  const INCOME_VERSION = 6;
  const old = () => latest && !(latest.version >= INCOME_VERSION);
  function outdated() {
    if (!old()) return null;
    return h('div', { class: 'notice bad' }, icon('alert'),
      h('p', {}, 'Даромад ёзиш учун жадвалдаги кодни компьютерда янгиланг.'),
      h('a', { class: 'plain', href: 'setup.html#yangilash' }, 'Қандай янгиланади'));
  }

  function openHistory(kind, category = null) {
    side = kind;
    filter = category;
    go('history');
  }

  /* ---------- Ҳисоб ---------- */

  let picked = null; // графикда танланган кун

  function renderHome() {
    const root = $('#view-home');
    const s = shown();
    const m = shownMonth();
    const now = today();
    const current = m === now.slice(0, 7);
    const rows = s ? s.rows : [];
    const spent = total(rows);
    const figure = money(spent);

    const hero = h('header', { class: 'hero' },
      monthBar(loading ? 'янгиланяпти' : ''),
      h('p', { class: 'label' }, 'Сарфланди'),
      h('p', { class: 'figure' + (figure.length > 10 ? ' long' : '') }, s ? figure : '…', h('span', {}, ' сўм')),
      rows.length ? daysChart(rows, m, now) : null,
      h('dl', { class: 'facts' }, facts(s, rows, spent, current, now))
    );

    const parts = [hero, current && latest ? quickActions() : null, problem(), outdated()];
    if (s && !rows.length) parts.push(emptyHome(current));
    if (s && rows.length) parts.push(categoryList(s, rows, spent, current), recentList(rows, now));
    if (current && s && needsInstall()) parts.push(installHelp());
    root.replaceChildren(...parts.filter(Boolean));
    root.classList.toggle('dim', loading && !s);
  }

  function quickActions() {
    const action = (name, text, run) => h('button', { type: 'button', onclick: run }, icon(name), text);
    return h('div', { class: 'quick' },
      action('camera', 'Чек расми', () => $('#photo').click()),
      action('plus', 'Харажат ёзиш', () => openEditor(null, 'expense')),
      action('income', 'Даромад ёзиш', () => openEditor(null, 'income')));
  }

  function facts(s, rows, spent, current, now) {
    if (!s) return [];
    const pair = (name, value) => h('div', {}, h('dt', {}, name), h('dd', {}, value));
    const link = (text, run) => h('button', { type: 'button', class: 'link', onclick: run }, text);
    const income = total(s.incomes || []);
    const left = income - spent;
    const days = current ? Number(now.slice(8)) : new Date(Date.UTC(Number(s.month.slice(0, 4)), Number(s.month.slice(5)), 0)).getUTCDate();
    return [
      income ? pair('Даромад', link(money(income), () => openHistory('income')))
        : current ? pair('Даромад', link('Киритиш', () => openEditor(null, 'income'))) : null,
      income ? pair(left < 0 ? 'Даромаддан ошди' : 'Даромаддан қолди', money(left)) : null,
      current ? pair('Бугун сарфланди', money(total(rows.filter((r) => r.date === now)))) : pair('Ёзувлар', String(rows.length)),
      pair('Кунига ўртача', money(spent / days))
    ];
  }

  function daysChart(rows, m, now) {
    const count = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
    const sums = Array(count).fill(0);
    rows.forEach((r) => { sums[Number(r.date.slice(8)) - 1] += r.amount; });
    const max = Math.max(...sums);
    const best = sums.indexOf(max);
    const dayOf = (i) => m + '-' + pad(i + 1);
    const lastDay = m === now.slice(0, 7) ? Number(now.slice(8)) : count;

    const readout = h('p', { class: 'readout', 'aria-live': 'polite' });
    const bars = sums.map((v, i) => h('i', { class: v ? 'day' : i < lastDay ? 'day none' : 'day later' }));
    bars.forEach((b, i) => { if (sums[i]) b.style.height = Math.max(4, (sums[i] / max) * 100) + '%'; });
    const draw = () => {
      const i = picked === null ? best : picked;
      readout.replaceChildren(
        picked === null ? 'Энг кўп: ' : '', dayShort(dayOf(i)) + ' ', h('b', {}, money(sums[i])));
      bars.forEach((b, j) => b.classList.toggle('on', j === i));
    };
    const at = (e) => {
      const box = plot.getBoundingClientRect();
      picked = Math.max(0, Math.min(lastDay - 1, Math.floor(((e.clientX - box.left) / box.width) * count)));
      draw();
    };
    const plot = h('div', {
      class: 'days', tabindex: '0', role: 'group',
      'aria-label': 'Кунлик сарф. Чап ва ўнг тугмалар билан кун танланади.',
      onpointerdown: at,
      onpointermove: (e) => { if (e.pointerType === 'mouse' || e.buttons) at(e); },
      onkeydown: (e) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!by) return;
        e.preventDefault();
        picked = Math.max(0, Math.min(lastDay - 1, (picked === null ? best : picked) + by));
        draw();
      }
    }, bars);
    draw();
    return h('div', { class: 'chart' }, readout, plot,
      h('div', { class: 'axis', 'aria-hidden': 'true' }, h('span', {}, '1'), h('span', {}, String(Math.ceil(count / 2))), h('span', {}, String(count))));
  }

  function categoryList(s, rows, spent, current) {
    const sums = new Map();
    rows.forEach((r) => sums.set(r.category, (sums.get(r.category) || 0) + r.amount));
    const limits = new Map(s.categories.map((c) => [c.name, c.limit]));
    const names = [...sums.keys()].sort((a, b) => sums.get(b) - sums.get(a));
    return h('section', { class: 'block' },
      h('h2', {}, 'Тоифалар'),
      h('ul', { class: 'list' }, names.map((name) => {
        const sum = sums.get(name);
        const share = (sum / spent) * 100;
        const limit = current ? limits.get(name) || 0 : 0;
        const over = limit && sum > limit;
        const fill = h('i', {});
        fill.style.width = share + '%';
        return h('li', {}, h('button', {
          type: 'button', class: 'row tall',
          onclick: () => openHistory('expense', name)
        },
        categoryIcon(name),
        h('span', { class: 'what' },
          h('span', { class: 'line' }, h('b', {}, name || 'Тоифаси йўқ'), h('span', { class: 'sum' }, money(sum))),
          h('span', { class: 'track' }, fill),
          h('small', { class: over ? 'over' : '' },
            over ? icon('alert') : null,
            (share < 1 ? '1% дан кам' : Math.round(share) + '%') + (!limit ? ''
              : over ? ' · лимитдан ' + money(sum - limit) + ' ошди'
                : ' · лимитгача ' + money(limit - sum) + ' қолди')))));
      })));
  }

  function recentList(rows, now) {
    return h('section', { class: 'block' },
      h('div', { class: 'head' }, h('h2', {}, 'Охиргилари'),
        h('button', { type: 'button', class: 'link', onclick: () => openHistory('expense') }, 'Ҳаммаси')),
      h('ul', { class: 'list' }, rows.slice().sort(byNewest).slice(0, 4).map((r) =>
        h('li', {}, entry(r, [dayName(r.date, now), r.pay])))));
  }

  function emptyHome(current) {
    return h('section', { class: 'empty' },
      h('h2', {}, current ? 'Ҳали харажат ёзилмаган' : 'Бу ойда ёзув йўқ'),
      current ? h('p', {}, 'Пастдаги микрофонни босинг ва оддий қилиб айтинг:') : null,
      current ? h('p', { class: 'say' }, '«Нонга 5 минг, таксига 20 минг»') : null);
  }

  /* ---------- Бош экранга қўшиш ---------- */

  const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const needsInstall = () => isApple && !installed && !store.get('installHidden');

  function installHelp() {
    return h('section', { class: 'install' },
      h('h2', {}, 'Бош экранга қўшинг'),
      h('ol', {},
        h('li', {}, 'Аввал улаш кодини нусхалаб олинг. ',
          h('button', { type: 'button', class: 'link', onclick: () => copy(makeLink(), 'Код нусхаланди.') }, 'Нусхалаш')),
        h('li', {}, 'Safari’да ', h('span', { class: 'inline' }, icon('share')), ' тугмасини босиб, «На экран „Домой“» (Add to Home Screen) бандини танланг.'),
        h('li', {}, 'Янги белгидан очинг. Код сўраса, «Кодни қўйиш»ни босинг.')),
      h('button', { type: 'button', class: 'plain', onclick: () => { store.set('installHidden', true); renderHome(); } }, 'Кўрсатмаслик'));
  }

  /* ---------- Тарих ---------- */

  function renderHistory() {
    const root = $('#view-history');
    const s = shown();
    const now = today();
    const rows = (s ? (side === 'income' ? s.incomes || [] : s.rows) : []).filter((r) => filter === null || r.category === filter).sort(byNewest);
    const groups = new Map();
    rows.forEach((r) => { if (!groups.has(r.date)) groups.set(r.date, []); groups.get(r.date).push(r); });

    const parts = [
      h('div', { class: 'top' }, monthBar(loading ? 'янгиланяпти' : ''),
        h('div', { class: 'tools' },
          filter === null
            ? h('p', { class: 'sumup' }, rows.length ? [h('b', {}, money(total(rows)) + ' сўм'), h('small', {}, rows.length + ' та ёзув')] : '')
            : h('button', { type: 'button', class: 'chip', onclick: () => { filter = null; renderHistory(); } },
              filter || 'Тоифаси йўқ', h('b', {}, money(total(rows))), icon('x'), h('span', { class: 'sr' }, 'Фильтрни олиб ташлаш')),
          h('button', { type: 'button', class: 'plain', onclick: () => openEditor(null, side) }, icon('plus'), 'Қўлда қўшиш')),
        h('div', { class: 'segments', role: 'group', 'aria-label': 'Нима кўринсин' }, [['expense', 'Харажат'], ['income', 'Даромад']].map(([kind, name]) => h('label', {},
          h('input', {
            type: 'radio', name: 'side', value: kind, checked: side === kind,
            onchange: () => { side = kind; filter = null; renderHistory(); $('#view-history [name=side]:checked').focus({ preventScroll: true }); }
          }),
          h('span', {}, name))))),
      problem(),
      s && s.undated ? h('div', { class: 'notice' }, icon('alert'), h('p', {}, 'Жадвалда ' + s.undated + ' та ёзувнинг санаси йўқ, улар ҳисобга кирмади.')) : null
    ];
    groups.forEach((list, day) => parts.push(h('section', { class: 'block daygroup' },
      h('div', { class: 'head' }, h('h2', {}, dayName(day, now)), h('span', { class: 'quiet' }, money(total(list)))),
      h('ul', { class: 'list' }, list.map((r) => h('li', {}, entry(r, [r.note ? r.category : '', r.pay])))))));
    if (s && !rows.length) parts.push(h('section', { class: 'empty' }, h('h2', {}, 'Ёзув йўқ')));
    root.replaceChildren(...parts.filter(Boolean));
  }

  /* ---------- Созлама ---------- */

  const moneyInput = (props) => h('input', {
    inputmode: 'numeric', autocomplete: 'off', placeholder: 'йўқ', ...props,
    oninput: (e) => {
      const n = digits(e.target.value);
      e.target.value = n ? money(n) : '';
      if (props.onchangeValue) props.onchangeValue(n);
    }
  });

  function renderSettings() {
    if (settingsTouched) return;
    const root = $('#view-settings');
    const parts = [h('h1', { class: 'bar-title' }, 'Созлама'), problem(), outdated()];
    if (latest) {
      const limits = {};
      const save = h('button', { type: 'submit', class: 'primary', disabled: true }, 'Сақлаш');
      const touch = () => { settingsTouched = true; save.disabled = false; };
      const field = (name, value, set) => {
        const input = moneyInput({ value: value ? money(value) : '', onchangeValue: (n) => { set(n); touch(); } });
        return h('label', { class: 'field' }, h('span', {}, name), input);
      };
      parts.push(h('form', {
        class: 'block', onsubmit: async (e) => {
          e.preventDefault();
          save.disabled = true;
          save.textContent = 'Сақланяпти';
          try {
            await api({ a: 'settings', rid: uid(), limits });
            settingsTouched = false;
            toast('Сақланди.');
            renderPages();
          } catch (err) {
            save.disabled = false;
            save.textContent = 'Сақлаш';
            toast(explain(err));
          }
        }
      },
      h('h2', {}, 'Тоифалар учун ойлик лимит, сўм'),
      latest.categories.map((c) => field(c.name, c.limit, (n) => { limits[c.name] = n; })),
      save));
    }
    parts.push(h('section', { class: 'block' },
      h('h2', {}, 'Уланиш'),
      h('ul', { class: 'list actions' },
        latest && /^https:\/\/docs\.google\.com\//.test(latest.sheetUrl || '')
          ? h('li', {}, h('a', { href: latest.sheetUrl, target: '_blank', rel: 'noopener' }, icon('external'), 'Жадвални очиш')) : null,
        h('li', {}, h('button', { type: 'button', onclick: () => copy(makeLink(), 'Код нусхаланди. Уни бошқаларга юборманг.') }, icon('copy'), 'Улаш кодини нусхалаш')),
        thread.length ? h('li', {}, h('button', { type: 'button', onclick: clearChat }, icon('trash'), 'Суҳбатни тозалаш')) : null,
        h('li', {}, h('button', { type: 'button', class: 'danger', onclick: disconnect }, icon('x'), 'Бу телефонни узиш')))));
    root.replaceChildren(...parts.filter(Boolean));
  }

  async function clearChat() {
    if (!await ask('Суҳбатни тозалайми?', 'Фақат шу телефондаги ёзишма ўчади. Жадвалдаги ёзувлар қолади.', 'Тозалаш')) return;
    thread = thread.filter((m) => m.status === 'sending');
    [...unsent.keys()].forEach((id) => { if (!thread.some((m) => m.id === id)) unsent.delete(id); });
    saveUnsent();
    saveThread();
    renderThread();
    renderPages();
    toast('Суҳбат тозаланди.');
  }

  async function disconnect() {
    if (!await ask('Телефонни узайми?', 'Жадвалдаги ёзувлар ўчмайди. Бу телефонда қайта ишлатиш учун кодни яна киритасиз.', 'Узиш')) return;
    conn = null; latest = null; months = {}; thread = []; settingsTouched = false; chosen = null;
    ['conn', 'state', 'chat', 'unsent', 'installHidden'].forEach((k) => store.set(k, null));
    history.replaceState(null, '', location.pathname);
    unsent.clear();
    go('connect');
  }

  /* ---------- Улаш ---------- */

  function renderConnect() {
    const input = h('input', { type: 'text', id: 'code', autocomplete: 'off', placeholder: 'Ҳавола ёки код' });
    const error = h('p', { class: 'error', role: 'alert' });
    const use = async (text) => {
      const next = readCode(text);
      if (!next) { error.textContent = 'Бу улаш коди эмас. Жадвалдаги «Телефонни улаш» ойнасидан олинг.'; return; }
      error.textContent = '';
      await connect(next);
    };
    $('#view-connect').replaceChildren(
      h('div', { class: 'welcome' },
        h('h1', {}, 'Харажатни айтинг, жадвалга ёзилади'),
        h('p', {}, 'Аввал иловани ўз Google жадвалингизга уланг. Жадвалда «Телефон иловаси» менюсидан «Телефонни улаш»ни босинг ва чиққан QR кодни iPhone камераси билан ўқинг.'),
        navigator.clipboard && navigator.clipboard.readText
          ? h('button', {
            type: 'button', class: 'primary', onclick: async () => {
              try { await use(await navigator.clipboard.readText()); } catch (err) { input.focus(); }
            }
          }, icon('paste'), 'Кодни қўйиш') : null,
        h('form', { onsubmit: (e) => { e.preventDefault(); use(input.value); } },
          h('label', { for: 'code' }, 'Ёки кодни шу ерга киритинг'),
          h('div', { class: 'with-button' }, input, h('button', { type: 'submit', class: 'round', 'aria-label': 'Улаш' }, icon('right')))),
        error,
        h('a', { class: 'link', href: 'setup.html' }, 'Жадвал ҳали тайёрланмаганми? Йўриқнома')));
  }

  async function connect(next) {
    conn = next;
    store.set('conn', conn);
    latest = null; months = {}; settingsTouched = false; chosen = null;
    // Код манзилда қолади: бош экранга қўшилганда илова уланган ҳолда очилиши мумкин.
    history.replaceState(null, '', makeLink());
    go('home');
    await refresh();
  }

  /* ---------- Суҳбат ---------- */

  // iPhone хотираси чекланган: сиғмаган овоз ва расм фақат шу очиқ саҳифада туради.
  const saveUnsent = () => {
    const all = [...unsent].slice(-6);
    while (all.length && JSON.stringify(all).length > 2000000) all.shift();
    store.set('unsent', all.length ? all : null);
  };
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  /** Gemini банд бўлса ёки алоқа узилса, ўзи қайта сўрайди. Рақами бир хил, шунинг учун икки марта ёзилмайди. */
  async function patient(body, onRetry) {
    for (let n = 1; ; n += 1) {
      try {
        return await api(body);
      } catch (err) {
        if (n === 3 || !['network', 'busy', 'gemini_busy'].includes(err.code)) throw err;
      }
      onRetry();
      await pause(2000 * n);
    }
  }

  const saveThread = () => { thread = thread.slice(-80); store.set('chat', thread); };

  const describe = (m) => (m.role === 'me' ? (m.photo ? 'чек расми ' : '') + m.text : [m.text].concat((m.results || []).map((r) =>
    (m.undone ? 'бекор қилинди: ' : { add: 'қўшилди: ', edit: 'ўзгартирилди: ', delete: 'ўчирилди: ' }[r.type]) +
    [r.row.kind === 'income' ? 'даромад' : 'харажат', r.row.date, r.row.category, r.row.note, r.row.amount].join(' '))).filter(Boolean).join('. '));

  async function send(input, retryOf) {
    const msg = retryOf || { id: uid(), role: 'me', text: input.text || '', voice: input.seconds || 0, photo: input.photo };
    let body = unsent.get(msg.id);
    if (!body) {
      const before = thread.filter((m) => m !== msg && m.status !== 'error').slice(-8);
      body = {
        a: 'chat', rid: uid(), text: input.text, audio: input.data, image: input.image, mime: input.mime,
        history: before.map((m) => ({ role: m.role, text: describe(m) }))
      };
      unsent.set(msg.id, body);
      saveUnsent();
    }
    msg.status = 'sending';
    msg.error = '';
    msg.slow = '';
    msg.at = msg.at || Date.now();
    const slow = setTimeout(() => { msg.slow = 'Gemini секин жавоб беряпти, кутинг'; renderThread(); }, 12000);
    if (!retryOf) thread.push(msg);
    saveThread();
    renderThread();
    try {
      const data = await patient(body, () => { msg.slow = 'Gemini банд экан, ўзим қайта уриняпман'; renderThread(); });
      unsent.delete(msg.id);
      saveUnsent();
      msg.status = 'done';
      if (msg.voice) msg.text = data.heard || '';
      thread.push({
        id: uid(), role: 'bot', results: data.results,
        text: data.reply || (data.results.length ? '' : 'Тушунмадим. Қайтадан айтиб кўринг.')
      });
    } catch (err) {
      msg.status = 'error';
      msg.error = explain(err);
    }
    clearTimeout(slow);
    saveThread();
    renderThread();
    renderPages();
  }

  /* ---------- Чек расми ---------- */

  /** Телефон расми 3–10 МБ. Матни ўқиладиган қилиб кичрайтирамиз, акс ҳолда юбориш узоқ чўзилади. */
  function shrink(img, pixels, quality) {
    const k = Math.min(1, Math.sqrt(pixels / (img.naturalWidth * img.naturalHeight)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function sendPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      let data = shrink(img, 2400000, 0.78);
      if (data.length > 1300000) data = shrink(img, 2000000, 0.55);
      const text = $('#say').value.trim();
      $('#say').value = '';
      go('chat');
      send({ text, image: data.split(',')[1], mime: 'image/jpeg', photo: shrink(img, 40000, 0.6) });
    } catch (err) {
      toast('Расм очилмади. Бошқасини танланг.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function renderThread() {
    const root = $('#thread');
    const now = today();
    if (!thread.length) {
      root.replaceChildren(h('div', { class: 'empty' },
        h('h2', {}, 'Қанча кетди, қанча тушди?'),
        h('p', {}, 'Микрофонни босиб айтинг ёки чекни расмга олинг: илова ҳар бир харажат ва даромадни ўз жойига ёзади.'),
        h('button', { type: 'button', class: 'plain snap', onclick: () => $('#photo').click() }, icon('camera'), 'Чекни расмга олиш'),
        h('ul', { class: 'examples' },
          ['Нонга 5 минг, гўштга 90 минг, картадан', 'Ойлик тушди, 8 миллион', 'Охиргисини 30 мингга тўғрила', 'Бу ойда транспортга қанча кетди?']
            .map((t) => h('li', {}, h('button', { type: 'button', onclick: () => { $('#say').value = t; $('#say').focus(); } }, t))))));
      return;
    }
    root.replaceChildren(...thread.map((m) => (m.role === 'me' ? mine(m) : theirs(m, now))));
    if (view === 'chat') scrollThread();
  }

  function scrollThread() {
    const box = $('#views');
    box.scrollTop = box.scrollHeight;
  }

  const clock = (s) => Math.floor(s / 60) + ':' + pad(Math.floor(s % 60));

  function mine(m) {
    const sending = m.status === 'sending';
    return h('div', { class: 'msg me' + (sending ? ' sending' : '') },
      m.voice ? h('small', { class: 'voice' }, icon('mic'), clock(m.voice)) : null,
      m.photo ? h('img', { class: 'photo', src: m.photo, alt: 'Чек расми' }) : null,
      m.text ? h('p', {}, m.text) : null,
      sending ? h('p', { class: 'working' }, m.slow ? m.slow : m.voice ? 'Тингланяпти' : m.photo ? 'Чек ўқиляпти' : 'Ёзиляпти') : null,
      m.status === 'done' && !m.text && !m.photo ? h('p', {}, 'Сўз эшитилмади') : null,
      m.status === 'error' ? h('div', { class: 'failed' }, h('p', {}, m.error),
        unsent.has(m.id) || !(m.voice || m.photo)
          ? h('button', { type: 'button', class: 'plain', onclick: () => send({ text: m.text }, m) }, icon('refresh'), 'Қайта юбориш')
          : null) : null);
  }

  const DONE = { add: 'Жадвалга ёзилди', edit: 'Ўзгартирилди', delete: 'Ўчирилди' };

  function theirs(m, now) {
    const results = m.results || [];
    const kinds = [...new Set(results.map((r) => r.type))];
    return h('div', { class: 'msg bot' },
      results.length ? h('div', { class: 'card' + (m.undone ? ' undone' : '') },
        h('p', { class: 'card-title' }, icon(m.undone ? 'undo' : kinds[0] === 'delete' ? 'trash' : 'check'),
          m.undone ? 'Бекор қилинди' : kinds.length === 1 ? DONE[kinds[0]] : 'Жадвал янгиланди',
          results.length > 1 && kinds.length === 1 && results.every((r) => r.row.kind === results[0].row.kind) ? h('span', {}, money(total(results.map((r) => r.row))) + ' сўм') : null),
        h('ul', { class: 'list' }, results.map((r) => {
          const row = entry(r.row, [r.row.category, dayName(r.row.date, now), r.row.pay]);
          row.disabled = !!m.undone || r.type === 'delete';
          return h('li', { class: r.type }, row);
        })),
        m.undone ? null : h('button', {
          type: 'button', class: 'plain', disabled: !!m.undoing, onclick: () => undo(m)
        }, icon('undo'), m.undoing ? 'Бекор қилиняпти' : 'Бекор қилиш')) : null,
      m.text ? h('p', { class: 'say-back' }, m.text) : null);
  }

  async function undo(m) {
    m.undoing = true;
    renderThread();
    try {
      await apply(m.results.map((r) => ({
        add: { type: 'delete', row: r.row },
        edit: { type: 'edit', row: r.row, to: r.before },
        delete: { type: 'add', to: r.row }
      }[r.type])));
      m.undone = true;
    } catch (err) {
      toast(explain(err));
      if (err.code === 'not_found') await refreshCard(m).catch(() => {});
    }
    delete m.undoing;
    saveThread();
    renderThread();
    renderPages();
  }

  const sameKind = (a, b) => (a.kind || 'expense') === (b.kind || 'expense');
  const sameRow = (a, b) => sameKind(a, b) && ['date', 'category', 'note', 'amount', 'pay'].every((k) => a[k] === b[k]);

  /** Карточкада фақат жадвалда бор ёзувлар қолади. */
  async function refreshCard(m) {
    const kept = [];
    for (const r of m.results) {
      const now = r.type === 'delete' ? r.row : await findRow(r.row);
      if (now) kept.push({ ...r, row: now });
    }
    m.results = kept;
    if (!kept.length) m.text = 'Бу ёзувлар жадвалдан олдинроқ ўчирилган экан.';
  }

  /** Ёзув тузатилса ёки ўчирилса, суҳбатдаги карточка ҳам янгиланади. */
  function syncCards(old, now) {
    const same = (r) => sameRow(r, old);
    for (const m of thread.slice().reverse()) {
      if (m.undone) continue;
      const hit = (m.results || []).find((r) => r.type !== 'delete' && same(r.row));
      if (!hit) continue;
      if (now) hit.row = now;
      else m.results = m.results.filter((r) => r !== hit);
      break;
    }
    thread = thread.filter((m) => m.role === 'me' || m.text || (m.results || []).length);
    saveThread();
    renderThread();
  }

  $('#snap').addEventListener('click', () => $('#photo').click());
  $('#photo').addEventListener('change', () => {
    const file = $('#photo').files[0];
    // Ўша расм қайта танланса ҳам ишласин.
    if (file) sendPhoto(file).then(() => { $('#photo').value = ''; });
  });

  $('#composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#say').value.trim();
    if (!text) { $('#say').focus(); return; }
    $('#say').value = '';
    send({ text });
  });

  /* ---------- Овоз ---------- */

  let rec = null;
  const levels = [];

  async function startVoice() {
    if (rec) return;
    if (!window.Voice.supported()) { toast('Бу браузерда микрофон ишламайди. Матн билан ёзинг.'); go('chat'); return; }
    go('chat');
    levels.length = 0;
    let lastBar = 0;
    const mineRec = window.Voice.open({
      onReady: () => {
        $('#rec-title').textContent = 'Эшитяпман';
        $('#rec-send').disabled = false;
      },
      onLevel: (level, seconds) => {
        if (seconds - lastBar > 0.07) { levels.push(level); lastBar = seconds; drawWave(); }
        $('#rec-time').textContent = clock(seconds);
      },
      onLimit: () => stopVoice()
    });
    rec = mineRec;
    $('#rec-title').textContent = 'Микрофон очиляпти';
    $('#rec-time').textContent = '0:00';
    $('#rec-send').disabled = true;
    $('#recorder').hidden = false;
    behind(true);
    $('#rec-cancel').focus({ preventScroll: true });
    drawWave();
    try {
      await mineRec.ready;
    } catch (err) {
      if (rec !== mineRec) return;
      closeVoice();
      mineRec.cancel();
      toast(err && err.name === 'NotAllowedError'
        ? 'Микрофонга рухсат берилмаган. iPhone созламаларида Safari → Микрофон бандини очинг.'
        : 'Микрофон очилмади. Уни бошқа илова ишлатмаётганини текширинг.');
    }
  }

  const behind = (off) => ['#views', '#composer', '#tabs'].forEach((s) => { $(s).inert = off; });

  function closeVoice() {
    rec = null;
    $('#recorder').hidden = true;
    behind(false);
    $('#mic').focus({ preventScroll: true });
  }

  function cancelVoice() {
    if (!rec) return;
    rec.cancel();
    closeVoice();
  }

  async function stopVoice() {
    if (!rec || $('#rec-send').disabled) return;
    const mineRec = rec;
    $('#rec-send').disabled = true;
    try {
      const clip = await mineRec.finish();
      if (rec !== mineRec || !clip) return; // Кутиш пайтида бекор қилинди.
      closeVoice();
      if (clip.seconds < 0.7) { toast('Жуда қисқа бўлди. Айтиб бўлгач юборинг.'); return; }
      if (clip.peak < 0.02) { toast('Овоз эшитилмади. Микрофонга яқинроқ гапиринг.'); return; }
      send({ data: clip.data, mime: clip.mime, seconds: clip.seconds });
    } catch (err) {
      if (rec !== mineRec) return;
      closeVoice();
      mineRec.cancel();
      toast('Овозни ёзиб бўлмади. Яна бир марта уриниб кўринг.');
    }
  }

  function drawWave() {
    const canvas = $('#wave');
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);
    g.fillStyle = getComputedStyle(canvas).color;
    const step = 7;
    const count = Math.floor(w / step);
    for (let i = 0; i < count; i += 1) {
      const level = levels[levels.length - count + i] || 0;
      const tall = Math.max(3, Math.min(1, Math.sqrt(level) * 1.15) * hgt);
      g.beginPath();
      if (g.roundRect) g.roundRect(i * step + 2, (hgt - tall) / 2, 3, tall, 1.5);
      else g.rect(i * step + 2, (hgt - tall) / 2, 3, tall);
      g.fill();
    }
  }

  $('#mic').addEventListener('click', startVoice);
  $('#rec-send').addEventListener('click', stopVoice);
  $('#rec-cancel').addEventListener('click', cancelVoice);

  /* ---------- Қўлда ёзиш ва тузатиш ---------- */

  let editing = null;
  let editKind = 'expense';

  async function openEditor(row, kind = row.kind || 'expense') {
    if (!latest) return;
    const income = kind === 'income';
    if (income && old()) {
      if (await ask('Жадвалдаги код эски', 'Даромад ёзиш учун уни компьютерда бир марта янгилаш керак.', 'Қандай янгиланади')) location.href = 'setup.html#yangilash';
      return;
    }
    editing = row;
    editKind = kind;
    const names = income ? latest.sources.slice() : latest.categories.map((c) => c.name);
    if (row && row.category && !names.includes(row.category)) names.unshift(row.category);
    $('#ed-title').textContent = income ? (row ? 'Даромадни тузатиш' : 'Янги даромад') : row ? 'Харажатни тузатиш' : 'Янги харажат';
    $('#ed-what').textContent = income ? 'Изоҳ' : 'Нимага';
    $('#ed-note').placeholder = income ? 'Масалан, январь ойлиги' : 'Масалан, нон';
    $('#ed-from').textContent = income ? 'Қаердан' : 'Тоифа';
    $('#ed-amount').value = row ? money(row.amount) : '';
    $('#ed-note').value = row ? row.note : '';
    $('#ed-category').replaceChildren(...names.map((n) => h('option', { value: n }, n)));
    $('#ed-category').value = row && row.category ? row.category : names[0];
    $('#ed-date').max = today();
    $('#ed-date').value = row && row.date ? row.date : today();
    $('#ed-pay').replaceChildren(...latest.pays.concat('').map((p) => h('label', {},
      h('input', { type: 'radio', name: 'pay', value: p, checked: (row ? row.pay : '') === p }),
      h('span', {}, p || 'Айтилмаган'))));
    $('#ed-error').textContent = '';
    $('#ed-delete').hidden = !row;
    busyEditor(false);
    $('#editor').showModal();
    if (!row) $('#ed-amount').focus();
  }

  function busyEditor(on, deleting) {
    $('#ed-save').disabled = on;
    $('#ed-delete').disabled = on;
    $('#ed-save').textContent = on && !deleting ? 'Сақланяпти' : 'Сақлаш';
    $('#ed-delete').textContent = on && deleting ? 'Ўчириляпти' : 'Ўчириш';
  }

  /** Карточкадаги ёзувнинг жадвалдаги ҳозирги ҳолати. Йўқ бўлса null. */
  async function findRow(row) {
    const { state } = await api({ a: 'state', month: row.date.slice(0, 7) });
    const rows = state.rows.concat(state.incomes || []);
    return rows.find((r) => sameRow(r, row)) ||
      rows.find((r) => r.n === row.n && sameKind(r, row) && ['date', 'category', 'note'].every((k) => r[k] === row[k])) || null;
  }

  /** Ёзув жадвалнинг ўзида ўзгарган ёки ўчирилган бўлса, карточкани жадвалга мослайди. */
  async function catchUp(row, err) {
    if (err.code !== 'not_found' || !row) { $('#ed-error').textContent = explain(err); return; }
    try {
      const now = await findRow(row);
      $('#editor').close();
      syncCards(row, now);
      if (!now) { toast('Бу ёзув жадвалдан олдинроқ ўчирилган экан.'); return; }
      openEditor(now);
      $('#ed-error').textContent = 'Бу ёзув жадвалда ўзгарган экан, ҳозиргиси шу. Керак бўлса, қайта босинг.';
    } catch (again) {
      $('#ed-error').textContent = explain(again);
    }
  }

  $('#ed-amount').addEventListener('input', (e) => {
    const n = digits(e.target.value);
    e.target.value = n ? money(n) : '';
  });
  $('#ed-close').addEventListener('click', () => $('#editor').close());

  $('#ed-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pay = $('#ed-pay input:checked');
    const to = {
      kind: editKind,
      amount: digits($('#ed-amount').value),
      note: $('#ed-note').value.trim(),
      category: $('#ed-category').value,
      date: $('#ed-date').value || today(),
      pay: pay ? pay.value : ''
    };
    if (!to.amount) { $('#ed-error').textContent = 'Суммани киритинг.'; $('#ed-amount').focus(); return; }
    const row = editing;
    busyEditor(true);
    try {
      const data = await apply([row ? { type: 'edit', row, to } : { type: 'add', to }]);
      $('#editor').close();
      if (row) syncCards(row, data.results[0].row);
      toast(row ? 'Тузатилди.' : 'Жадвалга ёзилди.');
    } catch (err) {
      await catchUp(row, err);
    }
    busyEditor(false);
    renderPages();
  });

  $('#ed-delete').addEventListener('click', async () => {
    const row = editing;
    if (!await ask('Ёзувни ўчирайми?', (row.note || row.category) + ', ' + money(row.amount) + ' сўм. У жадвалдан ҳам ўчади.', 'Ўчириш')) return;
    busyEditor(true, true);
    try {
      await apply([{ type: 'delete', row }]);
      $('#editor').close();
      syncCards(row, null);
      toast('Ўчирилди.');
    } catch (err) {
      await catchUp(row, err);
    }
    busyEditor(false);
    renderPages();
  });

  /* ---------- Бўлимлар ---------- */

  function renderPages() {
    if (!conn) return;
    renderHome();
    renderHistory();
    renderSettings();
  }

  const scrolls = {};

  function go(next) {
    const box = $('#views');
    scrolls[view] = box.scrollTop;
    view = next;
    $('#app').dataset.view = next;
    ['home', 'chat', 'history', 'settings', 'connect'].forEach((v) => { $('#view-' + v).hidden = v !== next; });
    $('#tabs').hidden = next === 'connect';
    $('#composer').hidden = next !== 'chat';
    document.querySelectorAll('#tabs [data-go]').forEach((b) => {
      if (b.dataset.go === next) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (next === 'connect') renderConnect();
    if (next === 'history') renderHistory();
    if (next === 'chat') { renderThread(); scrollThread(); } else box.scrollTop = scrolls[next] || 0;
    if (next === 'history') box.scrollTop = 0;
    paintStatusBar();
  }

  function paintStatusBar() {
    const name = ['home', 'connect'].includes(view) ? '--hero' : '--bg';
    $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  document.querySelectorAll('#tabs [data-go]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.go === 'history') openHistory('expense'); else go(b.dataset.go);
  }));
  document.querySelectorAll('[data-icon]').forEach((el) => el.append(icon(el.dataset.icon)));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintStatusBar);

  // Клавиатура чиққанда илова кўринадиган жойга сиғсин.
  if (window.visualViewport) {
    const fit = () => {
      const v = window.visualViewport;
      const keyboard = window.innerHeight - v.height > 120;
      $('#app').style.height = keyboard ? v.height + 'px' : '';
      $('#app').classList.toggle('typing', keyboard);
      if (keyboard) { window.scrollTo(0, 0); if (view === 'chat') scrollThread(); }
    };
    window.visualViewport.addEventListener('resize', fit);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rec) { cancelVoice(); toast('Илова ёпилгани учун ёзиш тўхтади.'); }
    } else if (conn && !loading) {
      refresh();
    }
  });
  window.addEventListener('online', () => { if (conn && loadError) refresh(); });

  /* ---------- Бошлаш ---------- */

  async function start() {
    const fromLink = readCode(location.hash);
    const other = fromLink && conn && (fromLink.u !== conn.u || fromLink.k !== conn.k);
    if (other) {
      go('home');
      renderPages();
      if (await ask('Бошқа кодга уланайми?', 'Очилган ҳаволада янги улаш коди бор. Уни фақат ўз жадвалингиздан олган бўлсангиз қабул қилинг.', 'Улаш')) {
        await connect(fromLink);
        return;
      }
      history.replaceState(null, '', makeLink());
    }
    if (!conn && fromLink) { await connect(fromLink); return; }
    if (!conn) { go('connect'); return; }
    go('home');
    await refresh();
    thread.filter((m) => m.resume).forEach((m) => { delete m.resume; send({ text: m.text }, m); });
  }

  // Илова очиқ турганда янги код ҳаволаси очилса, саҳифа ўзи янгиланмайди.
  window.addEventListener('hashchange', () => {
    const next = readCode(location.hash);
    if (next && (!conn || next.u !== conn.u || next.k !== conn.k)) location.reload();
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  start();
})();
