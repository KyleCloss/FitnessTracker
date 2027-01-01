(() => {
  'use strict';

  const KEY = 'yearpulse.v1';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['', 'M', '', 'W', '', 'F', ''];
  const ROTATION = ['Push A', 'Legs', 'Pull', 'Rest', 'Push B', 'Pull/Hams', 'Rest'];
  const WORKOUTS = ['Push A', 'Legs', 'Pull', 'Push B', 'Pull/Hams'];
  const $ = (id) => document.getElementById(id);

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayIndex = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / 86400000);
  const dateIndex = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return dayIndex(y, m, d);
  };
  const parseDate = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  };
  const todayStr = () => ymd(new Date());
  const fmt = (n) => Math.round(n).toLocaleString();
  const num = (v) => {
    if (v === '' || v == null) return 0;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const isGym = (e) => Boolean(e) && (WORKOUTS.includes(e.program) || (!e.program && num(e.gymMinutes) > 0));
  const isRest = (e) => Boolean(e) && e.program === 'Rest';
  const cardioLabel = (e) => (e && e.cardio ? String(e.cardio).trim() : '');
  const isCardio = (e) => Boolean(e) && (Boolean(cardioLabel(e)) || num(e.cardioMinutes) > 0);
  const isBjj = (e) => Boolean(e) && num(e.bjj) > 0;

  let state = load();
  let selectedDate = todayStr();
  let toastTimer = null;
  let undoAction = null;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          days: parsed.days && typeof parsed.days === 'object' ? parsed.days : {},
          year: Number(parsed.year) || new Date().getFullYear(),
          metric: ['steps', 'gym', 'cardio', 'bjj'].includes(parsed.metric) ? parsed.metric : 'steps',
          theme: parsed.theme === 'light' ? 'light' : 'dark',
          demo: Boolean(parsed.demo),
          lastBackup: parsed.lastBackup || null,
          backupSnooze: parsed.backupSnooze || null,
        };
      }
    } catch (err) {
      console.warn('Could not load saved data:', err);
    }
    const fresh = {
      days: makeDemoData(),
      year: new Date().getFullYear(),
      metric: 'steps',
      theme: 'dark',
      demo: true,
      lastBackup: null,
      backupSnooze: null,
    };
    save(fresh);
    return fresh;
  }

  function save(s = state) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch (err) { console.warn('Could not save data:', err); }
  }

  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const cleanNum = (v) => {
    const n = Number(String(v ?? '').trim());
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  // Accepts only recognized fields and valid dates so imported files can't corrupt the app
  function normalizeDays(input) {
    const out = {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
    for (const [date, raw] of Object.entries(input)) {
      if (!DATE_RE.test(date) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const e = {};
      const steps = cleanNum(raw.steps);
      const gymMinutes = cleanNum(raw.gymMinutes);
      const cardioMinutes = cleanNum(raw.cardioMinutes);
      const bjj = cleanNum(raw.bjj);
      const program = ROTATION.includes(raw.program) ? raw.program : '';
      const cardio = typeof raw.cardio === 'string' ? raw.cardio.trim().slice(0, 60) : '';
      if (steps) e.steps = steps;
      if (program) e.program = program;
      if (gymMinutes) e.gymMinutes = gymMinutes;
      if (cardio) e.cardio = cardio;
      if (cardioMinutes) e.cardioMinutes = cardioMinutes;
      if (bjj) e.bjj = bjj;
      if (Object.keys(e).length) out[date] = e;
    }
    return out;
  }

  // Deterministic sample data following the 7-day rotation across the current year
  function makeDemoData() {
    const days = {};
    const year = new Date().getFullYear();
    let seed = 20260101;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const cardioTypes = ['Walking', 'Running', 'Cycling', 'Swimming', 'Rowing', 'Stairmaster'];
    for (let d = new Date(year, 0, 1); d <= new Date(year, 11, 31); d.setDate(d.getDate() + 1)) {
      const dayOfYear = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(year, 0, 1)) / 86400000);
      const program = ROTATION[dayOfYear % 7];
      if (rand() < 0.09) continue; // unlogged day
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      const entry = { steps: Math.round((weekend ? 5000 : 7200) + rand() * 8000) };
      if (rand() > 0.06) {
        entry.program = program;
        if (program !== 'Rest') entry.gymMinutes = Math.round(40 + rand() * 40);
      }
      if (rand() < 0.5) {
        entry.cardio = cardioTypes[Math.floor(rand() * cardioTypes.length)];
        entry.cardioMinutes = Math.round(20 + rand() * 40);
      }
      if (rand() < 0.38) entry.bjj = rand() < 0.12 ? 2 : 1;
      days[ymd(d)] = entry;
    }
    return days;
  }

  function yearEntries(year) {
    const prefix = `${year}-`;
    return Object.entries(state.days)
      .filter(([date]) => date.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b));
  }

  function nextRotationSlot(date) {
    const earlier = Object.entries(state.days)
      .filter(([d, e]) => d < date && ROTATION.includes(e.program))
      .sort(([a], [b]) => b.localeCompare(a));
    if (!earlier.length) return { program: ROTATION[0], day: 1 };
    const idx = (ROTATION.indexOf(earlier[0][1].program) + 1) % ROTATION.length;
    return { program: ROTATION[idx], day: idx + 1 };
  }

  function yearStats(entries) {
    let steps = 0, stepsDays = 0, gymSessions = 0, gymMinutes = 0, cardioSessions = 0, cardioMinutes = 0;
    let restDays = 0, bjjSessions = 0, bjjDays = 0;
    const split = Object.fromEntries(WORKOUTS.map((w) => [w, 0]));
    const cardio = {};
    const activeDates = [];
    let bestDay = null;

    for (const [date, e] of entries) {
      const s = num(e.steps);
      steps += s;
      if (s > 0) stepsDays++;
      if (bestDay === null || s > bestDay.steps) bestDay = { date, steps: s };
      if (isGym(e)) {
        gymSessions++;
        gymMinutes += num(e.gymMinutes);
        if (WORKOUTS.includes(e.program)) split[e.program]++;
      }
      if (isCardio(e)) {
        cardioSessions++;
        cardioMinutes += num(e.cardioMinutes);
        const label = cardioLabel(e) || 'Cardio';
        cardio[label] = cardio[label] || { sessions: 0, minutes: 0 };
        cardio[label].sessions++;
        cardio[label].minutes += num(e.cardioMinutes);
      }
      if (isRest(e)) restDays++;
      if (isBjj(e)) { bjjSessions += num(e.bjj); bjjDays++; }
      if (s > 0 || isGym(e) || isCardio(e) || isBjj(e)) activeDates.push(date);
    }

    let longestStreak = 0, run = 0, prev = null;
    for (const date of activeDates) {
      const cur = dateIndex(date);
      run = prev !== null && cur - prev === 1 ? run + 1 : 1;
      longestStreak = Math.max(longestStreak, run);
      prev = cur;
    }

    return {
      steps, avgSteps: Math.round(steps / Math.max(1, stepsDays)),
      gymSessions, gymMinutes, split,
      cardioSessions, cardioMinutes, cardio,
      restDays, bjjSessions, bjjDays,
      activeDays: activeDates.length, longestStreak, bestDay,
    };
  }

  function toast(msg, onUndo) {
    const el = $('toast');
    $('toast-msg').textContent = msg;
    undoAction = typeof onUndo === 'function' ? onUndo : null;
    $('btn-undo').classList.toggle('hidden', !undoAction);
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), undoAction ? 6000 : 2600);
  }
  $('btn-undo').addEventListener('click', () => {
    const fn = undoAction;
    undoAction = null;
    $('toast').classList.add('hidden');
    if (fn) fn();
  });

  const snapshot = () => JSON.stringify({ days: state.days, demo: state.demo });
  function restore(snap) {
    const data = JSON.parse(snap);
    state.days = data.days;
    state.demo = Boolean(data.demo);
    save();
    renderAll();
    toast('Change undone');
  }

  function renderKpis(stats) {
    const cards = [
      { label: 'Total steps', value: fmt(stats.steps), sub: `${fmt(stats.avgSteps)} per logged day`, color: 'var(--accent)' },
      { label: 'Gym sessions', value: fmt(stats.gymSessions), sub: `${(stats.gymMinutes / 60).toFixed(1)} hours total`, color: 'var(--blue)' },
      { label: 'Cardio sessions', value: fmt(stats.cardioSessions), sub: `${(stats.cardioMinutes / 60).toFixed(1)} hours total`, color: '#f472b6' },
      { label: 'BJJ sessions', value: fmt(stats.bjjSessions), sub: `${fmt(stats.bjjDays)} ${stats.bjjDays === 1 ? 'training day' : 'training days'}`, color: '#fbbf24' },
      { label: 'Active days', value: fmt(stats.activeDays), sub: `Longest streak: ${stats.longestStreak} ${stats.longestStreak === 1 ? 'day' : 'days'}`, color: '#a78bfa' },
    ];
    $('kpis').innerHTML = cards.map((c) => `
      <div class="kpi" style="--kpi-color:${c.color}">
        <div class="kpi-label">${c.label}</div>
        <div class="kpi-value">${c.value}</div>
        <div class="kpi-sub">${c.sub}</div>
      </div>`).join('');
  }

  function renderBreakdown(stats) {
    $('breakdown-year').textContent = state.year;
    const maxSplit = Math.max(1, ...WORKOUTS.map((w) => stats.split[w]));
    const colors = ['var(--accent)', 'var(--blue)', '#fbbf24', '#a78bfa', '#f472b6'];
    const bars = WORKOUTS.map((w, i) => `
      <div class="split-row">
        <span>${w}</span>
        <div class="split-bar-bg"><div class="split-bar" style="width:${(stats.split[w] / maxSplit) * 100}%;background:${colors[i]}"></div></div>
        <span class="split-val">${fmt(stats.split[w])} sess.</span>
      </div>`).join('');
    const cardioEntries = Object.entries(stats.cardio).sort((a, b) => b[1].sessions - a[1].sessions).slice(0, 8);
    const maxCardio = Math.max(1, ...cardioEntries.map(([, c]) => c.sessions));
    const cardioBars = cardioEntries.length
      ? cardioEntries.map(([name, c], i) => `
          <div class="split-row" title="${escapeHtml(`${c.sessions} sessions · ${fmt(c.minutes)} min`)}">
            <span>${escapeHtml(name)}</span>
            <div class="split-bar-bg"><div class="split-bar" style="width:${(c.sessions / maxCardio) * 100}%;background:${colors[(i + 2) % colors.length]}"></div></div>
            <span class="split-val">${fmt(c.sessions)} sess.</span>
          </div>`).join('')
      : '<p class="muted">No cardio logged yet.</p>';
    const hrs = Math.floor(stats.gymMinutes / 60);
    const mins = stats.gymMinutes % 60;
    const cHrs = Math.floor(stats.cardioMinutes / 60);
    const cMins = stats.cardioMinutes % 60;
    const best = stats.bestDay && stats.bestDay.steps > 0
      ? `${stats.bestDay.date} (${fmt(stats.bestDay.steps)})` : '—';
    $('breakdown').innerHTML = `
      <div class="subhead">Gym split</div>
      ${bars}
      <div class="subhead">Cardio by activity</div>
      ${cardioBars}
      <div class="subhead">Year totals</div>
      <div class="stat-row"><span>Gym time</span><strong>${hrs}h ${mins}m</strong></div>
      <div class="stat-row"><span>Cardio time</span><strong>${cHrs}h ${cMins}m</strong></div>
      <div class="stat-row"><span>Rest days logged</span><strong>${fmt(stats.restDays)}</strong></div>
      <div class="stat-row"><span>BJJ sessions</span><strong>${fmt(stats.bjjSessions)} (${fmt(stats.bjjDays)} ${stats.bjjDays === 1 ? 'day' : 'days'})</strong></div>
      <div class="stat-row"><span>Avg steps / logged day</span><strong>${fmt(stats.avgSteps)}</strong></div>
      <div class="stat-row"><span>Best step day</span><strong>${best}</strong></div>
      <div class="stat-row"><span>Longest streak</span><strong>${fmt(stats.longestStreak)} ${stats.longestStreak === 1 ? 'day' : 'days'}</strong></div>`;
  }

  function heatLevel(entry, metric) {
    if (!entry) return 0;
    if (metric === 'gym') {
      if (!isGym(entry)) return 0;
      const m = num(entry.gymMinutes);
      return m >= 75 ? 4 : m >= 60 ? 3 : m >= 45 ? 2 : 1;
    }
    if (metric === 'cardio') {
      if (!isCardio(entry)) return 0;
      const m = num(entry.cardioMinutes);
      return m >= 60 ? 4 : m >= 40 ? 3 : m >= 20 ? 2 : 1;
    }
    if (metric === 'bjj') return Math.min(4, num(entry.bjj));
    const s = num(entry.steps);
    if (s === 0) return 0;
    return s < 4000 ? 1 : s < 7500 ? 2 : s < 11000 ? 3 : 4;
  }

  function renderHeatmap() {
    const year = state.year;
    const metric = state.metric;
    const today = todayStr();
    const start = new Date(year, 0, 1);
    const startDow = start.getDay();
    const totalDays = dayIndex(year, 12, 31) - dayIndex(year, 1, 1) + 1;

    const captions = {
      steps: 'Daily steps for the year — darker means more steps',
      gym: 'Gym sessions for the year — darker means longer workouts',
      cardio: 'Cardio sessions for the year — darker means longer sessions',
      bjj: 'BJJ sessions for the year — darker means more classes',
    };
    $('heatmap-caption').textContent = captions[metric];
    $('legend-scale').innerHTML = [0, 1, 2, 3, 4]
      .map((i) => `<i style="background:var(--heat-${i})"></i>`).join('');

    let html = '<div class="heatmap-months">';
    for (let m = 0; m < 12; m++) {
      const firstWeek = Math.floor((startDow + dayIndex(year, m + 1, 1) - dayIndex(year, 1, 1)) / 7);
      html += `<span style="position:absolute;left:${firstWeek * 16}px">${MONTHS[m]}</span>`;
    }
    html += '</div><div class="heatmap-body"><div class="heatmap-weekdays">';
    html += WEEKDAYS.map((w) => `<span>${w}</span>`).join('');
    html += '</div><div class="heatmap-grid">';
    html += '<i></i>'.repeat(startDow);

    const cursor = new Date(start);
    for (let i = 0; i < totalDays; i++, cursor.setDate(cursor.getDate() + 1)) {
      const date = ymd(cursor);
      const entry = state.days[date];
      const level = heatLevel(entry, metric);
      const cls = [
        'hm-cell',
        date === selectedDate ? 'selected' : '',
        date === today ? 'today' : '',
        date > today ? 'future' : '',
      ].filter(Boolean).join(' ');
      const parts = [];
      if (num(entry && entry.steps)) parts.push(`${fmt(num(entry.steps))} steps`);
      if (entry && entry.program) parts.push(entry.program === 'Rest' ? 'Rest' : `${entry.program}${num(entry.gymMinutes) ? ' ' + fmt(num(entry.gymMinutes)) + ' min' : ''}`);
      if (isCardio(entry)) parts.push(`${cardioLabel(entry) || 'Cardio'}${num(entry.cardioMinutes) ? ' ' + fmt(num(entry.cardioMinutes)) + ' min' : ''}`);
      if (isBjj(entry)) parts.push(`BJJ ×${num(entry.bjj)}`);
      const tip = `${cursor.toDateString()}: ${parts.length ? parts.join(' · ') : 'No entry'}`;
      const attrs = ` tabindex="0" role="button" aria-label="${escapeHtml(tip)}"${date > today ? ' aria-disabled="true"' : ''}`;
      html += `<div class="${cls}" style="background:var(--heat-${level})" data-date="${date}" data-tip="${escapeHtml(tip)}"${attrs}></div>`;
    }
    html += '</div></div>';
    $('heatmap').innerHTML = html;
  }

  function renderMonthlyTable() {
    const totals = Array.from({ length: 12 }, () => ({ steps: 0, gym: 0, cardio: 0, bjj: 0 }));
    for (const [date, e] of yearEntries(state.year)) {
      const t = totals[Number(date.slice(5, 7)) - 1];
      t.steps += num(e.steps);
      if (isGym(e)) t.gym++;
      if (isCardio(e)) t.cardio++;
      t.bjj += num(e.bjj);
    }
    $('monthly-table').querySelector('tbody').innerHTML = totals.map((t, m) => `
      <tr class="clickable-row" data-month="${m + 1}">
        <td>${MONTHS[m]}</td>
        <td>${t.steps ? fmt(t.steps) : '—'}</td>
        <td>${t.gym || '—'}</td>
        <td>${t.cardio || '—'}</td>
        <td>${t.bjj || '—'}</td>
      </tr>`).join('');
  }

  function renderEntriesTable() {
    const entries = yearEntries(state.year).reverse().slice(0, 30);
    $('entries-empty').classList.toggle('hidden', entries.length > 0);
    $('entries-table').querySelector('tbody').innerHTML = entries.map(([date, e]) => `
      <tr class="clickable-row" data-date="${date}">
        <td>${date}</td>
        <td>${num(e.steps) ? fmt(num(e.steps)) : '—'}</td>
        <td>${e.program || '—'}</td>
        <td>${num(e.gymMinutes) ? fmt(num(e.gymMinutes)) : '—'}</td>
        <td>${escapeHtml(cardioLabel(e) || (isCardio(e) ? 'Cardio' : '')) || '—'}</td>
        <td>${num(e.cardioMinutes) ? fmt(num(e.cardioMinutes)) : '—'}</td>
        <td>${num(e.bjj) || '—'}</td>
      </tr>`).join('');
    $('footer-stats').textContent = `${Object.keys(state.days).length} days saved`;
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function updateRotationHint(date) {
    const next = nextRotationSlot(date);
    $('rotation-hint').innerHTML = `
      <span>Next in your 7-day rotation: <strong>${next.program}</strong> (day ${next.day} of 7)</span>
      <button class="btn btn-sm btn-ghost" id="btn-use-rotation" type="button">Use ${next.program}</button>`;
  }

  function loadDay(date) {
    selectedDate = date;
    const e = state.days[date] || {};
    $('f-date').value = date;
    $('f-steps').value = e.steps ?? '';
    $('f-program').value = e.program || '';
    $('f-gym').value = e.gymMinutes ?? '';
    $('f-cardio').value = e.cardio || '';
    $('f-cardio-min').value = e.cardioMinutes ?? '';
    $('f-bjj').value = e.bjj ?? '';
    const title = parseDate(date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    $('form-heading').textContent = `Log: ${title}`;
    $('btn-delete').classList.toggle('hidden', !state.days[date]);
    updateRotationHint(date);
    renderHeatmap();
  }

  function recentDefaults() {
    const d = {};
    const keys = ['steps', 'gymMinutes', 'cardio', 'cardioMinutes', 'bjj'];
    for (const [, e] of Object.entries(state.days).sort((a, b) => b[0].localeCompare(a[0]))) {
      for (const k of keys) if (d[k] == null && e[k]) d[k] = e[k];
      if (keys.every((k) => d[k] != null)) break;
    }
    return d;
  }

  function updatePlaceholders() {
    const d = recentDefaults();
    $('f-steps').placeholder = d.steps ? fmt(d.steps) : '8000';
    $('f-gym').placeholder = d.gymMinutes ? fmt(d.gymMinutes) : '45';
    $('f-cardio').placeholder = d.cardio || 'Running, Cycling...';
    $('f-cardio-min').placeholder = d.cardioMinutes ? fmt(d.cardioMinutes) : '30';
    $('f-bjj').placeholder = d.bjj ? fmt(d.bjj) : '0';
  }

  function renderQuickBar() {
    const today = todayStr();
    $('quick-date').textContent = `Today · ${parseDate(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`;
    const e = state.days[today];
    if (e) {
      const parts = [];
      if (e.program) parts.push(e.program);
      if (num(e.steps)) parts.push(`${fmt(num(e.steps))} steps`);
      if (isCardio(e)) parts.push(cardioLabel(e) || 'Cardio');
      if (isBjj(e)) parts.push(`BJJ ×${num(e.bjj)}`);
      $('quick-suggestion').textContent = parts.length ? `Logged today: ${parts.join(' · ')}` : 'Today has an empty entry';
    } else {
      const next = nextRotationSlot(today);
      $('quick-suggestion').textContent = `Suggested workout: ${next.program} (day ${next.day} of 7)`;
    }
  }

  function renderAll() {
    document.documentElement.dataset.theme = state.theme;
    $('btn-theme').textContent = state.theme === 'dark' ? '\u263D' : '\u2600';
    $('year-label').textContent = state.year;
    $('overview-year').textContent = state.year;
    $('heatmap-metric').value = state.metric;
    $('f-date').max = todayStr();
    $('demo-banner').classList.toggle('hidden', !state.demo || Object.keys(state.days).length === 0);
    updateBackupBanner();
    const stats = yearStats(yearEntries(state.year));
    renderKpis(stats);
    renderBreakdown(stats);
    renderMonthlyTable();
    renderEntriesTable();
    updatePlaceholders();
    renderQuickBar();
    loadDay(selectedDate);
  }

  // Events
  $('year-prev').addEventListener('click', () => { state.year--; save(); renderAll(); });
  $('year-next').addEventListener('click', () => { state.year++; save(); renderAll(); });
  $('btn-today').addEventListener('click', () => {
    state.year = new Date().getFullYear();
    save();
    loadDay(todayStr());
    renderAll();
  });
  $('btn-theme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    save();
    document.documentElement.dataset.theme = state.theme;
    $('btn-theme').textContent = state.theme === 'dark' ? '\u263D' : '\u2600';
  });
  $('heatmap-metric').addEventListener('change', (e) => {
    state.metric = e.target.value;
    save();
    renderHeatmap();
  });

  $('f-date').addEventListener('change', (e) => {
    if (e.target.value) loadDay(e.target.value);
  });

  $('btn-quick-fill').addEventListener('click', () => {
    const today = todayStr();
    const year = new Date().getFullYear();
    if (state.year !== year) { state.year = year; save(); renderAll(); }
    if (state.days[today]) {
      loadDay(today);
      $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('f-steps').focus({ preventScroll: true });
      toast("Today's entry loaded — edit and save");
      return;
    }
    const next = nextRotationSlot(today);
    const defaults = recentDefaults();
    selectedDate = today;
    $('f-date').value = today;
    $('f-steps').value = '';
    $('f-program').value = next.program;
    $('f-gym').value = next.program === 'Rest' ? '' : (defaults.gymMinutes ?? '');
    $('f-cardio').value = '';
    $('f-cardio-min').value = '';
    $('f-bjj').value = '';
    $('form-heading').textContent = `Log: ${parseDate(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`;
    $('btn-delete').classList.add('hidden');
    updateRotationHint(today);
    renderQuickBar();
    renderHeatmap();
    $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('f-steps').focus({ preventScroll: true });
    toast(`Filled for today (${next.program}) — add steps and save`);
  });

  $('btn-quick-bjj').addEventListener('click', () => {
    const today = todayStr();
    const snap = snapshot();
    const entry = { ...(state.days[today] || {}) };
    entry.bjj = num(entry.bjj) + 1;
    state.days[today] = entry;
    state.year = new Date().getFullYear();
    save();
    renderAll();
    toast(`BJJ logged for today (${entry.bjj})`, () => restore(snap));
  });

  $('btn-quick-yesterday').addEventListener('click', () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yesterday = ymd(d);
    state.year = d.getFullYear();
    save();
    renderAll();
    loadDay(yesterday);
    $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('f-steps').focus({ preventScroll: true });
  });

  $('rotation-hint').addEventListener('click', (e) => {
    if (!e.target.closest('#btn-use-rotation')) return;
    const next = nextRotationSlot($('f-date').value);
    $('f-program').value = next.program;
    $('f-program').focus();
  });

  function saveDay(e) {
    if (e) e.preventDefault();
    const date = $('f-date').value;
    if (!date) return;
    const entry = {};
    const steps = num($('f-steps').value);
    const program = $('f-program').value;
    const gymMinutes = num($('f-gym').value);
    const cardio = $('f-cardio').value.trim();
    const cardioMinutes = num($('f-cardio-min').value);
    const bjj = num($('f-bjj').value);
    if (steps) entry.steps = steps;
    if (program) entry.program = program;
    if (gymMinutes) entry.gymMinutes = gymMinutes;
    if (cardio) entry.cardio = cardio;
    if (cardioMinutes) entry.cardioMinutes = cardioMinutes;
    if (bjj) entry.bjj = bjj;
    if (!Object.keys(entry).length) {
      toast('Enter at least one value to save');
      return;
    }
    state.days[date] = entry;
    state.year = Number(date.slice(0, 4));
    save();
    loadDay(date);
    renderAll();
    toast(`Saved ${date}`);
  }
  $('day-form').addEventListener('submit', saveDay);
  $('day-form').querySelector('button[type="submit"]').addEventListener('click', saveDay);

  async function deleteDay() {
    if (state.days[selectedDate] && !await ask(`Delete the entry for ${selectedDate}?`, {
      title: 'Delete entry', confirmLabel: 'Delete', danger: true,
    })) return;
    const snap = snapshot();
    delete state.days[selectedDate];
    save();
    renderAll();
    toast('Entry removed', () => restore(snap));
  }
  $('btn-delete').addEventListener('click', deleteDay);

  $('heatmap').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-date]');
    if (!cell || cell.classList.contains('future')) return;
    if (lastPointerType === 'touch') {
      showTooltip(cell, true);
      return;
    }
    loadDay(cell.dataset.date);
    $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('heatmap').addEventListener('keydown', (e) => {
    const cell = e.target.closest('.hm-cell');
    if (!cell) return;
    const cells = [...$('heatmap').querySelectorAll('.hm-cell')];
    const i = cells.indexOf(cell);
    let next;
    if (e.key === 'ArrowLeft') next = i - 1;
    else if (e.key === 'ArrowRight') next = i + 1;
    else if (e.key === 'ArrowUp') next = i - 7;
    else if (e.key === 'ArrowDown') next = i + 7;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (cell.classList.contains('future')) return;
      loadDay(cell.dataset.date);
      $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    } else return;
    e.preventDefault();
    const target = cells[next];
    if (target) target.focus();
  });
  $('heatmap').addEventListener('focusin', (e) => {
    const cell = e.target.closest('.hm-cell');
    if (cell) showTooltip(cell, false);
  });
  $('heatmap').addEventListener('focusout', hideTooltip);
  $('entries-table').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-date]');
    if (!row) return;
    loadDay(row.dataset.date);
    $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  $('monthly-table').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-month]');
    if (!row) return;
    const prefix = `${state.year}-${pad(row.dataset.month)}-`;
    const match = yearEntries(state.year).find(([d]) => d.startsWith(prefix));
    loadDay(match ? match[0] : `${state.year}-${pad(row.dataset.month)}-01`);
    $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // Tooltips (hover on desktop, tap-to-inspect on touch)
  const tooltip = $('tooltip');
  let tapTipTimer = null;
  let tipDate = null;
  let lastPointerType = 'mouse';

  function hideTooltip() {
    tooltip.classList.add('hidden');
    tooltip.classList.remove('interactive');
    $('tooltip-action').classList.add('hidden');
    clearTimeout(tapTipTimer);
    tipDate = null;
  }
  function showTooltip(target, interactive) {
    const text = target.dataset.tip;
    $('tooltip-text').textContent = text;
    const rect = target.getBoundingClientRect();
    const half = interactive ? 110 : 120;
    tooltip.style.left = `${Math.max(half, Math.min(window.innerWidth - half, rect.left + rect.width / 2))}px`;
    tooltip.style.top = `${Math.max(60, rect.top)}px`;
    tooltip.classList.toggle('interactive', interactive);
    $('tooltip-action').classList.toggle('hidden', !interactive);
    tipDate = interactive ? target.dataset.date : null;
    tooltip.classList.remove('hidden');
    clearTimeout(tapTipTimer);
    if (interactive) tapTipTimer = setTimeout(hideTooltip, 6000);
  }

  document.addEventListener('pointerdown', (e) => {
    lastPointerType = e.pointerType || 'mouse';
    if (tooltip.classList.contains('interactive') && !e.target.closest('#tooltip') && !e.target.closest('.hm-cell')) hideTooltip();
  });
  document.addEventListener('mousemove', (e) => {
    if (tooltip.classList.contains('interactive')) return;
    const target = e.target.closest('[data-tip]');
    if (!target) { hideTooltip(); return; }
    showTooltip(target, false);
    tooltip.style.left = `${e.clientX}px`;
    tooltip.style.top = `${e.clientY}px`;
  });
  document.addEventListener('mouseleave', hideTooltip);
  window.addEventListener('scroll', () => {
    if (tooltip.classList.contains('interactive')) hideTooltip();
  }, { passive: true });
  $('tooltip-action').addEventListener('click', () => {
    const date = tipDate;
    hideTooltip();
    if (date) {
      loadDay(date);
      $('day-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  // In-app confirmations instead of browser confirm()
  const confirmModal = $('confirm-modal');
  let confirmResolve = null;
  function ask(message, { title = 'Are you sure?', confirmLabel = 'Confirm', danger = false } = {}) {
    return new Promise((resolve) => {
      $('confirm-title').textContent = title;
      $('confirm-message').textContent = message;
      const ok = $('btn-confirm-ok');
      ok.textContent = confirmLabel;
      ok.className = danger ? 'btn btn-danger' : 'btn btn-primary';
      confirmResolve = resolve;
      confirmModal.classList.remove('hidden');
      ok.focus();
    });
  }
  function closeConfirm(result) {
    confirmModal.classList.add('hidden');
    const resolve = confirmResolve;
    confirmResolve = null;
    if (resolve) resolve(result);
  }
  $('btn-confirm-ok').addEventListener('click', () => closeConfirm(true));
  $('btn-confirm-cancel').addEventListener('click', () => closeConfirm(false));
  confirmModal.addEventListener('click', (e) => {
    if (e.target === confirmModal) closeConfirm(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!confirmModal.classList.contains('hidden')) closeConfirm(false);
    else if (!$('import-modal').classList.contains('hidden')) closeImportModal();
    else if (tooltip.classList.contains('interactive')) hideTooltip();
  });

  // Data management & backups
  const CSV_HEADER = ['Date', 'Steps', 'Gym Workout', 'Gym Minutes', 'Cardio', 'Cardio Minutes', 'BJJ Sessions'];
  let pendingImport = null;

  function daysSince(iso) {
    if (!iso) return Infinity;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) ? (Date.now() - t) / 86400000 : Infinity;
  }
  function updateBackupBanner() {
    const show = !state.demo && Object.keys(state.days).length >= 7
      && daysSince(state.lastBackup) >= 30 && daysSince(state.backupSnooze) >= 7;
    $('backup-banner').classList.toggle('hidden', !show);
  }
  async function download(text, filename, mime) {
    const file = new File([text], filename, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      } catch (err) {
        if (err && err.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
    return 'downloaded';
  }
  function markBackedUp() {
    state.lastBackup = new Date().toISOString();
    save();
    updateBackupBanner();
  }
  const csvCell = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  async function exportJson() {
    const payload = { version: 1, exported: new Date().toISOString(), days: state.days };
    const result = await download(JSON.stringify(payload, null, 2), `yearpulse-${todayStr()}.json`, 'application/json');
    if (result === 'cancelled') return;
    markBackedUp();
    toast(result === 'shared' ? 'JSON backup shared' : 'JSON backup downloaded');
  }
  async function exportCsv() {
    const rows = [CSV_HEADER.join(',')];
    for (const [date, e] of Object.entries(state.days).sort(([a], [b]) => a.localeCompare(b))) {
      rows.push([date, e.steps ?? '', e.program ?? '', e.gymMinutes ?? '', e.cardio ?? '', e.cardioMinutes ?? '', e.bjj ?? ''].map(csvCell).join(','));
    }
    const result = await download('\uFEFF' + rows.join('\r\n') + '\r\n', `yearpulse-${todayStr()}.csv`, 'text/csv;charset=utf-8');
    if (result === 'cancelled') return;
    markBackedUp();
    toast(result === 'shared' ? 'CSV export shared' : 'CSV export downloaded');
  }
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const s = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"') {
          if (s[i + 1] === '"') { cell += '"'; i++; }
          else quoted = false;
        } else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\r' || c === '\n') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some((v) => v.trim() !== '')) rows.push(row);
        row = [];
      } else cell += c;
    }
    if (cell !== '' || row.length) {
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
    }
    return rows;
  }
  function csvToDays(text) {
    const rows = parseCsv(text);
    if (!rows.length) return {};
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const col = (name) => header.findIndex((h) => h.includes(name));
    const iDate = col('date'), iSteps = col('steps'), iProg = col('gym workout'), iGymMin = col('gym minutes');
    const iCardio = col('cardio'), iCardioMin = col('cardio minutes'), iBjj = col('bjj');
    if (iDate < 0) return {};
    const days = {};
    for (const row of rows.slice(1)) {
      const date = (row[iDate] || '').trim();
      if (!DATE_RE.test(date)) continue;
      days[date] = {
        steps: cleanNum(row[iSteps]),
        program: (row[iProg] || '').trim(),
        gymMinutes: cleanNum(row[iGymMin]),
        cardio: (row[iCardio] || '').trim(),
        cardioMinutes: cleanNum(row[iCardioMin]),
        bjj: cleanNum(row[iBjj]),
      };
    }
    return days;
  }

  $('btn-start-fresh').addEventListener('click', async () => {
    if (!await ask('Remove the sample data and start with an empty tracker?', {
      title: 'Start fresh', confirmLabel: 'Start fresh',
    })) return;
    const snap = snapshot();
    state.days = {};
    state.demo = false;
    save();
    renderAll();
    toast('Ready for your own data', () => restore(snap));
  });
  $('btn-export').addEventListener('click', exportJson);
  $('btn-export-csv').addEventListener('click', exportCsv);
  $('btn-backup-now').addEventListener('click', exportJson);
  $('btn-backup-later').addEventListener('click', () => {
    state.backupSnooze = new Date().toISOString();
    save();
    updateBackupBanner();
    toast('Reminder snoozed for 7 days');
  });

  function closeImportModal() {
    pendingImport = null;
    $('import-modal').classList.add('hidden');
  }
  function applyImport(merge) {
    if (!pendingImport) return;
    const snap = snapshot();
    const count = Object.keys(pendingImport.days).length;
    state.days = merge ? { ...state.days, ...pendingImport.days } : pendingImport.days;
    state.demo = false;
    save();
    closeImportModal();
    renderAll();
    toast(`${merge ? 'Merged' : 'Imported'} ${count} days`, () => restore(snap));
  }
  $('btn-import-merge').addEventListener('click', () => applyImport(true));
  $('btn-import-replace').addEventListener('click', () => applyImport(false));
  $('btn-import-cancel').addEventListener('click', closeImportModal);
  $('import-modal').addEventListener('click', (e) => {
    if (e.target === $('import-modal')) closeImportModal();
  });

  $('btn-import').addEventListener('click', () => $('file-import').click());
  $('file-import').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const isCsv = file.name.toLowerCase().endsWith('.csv') || /^date,/i.test(text.replace(/^\uFEFF/, '').trim());
        let rawDays;
        if (isCsv) {
          rawDays = csvToDays(text);
        } else {
          const parsed = JSON.parse(text);
          rawDays = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed.days && typeof parsed.days === 'object' ? parsed.days : parsed)
            : null;
        }
        const clean = normalizeDays(rawDays);
        if (!Object.keys(clean).length) throw new Error('No valid days found');
        pendingImport = { days: clean };
        $('import-message').textContent = `${Object.keys(clean).length} valid days found in ${file.name}. Merge adds and updates matching dates (incoming wins); Replace all discards your current entries first.`;
        $('import-modal').classList.remove('hidden');
      } catch (err) {
        toast('Could not read that backup');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  });
  $('btn-clear').addEventListener('click', async () => {
    if (!await ask('Delete ALL saved days? You can undo this right after, but download a backup first if you want to keep a copy.', {
      title: 'Delete all data', confirmLabel: 'Delete all', danger: true,
    })) return;
    const snap = snapshot();
    state.days = {};
    state.demo = false;
    save();
    renderAll();
    toast('All data cleared', () => restore(snap));
  });

  // PWA: offline app shell, durable storage, and Android install button
  const secureOrigin = location.protocol === 'https:'
    || (location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname));
  if ('serviceWorker' in navigator && secureOrigin) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker registration failed:', err));
    });
  }
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  (() => {
    const btn = $('btn-install');
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (standalone) return;
    let deferred = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferred = e;
      btn.classList.remove('hidden');
    });
    btn.addEventListener('click', async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      btn.classList.add('hidden');
    });
    window.addEventListener('appinstalled', () => {
      deferred = null;
      btn.classList.add('hidden');
    });
  })();

  renderAll();
})();
