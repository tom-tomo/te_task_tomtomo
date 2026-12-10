/* KLA6 — dependency-free SVG charts (shared by the app and exported HTML reports). */
(function (global) {
  const NS = 'http://www.w3.org/2000/svg';

  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const m = n <= 1 ? 1 : n <= 1.2 ? 1.2 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 6 ? 6 : n <= 8 ? 8 : 10;
    return m * p;
  }
  function fmtNum(v) {
    if (v >= 100) return Math.round(v).toLocaleString('en-US');
    if (v >= 10) return (Math.round(v * 10) / 10).toLocaleString('en-US');
    return (Math.round(v * 100) / 100).toLocaleString('en-US');
  }
  function fmtClock(t) {
    const d = new Date(t * 1000);
    return d.toTimeString().slice(0, 8);
  }
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function text(parent, x, y, s, attrs) {
    const t = el('text', Object.assign({ x: x, y: y }, attrs || {}), parent);
    t.textContent = s;
    return t;
  }

  /**
   * Multi-axis time-series chart.
   * opts.series: [{key,name,color,axis:'pct'|'ms'|'rps'|'vu',data:[{t,v}],dash,hidden,unit}]
   * opts.axes: which right axes to show: ['ms','rps']
   */
  function timeseries(container, opts) {
    container.innerHTML = '';
    container.style.position = 'relative';
    const W = Math.max(320, container.clientWidth || 800);
    const H = opts.height || 420;
    const narrow = W < 640;
    const M = { l: narrow ? 40 : 64, r: narrow ? 90 : 150, t: 24, b: 44 };
    const iw = W - M.l - M.r, ih = H - M.t - M.b;
    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'k6c-svg' }, container);

    const series = opts.series || [];
    let t0 = Infinity, t1 = -Infinity;
    series.forEach((s) => s.data.forEach((p) => { if (p.t < t0) t0 = p.t; if (p.t > t1) t1 = p.t; }));
    if (opts.xRange) { t0 = Math.min(t0, opts.xRange[0]); t1 = Math.max(t1, opts.xRange[1]); }
    if (!isFinite(t0)) { t0 = Math.floor(Date.now() / 1000); t1 = t0 + 10; }
    if (t1 - t0 < 5) t1 = t0 + 5;
    const maxOf = (axis) => {
      let m = 0;
      series.forEach((s) => { if (s.axis === axis && !s.hidden) s.data.forEach((p) => { if (p.v > m) m = p.v; }); });
      return m;
    };
    const scales = {
      pct: 100,
      ms: niceMax(maxOf('ms') * 1.05),
      rps: niceMax(maxOf('rps') * 1.05),
      vu: niceMax(maxOf('vu') * 1.6),
    };
    const X = (t) => M.l + ((t - t0) / (t1 - t0)) * iw;
    const Y = (v, axis) => M.t + ih - (Math.min(v, scales[axis]) / scales[axis]) * ih;

    // grid + left axis (%)
    const ticks = 5;
    for (let i = 0; i <= ticks; i++) {
      const y = M.t + ih - (i / ticks) * ih;
      el('line', { x1: M.l, x2: M.l + iw, y1: y, y2: y, class: 'k6c-grid' }, svg);
      text(svg, M.l - 10, y + 4, (i === ticks ? '% ' : '') + Math.round((i / ticks) * 100), { class: 'k6c-tick k6c-pct', 'text-anchor': 'end' });
      if (!opts.hideMs) text(svg, M.l + iw + 14, y + 4, (i === ticks ? fmtNum(scales.ms) + ' ms' : fmtNum((i / ticks) * scales.ms)), { class: 'k6c-tick k6c-ms' });
      if (!narrow && !opts.hideRps) text(svg, M.l + iw + 98, y + 4, (i === ticks ? fmtNum(scales.rps) + ' req/s' : fmtNum((i / ticks) * scales.rps)), { class: 'k6c-tick k6c-rps' });
    }
    el('line', { x1: M.l, x2: M.l, y1: M.t, y2: M.t + ih, class: 'k6c-axis' }, svg);
    el('line', { x1: M.l + iw, x2: M.l + iw, y1: M.t, y2: M.t + ih, class: 'k6c-axis' }, svg);

    // x ticks
    const span = t1 - t0;
    const targetTicks = narrow ? 4 : 7;
    const steps = [1, 2, 4, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600];
    let step = steps.find((s) => span / s <= targetTicks) || 3600;
    for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
      const x = X(t);
      text(svg, x, M.t + ih + 26, fmtClock(t), { class: 'k6c-tick', 'text-anchor': 'middle' });
    }

    // series
    series.forEach((s) => {
      if (s.hidden || !s.data.length) return;
      const d = s.data.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.v, s.axis).toFixed(1)).join(' ');
      el('path', { d: d, fill: 'none', style: 'stroke:' + s.color, 'stroke-width': s.width || 2, 'stroke-dasharray': s.dash ? '2 4' : '', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    });

    // legend
    const legend = document.createElement('div');
    legend.className = 'k6c-legend';
    series.forEach((s) => {
      const it = document.createElement('button');
      it.type = 'button';
      it.className = 'k6c-leg' + (s.hidden ? ' off' : '');
      it.innerHTML = `<span class="k6c-sw ${s.dash ? 'dash' : ''}" style="--c:${s.color}"></span>${s.name}`;
      it.onclick = () => { s.hidden = !s.hidden; if (opts.onToggle) opts.onToggle(s.key, s.hidden); timeseries(container, opts); };
      legend.appendChild(it);
    });
    container.appendChild(legend);

    // hover
    const tip = document.createElement('div');
    tip.className = 'k6c-tip';
    container.appendChild(tip);
    const vline = el('line', { y1: M.t, y2: M.t + ih, class: 'k6c-vline', visibility: 'hidden' }, svg);
    const overlay = el('rect', { x: M.l, y: M.t, width: iw, height: ih, fill: 'transparent' }, svg);
    const allT = Array.from(new Set([].concat.apply([], series.map((s) => s.data.map((p) => p.t))))).sort((a, b) => a - b);
    overlay.addEventListener('mousemove', (ev) => {
      if (!allT.length) return;
      const r = svg.getBoundingClientRect();
      const mx = ev.clientX - r.left;
      const t = t0 + ((mx - M.l) / iw) * (t1 - t0);
      let best = allT[0];
      allT.forEach((x) => { if (Math.abs(x - t) < Math.abs(best - t)) best = x; });
      const x = X(best);
      vline.setAttribute('x1', x); vline.setAttribute('x2', x); vline.setAttribute('visibility', 'visible');
      let rows = `<div class="k6c-tip-h">${fmtClock(best)}</div>`;
      series.forEach((s) => {
        if (s.hidden) return;
        const p = s.data.find((q) => q.t === best);
        if (!p) return;
        rows += `<div class="k6c-tip-r"><span class="k6c-sw ${s.dash ? 'dash' : ''}" style="--c:${s.color}"></span>${s.name}<b>${fmtNum(p.v)}${s.unit || ''}</b></div>`;
      });
      tip.innerHTML = rows;
      tip.style.display = 'block';
      const left = x + 14 + 220 > W ? x - 234 : x + 14;
      tip.style.left = left + 'px';
      tip.style.top = (M.t + 10) + 'px';
    });
    overlay.addEventListener('mouseleave', () => { tip.style.display = 'none'; vline.setAttribute('visibility', 'hidden'); });
  }

  /** Load-profile preview (VUs vs time). points: [[t, vus]], total seconds */
  function profile(container, points, total, maxVus, durationLabel, unit) {
    unit = unit || ' VUs';
    container.innerHTML = '';
    const W = Math.max(280, container.clientWidth || 600), H = 250;
    const M = { l: 32, r: 28, t: 42, b: 30 };
    const iw = W - M.l - M.r, ih = H - M.t - M.b;
    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, container);
    const X = (t) => M.l + (t / total) * iw;
    const Y = (v) => M.t + ih - (v / Math.max(1, maxVus)) * ih;
    const pts = points.map((p) => [X(p[0]), Y(p[1])]);
    const area = 'M' + M.l + ',' + (M.t + ih) + ' ' + pts.map((p) => 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + ' L' + (M.l + iw) + ',' + (M.t + ih) + ' Z';
    el('path', { d: area, class: 'k6p-area' }, svg);
    el('path', { d: 'M' + pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L'), class: 'k6p-line' }, svg);
    el('line', { x1: M.l, x2: M.l, y1: M.t - 20, y2: M.t + ih, class: 'k6p-axis' }, svg);
    el('line', { x1: M.l, x2: M.l + iw, y1: M.t + ih, y2: M.t + ih, class: 'k6p-axis' }, svg);
    text(svg, M.l + 6, M.t - 6, (+maxVus).toLocaleString() + unit, { class: 'k6p-label' });
    text(svg, M.l, M.t + ih + 22, '0', { class: 'k6p-tick', 'text-anchor': 'start' });
    text(svg, M.l + iw, M.t + ih + 22, durationLabel, { class: 'k6p-tick', 'text-anchor': 'end' });
    // mark base load
    const baseV = points[0][1];
    if (baseV > 0 && baseV < maxVus) text(svg, M.l + 6, Y(baseV) - 6, (+baseV).toLocaleString() + unit, { class: 'k6p-tick' });
  }

  global.K6Chart = { timeseries: timeseries, profile: profile, fmtNum: fmtNum, fmtClock: fmtClock };
})(window);
