/* KLA6 — request / collection / folder / environment editors */
'use strict';

// ------------------------------------------------------- key/value table --
const LOCK_SVG = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
const UNLOCK_SVG = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1"/></svg>';
function mountKV(container, list, opts) {
  opts = opts || {};
  const cols = opts.cols || ['key', 'value', 'description'];
  const labels = { key: opts.keyLabel || 'Key', value: opts.valueLabel || 'Value', description: 'Description' };
  const noToggle = !!opts.noToggle;
  container.innerHTML = '';
  const table = h(`<table class="kv"><colgroup>${noToggle ? '' : '<col style="width:34px">'}${cols.map((c) => `<col style="width:${c === 'description' ? '28%' : c === 'key' ? '30%' : 'auto'}">`).join('')}<col style="width:${opts.secrets ? 64 : 34}px"></colgroup>
    <thead><tr>${noToggle ? '' : '<th></th>'}${cols.map((c) => `<th>${labels[c]}</th>`).join('')}<th></th></tr></thead><tbody></tbody></table>`);
  const tbody = $('tbody', table);
  const changed = () => opts.onChange && opts.onChange(list);
  // opts.secrets: per-row lock marking a value secret (hidden here, kept out of scripts, masked in results)
  const secretBtn = (item) => (opts.secrets ? `<button class="icon-btn sec ${item && item.secret ? 'on' : ''}" title="${item && item.secret
    ? 'Secret: hidden in the editor, left out of generated and exported scripts, masked in run results. Click to make it a normal variable.'
    : 'Mark as secret'}">${item && item.secret ? LOCK_SVG : UNLOCK_SVG}</button>` : '');
  const rowEl = (item, isNew) => {
    const sec = !!(item && item.secret);
    const tr = h(`<tr class="${item && item.enabled === false ? 'disabled' : ''}">${noToggle ? '' : `<td class="chk">${isNew ? '' : `<input type="checkbox" ${item.enabled !== false ? 'checked' : ''}>`}</td>`}
      ${cols.map((c) => `<td><input type="${c === 'value' && sec ? 'password' : 'text'}" ${c === 'value' && sec ? 'autocomplete="new-password"' : ''} data-f="${c}" placeholder="${isNew ? labels[c] : ''}" value="${esc(item ? item[c] : '')}" ${opts.readonlyKeys && c === 'key' && !isNew ? 'readonly' : ''}></td>`).join('')}
      <td class="act">${isNew || opts.fixedRows ? '' : secretBtn(item) + `<button class="icon-btn del" title="Remove">${ICONS.trash}</button>`}</td></tr>`);
    tr._item = item;
    return tr;
  };
  const addNewRow = () => { if (!opts.fixedRows) tbody.appendChild(rowEl(null, true)); };
  list.forEach((it) => tbody.appendChild(rowEl(it)));
  addNewRow();
  tbody.addEventListener('input', (e) => {
    const tr = e.target.closest('tr');
    const f = e.target.dataset.f;
    if (!f) return;
    if (!tr._item) {
      const item = { key: '', value: '', enabled: true, description: '' };
      item[f] = e.target.value;
      list.push(item);
      tr._item = item;
      if (!noToggle) tr.firstElementChild.innerHTML = '<input type="checkbox" checked>';
      tr.lastElementChild.innerHTML = secretBtn(item) + `<button class="icon-btn del" title="Remove">${ICONS.trash}</button>`;
      $$('input[type=text]', tr).forEach((i) => { i.placeholder = ''; });
      addNewRow();
    } else tr._item[f] = e.target.value;
    changed();
  });
  tbody.addEventListener('change', (e) => {
    if (e.target.type !== 'checkbox') return;
    const tr = e.target.closest('tr');
    tr._item.enabled = e.target.checked;
    tr.classList.toggle('disabled', !e.target.checked);
    changed();
  });
  tbody.addEventListener('click', (e) => {
    const sb = e.target.closest('.sec');
    if (sb) {
      const row = sb.closest('tr');
      row._item.secret = !row._item.secret;
      row.replaceWith(rowEl(row._item));
      changed();
      return;
    }
    const d = e.target.closest('.del');
    if (!d) return;
    const tr = d.closest('tr');
    const i = list.indexOf(tr._item);
    if (i >= 0) list.splice(i, 1);
    tr.remove();
    changed();
  });
  container.appendChild(table);
}
App.mountKV = mountKV;

// ------------------------------------------------------------- utilities --
function splitUrl(url) {
  const qi = url.indexOf('?');
  if (qi < 0) return { base: url, query: '' };
  const hi = url.indexOf('#', qi);
  return { base: url.slice(0, qi), query: hi >= 0 ? url.slice(qi + 1, hi) : url.slice(qi + 1), hash: hi >= 0 ? url.slice(hi) : '' };
}
function parseQuery(q) {
  if (!q) return [];
  return q.split('&').filter((x) => x !== '').map((p) => { const i = p.indexOf('='); return i < 0 ? { key: p, value: '' } : { key: p.slice(0, i), value: p.slice(i + 1) }; });
}
function pathVarNames(url) {
  const base = splitUrl(url).base.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\{\{[^}]*\}\}/g, '');
  const out = [];
  const re = /\/:([A-Za-z_][\w-]*)/g;
  let m;
  while ((m = re.exec(base))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
  return out;
}
function syncParamsFromUrl(r) {
  const q = parseQuery(splitUrl(r.url).query);
  const disabled = r.params.filter((p) => p.enabled === false);
  const old = r.params.filter((p) => p.enabled !== false);
  r.params = q.map((p, i) => ({ key: p.key, value: p.value, enabled: true, description: (old[i] && old[i].key === p.key ? old[i].description : '') || '' })).concat(disabled);
  const names = pathVarNames(r.url);
  const prev = {};
  (r.pathVariables || []).forEach((p) => { prev[p.key] = p; });
  r.pathVariables = names.map((n) => prev[n] || { key: n, value: '', description: '' });
}
function syncUrlFromParams(r) {
  const s = splitUrl(r.url);
  const q = r.params.filter((p) => p.enabled !== false && (p.key || p.value)).map((p) => p.key + (p.value !== '' || p.key ? '=' + p.value : '')).join('&');
  r.url = s.base + (q ? '?' + q : '') + (s.hash || '');
}
const UNRES_TXT = 'these <code>{{variables}}</code> had no value and were sent as literal text. Names are case-sensitive: compare them with the data file columns and the environment.';
App.unresolvedNote = (consoleList) => {
  // run report: the runtime logs "[unresolved] ..." once per request (also from agents, prefixed "[agent] ")
  const seen = [];
  (consoleList || []).forEach((c) => { const m = /\[unresolved\] (.*)$/.exec(c.msg || ''); if (m && seen.indexOf(m[1]) < 0) seen.push(m[1]); });
  if (!seen.length) return '';
  return `<div class="gen-note warn unres-note"><b>Unresolved variables:</b> ${UNRES_TXT}<ul>${seen.slice(0, 30).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>`;
};
function highlightJson(text) {
  const s = esc(text);
  return s.replace(/(&quot;(?:\\.|[^&\\]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g, (m, str, colon, kw, num) => {
    if (str) return colon ? `<span class="k">${str}</span>${colon}` : `<span class="s">${str}</span>`;
    if (kw) return `<span class="b">${kw}</span>`;
    return `<span class="n">${num}</span>`;
  });
}
App.highlightJson = highlightJson;
function markdown(md) {
  let s = esc(md || '');
  s = s.replace(/```([\s\S]*?)```/g, (m, c) => '<pre><code>' + c.replace(/^\w*\n/, '') + '</code></pre>');
  s = s.replace(/^### (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>');
  s = s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/`([^`\n]+)`/g, '<code>$1</code>');
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/^(?:- |\* )(.*)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => '<ul>' + m + '</ul>');
  s = s.replace(/\n{2,}/g, '<br><br>').replace(/([^>])\n([^<])/g, '$1<br>$2');
  return s || '<span class="muted">No documentation yet.</span>';
}
App.markdown = markdown;

function authLabel(a) {
  return { none: 'No Auth', bearer: 'Bearer Token', basic: 'Basic Auth', apikey: 'API Key', inherit: 'Inherit auth from parent' }[(a || {}).type] || 'No Auth';
}
function inheritedAuth(coll, parents) {
  for (let i = parents.length - 1; i >= 0; i--) {
    const a = parents[i].auth;
    if (a && a.type && a.type !== 'inherit') return { auth: a, from: 'folder "' + parents[i].name + '"' };
  }
  return { auth: coll.auth || { type: 'none' }, from: 'collection "' + coll.name + '"' };
}

function authPanel(el, obj, opts) {
  const a = obj.auth = obj.auth || { type: opts.allowInherit ? 'inherit' : 'none' };
  const types = (opts.allowInherit ? ['inherit'] : []).concat(['none', 'bearer', 'basic', 'apikey']);
  el.innerHTML = `<div class="auth-grid"><div class="side">
    <div class="field"><label>Auth Type</label><select id="au-type">${types.map((t) => `<option value="${t}" ${a.type === t ? 'selected' : ''}>${authLabel({ type: t })}</option>`).join('')}</select></div>
    <p>The authorization header will be automatically generated when the request runs. Variables like <code>{{token}}</code> are supported.</p></div>
    <div id="au-fields"></div></div>`;
  const fields = $('#au-fields', el);
  const draw = () => {
    const t = a.type;
    if (t === 'inherit') {
      const inh = opts.inherited ? opts.inherited() : null;
      fields.innerHTML = `<p class="muted" style="line-height:1.6">This ${opts.kind || 'request'} is using <b>${authLabel(inh && inh.auth)}</b> from ${esc(inh ? inh.from : 'parent')}.</p>`;
    } else if (t === 'none') fields.innerHTML = '<p class="muted">This request does not use any authorization.</p>';
    else if (t === 'bearer') fields.innerHTML = `<div class="form-stack"><div class="field"><label>Token</label><input type="text" data-a="token" value="${esc(a.token || '')}" placeholder="{{token}}"></div></div>`;
    else if (t === 'basic') fields.innerHTML = `<div class="form-stack"><div class="field"><label>Username</label><input type="text" data-a="username" value="${esc(a.username || '')}"></div>
      <div class="field"><label>Password</label><input type="password" data-a="password" value="${esc(a.password || '')}"></div></div>`;
    else if (t === 'apikey') fields.innerHTML = `<div class="form-stack"><div class="field"><label>Key</label><input type="text" data-a="key" value="${esc(a.key || '')}" placeholder="X-API-Key"></div>
      <div class="field"><label>Value</label><input type="text" data-a="value" value="${esc(a.value || '')}"></div>
      <div class="field"><label>Add to</label><select data-a="in"><option value="header" ${a.in !== 'query' ? 'selected' : ''}>Header</option><option value="query" ${a.in === 'query' ? 'selected' : ''}>Query Params</option></select></div></div>`;
  };
  draw();
  $('#au-type', el).onchange = (e) => { a.type = e.target.value; draw(); opts.onChange(); };
  fields.addEventListener('input', (e) => { const k = e.target.dataset.a; if (k) { a[k] = e.target.value; opts.onChange(); } });
  fields.addEventListener('change', (e) => { const k = e.target.dataset.a; if (k) { a[k] = e.target.value; opts.onChange(); } });
}

const SNIPPETS = {
  pre: [
    ['Set an environment variable', "pm.environment.set('variable_key', 'variable_value');"],
    ['Set a collection variable', "pm.collectionVariables.set('variable_key', 'variable_value');"],
    ['Set a local variable', "pm.variables.set('variable_key', 'variable_value');"],
    ['Get a variable', "pm.variables.get('variable_key');"],
    ['Get iteration data', "pm.iterationData.get('column_name');"],
    ['Timestamp (seconds)', "pm.variables.set('timestamp', Math.floor(Date.now() / 1000).toString());"],
    ['HMAC-SHA256 signature (Base64)', "const consId = pm.environment.get('consId');\nconst secret = pm.environment.get('secretKey');\nconst ts = Math.floor(Date.now() / 1000).toString();\nconst sig = CryptoJS.enc.Base64.stringify(CryptoJS.HmacSHA256(consId + '&' + ts, secret));\npm.variables.set('timestamp', ts);\npm.variables.set('signature', sig);"],
    ['Add a header', "pm.request.headers.add({ key: 'X-Request-Id', value: pm.variables.replaceIn('{{$guid}}') });"],
    ['Send a request (login)', "pm.sendRequest({\n  url: pm.variables.replaceIn('{{baseUrl}}/auth/login'),\n  method: 'POST',\n  header: { 'Content-Type': 'application/json' },\n  body: { mode: 'raw', raw: JSON.stringify({ username: 'user', password: 'pass' }) }\n}, function (err, res) {\n  if (!err) pm.environment.set('token', res.json().token);\n});"],
  ],
  post: [
    ['Status code: Code is 200', "pm.test('Status code is 200', function () {\n  pm.response.to.have.status(200);\n});"],
    ['Response time is less than 200ms', "pm.test('Response time is less than 200ms', function () {\n  pm.expect(pm.response.responseTime).to.be.below(200);\n});"],
    ['Response body: JSON value check', "pm.test('Your test name', function () {\n  var jsonData = pm.response.json();\n  pm.expect(jsonData.value).to.eql(100);\n});"],
    ['Response body: Contains string', "pm.test('Body matches string', function () {\n  pm.expect(pm.response.text()).to.include('string_you_want_to_search');\n});"],
    ['Response headers: Content-Type header check', "pm.test('Content-Type is present', function () {\n  pm.response.to.have.header('Content-Type');\n});"],
    ['Successful POST request', "pm.test('Successful POST request', function () {\n  pm.expect(pm.response.code).to.be.oneOf([201, 202]);\n});"],
    ['Save value from response', "var jsonData = pm.response.json();\npm.environment.set('token', jsonData.token);"],
    ['Set next request', "pm.execution.setNextRequest('request_name');"],
  ],
};

function scriptsPanel(el, obj, onChange) {
  obj.scripts = obj.scripts || { pre: '', post: '' };
  let phase = el._phase || 'pre';
  const draw = () => {
    el._phase = phase;
    el.innerHTML = `<div class="scripts"><div class="phase">
      <button data-ph="pre" class="${phase === 'pre' ? 'active' : ''}">Pre-request${obj.scripts.pre ? ' <span class="dot"></span>' : ''}</button>
      <button data-ph="post" class="${phase === 'post' ? 'active' : ''}">Post-response${obj.scripts.post ? ' <span class="dot"></span>' : ''}</button></div>
      <div><textarea class="code-editor" spellcheck="false" placeholder="${phase === 'pre' ? '// Runs before the request is sent (pm.*, CryptoJS, moment available)' : '// Runs after the response is received — use pm.test() to add checks'}">${esc(obj.scripts[phase] || '')}</textarea>
      <div class="hint" style="margin-top:6px">Postman-compatible <code>pm</code> API runs inside k6 — <code>pm.test</code> becomes a k6 check (Failure %). <span class="kbd-hint"><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}</kbd> + <kbd>/</kbd> comment / uncomment the selected lines.</span></div></div>
      <div class="snippets"><div class="section-title">Snippets</div>${SNIPPETS[phase].map((s, i) => `<a data-sn="${i}">${esc(s[0])}</a>`).join('')}</div></div>`;
    const ta = $('textarea', el);
    ta.oninput = () => { obj.scripts[phase] = ta.value; onChange(); };
    ta.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.oninput(); } };
    CodeEdit.mount(ta, { lang: 'js' });
    $$('[data-ph]', el).forEach((b) => { b.onclick = () => { phase = b.dataset.ph; draw(); }; });
    $$('[data-sn]', el).forEach((a) => {
      a.onclick = () => {
        const sn = SNIPPETS[phase][+a.dataset.sn][1];
        const cur = ta.value;
        ta.value = cur + (cur && !cur.endsWith('\n') ? '\n' : '') + sn + '\n';
        ta.oninput();
        ta.focus();
      };
    });
  };
  draw();
}

function docsPanel(el, obj, onChange, title) {
  let preview = !!(obj.description) && el._preview !== false;
  const draw = () => {
    el._preview = preview;
    el.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><span class="section-title" style="margin:0;flex:1">${esc(title || 'Documentation')} <span class="muted" style="font-weight:400">(Markdown)</span></span>
      <div class="seg"><button data-pv="0" class="${!preview ? 'active' : ''}">Edit</button><button data-pv="1" class="${preview ? 'active' : ''}">Preview</button></div></div>
      ${preview ? `<div class="docs-view">${markdown(obj.description)}</div>` : `<textarea style="width:100%;min-height:240px" placeholder="Describe what this does, required variables, expected responses…">${esc(obj.description || '')}</textarea>`}`;
    const ta = $('textarea', el);
    if (ta) ta.oninput = () => { obj.description = ta.value; onChange(); };
    $$('[data-pv]', el).forEach((b) => { b.onclick = () => { preview = b.dataset.pv === '1'; draw(); }; });
  };
  draw();
}

// ================================================================ REQUEST ==
App.views.request = {
  title: (t) => t.draft.name,
  badge: (t) => `<span class="method m-${t.draft.method}">${t.draft.method === 'DELETE' ? 'DEL' : t.draft.method}</span>`,
  render(t, el) {
    const r = t.draft;
    const c = App.getColl(t.collId);
    if (!c) { el.innerHTML = '<div class="empty">Collection no longer exists.</div>'; return; }
    const found = App.findNode(c.items, t.reqId);
    const parents = found ? found.parents : [];
    el.innerHTML = `<div class="editor">
      <div class="editor-head">
        <div class="crumbs"><span>${esc(c.name)}</span>${parents.map((p) => ` / <span>${esc(p.name)}</span>`).join('')} /
          <input class="title-input" id="rq-name" value="${esc(r.name)}" size="${Math.max(10, r.name.length + 2)}">
          <span class="spacer"></span>
          <button class="btn sm" id="rq-save">Save</button>
          <button class="btn sm ghost" id="rq-more">${ICONS.more}</button></div>
        <div class="urlbar"><div class="urlbox">
          <select id="rq-method" class="m-${r.method}">${METHODS.map((m) => `<option ${m === r.method ? 'selected' : ''}>${m}</option>`).join('')}</select>
          <input type="text" id="rq-url" value="${esc(r.url)}" placeholder="Enter URL or paste cURL — e.g. {{baseUrl}}/users" spellcheck="false"></div>
          <button class="btn blue" id="rq-send">Send</button></div>
        <div class="subtabs" id="rq-subtabs"></div>
      </div>
      <div class="split"><div class="pane-req" id="rq-pane"></div>
        <div class="pane-res"><div class="res-head"><div class="subtabs" id="res-tabs"></div><div class="res-meta" id="res-meta"></div></div>
          <div class="res-body" id="res-body"></div></div></div></div>`;
    const dirty = () => { if (!t.dirty) { t.dirty = true; App.renderTabs(); } };
    t._dirty = dirty;
    $('#rq-name', el).oninput = (e) => { r.name = e.target.value; e.target.size = Math.max(10, r.name.length + 2); dirty(); App.renderTabs(); };
    $('#rq-method', el).onchange = (e) => { r.method = e.target.value; e.target.className = 'm-' + r.method; dirty(); App.renderTabs(); };
    const urlIn = $('#rq-url', el);
    urlIn.oninput = () => {
      r.url = urlIn.value;
      syncParamsFromUrl(r);
      dirty();
      if (t.sub === 'params') this.renderSub(t, $('#rq-pane', el), c, parents);
      this.renderSubtabs(t, el);
    };
    urlIn.addEventListener('paste', (e) => {
      const txt = (e.clipboardData || window.clipboardData).getData('text');
      if (/^\s*curl\s/.test(txt)) {
        e.preventDefault();
        App.api('POST', '/api/import', { text: txt }).then(async (res) => {
          const imported = res.collections[0] && res.collections[0].items[0];
          await App.api('DELETE', '/api/collections/' + res.collections[0].id);
          if (!imported) return;
          ['method', 'url', 'params', 'headers', 'body', 'auth', 'settings', 'pathVariables'].forEach((k) => { r[k] = imported[k]; });
          if (r.auth.type === 'none') r.auth = { type: 'inherit' };
          dirty(); this.render(t, el); App.renderTabs(); App.toast('Imported cURL command', 'success');
        }).catch((err) => App.toast(err.message, 'error'));
      }
    });
    urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.send(t); });
    $('#rq-send', el).onclick = () => this.send(t);
    $('#rq-save', el).onclick = () => this.save(t);
    $('#rq-more', el).onclick = (e) => {
      e.stopPropagation();
      App.openMenu(e.currentTarget, [
        { label: 'Revert unsaved changes', action: () => { const f = App.findNode(c.items, t.reqId); if (f) { t.draft = clone(f.node); t.dirty = false; App.renderTabs(); this.render(t, el); } } },
        { label: 'Run this request in Runner', action: () => App.openRunner(c.id, [t.reqId]) },
        { label: 'View generated k6 code', action: () => this.showCode(t, c) },
      ]);
    };
    this.renderSubtabs(t, el);
    this.renderSub(t, $('#rq-pane', el), c, parents);
    this.renderResponse(t, el);
  },
  renderSubtabs(t, el) {
    const r = t.draft;
    const cnt = (l) => (l || []).filter((x) => x.enabled !== false && x.key).length;
    const tabs = [
      ['docs', 'Docs', r.description ? '<span class="dot"></span>' : ''],
      ['params', 'Params', cnt(r.params) ? `<span class="cnt">(${cnt(r.params)})</span>` : ''],
      ['auth', 'Authorization', r.auth && r.auth.type !== 'inherit' && r.auth.type !== 'none' ? '<span class="dot"></span>' : ''],
      ['headers', 'Headers', cnt(r.headers) ? `<span class="cnt">(${cnt(r.headers)})</span>` : ''],
      ['body', 'Body', r.body.mode !== 'none' ? '<span class="dot"></span>' : ''],
      ['scripts', 'Scripts', (r.scripts.pre || r.scripts.post) ? '<span class="dot"></span>' : ''],
      ['settings', 'Settings', ''],
    ];
    const st = $('#rq-subtabs', el);
    st.innerHTML = tabs.map((x) => `<button class="subtab ${t.sub === x[0] ? 'active' : ''}" data-s="${x[0]}">${x[1]}${x[2]}</button>`).join('');
    st.onclick = (e) => {
      const b = e.target.closest('[data-s]');
      if (!b) return;
      t.sub = b.dataset.s;
      this.renderSubtabs(t, el);
      const c = App.getColl(t.collId); const f = App.findNode(c.items, t.reqId);
      this.renderSub(t, $('#rq-pane', el), c, f ? f.parents : []);
    };
  },
  renderSub(t, pane, c, parents) {
    const r = t.draft;
    const el = $('#tab-content');
    const changed = () => { t._dirty(); this.renderSubtabs(t, el); };
    pane.innerHTML = '';
    if (t.sub === 'docs') docsPanel(pane, r, changed, 'Request documentation');
    else if (t.sub === 'params') {
      pane.innerHTML = '<div class="section-title">Query Params</div><div id="kv-params"></div><div id="pv-wrap"></div>';
      mountKV($('#kv-params', pane), r.params, { onChange: () => { syncUrlFromParams(r); $('#rq-url', el).value = r.url; changed(); } });
      if ((r.pathVariables || []).length) {
        $('#pv-wrap', pane).innerHTML = '<div class="section-title">Path Variables</div><div id="kv-pv"></div>';
        mountKV($('#kv-pv', pane), r.pathVariables, { noToggle: true, fixedRows: true, readonlyKeys: true, onChange: changed });
      }
    } else if (t.sub === 'auth') {
      authPanel(pane, r, { allowInherit: true, onChange: changed, inherited: () => inheritedAuth(c, parents) });
    } else if (t.sub === 'headers') {
      pane.innerHTML = '<div class="section-title">Headers</div><div id="kv-h"></div><p class="hint">Authorization and Content-Type headers are added automatically from the Authorization and Body tabs when not set here.</p>';
      mountKV($('#kv-h', pane), r.headers, { onChange: changed });
    } else if (t.sub === 'body') this.bodyPanel(pane, r, changed);
    else if (t.sub === 'scripts') scriptsPanel(pane, r, changed);
    else if (t.sub === 'settings') this.settingsPanel(pane, r, changed);
  },
  bodyPanel(pane, r, changed) {
    const b = r.body;
    const modes = [['none', 'none'], ['formdata', 'form-data'], ['urlencoded', 'x-www-form-urlencoded'], ['raw', 'raw'], ['graphql', 'GraphQL']];
    pane.innerHTML = `<div class="radios">${modes.map((m) => `<label><input type="radio" name="bm" value="${m[0]}" ${b.mode === m[0] ? 'checked' : ''}>${m[1]}</label>`).join('')}
      <span id="raw-tools" style="display:${b.mode === 'raw' ? 'flex' : 'none'};gap:8px;align-items:center">
      <select id="raw-lang" style="height:26px">${['json', 'text', 'xml', 'html', 'javascript'].map((l) => `<option value="${l}" ${b.language === l ? 'selected' : ''}>${l === 'json' ? 'JSON' : l[0].toUpperCase() + l.slice(1)}</option>`).join('')}</select>
      <button class="btn sm ghost" id="beautify">Beautify</button></span></div><div id="body-area"></div>`;
    const area = $('#body-area', pane);
    let bodyEditor = null;
    const draw = () => {
      bodyEditor = null;
      $('#raw-tools', pane).style.display = b.mode === 'raw' ? 'flex' : 'none';
      if (b.mode === 'none') area.innerHTML = '<p class="muted">This request does not have a body.</p>';
      else if (b.mode === 'raw') {
        area.innerHTML = `<textarea class="code-editor" spellcheck="false" style="min-height:260px">${esc(b.raw || '')}</textarea>`;
        const ta = $('textarea', area);
        ta.oninput = () => { b.raw = ta.value; changed(); };
        ta.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.oninput(); } };
        bodyEditor = CodeEdit.mount(ta, { lang: b.language || 'json' });
      } else if (b.mode === 'urlencoded' || b.mode === 'formdata') {
        b[b.mode] = b[b.mode] || [];
        mountKV(area, b[b.mode], { onChange: changed });
      } else if (b.mode === 'graphql') {
        b.graphql = b.graphql || { query: '', variables: '' };
        area.innerHTML = `<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:12px"><div><div class="section-title">Query</div><textarea class="code-editor" data-g="query" spellcheck="false">${esc(b.graphql.query)}</textarea></div>
          <div><div class="section-title">GraphQL Variables</div><textarea class="code-editor" data-g="variables" spellcheck="false">${esc(b.graphql.variables)}</textarea></div></div>`;
        $$('[data-g]', area).forEach((ta) => { ta.oninput = () => { b.graphql[ta.dataset.g] = ta.value; changed(); }; CodeEdit.mount(ta, { lang: ta.dataset.g === 'query' ? 'graphql' : 'json' }); });
      }
    };
    draw();
    $$('input[name=bm]', pane).forEach((rd) => { rd.onchange = () => { b.mode = rd.value; draw(); changed(); }; });
    $('#raw-lang', pane).onchange = (e) => { b.language = e.target.value; if (bodyEditor) bodyEditor.setLang(b.language); changed(); };
    $('#beautify', pane).onclick = () => {
      if (b.language !== 'json') return;
      const res = formatJsonBody(b.raw || '');
      if (res.error) { App.toast('Cannot beautify: ' + res.error, 'error'); return; }
      b.raw = res.text; draw(); changed();
      if (res.warning) App.toast('Beautified, but the JSON is not valid: ' + res.warning, 'error');
    };
  },
  settingsPanel(pane, r, changed) {
    const s = r.settings;
    const rows = [
      ['sslVerify', 'Enable SSL certificate verification', 'Verify SSL certificates when sending the request. When off, k6 runs with insecureSkipTLSVerify.'],
      ['followRedirects', 'Automatically follow redirects', 'Follow HTTP 3xx responses as redirects.'],
      ['encodeUrl', 'Encode URL automatically', 'Encode the URL path, query parameters and authentication fields.'],
      ['disableCookieJar', 'Disable cookie jar', 'Prevent cookies used in this request from being stored in the VU cookie jar.'],
    ];
    pane.innerHTML = `<div class="settings-list">${rows.map((x) => `<div class="setting"><div><div class="t">${x[1]}</div><div class="d">${x[2]}</div></div>
      <label class="switch"><input type="checkbox" data-st="${x[0]}" ${s[x[0]] ? 'checked' : ''}><span></span></label></div>`).join('')}
      <div class="setting"><div><div class="t">Maximum number of redirects</div><div class="d">Limit the number of redirects to follow.</div></div><input type="number" min="0" data-sn="maxRedirects" value="${s.maxRedirects}" style="width:90px"></div>
      <div class="setting"><div><div class="t">Request timeout (ms)</div><div class="d">Time to wait for a response before failing. Set to 0 for the k6 default (60s).</div></div><input type="number" min="0" data-sn="timeout" value="${s.timeout || 0}" style="width:110px"></div></div>`;
    pane.addEventListener('change', (e) => {
      if (e.target.dataset.st) { s[e.target.dataset.st] = e.target.checked; changed(); }
      if (e.target.dataset.sn) { s[e.target.dataset.sn] = parseInt(e.target.value || '0', 10); changed(); }
    });
  },
  async save(t) {
    const c = App.getColl(t.collId);
    const f = App.findNode(c.items, t.reqId);
    if (!f) { App.toast('Request no longer exists in the collection', 'error'); return; }
    f.list[f.index] = clone(t.draft);
    await App.saveColl(c);
    t.dirty = false;
    App.renderTabs();
  },
  async send(t) {
    if (t.sending) return;
    const el = $('#tab-content');
    t.sending = true;
    t.response = null;
    this.renderResponse(t, el);
    try {
      const res = await App.api('POST', '/api/send', { request: t.draft, collectionId: t.collId, environmentId: S.activeEnv || null });
      t.response = res;
      if (res.envUpdated) App.refreshEnvs();
      if (res.collectionUpdated) { const cc = await App.api('GET', '/api/collections/' + t.collId); const i = S.collections.findIndex((x) => x.id === cc.id); if (i >= 0) S.collections[i] = cc; }
    } catch (e) { t.response = { error: e.message }; }
    t.sending = false;
    if (App.activeTab() === t) this.renderResponse(t, el);
  },
  renderResponse(t, el) {
    const body = $('#res-body', el), meta = $('#res-meta', el), tabs = $('#res-tabs', el);
    if (!body) return;
    if (t.sending) {
      tabs.innerHTML = ''; meta.innerHTML = '';
      body.innerHTML = '<div class="res-empty"><div><span class="spinner lg"></span><div style="margin-top:10px">Sending request via k6…</div></div></div>';
      return;
    }
    const res = t.response;
    if (!res) {
      tabs.innerHTML = '<span class="muted" style="padding:10px 0">Response</span>'; meta.innerHTML = '';
      body.innerHTML = '<div class="res-empty"><div>Click <b>Send</b> to get a response<br><span style="font-size:12px">Requests are executed by k6, so scripts behave exactly like in load tests.</span></div></div>';
      return;
    }
    if (res.error && !res.result) {
      tabs.innerHTML = '<span class="muted" style="padding:10px 0">Response</span>'; meta.innerHTML = '';
      body.innerHTML = `<div style="color:var(--red);font-weight:600;margin-bottom:6px">Could not send request</div><pre class="code">${esc(res.error)}</pre>`;
      return;
    }
    const x = res.result;
    const tests = x.tests || [];
    const passed = tests.filter((q) => q.passed).length;
    const list = [['body', 'Body'], ['headers', `Headers <span class="cnt">(${Object.keys(x.resHeaders || {}).length})</span>`],
      ['tests', `Test Results${tests.length ? ` <span class="cnt" style="color:${passed === tests.length ? 'var(--green)' : 'var(--red)'}">(${passed}/${tests.length})</span>` : ''}`],
      ['request', 'Request'], ['console', `Console${(res.console || []).length ? ` <span class="cnt">(${res.console.length})</span>` : ''}`]];
    tabs.innerHTML = list.map((q) => `<button class="subtab ${t.resSub === q[0] ? 'active' : ''}" data-r="${q[0]}">${q[1]}</button>`).join('');
    tabs.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) { t.resSub = b.dataset.r; this.renderResponse(t, el); } };
    const ok = x.status >= 200 && x.status < 400;
    meta.innerHTML = x.status ? `<span>Status: <b class="${ok ? 'ok' : 'bad'}">${x.status} ${esc(x.statusText)}</b></span><span>Time: <b class="ok">${fmt(x.time)} ms</b></span><span>Size: <b class="ok">${fmtBytes(x.size)}</b></span>`
      : `<span class="bad"><b>Error: ${esc(x.error)}</b></span>`;
    const sub = t.resSub;
    if (sub === 'body') {
      let txt = x.body || '', pretty = null;
      try { pretty = JSON.stringify(JSON.parse(txt), null, 2); } catch (e) { pretty = null; }
      t.resView = t.resView || 'pretty';
      body.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:8px"><div class="seg"><button data-v="pretty" class="${t.resView === 'pretty' ? 'active' : ''}">Pretty</button><button data-v="raw" class="${t.resView === 'raw' ? 'active' : ''}">Raw</button></div>
        <span class="spacer" style="flex:1"></span><button class="btn sm ghost" id="copy-res">Copy</button></div>
        ${x.error && !x.status ? `<pre class="code" style="color:var(--red)">${esc(x.error)}</pre>` : ''}
        <pre class="code">${t.resView === 'pretty' && pretty ? highlightJson(pretty) : esc(txt)}</pre>`;
      $$('[data-v]', body).forEach((b) => { b.onclick = () => { t.resView = b.dataset.v; this.renderResponse(t, el); }; });
      $('#copy-res', body).onclick = () => App.copyText(pretty || txt);
    } else if (sub === 'headers') {
      body.innerHTML = `<table class="dtable">${Object.keys(x.resHeaders || {}).map((k) => `<tr><td class="l" style="font-weight:600;width:30%">${esc(k)}</td><td class="l" style="white-space:normal;word-break:break-all">${esc(x.resHeaders[k])}</td></tr>`).join('')}</table>`;
    } else if (sub === 'tests') {
      body.innerHTML = tests.length ? `<div class="tests-list">${tests.map((q) => `<div class="t"><span class="badge ${q.skipped ? 'skip' : q.passed ? 'pass' : 'fail'}">${q.skipped ? 'SKIP' : q.passed ? 'PASS' : 'FAIL'}</span><div>${esc(q.name)}${q.error ? `<div class="hint" style="color:var(--red)">${esc(q.error)}</div>` : ''}</div></div>`).join('')}</div>`
        : '<div class="res-empty">No tests for this request. Add <code>pm.test()</code> in the Post-response script.</div>';
      if ((x.scriptErrors || []).length) body.innerHTML = x.scriptErrors.map((s) => `<div style="color:var(--red);margin-bottom:6px">${esc(s)}</div>`).join('') + body.innerHTML;
    } else if (sub === 'request') {
      const rb = typeof x.reqBody === 'string' ? x.reqBody : (x.reqBody ? JSON.stringify(x.reqBody, null, 2) : '');
      body.innerHTML = `<div class="section-title">${esc(x.method)} ${esc(x.url)}</div>
        <table class="dtable">${Object.keys(x.reqHeaders || {}).map((k) => `<tr><td class="l" style="font-weight:600;width:30%">${esc(k)}</td><td class="l" style="white-space:normal;word-break:break-all">${esc(x.reqHeaders[k])}</td></tr>`).join('')}</table>
        ${rb ? `<div class="section-title">Body</div><pre class="code">${CodeEdit.highlight(rb, 'text')}</pre>` : ''}`;
    } else if (sub === 'console') {
      body.innerHTML = (res.console || []).length ? `<div class="console-list">${res.console.map((m) => `<div class="lvl-${esc(m.level)}">${esc(m.msg)}</div>`).join('')}</div>` : '<div class="res-empty">No console output. Use <code>console.log()</code> in scripts.</div>';
    }
    if ((x.unresolved || []).length) {
      body.insertAdjacentHTML('afterbegin', `<div class="gen-note warn unres-note"><b>Unresolved variable${x.unresolved.length > 1 ? 's' : ''}:</b> ${UNRES_TXT}
        <ul>${x.unresolved.map((u) => `<li><code>{{${esc(u.name)}}}</code>: ${esc(u.hint)}</li>`).join('')}</ul></div>`);
    }
  },
  async showCode(t, c) {
    const tmp = clone(c);
    const f = App.findNode(tmp.items, t.reqId);
    if (f) f.list[f.index] = clone(t.draft);
    App.modal({ title: 'k6 script for this request', wide: true, body: '<div class="spinner"></div>' });
    try {
      await App.api('PUT', '/api/collections/' + c.id, tmp);
      const res = await App.api('POST', '/api/generate', { collectionId: c.id, config: { requestIds: [t.reqId], environmentId: S.activeEnv || null, vus: 1, durationSec: 30 } });
      await App.api('PUT', '/api/collections/' + c.id, c);
      $$('.modal-back').forEach((m) => m.remove());
      App.modal({
        title: 'k6 script for this request', wide: true,
        body: `<div class="script-view" style="max-height:60vh">${esc(res.script)}</div>`,
        buttons: [{ label: 'Copy', action: () => { App.copyText(res.script); return false; } }, { label: 'Download', cls: 'primary', action: () => App.download(res.filename, res.script, 'application/javascript') }],
      });
    } catch (e) { App.toast(e.message, 'error'); }
  },
};

// ============================================================= COLLECTION ==
App.views.collection = {
  title: (t) => (App.getColl(t.collId) || {}).name || 'Collection',
  badge: () => `<span class="ico" style="color:var(--text-2)">${ICONS.coll}</span>`,
  render(t, el) {
    const c0 = App.getColl(t.collId);
    if (!c0) { el.innerHTML = '<div class="empty">Collection not found.</div>'; return; }
    if (!t.draft || !t.dirty) t.draft = clone(c0);
    const c = t.draft;
    const nReq = App.walkRequests(c.items).length;
    el.innerHTML = `<div class="editor"><div class="editor-head">
      <div class="crumbs"><span class="ico">${ICONS.coll}</span><input class="title-input" id="c-name" value="${esc(c.name)}" size="${Math.max(12, c.name.length + 2)}">
        <span class="muted">${nReq} request${nReq === 1 ? '' : 's'}</span><span class="spacer"></span>
        <button class="btn sm" id="c-save">Save</button><button class="btn sm" id="c-export">Export ${ICONS.chev}</button>
        <button class="btn sm primary" id="c-run">${ICONS.run} Run</button></div>
      <div class="subtabs" id="c-sub"></div></div><div class="pane-req" id="c-pane" style="flex:1"></div></div>`;
    const dirty = () => { if (!t.dirty) { t.dirty = true; App.renderTabs(); } };
    t._dirty = dirty;
    $('#c-name', el).oninput = (e) => { c.name = e.target.value; dirty(); App.renderTabs(); };
    $('#c-save', el).onclick = () => this.save(t);
    $('#c-run', el).onclick = () => App.openRunner(c.id);
    $('#c-export', el).onclick = (e) => {
      e.stopPropagation();
      App.openMenu(e.currentTarget, [
        { label: 'Postman Collection v2.1 (.json)', action: () => { window.location = '/api/collections/' + c.id + '/export?format=postman'; } },
        { label: 'k6 script (.js)', action: () => { window.location = '/api/collections/' + c.id + '/export?format=k6&environmentId=' + (S.activeEnv || ''); } },
      ]);
    };
    const subs = [['overview', 'Overview'], ['auth', 'Authorization'], ['scripts', 'Scripts'], ['variables', 'Variables'], ['runs', 'Runs']];
    const drawSub = () => {
      $('#c-sub', el).innerHTML = subs.map((s) => `<button class="subtab ${t.sub === s[0] ? 'active' : ''}" data-s="${s[0]}">${s[1]}</button>`).join('');
      const pane = $('#c-pane', el);
      pane.innerHTML = '';
      if (t.sub === 'overview') this.overview(t, pane, c, dirty);
      else if (t.sub === 'auth') authPanel(pane, c, { allowInherit: false, onChange: dirty, kind: 'collection' });
      else if (t.sub === 'scripts') { pane.innerHTML = '<p class="hint" style="margin-top:0">Collection scripts run before/after <b>every</b> request in this collection.</p><div id="sc"></div>'; scriptsPanel($('#sc', pane), c, dirty); }
      else if (t.sub === 'variables') {
        pane.innerHTML = '<p class="hint" style="margin-top:0">Collection variables are available in every request as <code>{{name}}</code>. Environment variables with the same name take precedence.</p><div id="cv"></div>';
        mountKV($('#cv', pane), c.variables, { keyLabel: 'Variable', onChange: dirty });
      } else if (t.sub === 'runs') this.runs(t, pane, c);
    };
    $('#c-sub', el).onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { t.sub = b.dataset.s; drawSub(); } };
    drawSub();
  },
  overview(t, pane, c, dirty) {
    const base = c.variables.find((v) => v.key === 'baseUrl');
    pane.innerHTML = `<div style="display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:32px;max-width:1200px">
      <div id="c-docs"></div>
      <div class="form-stack"><div class="field"><label>Base URL</label><input type="text" id="c-base" value="${esc(base ? base.value : '')}" placeholder="https://api.example.com">
        <span class="hint">Stored as collection variable <code>{{baseUrl}}</code>. Use it in request URLs.</span></div>
        <div class="field"><label>Requests</label><div>${App.walkRequests(c.items).slice(0, 12).map((x) => `<div style="display:flex;gap:6px;padding:3px 0"><span class="method m-${x.req.method}" style="width:48px;text-align:left">${x.req.method}</span><span>${esc(x.req.name)}</span></div>`).join('') || '<span class="muted">No requests yet</span>'}</div></div>
        <button class="btn sm" id="c-add-req" style="align-self:flex-start">${ICONS.plus} Add request</button></div></div>`;
    docsPanel($('#c-docs', pane), c, dirty, 'Collection documentation');
    $('#c-base', pane).oninput = (e) => {
      let v = c.variables.find((x) => x.key === 'baseUrl');
      if (!v) { v = { key: 'baseUrl', value: '', enabled: true, description: 'Base URL' }; c.variables.unshift(v); }
      v.value = e.target.value.trim();
      dirty();
    };
    $('#c-add-req', pane).onclick = async () => { if (t.dirty) await this.save(t); App.addRequestTo(c.id); };
  },
  async runs(t, pane, c) {
    pane.innerHTML = '<div class="spinner"></div>';
    const runs = await App.api('GET', '/api/runs?collectionId=' + c.id);
    pane.innerHTML = runs.length ? `<table class="dtable"><tr><th class="l">Run</th><th class="l">Type</th><th class="l">Status</th><th class="l">Started</th><th>VUs</th><th class="l">Profile</th></tr>
      ${runs.map((r) => `<tr class="click" data-run="${r.id}"><td class="l">#${r.number}</td><td class="l">${r.type === 'functional' ? 'Functional' : 'Performance'}</td><td class="l"><span class="pill ${r.status}">${r.status}</span></td>
      <td class="l">${fmtDate(r.startedAt)}</td><td>${r.type === 'functional' ? '–' : (r.config || {}).vus}</td><td class="l">${esc(r.profileLabel || '')}</td></tr>`).join('')}</table>`
      : '<div class="empty"><div class="big">No runs yet</div><button class="btn primary sm" id="go-run">Run collection</button></div>';
    pane.onclick = (e) => { const r = e.target.closest('[data-run]'); if (r) App.openRun(r.dataset.run); if (e.target.id === 'go-run') App.openRunner(c.id); };
  },
  async save(t) {
    const saved = await App.saveColl(t.draft);
    t.draft = clone(saved);
    t.dirty = false;
    App.renderTabs();
    S.tabs.filter((x) => x.type === 'request' && x.collId === saved.id).forEach((x) => { /* keep drafts */ });
  },
};

// ================================================================= FOLDER ==
App.views.folder = {
  title: (t) => { const c = App.getColl(t.collId); const f = c && App.findNode(c.items, t.folderId); return f ? f.node.name : 'Folder'; },
  badge: () => `<span class="ico" style="color:var(--text-2)">${ICONS.folder}</span>`,
  render(t, el) {
    const c = App.getColl(t.collId);
    const f0 = c && App.findNode(c.items, t.folderId);
    if (!f0) { el.innerHTML = '<div class="empty">Folder not found.</div>'; return; }
    if (!t.draft || !t.dirty) t.draft = clone(f0.node);
    const f = t.draft;
    el.innerHTML = `<div class="editor"><div class="editor-head">
      <div class="crumbs"><span>${esc(c.name)}</span>${f0.parents.map((p) => ` / <span>${esc(p.name)}</span>`).join('')} / <span class="ico">${ICONS.folder}</span>
        <input class="title-input" id="f-name" value="${esc(f.name)}" size="${Math.max(10, f.name.length + 2)}"><span class="spacer"></span>
        <button class="btn sm" id="f-save">Save</button><button class="btn sm primary" id="f-run">${ICONS.run} Run folder</button></div>
      <div class="subtabs" id="f-sub"></div></div><div class="pane-req" id="f-pane" style="flex:1"></div></div>`;
    const dirty = () => { if (!t.dirty) { t.dirty = true; App.renderTabs(); } };
    $('#f-name', el).oninput = (e) => { f.name = e.target.value; dirty(); App.renderTabs(); };
    $('#f-save', el).onclick = () => this.save(t);
    $('#f-run', el).onclick = () => App.openRunner(c.id, App.walkRequests(f.items).map((x) => x.req.id));
    const subs = [['overview', 'Overview'], ['auth', 'Authorization'], ['scripts', 'Scripts']];
    const drawSub = () => {
      $('#f-sub', el).innerHTML = subs.map((s) => `<button class="subtab ${t.sub === s[0] ? 'active' : ''}" data-s="${s[0]}">${s[1]}</button>`).join('');
      const pane = $('#f-pane', el);
      if (t.sub === 'overview') docsPanel(pane, f, dirty, 'Folder documentation');
      else if (t.sub === 'auth') authPanel(pane, f, { allowInherit: true, onChange: dirty, kind: 'folder', inherited: () => inheritedAuth(c, f0.parents) });
      else { pane.innerHTML = '<p class="hint" style="margin-top:0">Folder scripts run before/after every request inside this folder.</p><div id="sc"></div>'; scriptsPanel($('#sc', pane), f, dirty); }
    };
    $('#f-sub', el).onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { t.sub = b.dataset.s; drawSub(); } };
    drawSub();
  },
  async save(t) {
    const c = App.getColl(t.collId);
    const f = App.findNode(c.items, t.folderId);
    if (!f) return;
    const items = f.node.items; // keep latest children
    f.list[f.index] = Object.assign(clone(t.draft), { items: items });
    await App.saveColl(c);
    t.dirty = false; t.draft = null;
    App.renderTabs();
  },
};

// ============================================================ ENVIRONMENT ==
App.views.env = {
  title: (t) => (App.getEnv(t.envId) || {}).name || 'Environment',
  badge: () => `<span class="ico" style="color:var(--text-2)">${ICONS.env}</span>`,
  render(t, el) {
    const e0 = App.getEnv(t.envId);
    if (!e0) { el.innerHTML = '<div class="empty">Environment not found.</div>'; return; }
    if (!t.draft || !t.dirty) t.draft = clone(e0);
    const e = t.draft;
    e.values = e.values || [];
    el.innerHTML = `<div class="editor"><div class="editor-head"><div class="crumbs"><span class="ico">${ICONS.env}</span>
      <input class="title-input" id="e-name" value="${esc(e.name)}" size="${Math.max(12, e.name.length + 2)}"><span class="spacer"></span>
      <button class="btn sm" id="e-active">${S.activeEnv === e.id ? 'Active ✓' : 'Set active'}</button>
      <button class="btn sm" id="e-export">Export</button><button class="btn sm primary" id="e-save">Save</button></div></div>
      <div class="pane-req" style="flex:1"><p class="hint" style="margin-top:0">Variables are referenced as <code>{{name}}</code> in URLs, headers, bodies and auth, and via <code>pm.environment</code> in scripts. Values set by scripts during Send or functional runs are saved back here.
      Mark credentials (passwords, consId, secretKey, tokens) as <b>secret</b> with the lock: they are hidden here, left out of generated and exported scripts, given to k6 only at run time and masked in run results.</p><div id="ev"></div></div></div>`;
    const dirty = () => { if (!t.dirty) { t.dirty = true; App.renderTabs(); } };
    $('#e-name', el).oninput = (ev) => { e.name = ev.target.value; dirty(); App.renderTabs(); };
    mountKV($('#ev', el), e.values, { keyLabel: 'Variable', cols: ['key', 'value'], onChange: dirty, secrets: true });
    $('#e-save', el).onclick = () => this.save(t);
    $('#e-export', el).onclick = () => { window.location = '/api/environments/' + e.id + '/export'; };
    $('#e-active', el).onclick = () => { App.setActiveEnv(S.activeEnv === e.id ? '' : e.id); this.render(t, el); App.renderSidebar(); };
  },
  async save(t) {
    await App.api('PUT', '/api/environments/' + t.envId, t.draft);
    t.dirty = false;
    await App.refreshEnvs();
    App.renderTabs();
    App.toast('Environment saved', 'success');
  },
};

// Beautify for JSON bodies as people write them in Postman: keeps {{variables}} (inside or outside strings) and
// line or block comments, and does not require valid JSON. Returns {text, warning?} or {error}.
function formatJsonBody(src) {
  const toks = [];
  let i = 0, nl = false;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') { nl = true; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    let t;
    if (c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"' && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      if (src[j] !== '"') return { error: 'unterminated string near: ' + src.slice(i, i + 30) };
      t = { k: 'val', v: src.slice(i, j + 1) }; i = j + 1;
    } else if (c === '/' && src[i + 1] === '/') {
      let j = src.indexOf('\n', i); if (j < 0) j = n;
      t = { k: 'lc', v: src.slice(i, j).trimEnd() }; i = j;
    } else if (c === '/' && src[i + 1] === '*') {
      let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2;
      t = { k: 'bc', v: src.slice(i, j) }; i = j;
    } else if (c === '{' && src[i + 1] === '{') {
      let j = src.indexOf('}}', i + 2); j = j < 0 ? n : j + 2;
      let k = j;  // a variable can be glued to more text: {{a}}{{b}} or {{n}}00
      while (k < n && !/[\s,:{}\[\]"\/]/.test(src[k])) k++;
      while (src[k] === '{' && src[k + 1] === '{') { let m = src.indexOf('}}', k + 2); m = m < 0 ? n : m + 2; k = m; while (k < n && !/[\s,:{}\[\]"\/]/.test(src[k])) k++; }
      t = { k: 'val', v: src.slice(i, k) }; i = k;
    } else if ('{}[],:'.indexOf(c) >= 0) {
      t = { k: c }; i++;
    } else {
      let j = i;
      while (j < n && !/[\s,:{}\[\]"]/.test(src[j]) && !(src[j] === '/' && (src[j + 1] === '/' || src[j + 1] === '*'))) j++;
      t = { k: 'val', v: src.slice(i, j) }; i = j;
    }
    t.nl = nl; nl = false; toks.push(t);
  }
  let out = '', ind = 0, bol = true, depth = 0, last = null;
  const write = (s) => { if (bol) { out += '  '.repeat(Math.max(ind, 0)); bol = false; } out += s; };
  const newline = () => { out = out.replace(/[ \t]+$/, ''); out += '\n'; bol = true; };
  for (let p = 0; p < toks.length; p++) {
    const t = toks[p], nx = toks[p + 1];
    const trailing = () => { while (toks[p + 1] && toks[p + 1].k === 'lc' && !toks[p + 1].nl) { write(' ' + toks[p + 1].v); p++; } };
    if (t.k === '{' || t.k === '[') {
      if (last && (last.k === 'val' || last.k === '}' || last.k === ']') && !bol) newline();
      const close = t.k === '{' ? '}' : ']';
      if (nx && nx.k === close) { write(t.k + close); p++; last = { k: close }; continue; }
      write(t.k); ind++; depth++; trailing(); newline();
    } else if (t.k === '}' || t.k === ']') {
      ind--; depth--; if (!bol) newline(); write(t.k);
    } else if (t.k === ',') {
      write(','); trailing(); newline();
    } else if (t.k === ':') {
      write(': ');
    } else if (t.k === 'lc') {
      if (!t.nl && !bol) { write(' ' + t.v); newline(); } else { if (!bol) newline(); write(t.v); newline(); }
    } else if (t.k === 'bc') {
      if (t.nl && !bol) newline();
      write(t.v); if (t.nl) newline(); else write(' ');
    } else {  // value or string
      if (last && (last.k === 'val' || last.k === '}' || last.k === ']') && !bol) newline();  // missing comma: keep it on its own line
      write(t.v);
    }
    if (t.k !== 'lc' && t.k !== 'bc') last = t;
  }
  const text = out.replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
  if (depth !== 0) return { error: depth > 0 ? 'a { or [ is not closed' : 'there is an extra } or ]' };
  // validity check: comments removed, variables replaced by placeholders that keep the JSON shape
  let warning;
  const real = toks.filter((t) => t.k !== 'lc' && t.k !== 'bc');
  const starts = [];
  let probe = '';
  real.forEach((t) => {
    starts.push(probe.length);
    probe += (t.k !== 'val' ? t.k : t.v[0] === '"' ? t.v.replace(/\{\{[^}]*\}\}/g, 'x') : /\{\{/.test(t.v) ? '0' : t.v) + ' ';
  });
  try { JSON.parse(probe); } catch (e) {
    const m = /position (\d+)/.exec(e.message);
    let at = real.length - 1;
    if (m) { const pos = +m[1]; while (at > 0 && starts[at] > pos) at--; }
    const near = (k) => { const t = real[k]; return t ? (t.k === 'val' ? t.v : t.k) : 'end of body'; };
    warning = (e.message.split(' in JSON')[0].split(' at position')[0]) + ' — near ' + near(Math.max(at - 1, 0)) + ' ' + near(at) +
      '. Check for a missing comma, quote or bracket there.';
  }
  return { text: text, warning: warning };
}
App.formatJsonBody = formatJsonBody;
