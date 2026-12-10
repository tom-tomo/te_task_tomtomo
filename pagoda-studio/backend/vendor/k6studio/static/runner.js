/* KLA6 — Collection Runner (functional + performance) and run reports */
'use strict';

const PROFILE_INFO = {
  fixed: 'Fixed: the same number of virtual users run for the whole duration.',
  ramp: 'Ramp up: starts with an initial load and increases to the maximum VUs over the ramp-up time, then holds.',
  spike: 'Spike: holds a base load, then quickly spikes to the maximum VUs in the middle of the test and back down.',
  peak: 'Peak: ramps up from a base load to the maximum, holds the peak, then ramps back down.',
};
const UNIT_SECS = { s: 1, m: 60, h: 3600 };

const ASSUMED_REQ_SECS = 1.0; // mirrors generator.ASSUMED_REQ_SECS
function isRps(cfg) { return cfg.type !== 'functional' && cfg.loadModel === 'rps'; }
/** Peak of the load curve: VUs, or req/s in RPS mode. Mirrors generator.peak_of() */
function peakOf(cfg) { return isRps(cfg) ? Math.max(0.01, parseFloat(cfg.rps) || 1) : Math.max(1, cfg.vus | 0); }
function unitOf(cfg) { return isRps(cfg) ? ' req/s' : ' VUs'; }
function baseVusOf(cfg) {
  const mx = peakOf(cfg), v = isRps(cfg) ? cfg.baseRps : cfg.baseVus, f = cfg.profile === 'ramp' ? 4 : 10;
  if (v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && isNaN(v))) return Math.max(0, isRps(cfg) ? parseFloat(v) || 0 : parseInt(v, 10) || 0);
  return isRps(cfg) ? Math.max(Math.min(1, mx), Math.round(mx / f * 100) / 100) : Math.max(1, Math.floor(mx / f));
}
/** Mirrors generator.auto_max_vus() */
function autoMaxVus(cfg) {
  const n = Math.max(1, (cfg.requestIds || []).length);
  return Math.max(10, Math.ceil(peakOf(cfg) / n * (n * ASSUMED_REQ_SECS + (cfg.thinkTimeMs || 0) / 1000) * 1.5));
}
function maxVusOf(cfg) { return cfg.maxVus ? Math.max(1, cfg.maxVus | 0) : autoMaxVus(cfg); }
function rampSecsOf(cfg) {
  const total = Math.max(1, cfg.durationSec | 0);
  if (cfg.rampUpSec === null || cfg.rampUpSec === undefined || cfg.rampUpSec === '') return Math.max(1, Math.floor(total / 4));
  return Math.max(1, Math.min(parseInt(cfg.rampUpSec, 10) || 1, total));
}
/** Mirrors generator.profile_points() */
function profilePoints(cfg) {
  const total = Math.max(1, cfg.durationSec | 0), mx = peakOf(cfg);
  const b = Math.min(baseVusOf(cfg), mx);
  if (cfg.profile === 'ramp') return [[0, b], [rampSecsOf(cfg), mx], [total, mx]];
  if (cfg.profile === 'spike') return [[0, b], [total * 0.4, b], [total * 0.5, mx], [total * 0.6, b], [total, b]];
  if (cfg.profile === 'peak') return [[0, b], [total * 0.2, mx], [total * 0.8, mx], [total, b]];
  return [[0, mx], [total, mx]];
}
function durLabel(sec) {
  if (sec % 3600 === 0) return sec / 3600 + ' hour' + (sec === 3600 ? '' : 's');
  if (sec % 60 === 0) return sec / 60 + ' min' + (sec === 60 ? '' : 's');
  return sec + ' secs';
}
function profileSentence(cfg) {
  const d = durLabel(cfg.durationSec), mx = cfg.vus, b = baseVusOf(cfg);
  if (isRps(cfg)) {
    const r = peakOf(cfg), n = Math.max(1, (cfg.requestIds || []).length);
    const it = `Each iteration runs all ${n} selected request${n > 1 ? 's' : ''} in order, so ${fmtRate(r)} req/s ≈ ${fmtRate(r / n)} iterations/s. Up to ${maxVusOf(cfg).toLocaleString()} virtual users are used to keep the rate even when the API slows down.`;
    if (cfg.profile === 'ramp') return `Starts at ${fmtRate(b)} req/s, ramps up to ${fmtRate(r)} req/s over ${durLabel(rampSecsOf(cfg))}, and holds for the remaining time (${d} total). ${it}`;
    if (cfg.profile === 'spike') return `Holds ${fmtRate(b)} req/s, spiking to ${fmtRate(r)} req/s in the middle of the ${d} test. ${it}`;
    if (cfg.profile === 'peak') return `Ramps from ${fmtRate(b)} to ${fmtRate(r)} req/s, holds the peak, and ramps down over ${d}. ${it}`;
    return `A constant ${fmtRate(r)} requests per second for ${d}. ${it}`;
  }
  if (cfg.profile === 'ramp') return `Starts with ${b} virtual users, ramps up to ${mx} over ${durLabel(rampSecsOf(cfg))}, and holds for the remaining time (${d} total), each executing all requests sequentially.`;
  if (cfg.profile === 'spike') return `${b} virtual users run at base load, spiking to ${mx} in the middle of the ${d} test, each executing all requests sequentially.`;
  if (cfg.profile === 'peak') return `Ramps from ${b} to ${mx} virtual users, holds the peak, and ramps down over ${d}, each executing all requests sequentially.`;
  return `${mx} virtual users run for ${d}, each executing all requests sequentially.`;
}
/** "20 VUs" or "1,500 req/s" — used in run headers and lists. */
function loadLabel(cfg) { cfg = cfg || {}; return isRps(cfg) ? fmtRate(peakOf(cfg)) + ' req/s' : (cfg.vus || '') + ' VUs'; }
App.loadLabel = loadLabel;
/** A run still in progress: queued, preparing load generators, or running. */
function isLive(st) { return st === 'running' || st === 'queued' || st === 'preparing'; }
function fmtRate(v) { return (Math.round(v * 100) / 100).toLocaleString(); }
function shq(s) { return '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"'; }

/** Setup / teardown request results (shared by run view; report.py has its own copy). */
function phaseTable(phases, m) {
  phases = phases || [];
  const want = ((m && m.setup) || []).length + ((m && m.teardown) || []).length;
  if (!phases.length && !want) return '';
  const rows = phases.map((p) => {
    const tests = (p.tests || []).filter((x) => !x.skipped);
    const nf = tests.filter((x) => !x.passed).length;
    const ok = p.status >= 200 && p.status < 400 && !p.error && !nf && !(p.scriptErrors || []).length;
    return `<tr><td class="l"><span class="badge ${ok ? 'pass' : 'fail'}">${p.phase === 'setup' ? 'SETUP' : 'TEARDOWN'}</span></td>
      <td class="l"><span class="method m-${p.method}">${p.method}</span>${esc(p.name)}</td><td class="l">${p.status || 'ERR'}</td><td>${fmt(p.time)} ms</td>
      <td class="l">${tests.length ? `${tests.length - nf}/${tests.length} passed` : '–'}</td>
      <td class="l" style="color:var(--red)">${esc(p.error || (p.scriptErrors || [])[0] || tests.filter((x) => !x.passed).map((x) => x.name).join(', '))}</td></tr>`;
  }).join('');
  return `<div class="details-head"><h3>Setup &amp; Teardown</h3><span class="hint">Runs once, not counted in the load metrics</span></div>
    <div class="table-wrap"><table class="dtable phase-tbl"><tr><th class="l">Phase</th><th class="l">Request</th><th class="l">Status</th><th>Time</th><th class="l">Tests</th><th class="l">Error</th></tr>
    ${rows || `<tr><td class="l muted" colspan="6">${m && m.status === 'running' ? 'Waiting for results…' : 'No results recorded.'}</td></tr>`}</table></div>`;
}

// ===================================================== CAPACITY CALCULATOR ==
/** Turns daily active users into a target request rate, VU pool and number of load generators. */
App.capacityCalculator = function (t, onApply) {
  const CALC_FIELDS = [
    ['dau', 'Daily active users', 3000000, '', 'Unique users per day (DAU), e.g. from product analytics.'],
    ['reqPerUser', 'API requests per user per day', 10, 'req', 'Average number of API calls one active user triggers in a day. Best taken from access logs / APM: total requests ÷ DAU.'],
    ['peakShare', 'Traffic in the busiest hour', 10, '%', 'Share of the whole day\'s requests that arrive in the peak hour. Flat 24h traffic = 4.2%; typical business apps 8–15%; check your hourly traffic chart.'],
    ['headroom', 'Headroom', 1.5, '×', 'Multiplier on top of the peak hour for bursts within the hour, growth and promotions. 1.5–3× is common.'],
    ['sessionMin', 'Average session length', 5, 'min', 'How long one user stays active in a visit. Only used to estimate concurrent users.'],
    ['respMs', 'Expected response time', 500, 'ms', 'Average response time of the API under load. Used to size the VU pool: VUs ≈ req/s × response time.'],
    ['capPerGen', 'Capacity per load generator', 2000, 'req/s', 'Requests per second one machine running k6 can sustain for this collection below ~80% CPU. Calibrate it with a test run (for example against the mock): the run summary shows the estimate.'],
  ];
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('k6s.capcalc') || '{}') || {}; } catch (e) { saved = {}; }
  let measured = null;
  try { measured = JSON.parse(localStorage.getItem('k6s.genCapacity') || 'null'); } catch (e) { measured = null; }
  const v = {};
  CALC_FIELDS.forEach((f) => { v[f[0]] = saved[f[0]] !== undefined && saved[f[0]] !== '' ? saved[f[0]] : f[2]; });
  if (saved.capPerGen === undefined && measured && measured.rps) v.capPerGen = measured.rps;
  const nReq = Math.max(1, (t ? App.views.runner.buildConfig(t).requestIds.length : 1));
  const num = (x) => Math.max(0, parseFloat(String(x).replace(/[, _]/g, '')) || 0);
  const compute = () => {
    const dau = num(v.dau), rpu = num(v.reqPerUser), share = num(v.peakShare) / 100, hr = Math.max(1, num(v.headroom) || 1);
    const daily = dau * rpu, avg = daily / 86400, peak = daily * share / 3600, target = peak * hr;
    const concurrent = dau * share * (num(v.sessionMin) / 60) * hr;
    const vus = Math.ceil(target * num(v.respMs) / 1000);
    const gens = num(v.capPerGen) ? Math.max(1, Math.ceil(target / num(v.capPerGen))) : 0;
    return { daily, avg, peak, target: Math.ceil(target), concurrent: Math.ceil(concurrent), vus, gens, iters: target / nReq };
  };
  const fmtN = (x, d) => (Math.round(x * Math.pow(10, d || 0)) / Math.pow(10, d || 0)).toLocaleString();
  const body = `<div class="calc">
    <div class="calc-in">${CALC_FIELDS.map((f) => `<div class="field"><label>${f[1]} <i class="info" data-tip="${esc(f[4])}">i</i></label>
      ${f[3] ? `<div class="input-suffix"><input type="text" inputmode="decimal" data-cf="${f[0]}" value="${esc(v[f[0]])}"><span class="suffix">${f[3]}</span></div>` : `<input type="text" inputmode="decimal" data-cf="${f[0]}" value="${esc(Number(num(v[f[0]])).toLocaleString())}">`}</div>`).join('')}
      ${measured && measured.rps ? `<p class="hint">Measured in run #${esc(measured.run)} (${esc(measured.coll)}): about ${fmtN(measured.rps)} req/s per machine.</p>` : ''}
    </div>
    <div class="calc-out" id="calc-out"></div></div>`;
  let md;
  const draw = () => {
    const r = compute();
    $('#calc-out', md.body).innerHTML = `
      <div class="calc-big"><div class="l">Target load</div><div class="v">${fmtN(r.target)} <span>req/s</span></div>
        <div class="muted">≈ ${fmtN(r.iters, 1)} iterations/s of the ${nReq} selected request${nReq > 1 ? 's' : ''}</div></div>
      <table class="dtable calc-tbl">
        <tr><td class="l">Requests per day</td><td>${fmtN(r.daily)}</td></tr>
        <tr><td class="l">Average over 24h</td><td>${fmtN(r.avg, 1)} req/s</td></tr>
        <tr><td class="l">Peak hour</td><td>${fmtN(r.peak, 1)} req/s</td></tr>
        <tr><td class="l">Concurrent users at peak <i class="info" data-tip="Users active at the same moment: peak-hour users × session length ÷ 60 min × headroom. This is not the number of VUs you need.">i</i></td><td>${fmtN(r.concurrent)}</td></tr>
        <tr><td class="l">Virtual users needed <i class="info" data-tip="Little's law: req/s × response time. With the RPS load model, KLA6 sizes the VU pool automatically.">i</i></td><td>${fmtN(r.vus)}</td></tr>
        <tr><td class="l">Load generators <i class="info" data-tip="Target req/s ÷ capacity per load generator, rounded up.">i</i></td><td><b>${r.gens ? fmtN(r.gens) + ' machine' + (r.gens > 1 ? 's' : '') : '–'}</b></td></tr>
      </table>
      <p class="hint">${r.gens > 1 ? 'More than one load generator is needed. Until distributed runs are supported, test one machine\'s share (target ÷ machines) to validate a single generator.' : 'One load generator should be enough at this load.'} DAU says how many people use the system per day, not how many are online at once; the request rate is what the API actually has to handle.</p>`;
    const ap = $('[data-apply]', md.el);
    if (ap) ap.textContent = `Use ${fmtN(r.target)} req/s`;
  };
  md = App.modal({
    title: 'Capacity calculator', wide: true, body: body,
    buttons: [{ label: 'Cancel' }, { label: 'Use', cls: 'primary', action: () => { const r = compute(); if (!r.target) { App.toast('Target load is 0 req/s'); return false; } onApply(r.target); } }],
  });
  const btns = $$('.modal-f .btn', md.el);
  btns[btns.length - 1].setAttribute('data-apply', '');
  md.body.addEventListener('input', (e) => {
    const k = e.target.dataset.cf;
    if (!k) return;
    v[k] = e.target.value;
    try { localStorage.setItem('k6s.capcalc', JSON.stringify(v)); } catch (er) { /* ignore */ }
    draw();
  });
  draw();
};

// ================================================================ RUNNER ==
App.openRunner = function (collId, reqIds) {
  const c = App.getColl(collId);
  if (!c) return;
  const all = App.walkRequests(c.items).map((x) => x.req.id);
  const key = 'runner:' + collId;
  const ex = S.tabs.find((t) => t.key === key);
  if (ex) {
    if (reqIds) { ex.order = all; ex.selected = new Set(reqIds); }
    return App.openTab(ex);
  }
  const saved = JSON.parse(localStorage.getItem('k6s.runcfg.' + collId) || 'null');
  const cfg = Object.assign({
    type: 'performance', profile: 'fixed', vus: 20, durVal: 2, durUnit: 'm', baseVus: '', rampUpSec: '',
    loadModel: 'vus', rps: 50, baseRps: '', maxVus: '', runOn: 'local', agentIds: [],
    thresholds: [{ metric: '', cond: '', value: '' }], thinkTimeMs: 0, datafileId: null,
    iterations: 1, delayOn: false, delayMs: 0, bail: true, persistResponses: true, keepVariables: true,
    setupIds: [], teardownIds: [],
  }, saved || {});
  let order = all;
  if (saved && saved.order) order = saved.order.filter((id) => all.indexOf(id) >= 0).concat(all.filter((id) => saved.order.indexOf(id) < 0));
  App.openTab({ key: key, type: 'runner', collId: collId, order: order, selected: new Set(reqIds || (saved && saved.selected ? saved.selected.filter((i) => all.indexOf(i) >= 0) : all)), cfg: cfg, method: 'app', leftSub: 'order', showTh: true });
};

App.views.runner = {
  title: (t) => 'Runner · ' + ((App.getColl(t.collId) || {}).name || ''),
  badge: () => `<span style="color:var(--primary)">${ICONS.run}</span>`,
  buildConfig(t) {
    const c = t.cfg;
    const cfg = {
      type: c.type, requestIds: t.order.filter((id) => t.selected.has(id)), environmentId: S.activeEnv || null, datafileId: c.datafileId || null,
    };
    const coll = App.getColl(t.collId) || {};
    const known = new Set(App.walkRequests(coll.items || []).map((x) => x.req.id));
    cfg.setupIds = (c.setupIds || []).filter((id) => known.has(id));
    cfg.teardownIds = (c.teardownIds || []).filter((id) => known.has(id));
    if ((coll.mock || {}).enabled) cfg.mock = { enabled: true };
    if (c.type === 'performance') {
      Object.assign(cfg, {
        profile: c.profile, vus: Math.max(1, parseInt(c.vus, 10) || 1), durationSec: Math.max(1, Math.round((parseFloat(c.durVal) || 1) * UNIT_SECS[c.durUnit])),
        baseVus: c.baseVus === '' ? null : parseInt(c.baseVus, 10), rampUpSec: c.rampUpSec === '' ? null : parseInt(c.rampUpSec, 10),
        thresholds: c.thresholds.filter((x) => x.metric && x.cond && x.value !== ''), thinkTimeMs: parseInt(c.thinkTimeMs, 10) || 0,
      });
      if (c.runOn === 'agents') cfg.agentIds = App.selectedAgents(c);
      if (c.loadModel === 'rps') {
        Object.assign(cfg, {
          loadModel: 'rps', rps: Math.max(0.01, parseFloat(c.rps) || 1),
          baseRps: c.baseRps === '' || c.baseRps === undefined ? null : parseFloat(c.baseRps),
          maxVus: c.maxVus === '' || c.maxVus === undefined ? null : Math.max(1, parseInt(c.maxVus, 10) || 1),
        });
      }
    } else {
      Object.assign(cfg, { iterations: Math.max(1, parseInt(c.iterations, 10) || 1), delayMs: c.delayOn ? (parseInt(c.delayMs, 10) || 0) : 0, bail: !!c.bail, persistResponses: !!c.persistResponses, keepVariables: !!c.keepVariables });
    }
    return cfg;
  },
  persist(t) {
    localStorage.setItem('k6s.runcfg.' + t.collId, JSON.stringify(Object.assign({}, t.cfg, { order: t.order, selected: Array.from(t.selected) })));
  },
  render(t, el) {
    const c = App.getColl(t.collId);
    if (!c) { el.innerHTML = '<div class="empty">Collection not found.</div>'; return; }
    // keep order in sync with the collection
    const all = App.walkRequests(c.items).map((x) => x.req.id);
    t.order = t.order.filter((id) => all.indexOf(id) >= 0).concat(all.filter((id) => t.order.indexOf(id) < 0));
    el.innerHTML = `<div class="runner"><div class="runner-left" id="rl"></div><div class="runner-right" id="rr"></div></div>`;
    t._refreshEnv = () => { if (App.activeTab() === t) this.drawRight(t, $('#rr', el)); };
    this.drawLeft(t, $('#rl', el));
    this.drawRight(t, $('#rr', el));
  },
  drawLeft(t, el) {
    const c = App.getColl(t.collId);
    const flat = App.walkRequests(c.items);
    const byId = {};
    flat.forEach((x) => { byId[x.req.id] = x; });
    const nSel = t.order.filter((id) => t.selected.has(id)).length;
    const allSel = nSel === t.order.length, noneSel = nSel === 0;
    el.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><div class="seg flat">${[['order', 'Run order'], ['mock', 'Mock'], ['script', 'k6 script']].map((x) => `<button data-l="${x[0]}" class="${t.leftSub === x[0] ? 'active' : ''}">${x[1]}${x[0] === 'mock' && (c.mock || {}).enabled ? ' <span class="dot-on"></span>' : ''}</button>`).join('')}</div></div>
      <div id="rl-body" style="display:flex;flex-direction:column;flex:1;min-height:0"></div>`;
    $$('[data-l]', el).forEach((b) => { b.onclick = () => { t.leftSub = b.dataset.l; this.drawLeft(t, el); }; });
    const body = $('#rl-body', el);
    if (t.leftSub === 'script') {
      body.innerHTML = `<div style="display:flex;gap:8px;justify-content:flex-end;margin:12px 0 8px"><button class="btn sm" id="sc-copy">Copy</button><button class="btn sm" id="sc-dl">Download .js</button></div><div class="script-view" id="sc-view"><span class="spinner"></span></div>`;
      App.api('POST', '/api/generate', { collectionId: t.collId, config: this.buildConfig(t) }).then((res) => {
        $('#sc-view', body).textContent = res.script;
        $('#sc-copy', body).onclick = () => App.copyText(res.script);
        $('#sc-dl', body).onclick = () => App.download(res.filename, res.script, 'application/javascript');
      }).catch((e) => { $('#sc-view', body).textContent = e.message; });
      return;
    }
    if (t.leftSub === 'mock') { this.drawMock(t, body); return; }
    body.innerHTML = `<div class="rl-actions"><button class="btn sm" id="add-setup">${ICONS.plus} Setup</button><button class="btn sm" id="add-teardown">${ICONS.plus} Teardown</button></div>
      <div class="run-head"><span class="ico">${ICONS.coll}</span>${esc(c.name)}</div>
      <div class="run-list-head"><input type="checkbox" id="sel-all" ${allSel ? 'checked' : ''}><span>#</span><span></span><span>Method</span><span>Request</span>
        <span class="sel"><span>${nSel} of ${t.order.length} selected</span><button id="sel-reset">Reset</button></span></div>
      <div id="ph-setup"></div>
      <div id="run-rows">${t.order.length ? '' : '<div class="empty">This collection has no requests.</div>'}</div>
      <div id="ph-teardown"></div>`;
    this.drawPhase(t, 'setup', $('#ph-setup', body), byId, () => this.drawLeft(t, el));
    this.drawPhase(t, 'teardown', $('#ph-teardown', body), byId, () => this.drawLeft(t, el));
    $('#add-setup', body).onclick = (e) => e.stopPropagation() || this.pickPhase(t, 'setup', e.currentTarget, flat, () => this.drawLeft(t, el));
    $('#add-teardown', body).onclick = (e) => e.stopPropagation() || this.pickPhase(t, 'teardown', e.currentTarget, flat, () => this.drawLeft(t, el));
    const sa = $('#sel-all', body);
    sa.indeterminate = !allSel && !noneSel;
    sa.onchange = () => { t.selected = sa.checked ? new Set(t.order) : new Set(); this.persist(t); this.drawLeft(t, el); };
    $('#sel-reset', body).onclick = () => { t.order = flat.map((x) => x.req.id); t.selected = new Set(t.order); this.persist(t); this.drawLeft(t, el); };
    const rows = $('#run-rows', body);
    let n = 0;
    t.order.forEach((id) => {
      const x = byId[id];
      if (!x) return;
      const sel = t.selected.has(id);
      if (sel) n++;
      const row = h(`<div class="run-row" draggable="true" data-id="${id}">
        <input type="checkbox" ${sel ? 'checked' : ''}><span class="num">${sel ? n : ''}</span><span class="handle">${ICONS.drag}</span>
        <span class="method m-${x.req.method}">${x.req.method}</span>
        <span class="rname">${esc(x.req.name)} ${x.parents.length ? `<span class="folder">· ${esc(x.parents.map((p) => p.name).join(' / '))}</span>` : ''}</span><span></span></div>`);
      $('input', row).onchange = (e) => { if (e.target.checked) t.selected.add(id); else t.selected.delete(id); this.persist(t); this.drawLeft(t, el); };
      row.addEventListener('dragstart', (e) => { t._drag = id; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('over'); });
      row.addEventListener('dragleave', () => row.classList.remove('over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = t.order.indexOf(t._drag);
        if (from < 0 || t._drag === id) return;
        t.order.splice(from, 1);
        t.order.splice(t.order.indexOf(id), 0, t._drag);
        this.persist(t);
        this.drawLeft(t, el);
      });
      rows.appendChild(row);
    });
  },
  drawPhase(t, phase, wrap, byId, redraw) {
    const key = phase + 'Ids';
    const ids = (t.cfg[key] || []).filter((id) => byId[id]);
    if (!ids.length) { wrap.innerHTML = ''; return; }
    const tip = phase === 'setup'
      ? 'Runs once before the load starts (k6 setup). Variables set here are shared with every virtual user. Not counted in the load metrics.'
      : 'Runs once after the load finishes (k6 teardown). Not counted in the load metrics.';
    wrap.innerHTML = `<div class="phase-sec"><div class="ph-h">${phase === 'setup' ? 'Setup' : 'Teardown'} <i class="info" data-tip="${tip}">i</i><span class="hint">runs once ${phase === 'setup' ? 'before' : 'after'} the test</span></div>
      ${ids.map((id, i) => { const r = byId[id].req; return `<div class="phase-row"><span class="num">${i + 1}</span><span class="method m-${r.method}">${r.method}</span><span class="rname">${esc(r.name)}</span><button class="icon-btn" data-rm="${i}" title="Remove">${ICONS.close}</button></div>`; }).join('')}</div>`;
    wrap.onclick = (e) => {
      const b = e.target.closest('[data-rm]');
      if (!b) return;
      t.cfg[key] = ids.filter((_, i) => i !== +b.dataset.rm);
      this.persist(t);
      redraw();
    };
  },
  pickPhase(t, phase, anchor, flat, redraw) {
    App.closeSelects();
    const key = phase + 'Ids';
    const pop = h(`<div class="sbox-pop nocheck pick-pop" style="width:340px"><input type="search" class="search" placeholder="Search requests"><div class="lst"></div></div>`);
    const lst = $('.lst', pop);
    const fill = (q) => {
      const items = flat.filter((x) => !q || x.req.name.toLowerCase().indexOf(q) >= 0);
      lst.innerHTML = items.length ? items.map((x) => `<div class="opt" data-id="${x.req.id}"><span class="method m-${x.req.method}">${x.req.method}</span><span>${esc(x.req.name)}</span></div>`).join('') : '<div class="grp">No requests found</div>';
    };
    fill('');
    $('input', pop).oninput = (ev) => fill(ev.target.value.toLowerCase());
    pop.onclick = (ev) => {
      ev.stopPropagation();
      const o = ev.target.closest('[data-id]');
      if (!o) return;
      t.cfg[key] = (t.cfg[key] || []).concat([o.dataset.id]);
      this.persist(t);
      App.closeSelects();
      redraw();
    };
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, r.right - 340) + 'px';
    pop.style.top = (r.bottom + 4) + 'px';
    setTimeout(() => $('input', pop).focus(), 10);
  },
  drawMock(t, body) {
    const c = App.getColl(t.collId);
    const m = c.mock = Object.assign({ enabled: false, latencyMs: 100, jitterMs: 20, errorRate: 0, errorStatus: 500, responses: {} }, c.mock || {});
    const reqs = t.order.filter((id) => t.selected.has(id)).map((id) => App.walkRequests(c.items).find((x) => x.req.id === id)).filter(Boolean);
    let timer = null;
    const save = () => { clearTimeout(timer); timer = setTimeout(() => App.saveColl(c, true), 400); };
    body.innerHTML = `<div style="padding:6px 4px">
      <label class="toggle-line"><input type="checkbox" id="mk-on" ${m.enabled ? 'checked' : ''}><div><div><b>Run against the KLA6 mock server</b></div>
        <div class="d">Requests go to a built-in mock instead of the real API, so you can try a load profile, scripts and thresholds safely. The path and query of each request are kept.</div></div></label>
      <div class="mock-grid">
        <div class="field"><label>Latency</label><div class="input-suffix"><input type="number" min="0" data-m="latencyMs" value="${esc(m.latencyMs)}"><span class="suffix">ms</span></div></div>
        <div class="field"><label>Jitter (±)</label><div class="input-suffix"><input type="number" min="0" data-m="jitterMs" value="${esc(m.jitterMs)}"><span class="suffix">ms</span></div></div>
        <div class="field"><label>Error rate</label><div class="input-suffix"><input type="number" min="0" max="100" step="any" data-m="errorRate" value="${esc(m.errorRate)}"><span class="suffix">%</span></div></div>
        <div class="field"><label>Error status</label><input type="number" min="400" max="599" data-m="errorStatus" value="${esc(m.errorStatus)}"></div>
      </div>
      <div class="lbl" style="margin-top:22px">Mock responses <span class="muted" style="font-weight:400">· leave the body empty to echo the request</span></div>
      <div id="mk-list">${reqs.length ? '' : '<div class="empty">Select requests in Run order first.</div>'}</div></div>`;
    $('#mk-on', body).onchange = (e) => { m.enabled = e.target.checked; App.saveColl(c, true).then(() => { this.drawLeft(t, $('#rl')); this.drawRight(t, $('#rr')); }); };
    body.addEventListener('input', (e) => { const k = e.target.dataset.m; if (k) { m[k] = parseFloat(e.target.value) || 0; save(); } });
    const list = $('#mk-list', body);
    reqs.forEach((x) => {
      const r = x.req;
      const rs = m.responses[r.id] || {};
      const row = h(`<div class="mock-req"><div class="mh"><span class="method m-${r.method}">${r.method}</span><span class="rname">${esc(r.name)}</span>
        <span class="muted" style="text-align:right">${rs.status || 200} ${rs.body ? '· custom' : '· echo'}</span><span>${ICONS.chev}</span></div>
        <div class="mb"><div class="field" style="max-width:160px"><label>Status</label><input type="number" min="100" max="599" class="st" value="${esc(rs.status || 200)}"></div>
        <div class="field" style="margin-top:8px"><label>Body</label><textarea class="bd" spellcheck="false" placeholder='{"success": true}'>${esc(rs.body || '')}</textarea></div></div></div>`);
      $('.mh', row).onclick = () => row.classList.toggle('open');
      const upd = () => {
        const st = parseInt($('.st', row).value, 10) || 200, bd = $('.bd', row).value;
        if (st === 200 && !bd) delete m.responses[r.id]; else m.responses[r.id] = { status: st, body: bd };
        $('.mh .muted', row).textContent = `${st} ${bd ? '· custom' : '· echo'}`;
        save();
      };
      $('.st', row).oninput = upd;
      $('.bd', row).oninput = upd;
      list.appendChild(row);
    });
  },
  drawRight(t, el) {
    const c = t.cfg;
    const perf = c.type === 'performance';
    const methods = perf ? [['app', 'App'], ['cli', 'KLA6 CLI'], ['k6', 'k6 CLI']] : [['app', 'Local'], ['cli', 'KLA6 CLI'], ['cicd', 'Configure CI/CD']];
    if (!methods.find((m) => m[0] === t.method)) t.method = 'app';
    const env = App.getEnv(S.activeEnv);
    el.innerHTML = `<h3>Run type</h3>
      <label class="radio-card"><input type="radio" name="rt" value="functional" ${!perf ? 'checked' : ''}><div><div class="t">Functional</div><div class="d">Validate request correctness and test results</div></div></label>
      <label class="radio-card"><input type="radio" name="rt" value="performance" ${perf ? 'checked' : ''}><div><div class="t">Performance</div><div class="d">Measure response times and load behavior</div></div></label>
      <h3>Run method</h3><div class="seg">${methods.map((m) => `<button data-m="${m[0]}" class="${t.method === m[0] ? 'active' : ''}">${m[1]}</button>`).join('')}</div>
      <div id="rr-body"></div>`;
    $$('input[name=rt]', el).forEach((r) => { r.onchange = () => { c.type = r.value; this.persist(t); this.drawRight(t, el); }; });
    $$('[data-m]', el).forEach((b) => { b.onclick = () => { t.method = b.dataset.m; this.drawRight(t, el); }; });
    const body = $('#rr-body', el);
    const coll = App.getColl(t.collId) || {};
    const envLine = `<div class="hint" style="margin-top:14px">Environment: <b>${env ? esc(env.name) : 'No environment'}</b> <span class="muted">(change it from the selector at the top right)</span></div>`
      + ((coll.mock || {}).enabled ? `<div class="hint" style="margin-top:6px;color:var(--primary)">Mock server is on: requests go to the KLA6 mock, not the real API. Turn it off in the Mock tab.</div>` : '');
    if (t.method === 'cli' || t.method === 'k6' || t.method === 'cicd') { this.drawCli(t, body); return; }
    if (perf) this.drawPerf(t, body, envLine); else this.drawFunctional(t, body, envLine);
  },
  datafileCombo(t, wrap) {
    const c = t.cfg;
    const draw = () => {
      const d = S.datafiles.find((x) => x.id === c.datafileId);
      wrap.innerHTML = `<div class="combo"><button type="button" class="combo-input ${d ? '' : 'placeholder'}" style="height:32px;border:1px solid var(--border-strong);border-radius:6px;background:var(--bg);padding:0 10px">${d ? esc(d.name) + ` <span class="muted">(${d.count} rows)</span>` : 'None'}${ICONS.chev}</button></div>`;
      $('.combo-input', wrap).onclick = (e) => {
        e.stopPropagation();
        const combo = $('.combo', wrap);
        if ($('.combo-pop', combo)) { $('.combo-pop', combo).remove(); return; }
        const pop = h(`<div class="combo-pop"><div style="padding:8px"><input type="search" placeholder="Search datafiles" style="width:100%"></div><div class="lst"></div>
          <div class="foot">${ICONS.plus} Select from computer</div></div>`);
        const lst = $('.lst', pop);
        const fill = (q) => {
          const items = S.datafiles.filter((x) => !q || x.name.toLowerCase().indexOf(q) >= 0);
          lst.innerHTML = (c.datafileId ? '<div class="opt" data-d="">None</div>' : '') + (items.length ? items.map((x) => `<div class="opt" data-d="${x.id}"><span>${esc(x.name)}</span><span class="muted">${x.count} rows</span></div>`).join('')
            : `<div class="none">${S.datafiles.length ? 'No matching datafiles.' : 'No datafiles uploaded to this workspace yet.'}</div>`);
        };
        fill('');
        $('input', pop).oninput = (ev) => fill(ev.target.value.toLowerCase());
        lst.onclick = (ev) => { const o = ev.target.closest('[data-d]'); if (!o) return; c.datafileId = o.dataset.d || null; this.persist(t); draw(); };
        $('.foot', pop).onclick = async () => { pop.remove(); const d2 = await App.uploadDatafile(); if (d2) { c.datafileId = d2.id; this.persist(t); } draw(); };
        combo.appendChild(pop);
        setTimeout(() => $('input', pop).focus(), 10);
      };
    };
    draw();
  },
  drawPerf(t, body, envLine) {
    const c = t.cfg;
    const cfg = this.buildConfig(t);
    const rps = c.loadModel === 'rps', bk = rps ? 'baseRps' : 'baseVus', bu = rps ? 'requests per second' : 'virtual users';
    const baseIn = `<input type="number" min="0" step="any" data-c="${bk}" value="${esc(c[bk])}" placeholder="${baseVusOf(cfg)}">`;
    const extra = c.profile === 'ramp'
      ? `<div class="field"><label>Initial load <i class="info" data-tip="${rps ? 'Requests per second' : 'Virtual users'} at the start of the test. Defaults to 25% of the ${bu}.">i</i></label>${rps ? `<div class="input-suffix">${baseIn}<span class="suffix">req/s</span></div>` : baseIn}</div>
         <div class="field"><label>Ramp up duration</label><div class="input-suffix"><input type="number" min="1" data-c="rampUpSec" value="${esc(c.rampUpSec)}" placeholder="${rampSecsOf(cfg)}"><span class="suffix">secs</span></div></div>`
      : (c.profile === 'spike' || c.profile === 'peak')
        ? `<div class="field"><label>Base load <i class="info" data-tip="${rps ? 'Requests per second' : 'Virtual users'} before and after the ${c.profile}. Defaults to 10% of the ${bu}.">i</i></label>${rps ? `<div class="input-suffix">${baseIn}<span class="suffix">req/s</span></div>` : baseIn}</div>` : '';
    const loadField = rps
      ? `<div class="field"><label>Requests per second <i class="info" data-tip="Target throughput (open model, k6 arrival-rate). k6 starts new iterations at this rate no matter how slow the API responds, which is how real users behave. Use the capacity calculator to derive it from daily active users.">i</i></label>
          <div class="input-suffix"><input type="number" min="0.01" step="any" data-c="rps" value="${esc(c.rps)}"><span class="suffix">req/s</span></div>
          <button class="link-btn" id="calc-open" type="button">Calculate from DAU…</button></div>`
      : `<div class="field"><label>Virtual users <i class="info" data-tip="Each virtual user runs the selected requests in order, in a loop, for the whole test duration.">i</i></label><input type="number" min="1" data-c="vus" value="${esc(c.vus)}"></div>`;
    const mockOnAgents = c.runOn === 'agents' && ((App.getColl(t.collId) || {}).mock || {}).enabled;
    body.innerHTML = `<h3>Set up your performance test</h3>
      ${App.runOnField(c)}
      ${mockOnAgents ? '<div class="gen-note warn">The mock is on: every load generator will send its requests to the mock server on this controller, so the controller has to carry the whole load. Turn the mock off to test the real API.</div>' : ''}
      <div class="perf-grid" style="margin-top:14px">
        <div class="field"><label>Load model <i class="info" data-tip="Virtual users: a fixed number of users loop through the requests (closed model; throughput drops when the API slows down). Requests per second: a target throughput (open model) — use this when sizing from DAU / production traffic.">i</i></label>
          <div id="sb-model"></div></div>
        <div class="field"><label>Load profile <i class="info" data-tip="${esc(PROFILE_INFO[c.profile])}">i</i></label>
          <div id="sb-profile"></div></div>
        ${loadField}
        <div class="field"><label>Test duration</label><div class="input-suffix"><input type="number" min="1" step="any" data-c="durVal" value="${esc(c.durVal)}">
          <span id="sb-unit" style="display:flex"></span></div></div>
        ${extra}
      </div>
      <div class="profile-box"><div id="pf-chart"></div><div class="desc" id="pf-desc"></div></div>
      <div class="field" style="margin-top:18px"><label>Iteration data <i class="info" data-tip="Upload a CSV or JSON file. Each virtual-user iteration takes the next row; columns are available as {{column}} variables.">i</i></label><div id="df-combo"></div></div>
      <button class="collapse-h" id="th-toggle">${t.showTh ? ICONS.chev : ICONS.caret} Pass test if... <i class="info" data-tip="Thresholds become k6 thresholds. The run is marked passed or failed based on these conditions.">i</i></button>
      <div id="th-wrap" style="display:${t.showTh ? 'block' : 'none'}"></div>
      <button class="collapse-h" id="adv-toggle">${t.showAdv ? ICONS.chev : ICONS.caret} Advanced</button>
      <div style="display:${t.showAdv ? 'block' : 'none'}"><div class="perf-grid"><div class="field"><label>Think time between iterations <i class="info" data-tip="Pause each virtual user after it finishes all requests (k6 sleep).">i</i></label>
        <div class="input-suffix"><input type="number" min="0" data-c="thinkTimeMs" value="${esc(c.thinkTimeMs)}"><span class="suffix">ms</span></div></div>
        ${rps ? `<div class="field"><label>Max virtual users <i class="info" data-tip="Upper limit of the VU pool k6 may use to hold the target rate. Auto assumes about ${ASSUMED_REQ_SECS} s per request, with 50% headroom. If the API is slower, k6 runs out of VUs and reports dropped iterations — raise this value.">i</i></label>
          <input type="number" min="1" data-c="maxVus" value="${esc(c.maxVus)}" placeholder="Auto (${autoMaxVus(cfg).toLocaleString()})"></div>` : ''}</div></div>
      ${envLine}
      <div style="margin-top:18px;display:flex;gap:10px;align-items:center"><button class="btn primary" id="start-run">Start run</button><span class="hint" id="sel-hint"></span></div>`;
    const drawPf = () => {
      const cf = this.buildConfig(t);
      K6Chart.profile($('#pf-chart', body), profilePoints(cf), cf.durationSec, peakOf(cf), durLabel(cf.durationSec), unitOf(cf));
      const mv = $('[data-c=maxVus]', body);
      if (mv) mv.placeholder = `Auto (${autoMaxVus(cf).toLocaleString()})`;
      const nAg = (cf.agentIds || []).length;
      $('#pf-desc', body).textContent = profileSentence(cf) + (c.runOn === 'agents'
        ? (nAg ? ` Split evenly over ${nAg} load generator${nAg > 1 ? 's' : ''}: each runs 1/${nAg} of the load (≈ ${fmtRate(peakOf(cf) / nAg)}${unitOf(cf)} at peak).` : ' Select at least one online load generator.')
        : '');
    };
    requestAnimationFrame(drawPf);
    t._resize = drawPf;
    body.addEventListener('input', (e) => {
      const k = e.target.dataset.c;
      if (!k) return;
      c[k] = e.target.value;
      this.persist(t);
      if (k === 'profile') { this.drawRight(t, body.parentElement); return; }
      drawPf();
    });
    body.addEventListener('change', (e) => { const k = e.target.dataset.c; if (k === 'profile' || k === 'durUnit') { c[k] = e.target.value; this.persist(t); if (k === 'profile') this.drawRight(t, body.parentElement); else drawPf(); } });
    this.datafileCombo(t, $('#df-combo', body));
    $('#sb-runon', body).appendChild(App.selectBox({
      value: c.runOn || 'local', options: [{ value: 'local', label: 'This machine' }, { value: 'agents', label: `Load generators (${App.agentsOnline().length} online)` }],
      onChange: async (v) => {
        c.runOn = v;
        if (v === 'agents') { await App.refreshAgents(); if (!(c.agentIds || []).length) c.agentIds = App.agentsOnline().filter((a) => !a.runId).map((a) => a.id); }
        this.persist(t); this.drawRight(t, body.parentElement);
      },
    }));
    const pick = $('#ag-pick', body);
    if (pick) {
      pick.addEventListener('change', (e) => {
        const id = e.target.dataset.ag;
        if (!id) return;
        const set = new Set(c.agentIds || []);
        if (e.target.checked) set.add(id); else set.delete(id);
        c.agentIds = Array.from(set);
        this.persist(t); drawPf();
      });
      $('#ag-manage', body).onclick = () => App.manageAgents();
    }
    $('#sb-model', body).appendChild(App.selectBox({
      value: c.loadModel || 'vus', options: [{ value: 'vus', label: 'Virtual users' }, { value: 'rps', label: 'Requests per second' }],
      onChange: (v) => { c.loadModel = v; this.persist(t); this.drawRight(t, body.parentElement); },
    }));
    const co = $('#calc-open', body);
    if (co) co.onclick = () => App.capacityCalculator(t, (r) => { c.rps = r; this.persist(t); this.drawRight(t, body.parentElement); });
    $('#sb-profile', body).appendChild(App.selectBox({
      value: c.profile, options: [{ value: 'fixed', label: 'Fixed' }, { value: 'ramp', label: 'Ramp up' }, { value: 'spike', label: 'Spike' }, { value: 'peak', label: 'Peak' }],
      onChange: (v) => { c.profile = v; this.persist(t); this.drawRight(t, body.parentElement); },
    }));
    $('#sb-unit', body).appendChild(App.selectBox({
      value: c.durUnit, check: false, options: [{ value: 's', label: 'secs' }, { value: 'm', label: 'mins' }, { value: 'h', label: 'hours' }],
      onChange: (v) => { c.durUnit = v; this.persist(t); drawPf(); },
    }));
    const METRIC_OPTS = [{ group: 'Response Time' }, { value: 'avg', label: 'Average' }, { value: 'p90', label: 'p90' }, { value: 'p95', label: 'p95' }, { value: 'p99', label: 'p99' },
      { group: 'Others' }, { value: 'error', label: 'Error %' }, { value: 'rps', label: 'Requests per second' }];
    const COND_OPTS = [{ value: 'lt', label: 'is less than' }, { value: 'gt', label: 'is greater than' }, { value: 'lte', label: 'is less than equal to' }, { value: 'gte', label: 'is greater than equal to' }];
    const drawTh = () => {
      const w = $('#th-wrap', body);
      w.innerHTML = `<div class="th-grid"><span class="lbl">Metric</span><span class="lbl">Condition</span><span class="lbl">Value</span><span></span>
        ${c.thresholds.map((r, i) => `<span data-sb="metric" data-i="${i}"></span><span data-sb="cond" data-i="${i}"></span>
          <div class="input-suffix"><input type="number" step="any" data-ti="${i}" data-tf="value" value="${esc(r.value)}" placeholder="Value"><span class="suffix">${r.metric === 'error' ? '%' : r.metric === 'rps' ? 'req/s' : r.metric ? 'ms' : ''}</span></div>
          <button class="icon-btn" data-tdel="${i}" title="Remove">${ICONS.trash}</button>`).join('')}</div>
        <button class="btn sm ghost" id="th-add" style="margin-top:8px">${ICONS.plus} Add condition</button>`;
      $$('[data-sb]', w).forEach((sp) => {
        const i = +sp.dataset.i, f = sp.dataset.sb;
        sp.appendChild(App.selectBox({
          value: c.thresholds[i][f] || undefined, options: f === 'metric' ? METRIC_OPTS : COND_OPTS, check: false, minWidth: f === 'metric' ? 220 : 200,
          onChange: (v) => { c.thresholds[i][f] = v; this.persist(t); if (f === 'metric') drawTh(); },
        }));
      });
      w.oninput = w.onchange = (e) => {
        const i = e.target.dataset.ti;
        if (i === undefined) return;
        c.thresholds[+i][e.target.dataset.tf] = e.target.value;
        this.persist(t);
        if (e.type === 'change' && e.target.dataset.tf === 'metric') drawTh();
      };
      w.onclick = (e) => {
        const d = e.target.closest('[data-tdel]');
        if (d) { c.thresholds.splice(+d.dataset.tdel, 1); if (!c.thresholds.length) c.thresholds.push({ metric: '', cond: '', value: '' }); this.persist(t); drawTh(); }
        if (e.target.closest('#th-add')) { c.thresholds.push({ metric: '', cond: '', value: '' }); drawTh(); }
      };
    };
    drawTh();
    $('#th-toggle', body).onclick = () => { t.showTh = !t.showTh; this.drawRight(t, body.parentElement); };
    $('#adv-toggle', body).onclick = () => { t.showAdv = !t.showAdv; this.drawRight(t, body.parentElement); };
    $('#start-run', body).onclick = () => this.start(t);
  },
  drawFunctional(t, body, envLine) {
    const c = t.cfg;
    body.innerHTML = `<div class="field" style="margin-top:18px"><label>Iteration data <i class="info" data-tip="Upload a CSV or JSON file. Each iteration uses the next row.">i</i></label><div id="df-combo"></div></div>
      <div class="field" style="margin-top:14px;max-width:340px"><label>Iterations <i class="info" data-tip="How many times the selected requests run, in order.">i</i></label><input type="number" min="1" data-c="iterations" value="${esc(c.iterations)}"></div>
      <div class="lbl" style="margin-top:20px">Settings</div>
      <div class="checks">
        <label><input type="checkbox" data-k="persistResponses" ${c.persistResponses ? 'checked' : ''}> Persist responses for a session <i class="info" data-tip="Keep response bodies so you can inspect them in the run result.">i</i></label>
        <label><input type="checkbox" data-k="bail" ${c.bail ? 'checked' : ''}> Stop run if an error occurs <i class="info" data-tip="Abort the run on a script error or a network failure.">i</i></label>
        <label><input type="checkbox" data-k="keepVariables" ${c.keepVariables ? 'checked' : ''}> Keep variable values <i class="info" data-tip="Save environment values changed by scripts back to the active environment after the run.">i</i></label>
        <label><input type="checkbox" data-k="delayOn" ${c.delayOn ? 'checked' : ''}> Add a delay of <span class="input-suffix ms"><input type="number" min="0" data-c="delayMs" value="${esc(c.delayMs)}" ${c.delayOn ? '' : 'disabled'}><span class="suffix">ms</span></span> between requests</label>
      </div>
      ${envLine}
      <div style="margin-top:20px"><button class="btn primary" id="start-run">Start run</button></div>`;
    this.datafileCombo(t, $('#df-combo', body));
    body.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (k) { c[k] = e.target.checked; this.persist(t); if (k === 'delayOn') $('[data-c=delayMs]', body).disabled = !c.delayOn; }
    });
    body.addEventListener('input', (e) => { const k = e.target.dataset.c; if (k) { c[k] = e.target.value; this.persist(t); } });
    $('#start-run', body).onclick = () => this.start(t);
  },
  drawCli(t, body) {
    const c = App.getColl(t.collId);
    const cfg = this.buildConfig(t);
    const env = App.getEnv(S.activeEnv);
    const perf = cfg.type === 'performance';
    const nums = [];
    const flatIds = App.walkRequests(c.items).map((x) => x.req.id);
    cfg.requestIds.forEach((id) => nums.push(flatIds.indexOf(id) + 1));
    const allInOrder = cfg.requestIds.length === flatIds.length && cfg.requestIds.every((id, i) => id === flatIds[i]);
    const df = S.datafiles.find((x) => x.id === cfg.datafileId);
    let cmd = `./k6s run ${shq(c.name)}`;
    if (env) cmd += ` \\\n  -e ${shq(env.name)}`;
    if (!allInOrder) cmd += ` \\\n  --requests ${nums.join(',')}`;
    if (df) cmd += ` \\\n  --data ${shq(df.name)}`;
    if (cfg.setupIds.length) cmd += ` \\\n  --setup ${cfg.setupIds.map((id) => flatIds.indexOf(id) + 1).join(',')}`;
    if (cfg.teardownIds.length) cmd += ` \\\n  --teardown ${cfg.teardownIds.map((id) => flatIds.indexOf(id) + 1).join(',')}`;
    if (perf) {
      const prof = { fixed: 'fixed', ramp: 'ramp-up', spike: 'spike', peak: 'peak' }[cfg.profile];
      if (isRps(cfg)) {
        cmd += ` \\\n  --performance --rps ${cfg.rps} --duration ${cfg.durationSec}s --load-profile ${prof}`;
        if (cfg.baseRps !== null && !isNaN(cfg.baseRps) && cfg.profile !== 'fixed') cmd += ` --base-rps ${cfg.baseRps}`;
        if (cfg.maxVus) cmd += ` --max-vus ${cfg.maxVus}`;
      } else {
        cmd += ` \\\n  --performance --vus ${cfg.vus} --duration ${cfg.durationSec}s --load-profile ${prof}`;
        if (cfg.baseVus !== null && !isNaN(cfg.baseVus) && cfg.profile !== 'fixed') cmd += ` --base-vus ${cfg.baseVus}`;
      }
      if (cfg.rampUpSec !== null && !isNaN(cfg.rampUpSec) && cfg.profile === 'ramp') cmd += ` --ramp-up ${cfg.rampUpSec}s`;
      if (cfg.thinkTimeMs) cmd += ` --think-time ${cfg.thinkTimeMs}`;
      const sym = { lt: '<', gt: '>', lte: '<=', gte: '>=' };
      cfg.thresholds.forEach((x) => { cmd += ` \\\n  --threshold "${x.metric}${sym[x.cond]}${x.value}"`; });
      cmd += ' \\\n  --reporter-html report.html';
    } else {
      cmd += ` -n ${cfg.iterations}`;
      if (cfg.delayMs) cmd += ` --delay ${cfg.delayMs}`;
      if (cfg.bail) cmd += ' --bail';
    }
    if (t.method === 'k6') {
      body.innerHTML = `<p class="hint" style="margin-top:16px;line-height:1.6">Download the generated k6 script and run it with plain k6 on any machine (no KLA6 needed). Override variables with <code>-e VAR_name=value</code>.</p>
        <div class="cli-box" id="cli1">k6 run ${esc(c.name.replace(/[^A-Za-z0-9_.-]+/g, '_'))}.js<button class="copy">Copy</button></div>
        <div class="cli-box" style="margin-top:10px">k6 run -e VAR_baseUrl=https://staging.example.com ${esc(c.name.replace(/[^A-Za-z0-9_.-]+/g, '_'))}.js</div>
        <div style="margin-top:14px;display:flex;gap:8px"><button class="btn primary" id="dl-script">Download k6 script</button><button class="btn" id="view-script">View script</button></div>`;
      $('#cli1 .copy', body).onclick = () => App.copyText(`k6 run ${c.name.replace(/[^A-Za-z0-9_.-]+/g, '_')}.js`);
      $('#dl-script', body).onclick = async () => { const r = await App.api('POST', '/api/generate', { collectionId: t.collId, config: cfg }); App.download(r.filename, r.script, 'application/javascript'); };
      $('#view-script', body).onclick = () => { t.leftSub = 'script'; this.drawLeft(t, $('#rl')); };
      return;
    }
    if (t.method === 'cicd') {
      const yml = `name: API tests\non: [push]\njobs:\n  k6studio:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - name: Setup KLA6\n        run: ./setup.sh\n      - name: Run collection\n        run: |\n          ./k6s import collections/*.json\n          ${cmd.replace(/ \\\n  /g, ' ')} --reporter-json results.json\n      - uses: actions/upload-artifact@v4\n        with:\n          name: k6studio-results\n          path: results.json`;
      body.innerHTML = `<p class="hint" style="margin-top:16px">Example GitHub Actions workflow. The CLI exits with a non-zero code when tests or thresholds fail.</p>
        <div class="cli-box" id="cli1">${esc(yml)}<button class="copy">Copy</button></div>`;
      $('#cli1 .copy', body).onclick = () => App.copyText(yml);
      return;
    }
    body.innerHTML = `<p class="hint" style="margin-top:16px;line-height:1.6">Run this collection from a terminal in the KLA6 folder. The run appears in the Runs panel, and the exit code is non-zero when tests or thresholds fail.</p>
      <div class="cli-box" id="cli1">${esc(cmd)}<button class="copy">Copy</button></div>
      <p class="hint">Other commands: <code>./k6s list collections</code>, <code>./k6s generate "${esc(c.name)}" -o test.js</code>, <code>./k6s report &lt;run-id&gt; -o report.html</code></p>`;
    $('#cli1 .copy', body).onclick = () => App.copyText(cmd.replace(/ \\\n  /g, ' '));
  },
  async start(t) {
    const cfg = this.buildConfig(t);
    if (!cfg.requestIds.length) { App.toast('Select at least one request', 'error'); return; }
    if (cfg.type === 'performance' && t.cfg.runOn === 'agents' && !(cfg.agentIds || []).length) { App.toast('Select at least one online load generator', 'error'); return; }
    if (S.tabs.some((x) => x.collId === t.collId && x.type === 'request' && x.dirty)) App.toast('Note: unsaved request changes are not included in the run');
    const btn = $('#start-run');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Starting…'; }
    try {
      const meta = await App.api('POST', '/api/runs', { collectionId: t.collId, config: cfg });
      App.refreshRuns();
      App.openRun(meta.id);
    } catch (e) { App.toast(e.message, 'error'); }
    if (btn) { btn.disabled = false; btn.textContent = 'Start run'; }
  },
  resize(t) { if (t._resize) t._resize(); },
};

// ============================================================= RUN REPORT ==
App.openRun = function (runId) {
  App.openTab({ key: 'run:' + runId, type: 'run', runId: runId, sub: 'summary', stat: 'avg', reqFilter: [], hidden: { cpu: true, mem: true }, cols: null, results: [], fnFilter: 'all', open: {} });
};

const COLS = [
  ['total', 'Total requests', (r) => fmt(r.total)], ['rps', 'Requests/s', (r) => fmt(r.rps, 2)], ['errorPct', 'Error %', (r) => fmt(r.errorPct, 2)],
  ['failurePct', 'Failure %', (r) => fmt(r.failurePct, 2), 'green'], ['avg', 'Resp. time (Avg. ms)', (r) => fmt(r.avg)], ['min', 'Min (ms)', (r) => fmt(r.min)],
  ['max', 'Max (ms)', (r) => fmt(r.max)], ['p90', 'P90', (r) => fmt(r.p90)], ['p95', 'P95', (r) => fmt(r.p95)], ['p99', 'P99', (r) => fmt(r.p99)],
];
const STATS = [['avg', 'Avg. response'], ['min', 'Min response'], ['max', 'Max response'], ['p99', '99th percentile'], ['p95', '95th percentile'], ['p90', '90th percentile']];
const METRIC_TIPS = {
  total: 'Total number of requests sent during the run.', rps: 'Average number of requests sent per second.',
  avg: 'Average time taken to receive a response.', p90: '90% of requests completed within this time.', p95: '95% of requests completed within this time.',
  p99: '99% of requests completed within this time.', err: 'Percentage of requests that failed with a network error or 4xx/5xx status.',
  fail: 'Percentage of test assertions (pm.test) that failed.', cpu: 'Peak CPU usage of the machine running k6.', mem: 'Peak memory usage of the machine running k6.',
};

function mergeTimelines(lists) {
  const by = {};
  lists.forEach((l) => (l || []).forEach((p) => {
    const b = by[p.t] || (by[p.t] = { t: p.t, count: 0, errors: 0, sum: 0, min: Infinity, max: 0, p90: 0, p95: 0, p99: 0 });
    b.count += p.count; b.errors += p.errors; b.sum += p.avg * p.count;
    if (p.count) { b.min = Math.min(b.min, p.min); b.max = Math.max(b.max, p.max); b.p90 = Math.max(b.p90, p.p90); b.p95 = Math.max(b.p95, p.p95); b.p99 = Math.max(b.p99, p.p99); }
  }));
  return Object.keys(by).map(Number).sort((a, b) => a - b).map((t) => {
    const b = by[t];
    return { t: t, rps: b.count, count: b.count, avg: b.count ? b.sum / b.count : 0, min: b.min === Infinity ? 0 : b.min, max: b.max, p90: b.p90, p95: b.p95, p99: b.p99, errorPct: b.count ? b.errors / b.count * 100 : 0 };
  });
}

App.views.run = {
  title: (t) => { const d = t.data && t.data.meta; const m = d || S.runs.find((r) => r.id === t.runId); return m ? `${m.collectionName} (#${m.number})` : 'Run'; },
  badge: (t) => { const m = t.data && t.data.meta; return m && isLive(m.status) ? '<span class="spinner" style="width:12px;height:12px"></span>' : '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="var(--text-2)" stroke-width="1.6"><path d="M3 15l4-5 3 3 6-8"/></svg>'; },
  render(t, el) {
    t._el = el;
    t._built = false;
    t.sub = t.sub || 'summary'; t.stat = t.stat || 'avg'; t.reqFilter = t.reqFilter || []; t.hidden = t.hidden || { cpu: true, mem: true };
    t.results = t.results || []; t.fnFilter = t.fnFilter || 'all'; t.open = t.open || {};
    el.innerHTML = '<div class="report" id="rep"><div style="padding:40px;text-align:center"><span class="spinner lg"></span></div></div>';
    this.poll(t, true);
  },
  pause(t) { clearTimeout(t.timer); t.timer = null; },
  destroy(t) { clearTimeout(t.timer); t.timer = null; },
  resize(t) { if (t.data) this.drawChart(t); },
  async poll(t, first) {
    clearTimeout(t.timer);
    let d;
    try {
      const running = t.data && isLive(t.data.meta.status);
      d = await App.api('GET', `/api/runs/${t.runId}${running ? '?since=' + t.results.length : ''}`);
    } catch (e) { $('#rep', t._el).innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (App.activeTab() !== t) return;
    const wasRunning = t.data && isLive(t.data.meta.status);
    if (d.results) {
      if (d.meta.status === 'running') t.results = t.results.concat(d.results);
      else t.results = d.results;
    }
    t.data = d;
    if (first || !t._built) { this.build(t); App.renderTabs(); }
    else this.update(t);
    if (isLive(d.meta.status)) t.timer = setTimeout(() => this.poll(t), 1000);
    else if (wasRunning) { App.renderTabs(); App.refreshRuns(); this.build(t); if (S.activeEnv) App.refreshEnvs(); }
  },
  build(t) {
    const el = $('#rep', t._el);
    const m = t.data.meta;
    t._built = true;
    const perf = m.type !== 'functional';
    const cfg = m.config || {};
    el.innerHTML = `<div class="rep-head"><h2>${esc(m.collectionName)}</h2><span class="num">(#${m.number})</span><span id="rep-status"></span>
      <span class="spacer"></span><div id="rep-actions" style="display:flex;gap:8px;align-items:center"></div></div>
      <div class="rep-sub"><span class="ico">${ICONS.coll}</span>${esc(m.collectionName)} · <span class="ico">${ICONS.env}</span>${esc(m.environmentName || 'No environment')} ·
        ${perf ? `${loadLabel(cfg)} · ` : `${cfg.iterations} iteration${cfg.iterations > 1 ? 's' : ''} · `}${fmtDate(m.startedAt)} (<span id="rep-dur"></span>) · ${esc(m.profileLabel || '')}${m.studioVersion ? ' · KLA6 ' + esc(m.studioVersion) : ''}</div>
      <div class="subtabs" id="rep-tabs" style="margin-top:4px;border:0"></div>
      <div id="rep-body"></div>`;
    $('#rep-tabs', el).onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { t.sub = b.dataset.s; this.build(t); } };
    this.update(t);
  },
  update(t) {
    const el = $('#rep', t._el);
    if (!el) return;
    const d = t.data, m = d.meta;
    const perf = m.type !== 'functional';
    const running = isLive(m.status);
    const thr = m.thresholdResults || [];
    const thFailed = thr.some((x) => !x.passed);
    $('#rep-status', el).innerHTML = `<span class="pill ${running ? 'running' : m.status}">${m.status === 'preparing' ? 'Preparing load generators' : running ? 'In Progress' : esc(m.status)}</span>${!running && thr.length ? ` <span class="pill ${thFailed ? 'failed' : 'completed'}">${thFailed ? 'Failed' : 'Passed'}</span>` : ''}`;
    $('#rep-dur', el).textContent = fmtDur(m.elapsed || ((m.endedAt || Date.now() / 1000) - m.startedAt));
    const actions = $('#rep-actions', el);
    if (running) {
      const left = perf ? Math.max(0, (m.config.durationSec || 0) - (m.elapsed || 0)) : null;
      actions.innerHTML = `<span class="time-left"><span class="spinner"></span>${left !== null ? fmtDur(left) + ' left' : 'Running…'}</span><button class="btn danger" id="stop-run">Stop run</button>`;
      $('#stop-run', el).onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Stopping…'; try { await App.api('POST', `/api/runs/${t.runId}/stop`); } catch (er) { App.toast(er.message, 'error'); } };
    } else if (!actions.dataset.done) {
      actions.dataset.done = '1';
      actions.innerHTML = `${perf ? `<button class="icon-btn" id="cmp" title="Compare with another run">${ICONS.swap}</button>` : ''}<button class="btn primary" id="again">Run Again</button>
        <button class="btn" id="share">Export ${ICONS.chev}</button><button class="icon-btn" id="rmore">${ICONS.more}</button>`;
      $('#again', el).onclick = async () => {
        try { const meta = await App.api('POST', '/api/runs', { collectionId: m.collectionId, config: m.config }); App.refreshRuns(); App.openRun(meta.id); } catch (e) { App.toast(e.message, 'error'); }
      };
      $('#share', el).onclick = (e) => {
        e.stopPropagation();
        App.openMenu(e.currentTarget, [
          { label: 'Open HTML report', action: () => window.open(`/api/runs/${t.runId}/report.html`, '_blank') },
          { label: 'Download HTML report', action: () => { window.location = `/api/runs/${t.runId}/report.html?download=1`; } },
          { label: 'Download JSON results', action: () => { window.location = `/api/runs/${t.runId}/report.json`; } },
          { label: 'Download k6 script', action: () => { window.location = `/api/runs/${t.runId}/script.js`; } },
          { label: 'Copy report link', action: () => App.copyText(location.origin + `/api/runs/${t.runId}/report.html`) },
        ]);
      };
      $('#rmore', el).onclick = (e) => {
        e.stopPropagation();
        App.openMenu(e.currentTarget, [
          { label: 'Open runner with this configuration', action: () => App.openRunner(m.collectionId, m.config.requestIds) },
          { label: 'Delete run', danger: true, action: async () => {
            if (!(await App.confirm('Delete run', 'Delete this run and its results?'))) return;
            await App.api('DELETE', '/api/runs/' + t.runId); App.closeTab(t.key, true); App.refreshRuns();
          } },
        ]);
      };
      if ($('#cmp', el)) $('#cmp', el).onclick = () => this.compare(t);
    }
    const tabs = perf ? [['summary', 'Summary'], ['tests', 'Tests'], ['errors', 'Errors'], ['console', 'Console']] : [['summary', 'Results'], ['console', 'Console']];
    $('#rep-tabs', el).innerHTML = tabs.map((x) => `<button class="subtab ${t.sub === x[0] ? 'active' : ''}" data-s="${x[0]}">${x[1]}${x[0] === 'errors' && d.errors.length ? ` <span class="cnt" style="color:var(--red)">(${d.errors.reduce((a, b) => a + b.count, 0)})</span>` : ''}</button>`).join('');
    const body = $('#rep-body', el);
    if (m.error && !running) {
      if (!$('#run-err', body)) body.insertAdjacentHTML('beforebegin', '');
    }
    if (t.sub === 'console') { this.drawConsole(t, body); return; }
    if (!perf) { this.drawFunctional(t, body); return; }
    if (t.sub === 'tests') { this.drawTests(t, body); return; }
    if (t.sub === 'errors') { this.drawErrors(t, body); return; }
    this.drawSummary(t, body);
  },
  /** Warnings about the load generator itself (CPU saturation, dropped iterations) and a capacity estimate. */
  generatorNotes(d) {
    const s = d.summary || {}, m = d.meta, cfg = m.config || {}, out = [];
    const warn = (title, txt) => out.push(`<div class="gen-note warn"><b>${title}</b> ${txt}</div>`);
    out.push(App.unresolvedNote(d.console));
    if (s.peakCpu >= 80) {
      warn(`Load generator CPU peaked at ${fmt(s.peakCpu, 1)}%.`, 'Above ~80% the machine running k6 becomes the bottleneck: response times and throughput may reflect this machine, not the API. Lower the load, or spread it over more load generators.');
    }
    if (s.droppedIterations) {
      warn(`k6 dropped ${fmt(s.droppedIterations)} iteration${s.droppedIterations > 1 ? 's' : ''}.`, `There were no free virtual users to hold the target rate${m.maxVus ? ` (max ${fmt(m.maxVus)} VUs)` : ''}, so the API received less load than planned. If response times went up, the API is saturated; otherwise raise <i>Max virtual users</i> under Advanced.`);
    }
    if (m.status !== 'running' && cfg.type === 'performance' && s.rps > 0 && s.peakCpu >= 5) {
      const nGen = Math.max(1, (d.agents || []).filter((a) => a.requests > 0).length);
      const cap = Math.floor(s.rps / nGen / (s.peakCpu / 100) * 0.8);
      try { localStorage.setItem('k6s.genCapacity', JSON.stringify({ rps: cap, run: m.number, coll: m.collectionName })); } catch (e) { /* ignore */ }
      out.push(`<div class="gen-note">Load generator${nGen > 1 ? 's' : ''}: ${fmt(s.rps / nGen, 1)} req/s ${nGen > 1 ? 'per machine ' : ''}at ${fmt(s.peakCpu, 1)}% peak CPU${nGen > 1 ? ' (busiest machine)' : ''} → roughly <b>${fmt(cap)} req/s per machine</b> at 80% CPU for this collection. <span class="muted">Rough estimate: CPU is measured for the whole machine (including the mock server, if it runs here).</span></div>`);
    }
    return out.join('');
  },
  drawSummary(t, body) {
    const d = t.data, s = d.summary || {}, m = d.meta;
    if (!$('#metrics', body)) {
      body.innerHTML = `<div id="run-err"></div><div id="gen-warn"></div><div class="metrics" id="metrics"></div><div class="thresholds" id="thr"></div>
        <div class="chart-tools"><div class="dd" id="dd-req"></div><div class="dd" id="dd-stat"></div></div>
        <div class="chart" id="chart"></div>
        <div class="details-head"><h3>Performance details for total duration</h3><div class="dd" id="dd-cols"></div></div>
        <div class="table-wrap" id="ptable"></div><div id="agents-panel"></div><div id="phases"></div>`;
      this.drawDropdowns(t, body);
    }
    $('#run-err', body).innerHTML = m.error ? `<div style="background:var(--red-soft);color:var(--red);padding:10px 12px;border-radius:6px;margin-top:8px;white-space:pre-wrap">${esc(m.error)}</div>` : '';
    $('#gen-warn', body).innerHTML = this.generatorNotes(d);
    $('#agents-panel', body).innerHTML = App.agentsPanel(d);
    const met = [['Total requests sent', fmt(s.total), 'total'], ['Requests/second', fmt(s.rps, 2), 'rps'], ['Avg. response time', fmt(s.avg) + ' ms', 'avg'],
      ['P90', fmt(s.p90) + ' ms', 'p90'], ['P95', fmt(s.p95) + ' ms', 'p95'], ['P99', fmt(s.p99) + ' ms', 'p99'],
      ['Error %', fmt(s.errorPct, 2), 'err', 'red'], ['Failure %', fmt(s.failurePct, 2), 'fail', 'green']];
    if (s.peakCpu !== undefined) met.push(['Peak CPU %', fmt(s.peakCpu, 1) + ' %', 'cpu'], ['Peak Memory %', fmt(s.peakMem, 1) + ' %', 'mem']);
    $('#metrics', body).innerHTML = met.map((x) => `<div class="metric"><div class="l">${x[0]} <i class="info" data-tip="${esc(METRIC_TIPS[x[2]])}">i</i></div><div class="v ${x[3] || ''}">${x[1]}</div></div>`).join('');
    const thr = m.thresholdResults || [];
    $('#thr', body).innerHTML = thr.map((x) => `<div class="th-chip"><span class="badge ${x.passed ? 'pass' : 'fail'}">${x.passed ? 'PASS' : 'FAIL'}</span>${esc(x.label)} <span class="muted">(actual ${fmt(x.actual, 2)})</span></div>`).join('')
      || ((m.config.thresholds || []).length && m.status === 'running' ? '<span class="hint">Pass/fail conditions are evaluated when the run finishes.</span>' : '');
    this.drawChart(t);
    this.drawTable(t);
    $('#phases', body).innerHTML = phaseTable(d.phases, m);
  },
  drawDropdowns(t, body) {
    const d = t.data;
    const reqDD = $('#dd-req', body), statDD = $('#dd-stat', body), colDD = $('#dd-cols', body);
    const reqLabel = () => (t.reqFilter.length ? (t.reqFilter.length === 1 ? (d.meta.requests[+t.reqFilter[0]] || {}).name : t.reqFilter.length + ' requests') : 'Filter by requests');
    const drawReq = () => {
      reqDD.innerHTML = `<button class="${t.reqFilter.length ? 'strong' : ''}">${esc(reqLabel())} ${ICONS.chev}</button>`;
      $('button', reqDD).onclick = (e) => {
        e.stopPropagation();
        if ($('.dd-pop', reqDD)) { $('.dd-pop', reqDD).remove(); return; }
        const pop = h(`<div class="dd-pop" data-keep="1"><input type="search" class="search" placeholder="Search requests">
          <div class="opt" data-all><input type="checkbox" ${!t.reqFilter.length ? 'checked' : ''}> All requests</div><div class="sep"></div>
          ${t.data.meta.requests.map((r) => `<label class="opt" data-q="${esc(r.name.toLowerCase())}"><input type="checkbox" value="${r.idx}" ${t.reqFilter.indexOf(String(r.idx)) >= 0 ? 'checked' : ''}><span class="method m-${r.method}" style="width:auto">${r.method}</span>${esc(r.name)}</label>`).join('')}</div>`);
        delete pop.dataset.keep;
        $('input.search', pop).oninput = (ev) => { const q = ev.target.value.toLowerCase(); $$('[data-q]', pop).forEach((o) => { o.style.display = o.dataset.q.indexOf(q) >= 0 ? '' : 'none'; }); };
        $('[data-all]', pop).onclick = () => { t.reqFilter = []; $$('[data-q] input', pop).forEach((i) => { i.checked = false; }); $('[data-all] input', pop).checked = true; drawReqBtn(); this.drawChart(t); };
        pop.addEventListener('change', (ev) => {
          if (!ev.target.value) return;
          t.reqFilter = $$('[data-q] input', pop).filter((i) => i.checked).map((i) => i.value);
          $('[data-all] input', pop).checked = !t.reqFilter.length;
          drawReqBtn(); this.drawChart(t);
        });
        reqDD.appendChild(pop);
      };
    };
    const drawReqBtn = () => { const b = $('button', reqDD); b.className = t.reqFilter.length ? 'strong' : ''; b.innerHTML = `${esc(reqLabel())} ${ICONS.chev}`; };
    drawReq();
    const drawStat = () => {
      statDD.innerHTML = `<button class="strong">${STATS.find((x) => x[0] === t.stat)[1]} ${ICONS.chev}</button>`;
      $('button', statDD).onclick = (e) => {
        e.stopPropagation();
        if ($('.dd-pop', statDD)) { $('.dd-pop', statDD).remove(); return; }
        const pop = h(`<div class="dd-pop"><input type="search" class="search" placeholder="Search">${STATS.map((x) => `<div class="opt ${t.stat === x[0] ? 'sel' : ''}" data-st="${x[0]}">${t.stat === x[0] ? '✓ ' : '&nbsp;&nbsp;&nbsp;'}${x[1]}</div>`).join('')}</div>`);
        $('input', pop).oninput = (ev) => { const q = ev.target.value.toLowerCase(); $$('[data-st]', pop).forEach((o) => { o.style.display = o.textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none'; }); };
        pop.onclick = (ev) => { const o = ev.target.closest('[data-st]'); if (o) { t.stat = o.dataset.st; drawStat(); this.drawChart(t); } };
        statDD.appendChild(pop);
        setTimeout(() => $('input', pop).focus(), 10);
      };
    };
    drawStat();
    if (!t.cols) t.cols = Object.fromEntries(COLS.map((c) => [c[0], true]));
    colDD.innerHTML = `<button class="btn sm" style="background:var(--bg-muted);border:0;height:32px;font-size:13.5px;color:var(--text)">Columns ${ICONS.chev}</button>`;
    $('button', colDD).onclick = (e) => {
      e.stopPropagation();
      if ($('.dd-pop', colDD)) { $('.dd-pop', colDD).remove(); return; }
      const pop = h(`<div class="dd-pop" style="bottom:calc(100% + 4px);top:auto"><div class="grp">Show Columns</div>
        <label class="opt"><input type="checkbox" checked disabled> #</label><label class="opt"><input type="checkbox" checked disabled> Request</label>
        ${COLS.map((c) => `<label class="opt"><input type="checkbox" value="${c[0]}" ${t.cols[c[0]] ? 'checked' : ''}> ${c[1]}</label>`).join('')}</div>`);
      pop.addEventListener('change', (ev) => { t.cols[ev.target.value] = ev.target.checked; this.drawTable(t); });
      colDD.appendChild(pop);
    };
  },
  drawChart(t) {
    const box = $('#chart', t._el);
    if (!box) return;
    const d = t.data, m = d.meta;
    const tl = t.reqFilter.length === 1 ? (d.timelineByRequest[t.reqFilter[0]] || [])
      : t.reqFilter.length > 1 ? mergeTimelines(t.reqFilter.map((i) => d.timelineByRequest[i])) : d.timeline;
    const statName = STATS.find((x) => x[0] === t.stat)[1];
    const series = [
      { key: 'rps', name: 'Requests/second', color: 'var(--c-rps)', axis: 'rps', data: tl.map((p) => ({ t: p.t, v: p.rps })), unit: ' req/s' },
      { key: 'resp', name: statName, color: 'var(--c-ms)', axis: 'ms', data: tl.map((p) => ({ t: p.t, v: p[t.stat] })), unit: ' ms' },
      { key: 'err', name: 'Error %', color: 'var(--c-err)', axis: 'pct', data: tl.map((p) => ({ t: p.t, v: p.errorPct })), unit: ' %' },
      { key: 'vu', name: 'Virtual users', color: 'var(--c-vu)', axis: 'vu', data: d.vus.map((p) => ({ t: p.t, v: p.v })), unit: ' VUs' },
    ];
    if (d.system && d.system.length) {
      series.push({ key: 'cpu', name: 'CPU %', color: 'var(--c-cpu)', axis: 'pct', dash: true, data: d.system.map((p) => ({ t: p.t, v: p.cpu })), unit: ' %' });
      series.push({ key: 'mem', name: 'Memory %', color: 'var(--c-mem)', axis: 'pct', dash: true, data: d.system.map((p) => ({ t: p.t, v: p.mem })), unit: ' %' });
    }
    series.forEach((s) => { s.hidden = !!t.hidden[s.key]; });
    const start = Math.floor(m.startedAt);
    const total = m.config.durationSec || 60;
    K6Chart.timeseries(box, {
      series: series, xRange: [start, Math.max(start + total, Math.floor(m.endedAt || 0))], height: 440,
      onToggle: (k, hid) => { t.hidden[k] = hid; },
    });
  },
  drawTable(t) {
    const w = $('#ptable', t._el);
    if (!w) return;
    const cols = COLS.filter((c) => t.cols[c[0]]);
    w.innerHTML = `<table class="dtable"><tr><th class="l">#</th><th class="l">Request</th>${cols.map((c) => `<th>${c[1]}</th>`).join('')}</tr>
      ${t.data.requests.map((r) => `<tr><td class="l muted">${r.idx + 1}</td><td class="l"><span class="method m-${r.method}">${r.method}</span>${esc(r.name)}</td>${cols.map((c) => `<td class="${c[3] || ''}">${c[2](r)}</td>`).join('')}</tr>`).join('')}</table>`;
  },
  drawTests(t, body) {
    const d = t.data;
    if (!d.tests.length) { body.innerHTML = '<div class="empty"><div class="big">No tests</div>Add <code>pm.test()</code> assertions in Post-response scripts. Each one becomes a k6 check, counted in Failure %.</div>'; return; }
    const names = d.meta.requests;
    body.innerHTML = `<div class="table-wrap" style="margin-top:12px"><table class="dtable"><tr><th class="l">Request</th><th class="l">Test</th><th>Passed</th><th>Failed</th><th>Pass rate</th></tr>
      ${d.tests.map((x) => { const tot = x.pass + x.fail; const pct = tot ? x.pass / tot * 100 : 0; const r = names[x.idx] || { name: x.idx, method: '' };
        return `<tr><td class="l"><span class="method m-${r.method}">${r.method}</span>${esc(r.name)}</td><td class="l">${esc(x.name)}</td><td class="green">${fmt(x.pass)}</td><td style="color:${x.fail ? 'var(--red)' : 'inherit'}">${fmt(x.fail)}</td>
        <td><span class="bar"><i style="width:${pct}%"></i></span> ${fmt(pct, 1)}%</td></tr>`; }).join('')}</table></div>`;
  },
  drawErrors(t, body) {
    const d = t.data;
    if (!d.errors.length) { body.innerHTML = '<div class="empty"><div class="big">No errors</div>All requests completed with a successful (2xx/3xx) status.</div>'; return; }
    const names = d.meta.requests;
    body.innerHTML = `<div class="table-wrap" style="margin-top:12px"><table class="dtable"><tr><th class="l">Request</th><th class="l">Status</th><th class="l">Error</th><th>Count</th><th>% of request</th></tr>
      ${d.errors.map((x) => { const r = names[x.idx] || { name: String(x.idx), method: '' }; const rq = d.requests[x.idx]; const pct = rq && rq.total ? x.count / rq.total * 100 : 0;
        return `<tr><td class="l"><span class="method m-${r.method}">${r.method}</span>${esc(r.name)}</td><td class="l">${esc(x.status || '–')}</td><td class="l" style="white-space:normal">${esc(x.error)}</td><td>${fmt(x.count)}</td><td>${fmt(pct, 2)}</td></tr>`; }).join('')}</table></div>`;
  },
  drawConsole(t, body) {
    const c = t.data.console || [];
    body.innerHTML = c.length ? `<div class="console-list" style="margin-top:12px">${c.map((x) => `<div class="lvl-${esc(x.level)}">[${esc(x.level)}] ${esc(x.msg)}</div>`).join('')}</div>`
      : '<div class="empty">No console output. Messages from <code>console.log()</code> in scripts and k6 warnings appear here.</div>';
  },
  drawFunctional(t, body) {
    const d = t.data, m = d.meta;
    const res = t.results;
    let pass = 0, fail = 0, timeSum = 0;
    res.forEach((r) => { (r.tests || []).forEach((x) => { if (!x.skipped) { if (x.passed) pass++; else fail++; } }); timeSum += r.time || 0; });
    const failedReq = (r) => (r.tests || []).some((x) => !x.passed) || (r.scriptErrors || []).length || !r.status;
    const shown = res.filter((r) => t.fnFilter === 'all' || (t.fnFilter === 'failed' ? failedReq(r) : !failedReq(r)));
    let html = `${m.error ? `<div style="background:var(--red-soft);color:var(--red);padding:10px 12px;border-radius:6px;margin-top:8px;white-space:pre-wrap">${esc(m.error)}</div>` : ''}${App.unresolvedNote(d.console)}
      <div class="metrics"><div class="metric"><div class="l">Iterations</div><div class="v">${fmt(d.iterations || 0)}${m.status === 'running' ? ' / ' + m.config.iterations : ''}</div></div>
      <div class="metric"><div class="l">Duration</div><div class="v">${fmtDur(m.elapsed || 0)}</div></div>
      <div class="metric"><div class="l">All tests</div><div class="v">${fmt(pass + fail)}</div></div>
      <div class="metric"><div class="l">Passed</div><div class="v green">${fmt(pass)}</div></div>
      <div class="metric"><div class="l">Failed</div><div class="v red">${fmt(fail)}</div></div>
      <div class="metric"><div class="l">Avg. Resp. Time</div><div class="v">${fmt(res.length ? timeSum / res.length : 0)} ms</div></div></div>
      <div style="display:flex;gap:10px;align-items:center;margin:16px 0 4px"><div class="seg">${[['all', 'All'], ['passed', 'Passed'], ['failed', 'Failed']].map((x) => `<button data-ff="${x[0]}" class="${t.fnFilter === x[0] ? 'active' : ''}">${x[1]}</button>`).join('')}</div>
      <span class="hint">Click a request to see its request and response.</span></div>`;
    if ((d.phases || []).length) html = html.replace('<div style="display:flex;gap:10px;align-items:center;margin:16px 0 4px">', phaseTable(d.phases, m) + '<div style="display:flex;gap:10px;align-items:center;margin:16px 0 4px">');
    let lastIter = -1;
    shown.forEach((r) => {
      if (r.iter !== lastIter) { lastIter = r.iter; html += `<div class="iter-h">Iteration ${r.iter + 1}</div>`; }
      const key = res.indexOf(r);
      const ok = r.status >= 200 && r.status < 400;
      html += `<div class="fn-row"><div class="fn-main" data-open="${key}"><span class="method m-${r.method}" style="text-align:left">${r.method}</span><span>${esc(r.name)}</span>
        <span class="url">${esc(r.url)}</span><span style="color:${ok ? 'var(--green)' : 'var(--red)'}">${r.status || 'ERR'}</span><span>${fmt(r.time)} ms</span><span class="size">${fmtBytes(r.size || 0)}</span></div>`;
      if ((r.tests || []).length || (r.scriptErrors || []).length || r.error || (r.unresolved || []).length) {
        html += `<div class="fn-tests">${(r.unresolved || []).map((u) => `<div class="t"><span class="badge warn">VAR</span><code>{{${esc(u.name)}}}</code> sent as text <span class="muted">| ${esc(u.hint)}</span></div>`).join('')}${(r.tests || []).map((x) => `<div class="t"><span class="badge ${x.skipped ? 'skip' : x.passed ? 'pass' : 'fail'}">${x.skipped ? 'SKIP' : x.passed ? 'PASS' : 'FAIL'}</span>${esc(x.name)}${x.error ? ` <span class="err">| ${esc(x.error)}</span>` : ''}</div>`).join('')}
          ${(r.scriptErrors || []).map((x) => `<div class="err">${esc(x)}</div>`).join('')}${r.error && !r.status ? `<div class="err">${esc(r.error)}</div>` : ''}</div>`;
      }
      if (t.open[key]) {
        let pretty = r.body || '';
        try { pretty = JSON.stringify(JSON.parse(r.body), null, 2); } catch (e) { /* raw */ }
        const rb = typeof r.reqBody === 'string' ? r.reqBody : (r.reqBody ? JSON.stringify(r.reqBody, null, 2) : '');
        html += `<div class="fn-detail"><div class="box"><div class="section-title">Request headers</div><pre class="code">${esc(Object.keys(r.reqHeaders || {}).map((k) => k + ': ' + r.reqHeaders[k]).join('\n'))}</pre>
          ${rb ? `<div class="section-title">Request body</div><pre class="code">${CodeEdit.highlight(rb, 'text')}</pre>` : ''}</div>
          <div class="box"><div class="section-title">Response headers</div><pre class="code">${esc(Object.keys(r.resHeaders || {}).map((k) => k + ': ' + r.resHeaders[k]).join('\n'))}</pre>
          <div class="section-title">Response body${r.truncated ? ' (truncated)' : ''}</div><pre class="code">${pretty ? App.highlightJson(pretty) : '<span class="muted">Response body not persisted.</span>'}</pre></div></div>`;
      }
      html += '</div>';
    });
    if (!shown.length) html += `<div class="empty">${m.status === 'running' ? '<span class="spinner"></span> Waiting for results…' : 'No requests match this filter.'}</div>`;
    const sc = $('#tab-content').scrollTop;
    body.innerHTML = html;
    $('#tab-content').scrollTop = sc;
    body.onclick = (e) => {
      const f = e.target.closest('[data-ff]');
      if (f) { t.fnFilter = f.dataset.ff; this.drawFunctional(t, body); return; }
      const o = e.target.closest('[data-open]');
      if (o) { t.open[o.dataset.open] = !t.open[o.dataset.open]; this.drawFunctional(t, body); }
    };
  },
  async compare(t) {
    const m = t.data.meta;
    const runs = (await App.api('GET', '/api/runs?collectionId=' + m.collectionId)).filter((r) => r.id !== m.id && r.type !== 'functional' && r.status !== 'running');
    if (!runs.length) { App.toast('No other performance runs of this collection to compare with'); return; }
    const md = App.modal({
      title: 'Compare runs', wide: true,
      body: `<div class="field"><label>Compare #${m.number} with</label><select id="cmp-sel">${runs.map((r) => `<option value="${r.id}">#${r.number} · ${esc(r.profileLabel)} · ${loadLabel(r.config)} · ${fmtDate(r.startedAt)}</option>`).join('')}</select></div><div id="cmp-out" style="margin-top:16px"></div>`,
    });
    const draw = async () => {
      const other = await App.api('GET', '/api/runs/' + $('#cmp-sel', md.body).value);
      const a = t.data.summary, b = other.summary;
      const rows = [['Total requests', 'total', 0, 1], ['Requests/second', 'rps', 2, 1], ['Avg. response time (ms)', 'avg', 0, -1], ['P90 (ms)', 'p90', 0, -1], ['P95 (ms)', 'p95', 0, -1], ['P99 (ms)', 'p99', 0, -1], ['Error %', 'errorPct', 2, -1], ['Failure %', 'failurePct', 2, -1]];
      $('#cmp-out', md.body).innerHTML = `<table class="dtable cmp-table"><tr><th class="l">Metric</th><th>#${m.number} (this run)</th><th>#${other.meta.number}</th><th>Difference</th></tr>
        ${rows.map((r) => { const va = a[r[1]] || 0, vb = b[r[1]] || 0; const diff = va - vb; const pct = vb ? diff / vb * 100 : 0;
          const cls = Math.abs(diff) < 1e-9 ? '' : (diff * r[3] > 0 ? 'better' : 'worse');
          return `<tr><td class="l">${r[0]}</td><td>${fmt(va, r[2])}</td><td>${fmt(vb, r[2])}</td><td class="${cls}">${diff > 0 ? '+' : ''}${fmt(diff, r[2])} ${vb ? `(${pct > 0 ? '+' : ''}${fmt(pct, 1)}%)` : ''}</td></tr>`; }).join('')}</table>
        <p class="hint">Green means this run performed better; red means worse.</p>`;
    };
    $('#cmp-sel', md.body).onchange = draw;
    draw();
  },
};
