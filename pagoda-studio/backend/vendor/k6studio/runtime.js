// ============================================================================
//  KLA6 runtime — Postman-compatible scripting layer for k6
//  (pm.*, postman.*, CryptoJS subset, chai-like expect, variable resolution)
// ============================================================================

function __utf8enc(str) {
  str = String(str);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out).buffer;
}

function __utf8dec(buf) {
  const b = new Uint8Array(buf);
  let s = '', i = 0;
  while (i < b.length) {
    const c = b[i++];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
    else if (c < 0xf0) { const x = b[i++], y = b[i++]; s += String.fromCharCode(((c & 15) << 12) | ((x & 63) << 6) | (y & 63)); }
    else {
      const x = b[i++], y = b[i++], z = b[i++];
      const v = (((c & 7) << 18) | ((x & 63) << 12) | ((y & 63) << 6) | (z & 63)) - 0x10000;
      s += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 1023));
    }
  }
  return s;
}

// ---------------------------------------------------------------- CryptoJS --
function WordArray(buf) { this.buf = buf; this.sigBytes = buf.byteLength; }
WordArray.prototype.toString = function (enc) { return (enc || CryptoJS.enc.Hex).stringify(this); };
function __buf(x) {
  if (x instanceof WordArray) return x.buf;
  if (x instanceof ArrayBuffer) return x;
  return __utf8enc(x === undefined || x === null ? '' : String(x));
}
function __hash(alg) { return function (msg) { return new WordArray(crypto[alg](__buf(msg), 'binary')); }; }
function __hmac(alg) { return function (msg, key) { return new WordArray(crypto.hmac(alg, __buf(key), __buf(msg), 'binary')); }; }

const CryptoJS = {
  enc: {
    Hex: {
      stringify(wa) { const b = new Uint8Array(__buf(wa)); let s = ''; for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; },
      parse(h) { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return new WordArray(a.buffer); },
    },
    Base64: {
      stringify(wa) { return encoding.b64encode(__buf(wa), 'std'); },
      parse(s) { return new WordArray(encoding.b64decode(s, 'std')); },
    },
    Utf8: {
      stringify(wa) { return __utf8dec(__buf(wa)); },
      parse(s) { return new WordArray(__utf8enc(s)); },
    },
  },
  MD5: __hash('md5'), SHA1: __hash('sha1'), SHA256: __hash('sha256'), SHA384: __hash('sha384'), SHA512: __hash('sha512'),
  HmacMD5: __hmac('md5'), HmacSHA1: __hmac('sha1'), HmacSHA256: __hmac('sha256'), HmacSHA384: __hmac('sha384'), HmacSHA512: __hmac('sha512'),
};
CryptoJS.enc.Latin1 = {
  stringify(wa) { const b = new Uint8Array(__buf(wa)); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; },
  parse(s) { s = String(s); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 0xff; return new WordArray(a.buffer); },
};
// WordArray helpers used by some Postman scripts
Object.defineProperty(WordArray.prototype, 'words', {
  get() { const b = new Uint8Array(this.buf); const w = []; for (let i = 0; i < b.length; i += 4) w.push(((b[i] << 24) | ((b[i + 1] || 0) << 16) | ((b[i + 2] || 0) << 8) | (b[i + 3] || 0)) | 0); return w; },
});
WordArray.prototype.concat = function (other) {
  const a = new Uint8Array(this.buf), b = new Uint8Array(__buf(other)), c = new Uint8Array(a.length + b.length);
  c.set(a); c.set(b, a.length); this.buf = c.buffer; this.sigBytes = c.length; return this;
};
WordArray.prototype.clone = function () { return new WordArray(this.buf.slice(0)); };
function __waFromWords(words, sigBytes) {
  words = words || [];
  const n = sigBytes === undefined ? words.length * 4 : sigBytes, a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = (words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  return new WordArray(a.buffer);
}
CryptoJS.lib = {
  WordArray: { create: __waFromWords, random: (n) => new WordArray(crypto.randomBytes(n)) },
};

// ------------------------------------------------- CryptoJS.AES (pure JS) --
// k6 has no synchronous AES, so this is a compact, CryptoJS-compatible implementation:
// AES-128/192/256, modes CBC/ECB/CFB/OFB/CTR, paddings Pkcs7/AnsiX923/Iso10126/Iso97971/ZeroPadding/NoPadding,
// WordArray keys (raw) or passphrase keys (OpenSSL EVP_BytesToKey + "Salted__" format, like CryptoJS).
const __AES = (function () {
  const S = new Uint8Array(256), SI = new Uint8Array(256);
  let p = 1, q = 1;
  do {
    p = (p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
    const x = (q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4)) ^ 0x63) & 0xff;
    S[p] = x; SI[x] = p;
  } while (p !== 1);
  S[0] = 0x63; SI[0x63] = 0;
  const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = (a << 1) ^ (a & 0x80 ? 0x11b : 0); b >>= 1; } return r & 0xff; };
  const T = {};
  [2, 3, 9, 11, 13, 14].forEach((k) => { const t = new Uint8Array(256); for (let i = 0; i < 256; i++) t[i] = mul(i, k); T[k] = t; });

  function expand(key) {
    const nk = key.length / 4;
    if ([4, 6, 8].indexOf(nk) < 0) throw new Error('AES key must be 16, 24 or 32 bytes (got ' + key.length + ')');
    const nr = nk + 6, w = new Uint8Array(16 * (nr + 1));
    w.set(key);
    let rcon = 1;
    for (let i = nk; i < 4 * (nr + 1); i++) {
      let t0 = w[4 * i - 4], t1 = w[4 * i - 3], t2 = w[4 * i - 2], t3 = w[4 * i - 1];
      if (i % nk === 0) {
        const tmp = t0; t0 = S[t1] ^ rcon; t1 = S[t2]; t2 = S[t3]; t3 = S[tmp];
        rcon = (rcon << 1) ^ (rcon & 0x80 ? 0x11b : 0);
      } else if (nk > 6 && i % nk === 4) { t0 = S[t0]; t1 = S[t1]; t2 = S[t2]; t3 = S[t3]; }
      const o = 4 * (i - nk);
      w[4 * i] = w[o] ^ t0; w[4 * i + 1] = w[o + 1] ^ t1; w[4 * i + 2] = w[o + 2] ^ t2; w[4 * i + 3] = w[o + 3] ^ t3;
    }
    return { w: w, nr: nr };
  }
  const t = new Uint8Array(16);
  function encBlock(k, s) {
    const w = k.w, nr = k.nr;
    for (let i = 0; i < 16; i++) s[i] ^= w[i];
    for (let r = 1; r <= nr; r++) {
      for (let i = 0; i < 16; i++) t[i] = S[s[(i + 4 * (i % 4)) % 16]]; // SubBytes + ShiftRows
      if (r < nr) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = t[c], a1 = t[c + 1], a2 = t[c + 2], a3 = t[c + 3];
          s[c] = T[2][a0] ^ T[3][a1] ^ a2 ^ a3; s[c + 1] = a0 ^ T[2][a1] ^ T[3][a2] ^ a3;
          s[c + 2] = a0 ^ a1 ^ T[2][a2] ^ T[3][a3]; s[c + 3] = T[3][a0] ^ a1 ^ a2 ^ T[2][a3];
        }
      } else s.set(t);
      for (let i = 0; i < 16; i++) s[i] ^= w[16 * r + i];
    }
  }
  function decBlock(k, s) {
    const w = k.w, nr = k.nr;
    for (let i = 0; i < 16; i++) s[i] ^= w[16 * nr + i];
    for (let r = nr - 1; r >= 0; r--) {
      for (let i = 0; i < 16; i++) t[(i + 4 * (i % 4)) % 16] = SI[s[i]]; // InvShiftRows + InvSubBytes
      for (let i = 0; i < 16; i++) t[i] ^= w[16 * r + i];
      if (r > 0) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = t[c], a1 = t[c + 1], a2 = t[c + 2], a3 = t[c + 3];
          s[c] = T[14][a0] ^ T[11][a1] ^ T[13][a2] ^ T[9][a3]; s[c + 1] = T[9][a0] ^ T[14][a1] ^ T[11][a2] ^ T[13][a3];
          s[c + 2] = T[13][a0] ^ T[9][a1] ^ T[14][a2] ^ T[11][a3]; s[c + 3] = T[11][a0] ^ T[13][a1] ^ T[9][a2] ^ T[14][a3];
        }
      } else s.set(t);
    }
  }
  function crypt(keyBytes, ivBytes, data, mode, decrypt) {
    const k = expand(keyBytes), out = new Uint8Array(data.length), blk = new Uint8Array(16);
    const prev = new Uint8Array(16);
    if (ivBytes) prev.set(ivBytes.subarray(0, 16));
    const stream = mode === 'CFB' || mode === 'OFB' || mode === 'CTR';
    if (!stream && data.length % 16) throw new Error('AES ' + mode + ': data length must be a multiple of 16 bytes (use a padding)');
    for (let off = 0; off < data.length; off += 16) {
      const n = Math.min(16, data.length - off);
      if (mode === 'ECB' || mode === 'CBC') {
        blk.set(data.subarray(off, off + 16));
        if (!decrypt) {
          if (mode === 'CBC') for (let i = 0; i < 16; i++) blk[i] ^= prev[i];
          encBlock(k, blk); out.set(blk, off); if (mode === 'CBC') prev.set(blk);
        } else {
          decBlock(k, blk);
          if (mode === 'CBC') { for (let i = 0; i < 16; i++) blk[i] ^= prev[i]; prev.set(data.subarray(off, off + 16)); }
          out.set(blk, off);
        }
      } else {
        blk.set(prev); encBlock(k, blk); // keystream
        for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ blk[i];
        if (mode === 'CFB') { prev.fill(0); prev.set((decrypt ? data : out).subarray(off, off + n)); }
        else if (mode === 'OFB') prev.set(blk);
        else { for (let i = 15; i >= 12; i--) { prev[i] = (prev[i] + 1) & 0xff; if (prev[i]) break; } } // CTR: CryptoJS increments the last 32-bit word
      }
    }
    return out;
  }
  return { crypt: crypt };
}());

function __bytes(x) { return new Uint8Array(__buf(x)); }
function __randBytes(n) { return new Uint8Array(crypto.randomBytes(n)); }
CryptoJS.mode = { CBC: { name: 'CBC' }, ECB: { name: 'ECB' }, CFB: { name: 'CFB' }, OFB: { name: 'OFB' }, CTR: { name: 'CTR' } };
CryptoJS.pad = {
  Pkcs7: { pad: (d) => { const n = 16 - (d.length % 16); const o = new Uint8Array(d.length + n); o.set(d); o.fill(n, d.length); return o; }, unpad: (d) => d.subarray(0, Math.max(0, d.length - (d.length ? d[d.length - 1] : 0))) },
  AnsiX923: { pad: (d) => { const n = 16 - (d.length % 16); const o = new Uint8Array(d.length + n); o.set(d); o[o.length - 1] = n; return o; }, unpad: (d) => d.subarray(0, Math.max(0, d.length - (d.length ? d[d.length - 1] : 0))) },
  Iso10126: { pad: (d) => { const n = 16 - (d.length % 16); const o = new Uint8Array(d.length + n); o.set(d); o.set(__randBytes(n - 1), d.length); o[o.length - 1] = n; return o; }, unpad: (d) => d.subarray(0, Math.max(0, d.length - (d.length ? d[d.length - 1] : 0))) },
  Iso97971: { pad: (d) => { const n = 16 - (d.length % 16); const o = new Uint8Array(d.length + n); o.set(d); o[d.length] = 0x80; return o; }, unpad: (d) => { let e = d.length; while (e > 0 && d[e - 1] === 0) e--; return d.subarray(0, e > 0 && d[e - 1] === 0x80 ? e - 1 : e); } },
  ZeroPadding: { pad: (d) => { const n = (16 - (d.length % 16)) % 16; const o = new Uint8Array(d.length + n); o.set(d); return o; }, unpad: (d) => { let e = d.length; while (e > 0 && d[e - 1] === 0) e--; return d.subarray(0, e); } },
  NoPadding: { pad: (d) => d, unpad: (d) => d },
};
const __SALTED = [0x53, 0x61, 0x6c, 0x74, 0x65, 0x64, 0x5f, 0x5f]; // "Salted__"
CryptoJS.format = {
  OpenSSL: {
    stringify(cp) {
      const ct = __bytes(cp.ciphertext);
      if (!cp.salt) return encoding.b64encode(ct.buffer, 'std');
      const s = __bytes(cp.salt), o = new Uint8Array(16 + ct.length);
      o.set(__SALTED); o.set(s.subarray(0, 8), 8); o.set(ct, 16);
      return encoding.b64encode(o.buffer, 'std');
    },
    parse(str) {
      const b = new Uint8Array(encoding.b64decode(String(str).replace(/\s+/g, ''), 'std'));
      if (b.length >= 16 && __SALTED.every((c, i) => b[i] === c)) return __cipherParams({ ciphertext: new WordArray(b.slice(16).buffer), salt: new WordArray(b.slice(8, 16).buffer) });
      return __cipherParams({ ciphertext: new WordArray(b.slice(0).buffer) });
    },
  },
  Hex: {
    stringify: (cp) => CryptoJS.enc.Hex.stringify(cp.ciphertext),
    parse: (str) => __cipherParams({ ciphertext: CryptoJS.enc.Hex.parse(String(str)) }),
  },
};
function __cipherParams(o) {
  o.toString = function (fmt) { return (fmt || this.formatter || CryptoJS.format.OpenSSL).stringify(this); };
  return o;
}
CryptoJS.lib.CipherParams = { create: __cipherParams };
// OpenSSL EVP_BytesToKey (MD5, 1 iteration) — what CryptoJS uses for passphrase keys
function __evpKdf(pass, salt, keyLen, ivLen) {
  const pw = __bytes(pass), out = new Uint8Array(keyLen + ivLen);
  let prev = new Uint8Array(0), got = 0;
  while (got < out.length) {
    const inp = new Uint8Array(prev.length + pw.length + salt.length);
    inp.set(prev); inp.set(pw, prev.length); inp.set(salt, prev.length + pw.length);
    prev = new Uint8Array(crypto.md5(inp.buffer, 'binary'));
    out.set(prev.subarray(0, Math.min(prev.length, out.length - got)), got);
    got += prev.length;
  }
  return { key: out.slice(0, keyLen), iv: out.slice(keyLen) };
}
function __aesCfg(cfg) {
  cfg = cfg || {};
  const mode = (cfg.mode && cfg.mode.name) || 'CBC';
  const padding = cfg.padding || CryptoJS.pad.Pkcs7;
  return { mode: mode, padding: padding, format: cfg.format || CryptoJS.format.OpenSSL, iv: cfg.iv, salt: cfg.salt };
}
CryptoJS.AES = {
  encrypt(message, key, cfg) {
    const c = __aesCfg(cfg);
    let keyB, ivB = c.iv ? __bytes(c.iv) : null, salt = null;
    if (typeof key === 'string') {
      salt = c.salt ? __bytes(c.salt) : __randBytes(8);
      const d = __evpKdf(key, salt, 32, 16);
      keyB = d.key; ivB = d.iv;
    } else keyB = __bytes(key);
    const data = c.padding.pad(__bytes(message));
    const ct = __AES.crypt(keyB, ivB, data, c.mode, false);
    return __cipherParams({
      ciphertext: new WordArray(ct.buffer), key: new WordArray(keyB.slice(0).buffer), iv: ivB ? new WordArray(ivB.slice(0).buffer) : undefined,
      salt: salt ? new WordArray(salt.slice(0).buffer) : undefined, algorithm: CryptoJS.AES, mode: CryptoJS.mode[c.mode], padding: c.padding, blockSize: 4, formatter: c.format,
    });
  },
  decrypt(ciphertext, key, cfg) {
    const c = __aesCfg(cfg);
    const cp = typeof ciphertext === 'string' ? c.format.parse(ciphertext) : ciphertext;
    let keyB, ivB = c.iv ? __bytes(c.iv) : null;
    if (typeof key === 'string') {
      const d = __evpKdf(key, cp.salt ? __bytes(cp.salt) : new Uint8Array(0), 32, 16);
      keyB = d.key; ivB = d.iv;
    } else keyB = __bytes(key);
    const pt = __AES.crypt(keyB, ivB, __bytes(cp.ciphertext), c.mode, true);
    return new WordArray(c.padding.unpad(pt).slice(0).buffer);
  },
};
const btoa = (s) => encoding.b64encode(String(s), 'std');
const atob = (s) => encoding.b64decode(String(s), 'std', 's');

// ------------------------------------------------------------ mini moment --
function __pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
function moment(input) {
  const d = input === undefined ? new Date() : new Date(input);
  const m = {
    _d: d,
    valueOf() { return d.getTime(); },
    unix() { return Math.floor(d.getTime() / 1000); },
    toISOString() { return d.toISOString(); },
    toDate() { return d; },
    add(n, unit) { const ms = { ms: 1, s: 1e3, seconds: 1e3, m: 6e4, minutes: 6e4, h: 36e5, hours: 36e5, d: 864e5, days: 864e5 }[unit || 'ms'] || 1; d.setTime(d.getTime() + n * ms); return m; },
    subtract(n, unit) { return m.add(-n, unit); },
    format(f) {
      if (!f) return d.toISOString();
      return f.replace(/YYYY|MM|DD|HH|mm|ss|SSS/g, (t) => ({
        YYYY: d.getFullYear(), MM: __pad(d.getMonth() + 1), DD: __pad(d.getDate()), HH: __pad(d.getHours()),
        mm: __pad(d.getMinutes()), ss: __pad(d.getSeconds()), SSS: __pad(d.getMilliseconds(), 3),
      }[t]));
    },
  };
  return m;
}
function __require(name) {
  if (name === 'crypto-js') return CryptoJS;
  if (name === 'moment') return moment;
  if (name === 'atob') return atob;
  if (name === 'btoa') return btoa;
  throw new Error('Module "' + name + '" is not available in KLA6 scripts');
}

// ---------------------------------------------------------------- helpers --
function __uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
function __rand(a) { return a[Math.floor(Math.random() * a.length)]; }
function __dyn(name) {
  switch (name) {
    case '$guid': case '$randomUUID': return __uuid();
    case '$timestamp': return String(Math.floor(Date.now() / 1000));
    case '$isoTimestamp': return new Date().toISOString();
    case '$randomInt': return String(Math.floor(Math.random() * 1001));
    case '$randomBoolean': return String(Math.random() < 0.5);
    case '$randomAlphaNumeric': return __rand('abcdefghijklmnopqrstuvwxyz0123456789'.split(''));
    case '$randomFirstName': return __rand(['Budi', 'Siti', 'Andi', 'Dewi', 'John', 'Jane', 'Rizky', 'Putri']);
    case '$randomLastName': return __rand(['Santoso', 'Wijaya', 'Pratama', 'Smith', 'Doe', 'Saputra']);
    case '$randomEmail': return 'user' + Math.floor(Math.random() * 1e6) + '@example.com';
    case '$randomPhoneNumber': return '08' + String(Math.floor(1e9 + Math.random() * 9e9));
    case '$randomColor': return __rand(['red', 'green', 'blue', 'yellow', 'black', 'white']);
    case '$randomWord': return __rand(['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']);
    default: return undefined;
  }
}
function __get(ctx, k) {
  if (Object.prototype.hasOwnProperty.call(ctx.local, k)) return ctx.local[k];
  if (ctx.data && Object.prototype.hasOwnProperty.call(ctx.data, k)) return ctx.data[k];
  if (Object.prototype.hasOwnProperty.call(ctx.env, k)) return ctx.env[k];
  if (Object.prototype.hasOwnProperty.call(ctx.coll, k)) return ctx.coll[k];
  if (Object.prototype.hasOwnProperty.call(ctx.globals, k)) return ctx.globals[k];
  return undefined;
}
function __replace(ctx, s) {
  if (typeof s !== 'string' || s.indexOf('{{') < 0) return s;
  for (let pass = 0; pass < 4 && s.indexOf('{{') >= 0; pass++) {
    const before = s;
    s = s.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, k) => {
      if (k[0] === '$') { const d = __dyn(k); return d === undefined ? m : d; }
      const v = __get(ctx, k);
      return v === undefined || v === null ? m : (typeof v === 'object' ? JSON.stringify(v) : String(v));
    });
    if (s === before) break;
  }
  return s;
}
// ---------------------------------------------------- unresolved {{variables}}
// After a request is built, any {{name}} still in the URL, headers or body was not found in local variables,
// the data row, the environment, the collection or globals: it is sent as literal text. Report it with a hint.
const __UNRES_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;
function __unresolvedIn(vals) {
  const out = [];
  vals.forEach((v) => {
    if (typeof v !== 'string' || v.indexOf('{{') < 0) return;
    let m; __UNRES_RE.lastIndex = 0;
    while ((m = __UNRES_RE.exec(v))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
  });
  return out;
}
function __unresolvedHint(ctx, name) {
  if (name[0] === '$') return 'unknown dynamic variable';
  const low = name.toLowerCase();
  const scopes = [['local', ctx.local], ['data file column', ctx.data], ['environment', ctx.env], ['collection', ctx.coll], ['global', ctx.globals]];
  for (const [label, obj] of scopes) {
    const k = obj && Object.keys(obj).find((x) => x.toLowerCase() === low);
    if (k !== undefined) return `the ${label} has "${k}" (names are case-sensitive)`;
  }
  const noData = !ctx.data || !Object.keys(ctx.data).length;
  return 'not defined in the environment, collection' + (noData ? ' or data file (Send does not use a data file; it is used in runs)' : ' or data file');
}
const __unresSeen = {};
function __reportUnresolved(ctx, R, names) {
  const list = names.map((n) => ({ name: n, hint: __unresolvedHint(ctx, n) }));
  // console warning: reaches the Console tab locally and from agents. Once per request per VU, first VUs only,
  // so a load test does not flood the log.
  const key = R.rid || String(R.idx);
  if (!__unresSeen[key] && exec.vu.idInTest <= 2) {
    __unresSeen[key] = true;
    list.forEach((u) => console.warn(`[unresolved] "${R.name}": {{${u.name}}} is sent as text, ${u.hint}`));
  }
  return list;
}

function __deepEq(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return a !== a && b !== b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!__deepEq(a[k], b[k])) return false;
  return true;
}
function __fmt(v) {
  if (typeof v === 'string') return "'" + (v.length > 80 ? v.substr(0, 80) + '…' : v) + "'";
  try { const s = JSON.stringify(v); return s === undefined ? String(v) : (s.length > 80 ? s.substr(0, 80) + '…' : s); } catch (e) { return String(v); }
}
function __typeOf(v) { return Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v; }

// ---------------------------------------------------------- chai-like expect
function expect(actual, message) {
  const st = { neg: false, deep: false, contains: false, any: false, len: false };
  const A = {};
  const ok = (cond, msg, negMsg) => {
    if (st.neg ? cond : !cond) {
      const e = new Error((message ? message + ': ' : '') + (st.neg ? (negMsg || 'not ' + msg) : msg));
      e.name = 'AssertionError';
      throw e;
    }
    return A;
  };
  ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'but', 'does', 'still', 'also', 'own', 'nested']
    .forEach((w) => Object.defineProperty(A, w, { get() { return A; } }));
  Object.defineProperty(A, 'not', { get() { st.neg = !st.neg; return A; } });
  Object.defineProperty(A, 'deep', { get() { st.deep = true; return A; } });
  Object.defineProperty(A, 'all', { get() { st.any = false; return A; } });
  Object.defineProperty(A, 'any', { get() { st.any = true; return A; } });
  // value under test for numeric comparisons: .length.above(n) / .lengthOf.at.least(n) compare the length
  const num = () => (st.len ? (actual == null ? undefined : actual.length) : actual);
  const numLabel = () => (st.len ? `length of ${__fmt(actual)} (${num()})` : __fmt(actual));
  const props = {
    ok: () => ok(!!actual, `expected ${__fmt(actual)} to be truthy`, `expected ${__fmt(actual)} to be falsy`),
    true: () => ok(actual === true, `expected ${__fmt(actual)} to be true`, `expected ${__fmt(actual)} to not be true`),
    false: () => ok(actual === false, `expected ${__fmt(actual)} to be false`, `expected ${__fmt(actual)} to not be false`),
    null: () => ok(actual === null, `expected ${__fmt(actual)} to be null`, `expected value to not be null`),
    undefined: () => ok(actual === undefined, `expected ${__fmt(actual)} to be undefined`, `expected value to not be undefined`),
    NaN: () => ok(actual !== actual, `expected ${__fmt(actual)} to be NaN`),
    exist: () => ok(actual !== null && actual !== undefined, `expected value to exist`, `expected ${__fmt(actual)} to not exist`),
    empty: () => ok(actual == null || (typeof actual === 'object' && !Array.isArray(actual) ? Object.keys(actual).length === 0 : actual.length === 0),
      `expected ${__fmt(actual)} to be empty`, `expected value to not be empty`),
  };
  Object.keys(props).forEach((k) => Object.defineProperty(A, k, { get() { return props[k](); } }));
  A.eql = A.eqls = (v) => ok(__deepEq(actual, v), `expected ${__fmt(actual)} to deeply equal ${__fmt(v)}`);
  A.equal = A.equals = A.eq = (v) => (st.deep ? A.eql(v) : ok(actual === v, `expected ${__fmt(actual)} to equal ${__fmt(v)}`, `expected ${__fmt(actual)} to not equal ${__fmt(v)}`));
  A.above = A.gt = A.greaterThan = (n) => ok(num() > n, `expected ${numLabel()} to be above ${n}`);
  A.below = A.lt = A.lessThan = (n) => ok(num() < n, `expected ${numLabel()} to be below ${n}`);
  A.least = A.gte = A.greaterThanOrEqual = (n) => ok(num() >= n, `expected ${numLabel()} to be at least ${n}`);
  A.most = A.lte = A.lessThanOrEqual = (n) => ok(num() <= n, `expected ${numLabel()} to be at most ${n}`);
  A.within = (a, b) => ok(num() >= a && num() <= b, `expected ${numLabel()} to be within ${a}..${b}`);
  const includeFn = (v) => {
    let c = false;
    if (typeof actual === 'string') c = actual.indexOf(v) >= 0;
    else if (Array.isArray(actual)) c = actual.some((x) => (st.deep || typeof v === 'object' ? __deepEq(x, v) : x === v));
    else if (actual && typeof actual === 'object' && v && typeof v === 'object') c = Object.keys(v).every((k) => __deepEq(actual[k], v[k]));
    return ok(c, `expected ${__fmt(actual)} to include ${__fmt(v)}`);
  };
  A.property = function (name, val) {
    let cur = actual, has = true;
    for (const p of String(name).split(st.deep ? /[.\[\]]+/ : /$^/)) {
      if (p === '') continue;
      if (cur === null || cur === undefined || !(p in Object(cur))) { has = false; break; }
      cur = cur[p];
    }
    if (arguments.length > 1) return ok(has && __deepEq(cur, val), `expected ${__fmt(actual)} to have property '${name}' of ${__fmt(val)}`);
    ok(has, `expected ${__fmt(actual)} to have property '${name}'`);
    return st.neg ? A : expect(cur);
  };
  A.haveOwnProperty = A.ownProperty = A.property;
  const lengthFn = (n) => ok(actual != null && actual.length === n, `expected ${__fmt(actual)} to have length ${n}`);
  const typeFn = (type) => ok(__typeOf(actual) === String(type).toLowerCase(), `expected ${__fmt(actual)} to be a ${type}`);
  A.oneOf = (list) => ok(list.some((x) => __deepEq(x, actual)), `expected ${__fmt(actual)} to be one of ${__fmt(list)}`);
  A.match = A.matches = (re) => ok(new RegExp(re).test(String(actual)), `expected ${__fmt(actual)} to match ${re}`);
  A.string = (sub) => ok(String(actual).indexOf(sub) >= 0, `expected ${__fmt(actual)} to contain ${__fmt(sub)}`);
  // chai semantics: .all.keys / .keys = exactly these keys; .include.keys / .contain.all.keys = at least these;
  // .any.keys = at least one of them
  A.keys = function () {
    const ks = (Array.isArray(arguments[0]) ? arguments[0] : Array.prototype.slice.call(arguments)).map(String);
    if (actual === null || actual === undefined || typeof Object(actual) !== 'object') return ok(false, `expected ${__fmt(actual)} to have keys ${__fmt(ks)}`);
    const own = Object.keys(actual);
    const has = (k) => k in Object(actual);
    let c, what;
    if (st.any) { c = ks.some(has); what = 'any of keys'; }
    else if (st.contains) { c = ks.every(has); what = 'keys'; }
    else { c = ks.every(has) && own.length === ks.length; what = 'exactly keys'; }
    const missing = ks.filter((k) => !has(k));
    const extra = st.any || st.contains ? [] : own.filter((k) => ks.indexOf(k) < 0);
    const detail = (missing.length ? ` (missing ${__fmt(missing)})` : '') + (extra.length ? ` (unexpected ${__fmt(extra)})` : '');
    return ok(c, `expected ${__fmt(actual)} to have ${what} ${__fmt(ks)}${detail}`);
  };
  A.key = A.keys;
  A.members = (arr) => ok(Array.isArray(actual) && arr.every((m) => actual.some((x) => __deepEq(x, m))) && (st.contains || actual.length === arr.length),
    `expected ${__fmt(actual)} to ${st.contains ? 'include' : 'have the same'} members ${__fmt(arr)}`);
  A.instanceOf = A.instanceof = (cls) => ok(actual instanceof cls, `expected value to be instance of ${cls && cls.name}`);
  A.status = (code) => ok(actual && (actual.code === code || actual.status === code), `expected response to have status ${code} but got ${actual && actual.code}`);
  A.header = (name, val) => {
    const h = actual && actual.headers && actual.headers.get ? actual.headers.get(name) : undefined;
    return ok(h !== undefined && (val === undefined || h === val), `expected response to have header ${name}${val !== undefined ? ' = ' + val : ''}`);
  };
  // Chainable methods: usable as a call (.include(x), .an('array'), .lengthOf(3)) and as a chain word
  // (.include.all.keys(...), .an.instanceOf(...), .have.length.above(2)), like chai.
  const chainable = (fn, flag) => {
    const f = (...args) => fn(...args);
    Object.getOwnPropertyNames(A).forEach((k) => {
      const d = Object.getOwnPropertyDescriptor(A, k);
      Object.defineProperty(f, k, d.get
        ? { configurable: true, get() { flag(); return A[k]; } }
        : { configurable: true, get() { flag(); return d.value; } });
    });
    return f;
  };
  const words = {
    include: [includeFn, () => { st.contains = true; }],
    length: [lengthFn, () => { st.len = true; }],
    a: [typeFn, () => {}],
  };
  const aliases = { include: ['include', 'includes', 'contain', 'contains'], length: ['length', 'lengthOf'], a: ['a', 'an'] };
  Object.keys(words).forEach((w) => aliases[w].forEach((name) =>
    Object.defineProperty(A, name, { configurable: true, get() { return chainable(words[w][0], words[w][1]); } })));
  return A;
}

// ------------------------------------------------------------- HeaderList --
function __HeaderList(arr) { this.members = arr || []; }
__HeaderList.prototype._find = function (k) { k = String(k).toLowerCase(); return this.members.findIndex((h) => String(h.key).toLowerCase() === k); };
__HeaderList.prototype.get = function (k) { const i = this._find(k); return i >= 0 ? this.members[i].value : undefined; };
__HeaderList.prototype.has = function (k) { return this._find(k) >= 0; };
__HeaderList.prototype.add = function (h) { if (typeof h === 'string') { const p = h.split(':'); h = { key: p.shift().trim(), value: p.join(':').trim() }; } this.members.push({ key: h.key, value: h.value }); };
__HeaderList.prototype.upsert = function (h) { const i = this._find(h.key); if (i >= 0) this.members[i].value = h.value; else this.add(h); };
__HeaderList.prototype.remove = function (k) { const key = typeof k === 'object' ? k.key : k; const i = this._find(key); if (i >= 0) this.members.splice(i, 1); };
__HeaderList.prototype.toObject = function () { const o = {}; this.members.forEach((h) => { if (!h.disabled) o[h.key] = h.value; }); return o; };
__HeaderList.prototype.each = function (fn) { this.members.forEach(fn); };
__HeaderList.prototype.all = function () { return this.members.slice(); };
__HeaderList.prototype.count = function () { return this.members.length; };

// --------------------------------------------------------------- Response --
const __STATUS = { 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 409: 'Conflict', 422: 'Unprocessable Entity', 429: 'Too Many Requests', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };
function __Resp(r) {
  this.code = r.status;
  this.status = __STATUS[r.status] || '';
  this.responseTime = Math.round(r.timings ? r.timings.duration : 0);
  this._body = typeof r.body === 'string' ? r.body : (r.body ? __utf8dec(r.body) : '');
  this.responseSize = this._body.length;
  this.headers = new __HeaderList(Object.keys(r.headers || {}).map((k) => ({ key: k, value: r.headers[k] })));
  this.error = r.error || '';
}
__Resp.prototype.text = function () { return this._body; };
__Resp.prototype.json = function () { return JSON.parse(this._body); };
__Resp.prototype.reason = function () { return this.status; };
Object.defineProperty(__Resp.prototype, 'to', {
  get() {
    const R = this;
    const st = { neg: false };
    const T = {};
    const ok = (c, msg) => { if (st.neg ? c : !c) { const e = new Error((st.neg ? 'not ' : '') + msg); e.name = 'AssertionError'; throw e; } return T; };
    ['to', 'be', 'have', 'and', 'with'].forEach((w) => Object.defineProperty(T, w, { get() { return T; } }));
    Object.defineProperty(T, 'not', { get() { st.neg = !st.neg; return T; } });
    const props = {
      ok: () => ok(R.code >= 200 && R.code < 300, `expected response to be ok but got ${R.code}`),
      success: () => ok(R.code >= 200 && R.code < 300, `expected response to be success but got ${R.code}`),
      error: () => ok(R.code >= 400, `expected response to be error but got ${R.code}`),
      clientError: () => ok(R.code >= 400 && R.code < 500, `expected client error but got ${R.code}`),
      serverError: () => ok(R.code >= 500, `expected server error but got ${R.code}`),
      notFound: () => ok(R.code === 404, `expected 404 but got ${R.code}`),
      unauthorized: () => ok(R.code === 401, `expected 401 but got ${R.code}`),
      forbidden: () => ok(R.code === 403, `expected 403 but got ${R.code}`),
      badRequest: () => ok(R.code === 400, `expected 400 but got ${R.code}`),
      json: () => { let c = true; try { JSON.parse(R._body); } catch (e) { c = false; } return ok(c, 'expected response body to be JSON'); },
      body: () => ok(R._body.length > 0, 'expected response to have body'),
    };
    Object.keys(props).forEach((k) => Object.defineProperty(T, k, { get() { return props[k](); } }));
    T.status = (c) => ok(typeof c === 'number' ? R.code === c : R.status === c, `expected response to have status ${c} but got ${R.code}`);
    T.header = (n, v) => { const h = R.headers.get(n); return ok(h !== undefined && (v === undefined || h === v), `expected response to have header ${n}`); };
    T.jsonBody = function (path, val) {
      let j; try { j = JSON.parse(R._body); } catch (e) { return ok(false, 'expected response body to be JSON'); }
      if (path === undefined) return T;
      let cur = j, has = true;
      for (const p of String(path).split('.')) { if (cur == null || !(p in Object(cur))) { has = false; break; } cur = cur[p]; }
      return ok(has && (arguments.length < 2 || __deepEq(cur, val)), `expected JSON body to have ${path}`);
    };
    T.responseTime = { below: (n) => ok(R.responseTime < n, `expected response time below ${n}ms`) };
    return T;
  },
});

// --------------------------------------------------------------------- pm --
function __varScope(store, ctx) {
  return {
    get: (k) => store[k],
    set: (k, v) => { store[k] = v; },
    has: (k) => Object.prototype.hasOwnProperty.call(store, k),
    unset: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
    toObject: () => Object.assign({}, store),
    replaceIn: (s) => __replace(ctx, s),
  };
}
function __makePm(ctx, R, req, resp, eventName) {
  const pm = {
    // like Postman: pm.environment.name is the selected environment's name, undefined when none is selected
    environment: Object.assign(__varScope(ctx.env, ctx), { name: __VARS.envName || undefined }),
    collectionVariables: __varScope(ctx.coll, ctx),
    globals: __varScope(ctx.globals, ctx),
    variables: {
      get: (k) => __get(ctx, k),
      set: (k, v) => { ctx.local[k] = v; },
      has: (k) => __get(ctx, k) !== undefined,
      unset: (k) => { delete ctx.local[k]; },
      replaceIn: (s) => __replace(ctx, s),
      toObject: () => Object.assign({}, ctx.globals, ctx.coll, ctx.env, ctx.data, ctx.local),
    },
    iterationData: {
      get: (k) => ctx.data[k],
      has: (k) => Object.prototype.hasOwnProperty.call(ctx.data, k),
      toObject: () => Object.assign({}, ctx.data),
    },
    info: { eventName: eventName, iteration: ctx.iteration, iterationCount: 0, requestName: R.name, requestId: R.id },
    visualizer: { set() {}, clear() {} }, // no visualizer in k6: accepted and ignored
    request: {
      method: req.method,
      headers: req.headers,
      body: req.body,
      url: {
        toString: () => __replace(ctx, req.url),
        getHost: () => { const m = __replace(ctx, req.url).match(/^[a-z]+:\/\/([^\/:?#]+)/i); return m ? m[1] : ''; },
        getPath: () => { const m = __replace(ctx, req.url).replace(/^[a-z]+:\/\/[^\/?#]+/i, '').split(/[?#]/)[0]; return m || '/'; },
        getQueryString: () => (__replace(ctx, req.url).split('?')[1] || '').split('#')[0],
      },
    },
    response: resp || undefined,
    expect: expect,
    test: function (name, fn) {
      let passed = true, error = null;
      try { if (typeof fn === 'function') fn(); } catch (e) { passed = false; error = String((e && e.message) || e); }
      ctx.tests.push({ name: String(name), passed: passed, error: error });
    },
    sendRequest: function (r, cb) {
      let method = 'GET', url, headers = {}, body = null;
      if (typeof r === 'string') url = r;
      else {
        url = r.url; method = (r.method || 'GET').toUpperCase();
        const h = r.header || r.headers;
        if (Array.isArray(h)) h.forEach((x) => { headers[x.key] = x.value; }); else if (h) headers = Object.assign({}, h);
        if (r.body) {
          if (r.body.mode === 'urlencoded') { body = {}; (r.body.urlencoded || []).forEach((x) => { body[x.key] = x.value; }); }
          else body = r.body.raw !== undefined ? r.body.raw : null;
        }
      }
      let res, err = null;
      try {
        res = new __Resp(http.request(method, __replace(ctx, url), body, { headers: headers, tags: { name: 'pm.sendRequest', rid: 'sendRequest' } }));
      } catch (e) { err = e; }
      if (typeof cb === 'function') cb(err, res);
      return res;
    },
    execution: {
      skipRequest: () => { ctx.skip = true; },
      setNextRequest: (n) => { ctx.next = n; },
      location: { current: R.name },
    },
  };
  pm.test.skip = (name) => ctx.tests.push({ name: String(name), passed: true, skipped: true, error: null });
  pm.setNextRequest = pm.execution.setNextRequest;
  return pm;
}
function __makePostman(ctx) {
  return {
    setEnvironmentVariable: (k, v) => { ctx.env[k] = v; },
    getEnvironmentVariable: (k) => ctx.env[k],
    clearEnvironmentVariable: (k) => { delete ctx.env[k]; },
    setGlobalVariable: (k, v) => { ctx.globals[k] = v; },
    getGlobalVariable: (k) => ctx.globals[k],
    clearGlobalVariable: (k) => { delete ctx.globals[k]; },
    setNextRequest: (n) => { ctx.next = n; },
  };
}

// --------------------------------------------------------- request runner --
function __runScripts(ctx, list, pm, resp, phase, R) {
  const postman = __makePostman(ctx);
  const tests = {};
  for (let i = 0; i < list.length; i++) {
    try {
      list[i](pm, postman, CryptoJS, __require, tests, resp ? resp._body : undefined, resp ? { code: resp.code } : undefined, resp ? resp.responseTime : undefined, moment, atob, btoa, expect);
    } catch (e) {
      let msg = phase + ' script error: ' + String((e && e.message) || e);
      if (__MOCK && resp) msg += ' (the response came from the KLA6 mock server; set a mock response body for this request in Runner → Mock, or turn the mock off to use the real API)';
      ctx.scriptErrors.push(msg);
      if (__REPORT) console.error('[' + R.name + '] ' + msg);
    }
  }
  Object.keys(tests).forEach((k) => ctx.tests.push({ name: k, passed: !!tests[k], error: tests[k] ? null : 'test evaluated to false' }));
}

function __multipart(fields) {
  const boundary = '----K6StudioBoundary' + Math.floor(Math.random() * 1e12);
  let out = '';
  fields.forEach((f) => { out += '--' + boundary + '\r\nContent-Disposition: form-data; name="' + f.key + '"\r\n\r\n' + f.value + '\r\n'; });
  out += '--' + boundary + '--\r\n';
  return { body: out, type: 'multipart/form-data; boundary=' + boundary };
}

// Remove // line and /* block */ comments from JSON text, leaving string contents (e.g. "https://...") untouched.
function __stripJsonComments(src) {
  let out = '', i = 0, inStr = false;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (inStr) {
      out += ch;
      if (ch === '\\') { if (i + 1 < n) out += src[i + 1]; i += 2; continue; }
      if (ch === '"') inStr = false;
      i++;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; i++; continue; }
    if (ch === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n' && src[i] !== '\r') i++; continue; }
    if (ch === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; out += ' '; continue; }
    out += ch;
    i++;
  }
  return out;
}

function __runRequest(ctx, R) {
  ctx.tests = []; ctx.scriptErrors = []; ctx.skip = false;
  const req = {
    url: R.url,
    method: R.method,
    headers: new __HeaderList(R.headers.map((h) => ({ key: h.key, value: h.value }))),
    body: JSON.parse(JSON.stringify(R.body || { mode: 'none' })),
  };
  req.body.toString = function () { return this.raw || ''; };
  req.body.update = function (v) { this.mode = 'raw'; this.raw = typeof v === 'string' ? v : JSON.stringify(v); };
  if (R.pre.length) __runScripts(ctx, R.pre, __makePm(ctx, R, req, null, 'prerequest'), null, 'Pre-request', R);
  if (ctx.skip) return null;

  // ---- URL
  let url = __replace(ctx, req.url);
  (R.pathVariables || []).forEach((p) => { url = url.split(':' + p.key).join(encodeURIComponent(__replace(ctx, p.value))); });
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  // Like Postman's "Encode URL" setting (on by default): percent-encode characters that are not allowed in a URL,
  // e.g. spaces or non-ASCII in a {{data}} value used in the query string. Reserved characters (/ ? & = # %)
  // are kept, so an already encoded value is not encoded twice.
  if (!R.settings || R.settings.encodeUrl !== false) url = url.replace(/[^\x21-\x7e]+|["<>\\^`|]/g, (m) => encodeURIComponent(m));

  // ---- headers
  const headers = {};
  req.headers.members.forEach((h) => { if (!h.disabled && h.key) headers[__replace(ctx, h.key)] = __replace(ctx, String(h.value)); });
  const hasHeader = (k) => Object.keys(headers).some((x) => x.toLowerCase() === k.toLowerCase());

  // ---- auth
  const a = R.auth || { type: 'none' };
  if (a.type === 'bearer' && a.token) headers['Authorization'] = 'Bearer ' + __replace(ctx, a.token);
  else if (a.type === 'basic') headers['Authorization'] = 'Basic ' + encoding.b64encode(__replace(ctx, a.username || '') + ':' + __replace(ctx, a.password || ''), 'std');
  else if (a.type === 'apikey' && a.key) {
    const k = __replace(ctx, a.key), v = __replace(ctx, a.value || '');
    if (a.in === 'query') url += (url.indexOf('?') >= 0 ? '&' : '?') + encodeURIComponent(k) + '=' + encodeURIComponent(v);
    else headers[k] = v;
  }

  // ---- body
  let body = null;
  const b = req.body || {};
  if (b.mode === 'raw' && b.raw) {
    // Like Postman: // and /* */ comments in a JSON body are removed before sending
    body = __replace(ctx, (b.language || 'text') === 'json' ? __stripJsonComments(b.raw) : b.raw);
    const ct = { json: 'application/json', xml: 'application/xml', html: 'text/html', javascript: 'application/javascript', text: 'text/plain' }[b.language || 'text'];
    if (!hasHeader('Content-Type') && ct) headers['Content-Type'] = ct;
  } else if (b.mode === 'urlencoded') {
    body = {};
    (b.urlencoded || []).forEach((f) => { if (!f.disabled && f.key) body[__replace(ctx, f.key)] = __replace(ctx, String(f.value)); });
  } else if (b.mode === 'formdata') {
    const mp = __multipart((b.formdata || []).filter((f) => !f.disabled && f.key).map((f) => ({ key: __replace(ctx, f.key), value: __replace(ctx, String(f.value)) })));
    body = mp.body;
    if (!hasHeader('Content-Type')) headers['Content-Type'] = mp.type;
  } else if (b.mode === 'graphql') {
    let vars = {};
    try { vars = b.graphql && b.graphql.variables ? JSON.parse(__replace(ctx, b.graphql.variables)) : {}; } catch (e) { vars = {}; }
    body = JSON.stringify({ query: __replace(ctx, (b.graphql && b.graphql.query) || ''), variables: vars });
    if (!hasHeader('Content-Type')) headers['Content-Type'] = 'application/json';
  }

  const __vals = [url, typeof body === 'string' ? body : ''];
  Object.keys(headers).forEach((k) => { __vals.push(k, String(headers[k])); });
  if (body && typeof body === 'object') Object.keys(body).forEach((k) => { __vals.push(k, String(body[k])); });
  const __unresNames = __unresolvedIn(__vals);
  const unresolved = __unresNames.length ? __reportUnresolved(ctx, R, __unresNames) : [];

  if (__MOCK) url = __MOCK.replace(/\/$/, '') + '/' + R.id + url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
  const s = R.settings || {};
  const params = { headers: headers, tags: { name: R.name, rid: R.rid || String(R.idx) }, responseType: 'text' };
  if (s.followRedirects === false) params.redirects = 0; else if (s.maxRedirects) params.redirects = s.maxRedirects;
  if (s.timeout && s.timeout > 0) params.timeout = s.timeout + 'ms';
  if (s.disableCookieJar) params.jar = new http.CookieJar();

  const res = http.request(R.method, url, body, params);
  const resp = new __Resp(res);
  if (R.post.length) __runScripts(ctx, R.post, __makePm(ctx, R, req, resp, 'test'), resp, 'Post-response', R);

  if (ctx.tests.length) {
    const sets = {};
    ctx.tests.forEach((t) => { if (!t.skipped) sets[t.name] = () => t.passed; });
    check(null, sets, { name: R.name, rid: R.rid || String(R.idx) });
  }
  if (R.rid && !__REPORT) {
    console.log('__K6S__' + JSON.stringify({
      t: 'phase', phase: R.rid.split(':')[0], idx: R.idx, name: R.name, method: R.method, url: url,
      status: res.status, time: Math.round(res.timings.duration), size: resp.responseSize, error: res.error || '',
      tests: ctx.tests, scriptErrors: ctx.scriptErrors, body: resp._body.substr(0, 4000),
    }));
  }
  if (__REPORT) {
    const limit = __REPORT_BODY;
    console.log('__K6S__' + JSON.stringify({
      t: R.rid ? 'phase' : 'req', phase: R.rid ? R.rid.split(':')[0] : undefined, vu: exec.vu.idInTest, iter: ctx.iteration, idx: R.idx, id: R.id, name: R.name, method: R.method, url: url,
      status: res.status, statusText: resp.status, time: Math.round(res.timings.duration), size: resp.responseSize,
      reqHeaders: headers, reqBody: typeof body === 'string' ? body.substr(0, 20000) : body,
      resHeaders: res.headers, body: limit > 0 ? resp._body.substr(0, limit) : '', truncated: limit > 0 && resp._body.length > limit,
      tests: ctx.tests, scriptErrors: ctx.scriptErrors, error: res.error || '',
      timings: res.timings, unresolved: unresolved,
    }));
  }
  if (__BAIL && (ctx.scriptErrors.length || (res.error && res.status === 0))) {
    console.error('Stopping run: ' + (ctx.scriptErrors[0] || res.error));
    exec.test.abort('Run stopped because an error occurred in "' + R.name + '"');
  }
  return resp;
}

function __iteration() {
  const iter = exec.scenario.iterationInTest;
  const row = __DATA.length ? __DATA[iter % __DATA.length] : {};
  const ctx = { env: __VARS.env, coll: __VARS.coll, globals: __VARS.globals, local: {}, data: row, iteration: iter, next: undefined, tests: [], scriptErrors: [] };
  let i = 0, steps = 0;
  const maxSteps = __REQUESTS.length * 20;
  while (i < __REQUESTS.length && steps < maxSteps) {
    const R = __REQUESTS[i];
    steps++;
    ctx.next = undefined;
    __runRequest(ctx, R);
    if (__DELAY > 0) sleep(__DELAY / 1000);
    if (ctx.next === null) break;
    if (typeof ctx.next === 'string') {
      const j = __REQUESTS.findIndex((r) => r.name === ctx.next);
      if (j >= 0) { i = j; continue; }
    }
    i++;
  }
  if (__THINK > 0) sleep(__THINK / 1000);
  if (__REPORT) console.log('__K6S__' + JSON.stringify({ t: 'iter', vu: exec.vu.idInTest, iter: iter, env: ctx.env, coll: ctx.coll, globals: ctx.globals }));
}

// ---------------------------------------------------------- setup/teardown --
function __phase(list, name) {
  const ctx = { env: __VARS.env, coll: __VARS.coll, globals: __VARS.globals, local: {}, data: __DATA.length ? __DATA[0] : {}, iteration: -1, next: undefined, tests: [], scriptErrors: [] };
  for (let i = 0; i < list.length; i++) {
    ctx.next = undefined;
    __runRequest(ctx, list[i]);
    if (ctx.next === null) break;
  }
  return { env: ctx.env, coll: ctx.coll, globals: ctx.globals };
}
let __adopted = false;
function __adopt(data) {
  if (__adopted || !data) return;
  __adopted = true;
  ['env', 'coll', 'globals'].forEach((k) => { if (data[k]) Object.assign(__VARS[k], data[k]); });
}
