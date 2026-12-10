/* KLA6 — load generators (agents): list, approval, "Run on" picker and per-agent report panel */
'use strict';

S.agents = [];

/** Small text-input dialog. Resolves with the trimmed value, or null when cancelled. */
App.prompt = App.prompt || function (title, value) {
  return new Promise((resolve) => {
    let done = false;
    App.modal({
      title: title, body: `<input type="text" id="pr-in" style="width:100%" value="${esc(value || '')}">`,
      buttons: [{ label: 'Cancel', action: () => { done = true; resolve(null); } },
        { label: 'Save', cls: 'primary', action: (b) => { done = true; resolve(($('#pr-in', b).value || '').trim() || null); } }],
      onClose: () => { if (!done) resolve(null); },
    });
  });
};

App.refreshAgents = async function () {
  try { S.agents = await App.api('GET', '/api/agents'); } catch (e) { return S.agents; }
  const pending = S.agents.filter((a) => a.status === 'pending').length;
  const online = S.agents.filter((a) => a.status === 'approved' && a.online).length;
  const b = $('#agents-badge');
  if (b) {
    b.textContent = pending ? pending + ' new' : (S.agents.length ? online + '/' + S.agents.filter((a) => a.status === 'approved').length : '');
    b.className = 'agents-badge' + (pending ? ' pending' : '');
  }
  return S.agents;
};

function agentState(a) {
  if (a.status === 'pending') return ['pending', 'Waiting for approval'];
  if (!a.online) return ['offline', 'Offline'];
  if (a.runId) return ['busy', 'Busy'];
  return ['online', 'Online'];
}
function ago(ts) {
  if (!ts) return 'never';
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 60) return Math.round(s) + 's ago';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  return new Date(ts * 1000).toLocaleString();
}
/** The command to start an agent against this controller (with the certificate fingerprint when on HTTPS). */
function agentCommand() {
  const sys = S.system || {};
  const host = location.hostname === '127.0.0.1' || location.hostname === 'localhost' ? '<this-controller-name>' : location.hostname;
  const url = location.protocol + '//' + host + (location.port ? ':' + location.port : '');
  return `k6s agent --controller ${url}` + (sys.tls && sys.fingerprint ? ` --fingerprint ${sys.fingerprint}` : '');
}
/** Agent runs a different KLA6 release than this controller (older agents report no version or "2b"). */
function versionMismatch(a) {
  const mine = (S.system || {}).version, theirs = (a.info || {}).agent;
  return !!(mine && a.status === 'approved' && theirs !== mine);
}
App.agentsOnline = () => S.agents.filter((a) => a.status === 'approved' && a.online);

App.manageAgents = function () {
  const md = App.modal({ title: 'Load generators', wide: true, body: '<div id="ag-list"><span class="spinner"></span></div>' });
  const draw = async () => {
    if (!document.body.contains(md.el)) { clearInterval(timer); return; }
    await App.refreshAgents();
    const host = location.host;
    const rows = S.agents.map((a) => {
      const [cls, label] = agentState(a), i = a.info || {};
      const skew = Math.abs(a.clockOffsetMs || 0);
      return `<tr>
        <td class="l"><b>${esc(a.name)}</b><div class="muted">${esc(a.id)}${a.addr ? ' · ' + esc(a.addr) : ''}</div></td>
        <td class="l"><span class="ag-state ${cls}">${label}</span><div class="muted">${a.status === 'pending' ? 'since ' + ago(a.createdAt) : 'seen ' + ago(a.lastSeen)}</div></td>
        <td class="l" title="${esc(i.os || '')}">${esc(i.host || '–')}<div class="muted">${i.cpus || '–'} CPU · ${i.memGb ? i.memGb + ' GB' : '–'} · ${esc(i.k6 || 'k6 ?')}</div>
          <div class="${versionMismatch(a) ? 'warn-text' : 'muted'}" title="${versionMismatch(a) ? 'Different from this controller (' + esc(S.system.version) + '). Update the agent to the same release.' : 'Same release as this controller'}">KLA6 ${esc(i.agent || '?')}</div></td>
        <td class="${skew > 100 ? 'warn-text' : ''}" title="Clock difference with this controller. Above 100 ms, run w32tm /resync on the agent.">${a.online ? (a.clockOffsetMs > 0 ? '+' : '') + a.clockOffsetMs + ' ms' : '–'}</td>
        <td class="r nowrap">${a.status === 'pending' ? `<button class="btn sm primary" data-approve="${a.id}">Approve</button> ` : ''}<button class="btn sm" data-rename="${a.id}">Rename</button> <button class="btn sm ghost" data-remove="${a.id}" title="Remove">${ICONS.trash}</button></td>
      </tr>`;
    }).join('');
    const odd = S.agents.filter(versionMismatch);
    $('#ag-list', md.body).innerHTML = `
      ${odd.length ? `<div class="gen-note warn"><b>Version mismatch:</b> ${odd.map((a) => esc(a.name) + ' runs ' + esc((a.info || {}).agent || 'an older version')).join(', ')}; this controller runs <b>${esc(S.system.version)}</b>. Copy the same KLA6 release to every agent and restart it.</div>` : ''}
      <p class="hint" style="line-height:1.6;margin-top:0">Start an agent on each load-generator machine with:</p>
      <div class="cli-box" id="ag-cmd">${esc(agentCommand())}<button class="copy">Copy</button></div>
      ${(S.system || {}).tls ? `<p class="hint" style="line-height:1.6">The fingerprint pins this controller's HTTPS certificate: the agent refuses to talk to anything else. It is only needed on the first start.</p>`
        : '<div class="gen-note warn"><b>This controller serves plain HTTP.</b> Agent secrets, scripts and secret variables travel unencrypted. Use HTTPS: <code>k6s serve --host 0.0.0.0</code> turns it on by default (or add <code>--tls</code>), and never pass <code>--no-tls</code> on the network.</div>'}
      <p class="hint" style="line-height:1.6">New agents appear here as <i>Waiting for approval</i>; approve only machines you recognise (compare the id with the one the agent prints).</p>
      <div class="table-wrap"><table class="dtable ag-tbl"><tr><th class="l">Name</th><th class="l">Status</th><th class="l">Machine</th><th>Clock</th><th></th></tr>
      ${rows || '<tr><td class="l muted" colspan="5">No agents have connected yet.</td></tr>'}</table></div>`;
  };
  md.body.addEventListener('click', async (e) => {
    if (e.target.closest('#ag-cmd .copy')) { App.copyText(agentCommand()); return; }
    const ap = e.target.closest('[data-approve]'), rm = e.target.closest('[data-remove]'), rn = e.target.closest('[data-rename]');
    if (ap) { await App.api('POST', '/api/agents/' + ap.dataset.approve + '/approve'); draw(); }
    if (rm) {
      const a = S.agents.find((x) => x.id === rm.dataset.remove);
      if (await App.confirm('Remove load generator', `Remove "${a.name}"? It has to register and be approved again to be used.`, 'Remove')) { await App.api('DELETE', '/api/agents/' + a.id); draw(); }
    }
    if (rn) {
      const a = S.agents.find((x) => x.id === rn.dataset.rename);
      const name = await App.prompt('Rename load generator', a.name);
      if (name) { await App.api('PUT', '/api/agents/' + a.id, { name: name }); draw(); }
    }
  });
  const timer = setInterval(draw, 2000);
  draw();
};

/** "Run on" field for the performance runner. c = runner tab cfg (persisted), cfg = built config. */
App.runOnField = function (c) {
  const approved = S.agents.filter((a) => a.status === 'approved');
  return `<div class="field run-on"><label>Run on <i class="info" data-tip="This machine: k6 runs here. Load generators: the load is split evenly over the selected agents (k6 execution segments); this controller only coordinates and merges the results.">i</i></label>
    <div id="sb-runon"></div></div>
    ${c.runOn === 'agents' ? `<div class="ag-pick" id="ag-pick">${approved.length ? approved.map((a) => {
      const [cls, label] = agentState(a);
      const on = (c.agentIds || []).indexOf(a.id) >= 0;
      return `<label class="ag-chip ${cls}"><input type="checkbox" data-ag="${a.id}" ${on ? 'checked' : ''} ${cls === 'online' ? '' : 'disabled'}> ${esc(a.name)} <span class="muted">${label}${a.info && a.info.cpus ? ' · ' + a.info.cpus + ' CPU' : ''}${versionMismatch(a) ? ' · <span class="warn-text" title="Different KLA6 release than this controller">' + esc((a.info || {}).agent || 'old version') + '</span>' : ''}</span></label>`;
    }).join('') : '<span class="hint">No approved load generators yet.</span>'}
      <button class="link-btn" type="button" id="ag-manage">Manage load generators…</button></div>
      ${(S.system || {}).tls ? '' : '<div class="gen-note warn">This controller serves plain HTTP: the script and secret variables are sent to the load generators unencrypted.</div>'}` : ''}`;
};

/** Selected agents that can run now. */
App.selectedAgents = function (c) {
  if (c.runOn !== 'agents') return [];
  const ok = new Set(App.agentsOnline().filter((a) => !a.runId).map((a) => a.id));
  return (c.agentIds || []).filter((id) => ok.has(id));
};

/** Per-load-generator table for distributed run reports. */
App.agentsPanel = function (d) {
  const ags = d.agents || [];
  if (!ags.length) return '';
  const total = ags.reduce((s, a) => s + (a.requests || 0), 0) || 1;
  const label = { waiting: 'Waiting', preparing: 'Preparing', ready: 'Ready', running: 'Running', done: 'Done', error: 'Error', lost: 'Lost', cancelled: 'Cancelled' };
  const cls = { done: 'online', running: 'online', ready: 'online', error: 'offline', lost: 'offline', cancelled: 'offline' };
  const bad = ags.filter((a) => a.status === 'error' || a.status === 'lost');
  return `${bad.length ? `<div class="gen-note warn"><b>${bad.length} of ${ags.length} load generators ${bad.length > 1 ? 'were' : 'was'} lost or failed.</b> The API received less load than planned from that point on.</div>` : ''}
    <div class="details-head"><h3>Load generators</h3><span class="hint">Load split evenly with k6 execution segments</span></div>
    <div class="table-wrap"><table class="dtable"><tr><th class="l">Load generator</th><th class="l">Segment</th><th class="l">Status</th><th>Requests</th><th>Share</th><th>Peak CPU</th><th>Peak Memory</th><th class="l">Error</th></tr>
    ${ags.map((a) => `<tr><td class="l"><b>${esc(a.name)}</b>${a.host || a.version ? `<div class="muted">${esc([a.host, a.version ? 'KLA6 ' + a.version : ''].filter(Boolean).join(' · '))}</div>` : ''}</td><td class="l mono">${esc(a.segment)}</td>
      <td class="l"><span class="ag-state ${cls[a.status] || 'pending'}">${label[a.status] || esc(a.status)}</span></td>
      <td>${fmt(a.requests || 0)}</td><td>${fmt((a.requests || 0) / total * 100, 1)} %</td>
      <td class="${a.peakCpu >= 80 ? 'warn-text' : ''}">${a.peakCpu == null ? '–' : fmt(a.peakCpu, 1) + ' %'}</td><td>${a.peakMem == null ? '–' : fmt(a.peakMem, 1) + ' %'}</td>
      <td class="l" style="color:var(--red)">${esc(a.error || '')}</td></tr>`).join('')}</table></div>`;
};

$('#btn-agents').onclick = () => App.manageAgents();
App.refreshAgents();
setInterval(() => { if (!document.hidden) App.refreshAgents(); }, 5000);
