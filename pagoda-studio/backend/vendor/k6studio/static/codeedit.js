/* KLA6 code editor: syntax highlighting + toggle comment (Ctrl+/ or Cmd+/) for plain <textarea>s.
 *
 * The textarea stays the real editor (typing, undo, selection, existing oninput/onkeydown handlers keep working);
 * its text is transparent and a highlighted copy is drawn underneath it. No external library, so it works offline.
 *
 *   CodeEdit.mount(textarea, { lang })   lang: 'js' | 'json' | 'text' | 'xml' | 'html' | 'graphql'
 *   CodeEdit.highlight(text, lang)       HTML string, for read-only <pre class="code"> blocks
 */
(function () {
  'use strict';
  const MAX = 300000; // bigger than this: no highlighting (plain textarea), so typing stays fast

  const escH = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const span = (cls, s) => `<span class="hl-${cls}">${escH(s)}</span>`;
  // strings and comments may contain {{variables}}: mark them inside the token
  const withVars = (cls, s) => {
    const parts = s.split(/(\{\{[^{}\n]*\}\})/);
    return parts.map((p, i) => (i % 2 ? span('v', p) : p ? span(cls, p) : '')).join('');
  };

  const JS_KW = new Set(('break case catch class const continue debugger default delete do else export extends finally for function if ' +
    'import in instanceof let new of return static super switch this throw try typeof var void while with yield async await').split(' '));
  const JS_LIT = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity']);
  const JS_GLOBAL = new Set(['pm', 'postman', 'CryptoJS', 'console', 'JSON', 'moment', 'Math', 'Date', 'Number', 'String',
    'Array', 'Object', 'Boolean', 'RegExp', 'Error', 'Promise', 'require', 'atob', 'btoa', 'parseInt', 'parseFloat',
    'encodeURIComponent', 'decodeURIComponent', 'expect', 'tests', 'responseBody', 'responseCode', 'responseTime']);

  function hlCode(src, lang) {
    const n = src.length;
    const hashComment = lang === 'graphql';
    const js = lang === 'js' || lang === 'graphql';
    let out = '', i = 0, prev = ''; // prev = last significant char, to tell a regex literal from a division
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === '{' && d === '{') { // {{variable}}
        const j = src.indexOf('}}', i + 2);
        if (j > 0 && src.slice(i + 2, j).indexOf('\n') < 0) { out += span('v', src.slice(i, j + 2)); i = j + 2; prev = '}'; continue; }
      }
      if ((c === '/' && d === '/' && !hashComment) || (c === '#' && hashComment)) {
        let j = src.indexOf('\n', i); if (j < 0) j = n;
        out += withVars('c', src.slice(i, j)); i = j; continue;
      }
      if (c === '/' && d === '*' && !hashComment) {
        let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2;
        out += withVars('c', src.slice(i, j)); i = j; continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        let j = i + 1;
        while (j < n && src[j] !== c && !(src[j] === '\n' && c !== '`')) j += src[j] === '\\' ? 2 : 1;
        j = Math.min(j + 1, n);
        const tok = src.slice(i, j);
        let cls = 's';
        if (lang === 'json') { // a string followed by ':' is a key
          let k = j; while (k < n && (src[k] === ' ' || src[k] === '\t')) k++;
          if (src[k] === ':') cls = 'k';
        }
        out += withVars(cls, tok); i = j; prev = 'a'; continue;
      }
      if (js && c === '/' && (prev === '' || '(,=:[!&|?{};+-*%<>~^'.indexOf(prev) >= 0)) { // regex literal
        let j = i + 1, cls = false;
        while (j < n && src[j] !== '\n' && (src[j] !== '/' || cls)) {
          if (src[j] === '\\') j++;
          else if (src[j] === '[') cls = true;
          else if (src[j] === ']') cls = false;
          j++;
        }
        if (src[j] === '/') {
          j++; while (j < n && /[a-z]/.test(src[j])) j++;
          out += span('r', src.slice(i, j)); i = j; prev = 'a'; continue;
        }
      }
      if (/[0-9]/.test(c) || (c === '-' && /[0-9]/.test(d || '') && !js && '[:,'.indexOf(prev) >= 0) || (c === '.' && /[0-9]/.test(d || ''))) {
        const m = /^-?(?:0[xX][0-9a-fA-F]+|\d*\.?\d+(?:[eE][+-]?\d+)?)/.exec(src.slice(i, i + 64));
        if (m) { out += span('n', m[0]); i += m[0].length; prev = 'a'; continue; }
      }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i + 1; while (j < n && /[\w$]/.test(src[j])) j++;
        const w = src.slice(i, j);
        const after = src.slice(j).match(/^\s*\(/);
        const before = out.endsWith('.') || /\.\s*$/.test(src.slice(Math.max(0, i - 3), i));
        if (JS_LIT.has(w)) out += span('b', w);
        else if (js && JS_KW.has(w) && !before) out += span('kw', w);
        else if (js && JS_GLOBAL.has(w) && !before) out += span('g', w);
        else if (js && after) out += span('f', w);
        else out += escH(w);
        i = j; prev = 'a'; continue;
      }
      out += escH(c);
      if (!/\s/.test(c)) prev = c;
      i++;
    }
    return out;
  }

  function hlMarkup(src) {
    let out = '', i = 0;
    const n = src.length;
    while (i < n) {
      if (src.startsWith('<!--', i)) {
        let j = src.indexOf('-->', i + 4); j = j < 0 ? n : j + 3;
        out += withVars('c', src.slice(i, j)); i = j; continue;
      }
      if (src[i] === '<' && /[A-Za-z\/!?]/.test(src[i + 1] || '')) {
        let j = src.indexOf('>', i); j = j < 0 ? n : j + 1;
        const tag = src.slice(i, j);
        out += tag.replace(/^(<[\/!?]?)([\w:.-]*)([\s\S]*)$/, (m, open, name, rest) =>
          escH(open) + span('kw', name) + rest.replace(/("[^"]*"|'[^']*')|([\w:.-]+)(?==)|([^"'\w]+|[\w:.-]+)/g, (mm, str, attr, other) =>
            (str ? withVars('s', str) : attr ? span('k', attr) : escH(other))));
        i = j; continue;
      }
      let j = src.indexOf('<', i + 1); if (j < 0) j = n;
      out += src.slice(i, j).split(/(\{\{[^{}\n]*\}\})/).map((p, k) => (k % 2 ? span('v', p) : escH(p))).join('');
      i = j;
    }
    return out;
  }

  function highlight(text, lang) {
    text = String(text == null ? '' : text);
    if (text.length > MAX) return escH(text);
    if (lang === 'javascript') lang = 'js';
    if (lang === 'xml' || lang === 'html') return hlMarkup(text);
    if (lang === 'text') lang = /^\s*[\[{]/.test(text) ? 'json' : 'plain'; // some APIs send JSON bodies typed as Text
    if (lang === 'plain') return text.split(/(\{\{[^{}\n]*\}\})/).map((p, k) => (k % 2 ? span('v', p) : escH(p))).join('');
    return hlCode(text, lang || 'js');
  }

  // ------------------------------------------------------------------ toggle comment
  function lineMarkers(lang) {
    if (lang === 'xml' || lang === 'html') return { open: '<!-- ', close: ' -->' };
    if (lang === 'graphql') return { line: '#' };
    return { line: '//' };
  }

  function replaceRange(ta, start, end, text) {
    ta.focus();
    ta.setSelectionRange(start, end);
    // execCommand keeps the browser's undo history (Cmd+Z); setRangeText is the fallback
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok || ta.value.slice(start, start + text.length) !== text) ta.setRangeText(text, start, end, 'end');
  }

  function toggleComment(ta, lang) {
    const v = ta.value, s0 = ta.selectionStart, e0 = ta.selectionEnd;
    const start = v.lastIndexOf('\n', s0 - 1) + 1;
    // a selection ending at the start of a line does not include that line
    let endPos = e0 > s0 && v[e0 - 1] === '\n' ? e0 - 1 : e0;
    let end = v.indexOf('\n', endPos); if (end < 0) end = v.length;
    const block = v.slice(start, end);
    const lines = block.split('\n');
    const mk = lineMarkers(lang);
    let out;
    if (mk.line) {
      const L = mk.line;
      const used = lines.filter((l) => l.trim());
      const allCommented = used.length > 0 && used.every((l) => l.trim().startsWith(L));
      if (allCommented) {
        out = lines.map((l) => l.replace(new RegExp('^(\\s*)' + L.replace(/\//g, '\\/') + ' ?'), '$1')).join('\n');
      } else {
        const ind = Math.min(...used.map((l) => l.match(/^\s*/)[0].length), Infinity);
        const at = Number.isFinite(ind) ? ind : 0;
        out = lines.map((l) => (l.trim() ? l.slice(0, at) + L + ' ' + l.slice(at) : l)).join('\n');
      }
    } else {
      const t = block.trim();
      if (t.startsWith('<!--') && t.endsWith('-->')) out = block.replace(/<!--\s?/, '').replace(/\s?-->(\s*)$/, '$1');
      else {
        const lead = block.match(/^\s*/)[0];
        out = lead + mk.open + block.slice(lead.length) + mk.close;
      }
    }
    if (out === block) return;
    replaceRange(ta, start, end, out);
    ta.setSelectionRange(start, start + out.length);
  }

  // ------------------------------------------------------------------ mount
  function mount(ta, opts) {
    if (!ta || ta._ce) return ta && ta._ce;
    opts = opts || {};
    let lang = opts.lang || 'js';
    const wrap = document.createElement('div');
    wrap.className = 'ce';
    ta.parentNode.insertBefore(wrap, ta);
    const pre = document.createElement('pre');
    pre.className = 'ce-hl';
    pre.setAttribute('aria-hidden', 'true');
    const code = document.createElement('code');
    pre.appendChild(code);
    wrap.appendChild(pre);
    wrap.appendChild(ta);
    ta.classList.add('ce-input');
    ta.setAttribute('spellcheck', 'false');

    const sync = () => { code.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`; };
    const render = () => {
      const v = ta.value;
      const plain = v.length > MAX;
      wrap.classList.toggle('ce-plain', plain);
      code.innerHTML = plain ? '' : highlight(v, lang) + '\n';
      sync();
    };
    // existing code assigns ta.oninput and calls it directly after programmatic changes (snippets, Tab):
    // wrap it so the highlight follows those changes too
    let userInput = ta.oninput;
    ta.oninput = null; // unregister the native handler; it is called from the listener below instead (no double call)
    Object.defineProperty(ta, 'oninput', {
      configurable: true,
      get() { return (e) => { if (userInput) userInput.call(ta, e); render(); }; },
      set(fn) { userInput = fn; },
    });
    ta.addEventListener('input', (e) => { if (userInput) userInput.call(ta, e); render(); });
    ta.addEventListener('scroll', sync);
    ta.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === '/' || e.code === 'Slash')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleComment(ta, lang);
        // execCommand already fired an input event; setRangeText did not
        if (userInput) userInput.call(ta, e);
        render();
      }
    }, true);
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(ta);
    if (opts.hint !== false) {
      const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
      ta.title = (ta.title ? ta.title + '\n' : '') + (isMac ? '⌘' : 'Ctrl') + ' + / : comment / uncomment line';
    }
    const api = {
      refresh: render,
      setLang(l) { lang = l || 'js'; render(); },
      get lang() { return lang; },
    };
    ta._ce = api;
    render();
    return api;
  }

  window.CodeEdit = { mount, highlight, toggleComment };
})();
