/* KLA6 — core: state, API, sidebar, tabs, modals */
'use strict';

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = (p) => (p || '') + Math.random().toString(16).slice(2, 14);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const fmt = (v, d) => (v === undefined || v === null || isNaN(v) ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 0 : d, minimumFractionDigits: d === undefined ? 0 : d }));
const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(2) + ' KB' : (n / 1048576).toFixed(2) + ' MB');
const fmtDate = (ts) => { const d = new Date(ts * 1000); return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }) + ' ' + d.toLocaleTimeString('en-US'); };
const fmtDur = (s) => { s = Math.round(s); if (s < 60) return s + ' sec' + (s === 1 ? '' : 's'); const m = Math.round(s / 60); return m + ' min' + (m === 1 ? '' : 's'); };
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

const ICONS = {
  coll: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 4.5h10v8.5H3z"/><path d="M4.5 2.8h7"/></svg>',
  folder: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M2 4h4.2l1.3 1.5H14v7H2z"/></svg>',
  env: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M2 6.5h12M5.5 3v10"/></svg>',
  caret: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M3 1.5L7 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  more: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>',
  close: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.4"/></svg>',
  plus: '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.4"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9"/></svg>',
  drag: '<svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor"><circle cx="3" cy="3" r="1.1"/><circle cx="7" cy="3" r="1.1"/><circle cx="3" cy="7" r="1.1"/><circle cx="7" cy="7" r="1.1"/><circle cx="3" cy="11" r="1.1"/><circle cx="7" cy="11" r="1.1"/></svg>',
  chev: '<svg width="11" height="11" viewBox="0 0 12 12"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  chevUp: '<svg width="11" height="11" viewBox="0 0 12 12"><path d="M2.5 7.5L6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  swap: '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 7h13l-3-3M17 13H4l3 3"/></svg>',
  link: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1"/></svg>',
  run: '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.5v11l9-5.5z"/></svg>',
  search: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
  upload: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 11V2.5M4.5 6L8 2.5 11.5 6M2.5 13.5h11"/></svg>',
};

const App = {
  S: {
    collections: [], envs: [], runs: [], datafiles: [], system: {},
    activeEnv: localStorage.getItem('k6s.env') || '', panel: 'collections',
    expanded: new Set(JSON.parse(localStorage.getItem('k6s.expanded') || '[]')),
    tabs: [], active: null, filter: '',
  },
  views: {}, // tab type -> {render(tab, el), title(tab), destroy(tab)}
};
const S = App.S;

// ------------------------------------------------------------------- API --
async function api(method, url, body, isForm) {
  const opt = { method: method, headers: {} };
  if (body !== undefined) {
    if (isForm) opt.body = body;
    else { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  }
  const r = await fetch(url, opt);
  const ct = r.headers.get('content-type') || '';
  const data = ct.indexOf('json') >= 0 ? await r.json() : await r.text();
  if (r.status === 401 && data && data.login) { location.href = '/login'; throw new Error('Login required'); }
  if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
  return data;
}
App.api = api;

function toast(msg, type) {
  const t = h(`<div class="toast ${type || ''}">${esc(msg)}</div>`);
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), type === 'error' ? 6000 : 3000);
}
App.toast = toast;

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime || 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
App.download = download;

async function copyText(s) {
  try { await navigator.clipboard.writeText(s); toast('Copied to clipboard', 'success'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = s; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Copied to clipboard', 'success'); } catch (e2) { toast('Copy failed', 'error'); }
    ta.remove();
  }
}
App.copyText = copyText;

// ------------------------------------------------------------- menus etc --
function closeMenus() { $$('.menu').forEach((m) => m.remove()); }
function openMenu(anchor, items) {
  closeMenus();
  const m = h('<div class="menu"></div>');
  items.forEach((it) => {
    if (it === 'sep') { m.appendChild(h('<div class="sep"></div>')); return; }
    const b = h(`<button class="${it.danger ? 'danger' : ''}">${esc(it.label)}</button>`);
    b.onclick = (e) => { e.stopPropagation(); closeMenus(); it.action(); };
    m.appendChild(b);
  });
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, right: anchor.x };
  let x = r.left, y = r.bottom + 4;
  const mw = m.offsetWidth, mh = m.offsetHeight;
  if (x + mw > window.innerWidth - 8) x = Math.max(8, (r.right || x) - mw);
  if (y + mh > window.innerHeight - 8) y = Math.max(8, (r.top || y) - mh - 4);
  m.style.left = x + 'px'; m.style.top = y + 'px';
}
App.openMenu = openMenu;

/** Postman-style select. options: [{group:'Title'} | {value, label}]. Returns the button element. */
function selectBox(opts) {
  const b = h(`<button type="button" class="sbox"></button>`);
  const label = () => {
    const o = opts.options.find((x) => x.value !== undefined && x.value === opts.value);
    b.classList.toggle('ph', !o);
    b.innerHTML = `<span>${esc(o ? o.label : (opts.placeholder || 'Select option'))}</span>${ICONS.chev}`;
  };
  label();
  b.onclick = (e) => {
    e.stopPropagation();
    if (b.classList.contains('open')) { closeSelects(); return; }
    closeSelects();
    b.classList.add('open');
    const pop = h(`<div class="sbox-pop ${opts.check === false ? 'nocheck' : ''}"></div>`);
    opts.options.forEach((o) => {
      if (o.group) { pop.appendChild(h(`<div class="grp">${esc(o.group)}</div>`)); return; }
      const it = h(`<div class="opt ${o.value === opts.value ? 'sel' : ''}">${esc(o.label)}</div>`);
      it.onclick = (ev) => { ev.stopPropagation(); opts.value = o.value; label(); closeSelects(); if (opts.onChange) opts.onChange(o.value); };
      pop.appendChild(it);
    });
    document.body.appendChild(pop);
    const r = b.getBoundingClientRect();
    pop.style.minWidth = Math.max(r.width, opts.minWidth || 0) + 'px';
    const ph = pop.offsetHeight;
    let y = r.bottom + 4;
    if (y + ph > window.innerHeight - 8 && r.top - ph - 4 > 8) y = r.top - ph - 4;
    let x = r.left;
    if (x + pop.offsetWidth > window.innerWidth - 8) x = Math.max(8, r.right - pop.offsetWidth);
    pop.style.left = x + 'px'; pop.style.top = y + 'px';
  };
  b.setValue = (v) => { opts.value = v; label(); };
  return b;
}
function closeSelects() {
  $$('.sbox-pop').forEach((p) => p.remove());
  $$('.sbox.open').forEach((x) => x.classList.remove('open'));
}
App.selectBox = selectBox;
App.closeSelects = closeSelects;
document.addEventListener('click', (e) => { if (!e.target.closest('.sbox-pop')) closeSelects(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSelects(); });
document.addEventListener('scroll', (e) => { if (!(e.target.closest && e.target.closest('.sbox-pop'))) closeSelects(); }, true);
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu')) closeMenus();
  if (!e.target.closest('.dd')) $$('.dd-pop').forEach((p) => { if (!p.dataset.keep) p.remove(); });
  if (!e.target.closest('.combo')) $$('.combo-pop').forEach((p) => p.remove());
});

function modal(opts) {
  const back = h(`<div class="modal-back"><div class="modal ${opts.wide ? 'wide' : ''}">
    <div class="modal-h"><h3>${esc(opts.title)}</h3><button class="icon-btn" data-x>${ICONS.close}</button></div>
    <div class="modal-b"></div><div class="modal-f"></div></div></div>`);
  const body = $('.modal-b', back), foot = $('.modal-f', back);
  if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.appendChild(opts.body);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); if (opts.onClose) opts.onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  (opts.buttons || []).forEach((b) => {
    const btn = h(`<button class="btn ${b.cls || ''}">${esc(b.label)}</button>`);
    btn.onclick = async () => { if (b.action) { const r = await b.action(body, btn); if (r === false) return; } close(); };
    foot.appendChild(btn);
  });
  if (!(opts.buttons || []).length) foot.remove();
  $('[data-x]', back).onclick = close;
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.body.appendChild(back);
  if (opts.onMount) opts.onMount(body, close);
  const first = $('input,textarea,select', body);
  if (first && !opts.noFocus) setTimeout(() => first.focus(), 30);
  return { el: back, body: body, close: close };
}
App.modal = modal;

function askText(title, label, value) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title: title,
      body: `<div class="field"><label>${esc(label)}</label><input type="text" id="ask-v" value="${esc(value || '')}"></div>`,
      buttons: [
        { label: 'Cancel', action: () => { done = true; resolve(null); } },
        { label: 'Save', cls: 'primary', action: (b) => { done = true; resolve($('#ask-v', b).value.trim()); } },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
    const inp = $('#ask-v', m.body);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { done = true; resolve(inp.value.trim()); m.close(); } });
    setTimeout(() => inp.select(), 40);
  });
}
App.askText = askText;

function confirmDlg(title, message, okLabel) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title: title, body: `<p style="margin:0;line-height:1.5">${esc(message)}</p>`, noFocus: true,
      buttons: [
        { label: 'Cancel', action: () => { done = true; resolve(false); } },
        { label: okLabel || 'Delete', cls: 'danger', action: () => { done = true; resolve(true); } },
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}
App.confirm = confirmDlg;

// ------------------------------------------------------------ tree utils --
function findNode(items, id, parents) {
  parents = parents || [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.id === id) return { node: it, list: items, index: i, parents: parents };
    if (it.type === 'folder') {
      const r = findNode(it.items || [], id, parents.concat([it]));
      if (r) return r;
    }
  }
  return null;
}
function walkRequests(items, parents, out) {
  out = out || []; parents = parents || [];
  items.forEach((it) => {
    if (it.type === 'folder') walkRequests(it.items || [], parents.concat([it]), out);
    else out.push({ req: it, parents: parents });
  });
  return out;
}
function reassignIds(node) {
  node.id = uid(node.type === 'folder' ? 'f_' : 'r_');
  (node.items || []).forEach(reassignIds);
}
App.findNode = findNode;
App.walkRequests = walkRequests;
const getColl = (id) => S.collections.find((c) => c.id === id);
App.getColl = getColl;
const getEnv = (id) => S.envs.find((e) => e.id === id);
App.getEnv = getEnv;

function newRequest(name) {
  return {
    id: uid('r_'), type: 'request', name: name || 'New Request', method: 'GET', url: '', description: '',
    params: [], pathVariables: [], headers: [], auth: { type: 'inherit' },
    body: { mode: 'none', raw: '', language: 'json', urlencoded: [], formdata: [], graphql: { query: '', variables: '' } },
    scripts: { pre: '', post: '' },
    settings: { followRedirects: true, maxRedirects: 10, sslVerify: true, timeout: 0, encodeUrl: true, disableCookieJar: false },
  };
}
function newFolder(name) { return { id: uid('f_'), type: 'folder', name: name || 'New Folder', description: '', auth: { type: 'inherit' }, scripts: { pre: '', post: '' }, items: [] }; }
App.newRequest = newRequest;

// ------------------------------------------------------------------ data --
async function loadAll() {
  const [cols, envs, runs, dfs, sys] = await Promise.all([
    api('GET', '/api/collections'), api('GET', '/api/environments'), api('GET', '/api/runs'),
    api('GET', '/api/datafiles'), api('GET', '/api/system'),
  ]);
  S.collections = cols; S.envs = envs; S.runs = runs; S.datafiles = dfs; S.system = sys;
  if (S.activeEnv && !getEnv(S.activeEnv)) S.activeEnv = '';
  $('#studio-ver').textContent = sys.version ? 'v' + sys.version : '';
  $('#studio-ver').title = sys.version ? 'KLA6 ' + sys.version + ' (released ' + sys.releaseDate + ')' : '';
  $('#k6ver').textContent = sys.k6 ? sys.k6.split(' (')[0] : 'k6 not found';
  if (!sys.k6) $('#k6ver').style.color = 'var(--red)';
  const ub = $('#btn-user');
  if (sys.authEnabled && sys.user) {
    ub.hidden = false;
    ub.textContent = sys.user + ' · Sign out';
    ub.onclick = async () => { await api('POST', '/api/logout'); location.href = '/login'; };
  }
  renderEnvSelect();
  renderSidebar();
}
App.loadAll = loadAll;

async function saveColl(c, quiet) {
  const saved = await api('PUT', '/api/collections/' + c.id, c);
  const i = S.collections.findIndex((x) => x.id === c.id);
  if (i >= 0) S.collections[i] = saved; else S.collections.unshift(saved);
  renderSidebar();
  if (!quiet) toast('Saved', 'success');
  return saved;
}
App.saveColl = saveColl;

async function refreshRuns() { S.runs = await api('GET', '/api/runs'); if (S.panel === 'runs') renderSidebar(); }
App.refreshRuns = refreshRuns;
async function refreshEnvs() { S.envs = await api('GET', '/api/environments'); renderEnvSelect(); if (S.panel === 'environments') renderSidebar(); }
App.refreshEnvs = refreshEnvs;
async function refreshDatafiles() { S.datafiles = await api('GET', '/api/datafiles'); if (S.panel === 'datafiles') renderSidebar(); }
App.refreshDatafiles = refreshDatafiles;

// ----------------------------------------------------------- environment --
function renderEnvSelect() {
  const sel = $('#env-select');
  sel.innerHTML = '<option value="">No environment</option>' + S.envs.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
  sel.value = S.activeEnv || '';
}
function setActiveEnv(id) {
  S.activeEnv = id || '';
  localStorage.setItem('k6s.env', S.activeEnv);
  renderEnvSelect();
  App.views.runner && S.tabs.filter((t) => t.type === 'runner').forEach((t) => t._refreshEnv && t._refreshEnv());
}
App.setActiveEnv = setActiveEnv;

// --------------------------------------------------------------- sidebar --
function renderSidebar() {
  const panel = $('#side-panel');
  $$('#side-nav button').forEach((b) => b.classList.toggle('active', b.dataset.panel === S.panel));
  const p = S.panel;
  if (p === 'collections') {
    panel.innerHTML = `<div class="side-head"><span class="title">Collections</span>
      <button class="icon-btn" data-act="new-coll" title="New collection">${ICONS.plus}</button>
      <button class="icon-btn" data-act="import" title="Import">${ICONS.upload}</button></div>
      <div class="side-search"><input type="search" placeholder="Search collections" value="${esc(S.filter)}" id="side-filter"></div>
      <div class="side-body" id="tree"></div>`;
    renderTree();
    $('#side-filter').oninput = (e) => { S.filter = e.target.value; renderTree(); };
  } else if (p === 'environments') {
    panel.innerHTML = `<div class="side-head"><span class="title">Environments</span>
      <button class="icon-btn" data-act="new-env" title="New environment">${ICONS.plus}</button>
      <button class="icon-btn" data-act="import" title="Import environment">${ICONS.upload}</button></div>
      <div class="side-body">${S.envs.length ? S.envs.map((e) => `
        <div class="tree-row ${S.active === 'env:' + e.id ? 'active' : ''}" data-env="${e.id}" style="padding-left:12px">
          <span class="ico">${ICONS.env}</span><span class="name">${esc(e.name)}</span>
          ${S.activeEnv === e.id ? '<span class="pill completed" style="height:18px;font-size:11px">active</span>' : ''}
          <button class="icon-btn more" data-env-more="${e.id}">${ICONS.more}</button></div>`).join('')
        : '<div class="empty"><div class="big">No environments</div>Environments hold variables such as <code>baseUrl</code> or tokens. Create one or import a Postman environment.</div>'}</div>`;
  } else if (p === 'runs') {
    panel.innerHTML = `<div class="side-head"><span class="title">Runs</span>
      <button class="icon-btn" data-act="refresh-runs" title="Refresh"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M13 8a5 5 0 11-1.5-3.6M13 2.5V5h-2.5"/></svg></button></div>
      <div class="side-body">${S.runs.length ? S.runs.map((r) => `
        <div class="list-row" data-run="${r.id}">
          <div class="r1"><span class="name">${esc(r.collectionName)} <span class="muted">(#${r.number})</span></span><span class="pill ${r.status}">${esc(r.status)}</span></div>
          <div class="r2">${r.type === 'functional' ? 'Functional' : 'Performance · ' + esc(r.profileLabel || '') + ' · ' + App.loadLabel(r.config)}</div>
          <div class="r2">${fmtDate(r.startedAt)}</div></div>`).join('')
        : '<div class="empty"><div class="big">No runs yet</div>Open a collection and click <b>Run</b> to start a functional or performance test.</div>'}</div>`;
  } else if (p === 'datafiles') {
    panel.innerHTML = `<div class="side-head"><span class="title">Iteration data files</span>
      <button class="icon-btn" data-act="upload-data" title="Upload CSV/JSON">${ICONS.upload}</button></div>
      <div class="side-body">${S.datafiles.length ? S.datafiles.map((d) => `
        <div class="list-row" data-df="${d.id}"><div class="r1"><span class="name">${esc(d.name)}</span>
          <button class="icon-btn" data-df-del="${d.id}" title="Delete">${ICONS.trash}</button></div>
          <div class="r2">${d.count} rows · ${esc((d.columns || []).join(', '))}</div></div>`).join('')
        : '<div class="empty"><div class="big">No data files</div>Upload a CSV or JSON file. Each row becomes iteration data, available as <code>{{column}}</code> or <code>pm.iterationData.get()</code>.</div>'}</div>`;
  }
}
App.renderSidebar = renderSidebar;

function matchesFilter(node, f) {
  if (!f) return true;
  if ((node.name || '').toLowerCase().indexOf(f) >= 0) return true;
  return (node.items || []).some((x) => matchesFilter(x, f));
}

function renderTree() {
  const tree = $('#tree');
  if (!tree) return;
  const f = S.filter.toLowerCase();
  if (!S.collections.length) {
    tree.innerHTML = `<div class="empty"><div class="big">Start testing</div>Import a Postman, OpenAPI/Swagger, Apidog, Insomnia, HAR or cURL file — or create a collection manually.<br><br>
      <button class="btn primary sm" data-act="import">Import</button> <button class="btn sm" data-act="new-coll">New collection</button></div>`;
    return;
  }
  const activeId = (S.active || '').split(':')[1];
  const row = (node, depth, coll) => {
    if (!matchesFilter(node, f)) return '';
    const pad = 8 + depth * 14;
    if (node.type === 'request') {
      return `<div class="tree-row ${activeId === node.id ? 'active' : ''}" data-req="${node.id}" data-coll="${coll.id}" style="padding-left:${pad + 2}px">
        <span class="method m-${node.method}">${node.method === 'DELETE' ? 'DEL' : node.method === 'OPTIONS' ? 'OPT' : node.method}</span>
        <span class="name">${esc(node.name)}</span><button class="icon-btn more" data-more="req" data-id="${node.id}" data-coll="${coll.id}">${ICONS.more}</button></div>`;
    }
    const open = S.expanded.has(node.id) || !!f;
    const isColl = !node.type;
    let s = `<div class="tree-row ${activeId === node.id ? 'active' : ''}" data-${isColl ? 'cid' : 'fid'}="${node.id}" data-coll="${coll.id}" style="padding-left:${pad}px">
      <span class="caret ${open ? 'open' : ''}" data-toggle="${node.id}">${ICONS.caret}</span><span class="ico">${isColl ? ICONS.coll : ICONS.folder}</span>
      <span class="name">${esc(node.name)}</span><button class="icon-btn more" data-more="${isColl ? 'coll' : 'folder'}" data-id="${node.id}" data-coll="${coll.id}">${ICONS.more}</button></div>`;
    if (open) {
      const kids = node.items || [];
      if (!kids.length) s += `<div class="tree-row muted" style="padding-left:${pad + 36}px;cursor:default;font-size:12px">This ${isColl ? 'collection' : 'folder'} is empty. <a data-add-req="${node.id}" data-coll="${coll.id}" style="margin-left:4px">Add a request</a></div>`;
      kids.forEach((k) => { s += row(k, depth + 1, coll); });
    }
    return s;
  };
  tree.innerHTML = S.collections.map((c) => row(c, 0, c)).join('');
}
App.renderTree = renderTree;

function toggleExpand(id, force) {
  if (force === true || (force === undefined && !S.expanded.has(id))) S.expanded.add(id); else S.expanded.delete(id);
  localStorage.setItem('k6s.expanded', JSON.stringify(Array.from(S.expanded)));
  renderTree();
}

async function addRequestTo(collId, parentId) {
  const c = getColl(collId);
  const r = newRequest();
  const base = (c.variables || []).find((v) => v.key === 'baseUrl');
  if (base) r.url = '{{baseUrl}}/';
  if (parentId && parentId !== c.id) findNode(c.items, parentId).node.items.push(r); else c.items.push(r);
  S.expanded.add(c.id); if (parentId) S.expanded.add(parentId);
  await saveColl(c, true);
  openRequest(collId, r.id);
}
App.addRequestTo = addRequestTo;

async function sidebarMenu(btn) {
  const kind = btn.dataset.more, id = btn.dataset.id, c = getColl(btn.dataset.coll);
  if (kind === 'coll') {
    openMenu(btn, [
      { label: 'Run collection', action: () => App.openRunner(c.id) },
      { label: 'Add request', action: () => addRequestTo(c.id) },
      { label: 'Add folder', action: async () => { const n = await askText('New folder', 'Folder name', 'New Folder'); if (n) { c.items.push(newFolder(n)); S.expanded.add(c.id); await saveColl(c, true); } } },
      'sep',
      { label: 'Rename', action: async () => { const n = await askText('Rename collection', 'Name', c.name); if (n) { c.name = n; await saveColl(c, true); refreshTabTitles(); } } },
      { label: 'Duplicate', action: async () => { const d = await api('POST', '/api/collections/' + c.id + '/duplicate'); S.collections.unshift(d); renderSidebar(); } },
      { label: 'Export as Postman collection', action: () => { window.location = '/api/collections/' + c.id + '/export?format=postman'; } },
      { label: 'Export as k6 script', action: () => { window.location = '/api/collections/' + c.id + '/export?format=k6&environmentId=' + (S.activeEnv || ''); } },
      'sep',
      { label: 'Delete', danger: true, action: async () => {
        if (!(await confirmDlg('Delete collection', `Delete "${c.name}"? This cannot be undone.`))) return;
        await api('DELETE', '/api/collections/' + c.id);
        S.collections = S.collections.filter((x) => x.id !== c.id);
        S.tabs.filter((t) => t.collId === c.id).forEach((t) => closeTab(t.key, true));
        renderSidebar();
      } },
    ]);
  } else if (kind === 'folder') {
    const f = findNode(c.items, id);
    openMenu(btn, [
      { label: 'Run folder', action: () => App.openRunner(c.id, walkRequests(f.node.items).map((x) => x.req.id)) },
      { label: 'Add request', action: () => addRequestTo(c.id, id) },
      { label: 'Add folder', action: async () => { const n = await askText('New folder', 'Folder name', 'New Folder'); if (n) { f.node.items.push(newFolder(n)); S.expanded.add(id); await saveColl(c, true); } } },
      'sep',
      { label: 'Rename', action: async () => { const n = await askText('Rename folder', 'Name', f.node.name); if (n) { f.node.name = n; await saveColl(c, true); refreshTabTitles(); } } },
      { label: 'Duplicate', action: async () => { const d = clone(f.node); reassignIds(d); d.name += ' Copy'; f.list.splice(f.index + 1, 0, d); await saveColl(c, true); } },
      { label: 'Delete', danger: true, action: async () => {
        if (!(await confirmDlg('Delete folder', `Delete "${f.node.name}" and all its requests?`))) return;
        f.list.splice(f.index, 1); await saveColl(c, true);
      } },
    ]);
  } else {
    const f = findNode(c.items, id);
    openMenu(btn, [
      { label: 'Open', action: () => openRequest(c.id, id) },
      { label: 'Rename', action: async () => { const n = await askText('Rename request', 'Name', f.node.name); if (n) { f.node.name = n; const t = S.tabs.find((x) => x.key === 'req:' + id); if (t) t.draft.name = n; await saveColl(c, true); refreshTabTitles(); if (t && S.active === t.key) renderActive(); } } },
      { label: 'Duplicate', action: async () => { const d = clone(f.node); d.id = uid('r_'); d.name += ' Copy'; f.list.splice(f.index + 1, 0, d); await saveColl(c, true); openRequest(c.id, d.id); } },
      { label: 'Move up', action: async () => { if (f.index > 0) { f.list.splice(f.index - 1, 0, f.list.splice(f.index, 1)[0]); await saveColl(c, true); } } },
      { label: 'Move down', action: async () => { if (f.index < f.list.length - 1) { f.list.splice(f.index + 1, 0, f.list.splice(f.index, 1)[0]); await saveColl(c, true); } } },
      { label: 'Delete', danger: true, action: async () => {
        if (!(await confirmDlg('Delete request', `Delete "${f.node.name}"?`))) return;
        f.list.splice(f.index, 1); await saveColl(c, true); closeTab('req:' + id, true);
      } },
    ]);
  }
}

async function renameEnv(e) {
  const n = ((await askText('Rename environment', 'Name', e.name)) || '').trim();
  if (!n || n === e.name) return;
  await refreshEnvs();  // simpan dari data terbaru, supaya perubahan lain tidak tertimpa
  const cur = getEnv(e.id);
  if (!cur) return;
  await api('PUT', '/api/environments/' + e.id, Object.assign(clone(cur), { name: n }));
  const t = S.tabs.find((x) => x.key === 'env:' + e.id);
  if (t && t.draft) t.draft.name = n;  // editor yang terbuka ikut berganti nama (juga bila belum disimpan)
  await refreshEnvs();
  refreshTabTitles();
  if (t && S.active === t.key) renderActive();
  toast('Environment renamed', 'success');
}

function envMenu(btn) {
  const e = getEnv(btn.dataset.envMore);
  openMenu(btn, [
    { label: S.activeEnv === e.id ? 'Deactivate' : 'Set as active', action: () => setActiveEnv(S.activeEnv === e.id ? '' : e.id) },
    { label: 'Rename', action: () => renameEnv(e) },
    { label: 'Duplicate', action: async () => { await api('POST', '/api/environments', { name: e.name + ' Copy', values: clone(e.values) }); refreshEnvs(); } },
    { label: 'Export', action: () => { window.location = '/api/environments/' + e.id + '/export'; } },
    'sep',
    { label: 'Delete', danger: true, action: async () => {
      if (!(await confirmDlg('Delete environment', `Delete "${e.name}"?`))) return;
      await api('DELETE', '/api/environments/' + e.id); closeTab('env:' + e.id, true);
      if (S.activeEnv === e.id) setActiveEnv('');
      refreshEnvs();
    } },
  ]);
}

function bindSidebar() {
  $('#side-nav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-panel]');
    if (!b) return;
    S.panel = b.dataset.panel;
    if (S.panel === 'runs') refreshRuns();
    renderSidebar();
  });
  $('#side-panel').addEventListener('click', async (e) => {
    const t = e.target;
    const act = t.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'new-coll') newCollection();
      else if (a === 'import') openImport();
      else if (a === 'new-env') newEnvironment();
      else if (a === 'refresh-runs') refreshRuns();
      else if (a === 'upload-data') App.uploadDatafile().then(() => renderSidebar());
      return;
    }
    const more = t.closest('[data-more]');
    if (more) { e.stopPropagation(); sidebarMenu(more); return; }
    const em = t.closest('[data-env-more]');
    if (em) { e.stopPropagation(); envMenu(em); return; }
    const add = t.closest('[data-add-req]');
    if (add) { addRequestTo(add.dataset.coll, add.dataset.addReq); return; }
    const tog = t.closest('[data-toggle]');
    if (tog) { e.stopPropagation(); toggleExpand(tog.dataset.toggle); return; }
    const req = t.closest('[data-req]');
    if (req) { openRequest(req.dataset.coll, req.dataset.req); return; }
    const cid = t.closest('[data-cid]');
    if (cid) { toggleExpand(cid.dataset.cid, true); openTab({ key: 'coll:' + cid.dataset.cid, type: 'collection', collId: cid.dataset.cid, sub: 'overview' }); return; }
    const fid = t.closest('[data-fid]');
    if (fid) { toggleExpand(fid.dataset.fid, true); openTab({ key: 'folder:' + fid.dataset.fid, type: 'folder', collId: fid.dataset.coll, folderId: fid.dataset.fid, sub: 'overview' }); return; }
    const env = t.closest('[data-env]');
    if (env) { openTab({ key: 'env:' + env.dataset.env, type: 'env', envId: env.dataset.env }); return; }
    const run = t.closest('[data-run]');
    if (run) { App.openRun(run.dataset.run); return; }
    const dfd = t.closest('[data-df-del]');
    if (dfd) {
      if (await confirmDlg('Delete data file', 'Delete this data file?')) { await api('DELETE', '/api/datafiles/' + dfd.dataset.dfDel); refreshDatafiles(); }
      return;
    }
    const df = t.closest('[data-df]');
    if (df) { App.previewDatafile(df.dataset.df); }
  });
  $('#side-panel').addEventListener('dblclick', async (e) => {
    const req = e.target.closest('[data-req]');
    if (req) {
      const c = getColl(req.dataset.coll); const f = findNode(c.items, req.dataset.req);
      const n = await askText('Rename request', 'Name', f.node.name);
      if (n) { f.node.name = n; const t = S.tabs.find((x) => x.key === 'req:' + f.node.id); if (t) t.draft.name = n; await saveColl(c, true); refreshTabTitles(); }
    }
  });
}

// ------------------------------------------------------------------ tabs --
function openTab(tab) {
  const ex = S.tabs.find((t) => t.key === tab.key);
  if (!ex) S.tabs.push(tab);
  S.active = tab.key;
  persistTabs();
  renderTabs();
  renderActive();
  renderTree();
  return ex || tab;
}
App.openTab = openTab;

function openRequest(collId, reqId) {
  const key = 'req:' + reqId;
  const ex = S.tabs.find((t) => t.key === key);
  if (ex) return openTab(ex);
  const c = getColl(collId);
  const f = c && findNode(c.items, reqId);
  if (!f) return;
  return openTab({ key: key, type: 'request', collId: collId, reqId: reqId, draft: clone(f.node), dirty: false, sub: 'params', resSub: 'body' });
}
App.openRequest = openRequest;

async function closeTab(key, force) {
  const i = S.tabs.findIndex((t) => t.key === key);
  if (i < 0) return;
  const t = S.tabs[i];
  if (t.dirty && !force) {
    const ok = await confirmDlg('Unsaved changes', `"${tabTitle(t)}" has unsaved changes. Close anyway?`, 'Discard changes');
    if (!ok) return;
  }
  const v = App.views[t.type];
  if (v && v.destroy) v.destroy(t);
  S.tabs.splice(i, 1);
  if (S.active === key) S.active = S.tabs.length ? S.tabs[Math.min(i, S.tabs.length - 1)].key : null;
  persistTabs();
  renderTabs();
  renderActive();
  renderTree();
}
App.closeTab = closeTab;

function tabTitle(t) {
  const v = App.views[t.type];
  return v && v.title ? v.title(t) : t.key;
}
function refreshTabTitles() { renderTabs(); }
App.refreshTabTitles = refreshTabTitles;

function renderTabs() {
  const bar = $('#tabbar');
  bar.innerHTML = S.tabs.map((t) => {
    const v = App.views[t.type] || {};
    const pre = v.badge ? v.badge(t) : '';
    return `<div class="tab ${S.active === t.key ? 'active' : ''}" data-key="${esc(t.key)}" title="${esc(tabTitle(t))}">
      ${pre}<span class="tname">${esc(tabTitle(t))}</span>${t.dirty ? '<span class="dirty"></span>' : ''}
      <button class="close" data-close="${esc(t.key)}">${ICONS.close}</button></div>`;
  }).join('');
}
App.renderTabs = renderTabs;

function renderActive() {
  const el = $('#tab-content');
  S.tabs.forEach((t) => { if (t.key !== S.active && App.views[t.type] && App.views[t.type].pause) App.views[t.type].pause(t); });
  const t = S.tabs.find((x) => x.key === S.active);
  if (!t) { renderWelcome(el); return; }
  const v = App.views[t.type];
  el.innerHTML = '';
  el.scrollTop = 0;
  if (v) v.render(t, el);
}
App.renderActive = renderActive;
App.activeTab = () => S.tabs.find((x) => x.key === S.active);

function persistTabs() {
  const keep = S.tabs.filter((t) => t.type !== 'runner').map((t) => ({ key: t.key, type: t.type, collId: t.collId, reqId: t.reqId, folderId: t.folderId, envId: t.envId, runId: t.runId }));
  localStorage.setItem('k6s.tabs', JSON.stringify({ tabs: keep, active: S.active }));
}
function restoreTabs() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem('k6s.tabs') || 'null'); } catch (e) { saved = null; }
  if (!saved) return;
  saved.tabs.forEach((t) => {
    if (t.type === 'request') {
      const c = getColl(t.collId); const f = c && findNode(c.items, t.reqId);
      if (f) S.tabs.push({ key: t.key, type: 'request', collId: t.collId, reqId: t.reqId, draft: clone(f.node), dirty: false, sub: 'params', resSub: 'body' });
    } else if (t.type === 'collection' && getColl(t.collId)) S.tabs.push({ key: t.key, type: 'collection', collId: t.collId, sub: 'overview' });
    else if (t.type === 'folder' && getColl(t.collId) && findNode(getColl(t.collId).items, t.folderId)) S.tabs.push({ key: t.key, type: 'folder', collId: t.collId, folderId: t.folderId, sub: 'overview' });
    else if (t.type === 'env' && getEnv(t.envId)) S.tabs.push({ key: t.key, type: 'env', envId: t.envId });
    else if (t.type === 'run' && S.runs.find((r) => r.id === t.runId)) S.tabs.push({ key: t.key, type: 'run', runId: t.runId, sub: 'summary' });
  });
  if (S.tabs.find((t) => t.key === saved.active)) S.active = saved.active;
  else if (S.tabs.length) S.active = S.tabs[0].key;
}

function renderWelcome(el) {
  const runs = S.runs || [], last = runs[0];
  const stat = (n, l) => `<div class="s"><div class="n">${n}</div><div class="l">${l}</div></div>`;
  el.innerHTML = `<div class="welcome">
    <div class="kicker">Load testing studio</div>
    <h1>KLA6</h1>
    <div class="rule">&#9670;</div>
    <p class="muted" style="font-size:14px;line-height:1.6">Import an API collection and turn it into a k6 load test in a few clicks. Define requests like you would in Postman — params, auth, headers, body, scripts — then run functional checks or performance tests with fixed, ramp-up, spike or peak load profiles, on this machine or spread over your load generators.</p>
    <div class="cards">
      <div class="card" data-w="import"><b>Import collection</b><span class="muted">Postman, OpenAPI / Swagger, Apidog, Insomnia, HAR, cURL</span></div>
      <div class="card" data-w="new"><b>New collection</b><span class="muted">Build requests manually with a base URL</span></div>
      <div class="card" data-w="env"><b>New environment</b><span class="muted">Variables such as baseUrl, tokens, credentials</span></div>
      <div class="card" data-w="cli"><b>Use the CLI</b><span class="muted">Run collections from a terminal or CI pipeline</span></div>
    </div>
    <div class="stats">
      ${stat(S.collections.length, 'Collections')}${stat(S.envs.length, 'Environments')}${stat(runs.length, 'Runs')}
      ${stat((App.agentsOnline ? App.agentsOnline().length : 0) + ' / ' + ((S.agents || []).filter((a) => a.status === 'approved').length), 'Load generators online')}
      ${last ? stat('#' + esc(String(last.number)), 'Last run · ' + esc(last.collectionName || '') + ' · ' + esc(last.status || '')) : ''}
    </div></div>`;
  el.onclick = (e) => {
    const c = e.target.closest('[data-w]');
    if (!c) return;
    const w = c.dataset.w;
    if (w === 'import') openImport(); else if (w === 'new') newCollection(); else if (w === 'env') newEnvironment(); else showCliHelp();
  };
}

function showCliHelp() {
  modal({
    title: 'KLA6 CLI', wide: true,
    body: `<p class="muted" style="margin-top:0">The <code>k6studio</code> command shares the same workspace as this app. Runs started from the CLI show up in the Runs panel.</p>
    <div class="cli-box">./k6s serve --port 5600            # start this web app
./k6s import my.postman_collection.json openapi.yaml
./k6s list collections
./k6s list environments

# functional run (like "postman collection run")
./k6s run "My API" -e "Staging" -n 3 --delay 100 --bail

# performance run (like "postman collection run --performance")
./k6s run "My API" -e "Staging" --performance \\
    --vus 20 --duration 2m --load-profile ramp-up --ramp-up 30s \\
    --threshold "p95<500" --threshold "error<1" --reporter-html report.html

# generate a standalone k6 script
./k6s generate "My API" --vus 50 --duration 5m -o load-test.js
./k6s report &lt;run-id&gt; -o report.html</div>`,
  });
}
App.showCliHelp = showCliHelp;

// ------------------------------------------------------------ create/import
async function newCollection() {
  const body = h(`<div class="form-stack" style="max-width:none">
    <div class="field"><label>Collection name</label><input type="text" id="nc-name" value="New Collection"></div>
    <div class="field"><label>Base URL <span class="muted" style="font-weight:400">(optional — stored as the <code>{{baseUrl}}</code> variable)</span></label><input type="text" id="nc-base" placeholder="https://api.example.com"></div></div>`);
  modal({
    title: 'New collection', body: body,
    buttons: [{ label: 'Cancel' }, { label: 'Create', cls: 'primary', action: async (b) => {
      const c = await api('POST', '/api/collections', { name: $('#nc-name', b).value.trim() || 'New Collection', baseUrl: $('#nc-base', b).value.trim() });
      S.collections.unshift(c); S.expanded.add(c.id); S.panel = 'collections'; renderSidebar();
      openTab({ key: 'coll:' + c.id, type: 'collection', collId: c.id, sub: 'overview' });
    } }],
  });
}
App.newCollection = newCollection;

async function newEnvironment() {
  const n = await askText('New environment', 'Environment name', 'New Environment');
  if (!n) return;
  const e = await api('POST', '/api/environments', { name: n, values: [{ key: 'baseUrl', value: '', enabled: true }] });
  await refreshEnvs();
  S.panel = 'environments'; renderSidebar();
  openTab({ key: 'env:' + e.id, type: 'env', envId: e.id });
}
App.newEnvironment = newEnvironment;

function openImport() {
  const body = h(`<div>
    <div class="dropzone" id="dz"><b>Drop files here or click to browse</b>
      Postman collection &amp; environment (v2.0/v2.1), OpenAPI 3.x / Swagger 2.0 (JSON or YAML), Apidog export, Insomnia v4, HAR
      <div class="formats"><span class="pill">Postman</span><span class="pill">OpenAPI</span><span class="pill">Swagger</span><span class="pill">Apidog</span><span class="pill">Insomnia</span><span class="pill">HAR</span><span class="pill">cURL</span></div></div>
    <div class="section-title" style="margin-top:18px">Or paste raw text (JSON, YAML or a cURL command)</div>
    <textarea id="imp-text" rows="7" style="width:100%" class="mono" placeholder="curl -X POST https://api.example.com/v1/items -H 'Content-Type: application/json' -d '{&quot;name&quot;:&quot;x&quot;}'"></textarea>
    <div id="imp-status" class="hint" style="margin-top:8px"></div></div>`);
  let files = [];
  const m = modal({
    title: 'Import', body: body, wide: true, noFocus: true,
    buttons: [{ label: 'Cancel' }, { label: 'Import', cls: 'primary', action: async (b, btn) => {
      const text = $('#imp-text', b).value.trim();
      if (!files.length && !text) { toast('Choose a file or paste text', 'error'); return false; }
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      if (text) fd.append('text', text);
      btn.disabled = true; btn.textContent = 'Importing…';
      try {
        const res = await api('POST', '/api/import', fd, true);
        await loadAll();
        res.collections.forEach((c) => S.expanded.add(c.id));
        S.panel = res.collections.length ? 'collections' : 'environments';
        renderSidebar();
        const parts = [];
        if (res.collections.length) parts.push(res.collections.length + ' collection(s)');
        if (res.environments.length) parts.push(res.environments.length + ' environment(s)');
        toast('Imported ' + parts.join(' and ') + (res.formats.length ? ' · ' + res.formats.join(', ') : ''), 'success');
        if (res.errors.length) toast(res.errors.join('\n'), 'error');
        if (res.collections[0]) openTab({ key: 'coll:' + res.collections[0].id, type: 'collection', collId: res.collections[0].id, sub: 'overview' });
        if (!S.activeEnv && res.environments[0]) setActiveEnv(res.environments[0].id);
      } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'Import'; return false; }
    } }],
  });
  const dz = $('#dz', m.body);
  const pick = $('#file-pick');
  const setFiles = (list) => { files = Array.from(list); $('#imp-status', m.body).textContent = files.length ? 'Selected: ' + files.map((f) => f.name).join(', ') : ''; };
  dz.onclick = () => { pick.value = ''; pick.accept = '.json,.yaml,.yml,.har,.txt,.sh'; pick.onchange = () => setFiles(pick.files); pick.click(); };
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); setFiles(e.dataTransfer.files); };
}
App.openImport = openImport;

App.uploadDatafile = function () {
  return new Promise((resolve) => {
    const pick = $('#file-pick');
    pick.value = ''; pick.multiple = false; pick.accept = '.csv,.json';
    pick.onchange = async () => {
      pick.multiple = true;
      const f = pick.files[0];
      if (!f) return resolve(null);
      const fd = new FormData(); fd.append('file', f);
      try {
        const d = await api('POST', '/api/datafiles', fd, true);
        await refreshDatafiles();
        toast(`Uploaded ${d.name} (${d.count} rows)`, 'success');
        resolve(d);
      } catch (e) { toast(e.message, 'error'); resolve(null); }
    };
    pick.click();
  });
};

App.previewDatafile = function (id) {
  const d = S.datafiles.find((x) => x.id === id);
  if (!d) return;
  const cols = d.columns || [];
  modal({
    title: d.name + ' — ' + d.count + ' rows', wide: true,
    body: `<p class="hint" style="margin-top:0">Preview of the first rows. Use columns as <code>{{${esc(cols[0] || 'column')}}}</code> in requests or <code>pm.iterationData.get('${esc(cols[0] || 'column')}')</code> in scripts.</p>
      <div class="table-wrap"><table class="dtable"><tr>${cols.map((c) => `<th class="l">${esc(c)}</th>`).join('')}</tr>
      ${(d.preview || []).map((r) => `<tr>${cols.map((c) => `<td class="l">${esc(r[c])}</td>`).join('')}</tr>`).join('')}</table></div>`,
  });
};

// ------------------------------------------------------------------ boot --
/* Tema: Klasik (cream & coklat) atau Espresso (gelap). Disimpan per browser. */
App.bindTheme = function () {
  const b = $('#btn-theme');
  if (!b) return;
  const draw = () => {
    const dark = document.documentElement.getAttribute('data-theme') === 'espresso';
    b.innerHTML = dark
      ? '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z"/></svg>';
    b.title = dark ? 'Tema: Espresso (klik untuk Klasik)' : 'Tema: Klasik (klik untuk Espresso)';
  };
  b.onclick = () => {
    const dark = document.documentElement.getAttribute('data-theme') !== 'espresso';
    if (dark) document.documentElement.setAttribute('data-theme', 'espresso'); else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('kla6.theme', dark ? 'espresso' : 'classic'); } catch (e) { /* private mode */ }
    draw();
    renderActive();  // grafik membaca warna tema saat digambar
  };
  draw();
};

App.boot = async function () {
  bindSidebar();
  $('#tabbar').addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    if (c) { e.stopPropagation(); closeTab(c.dataset.close); return; }
    const t = e.target.closest('.tab');
    if (t) { S.active = t.dataset.key; persistTabs(); renderTabs(); renderActive(); renderTree(); }
  });
  $('#tabbar').addEventListener('auxclick', (e) => { const t = e.target.closest('.tab'); if (t && e.button === 1) closeTab(t.dataset.key); });
  $('#btn-import').onclick = openImport;
  App.bindTheme();
  $('#btn-new').onclick = (e) => {
    e.stopPropagation();
    openMenu(e.currentTarget, [
      { label: 'Collection', action: newCollection },
      { label: 'Request', action: async () => {
        if (!S.collections.length) { const c = await api('POST', '/api/collections', { name: 'New Collection' }); S.collections.unshift(c); }
        const at = App.activeTab();
        addRequestTo((at && at.collId) || S.collections[0].id);
      } },
      { label: 'Environment', action: newEnvironment },
      'sep',
      { label: 'Upload iteration data file', action: () => App.uploadDatafile() },
      { label: 'CLI usage', action: showCliHelp },
    ]);
  };
  $('#env-select').onchange = (e) => setActiveEnv(e.target.value);
  $('#btn-env-quick').onclick = () => {
    if (!S.activeEnv) { S.panel = 'environments'; renderSidebar(); toast('Select or create an environment'); return; }
    openTab({ key: 'env:' + S.activeEnv, type: 'env', envId: S.activeEnv });
  };
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 's') { e.preventDefault(); const t = App.activeTab(); const v = t && App.views[t.type]; if (v && v.save) v.save(t); }
    if (mod && e.key === 'Enter') { const t = App.activeTab(); const v = t && App.views[t.type]; if (v && v.send) { e.preventDefault(); v.send(t); } }
  });
  window.addEventListener('beforeunload', (e) => { if (S.tabs.some((t) => t.dirty)) { e.preventDefault(); e.returnValue = ''; } });
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const t = App.activeTab(); const v = t && App.views[t.type]; if (v && v.resize) v.resize(t); }, 150); });
  try {
    await loadAll();
  } catch (e) { toast('Cannot reach KLA6 server: ' + e.message, 'error'); return; }
  restoreTabs();
  renderTabs();
  renderActive();
  renderTree();
};
