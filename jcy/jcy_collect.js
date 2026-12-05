const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const CURL = (() => { for (const p of ['curl', 'curl.exe', 'C:\\\\Windows\\\\System32\\\\curl.exe', '/usr/bin/curl']) { try { execFileSync(p, ['--version'], { stdio: 'ignore' }); return p; } catch (e) {} } return 'curl'; })();

function md5hex(s) { return crypto.createHash('md5').update(String(s), 'utf8').digest('hex'); }
function curl(args, input) {
  try { return execFileSync(CURL, args.concat(['-s', '--max-time', '25']), { input, maxBuffer: 64 << 20 }); }
  catch (e) { return Buffer.alloc(0); }
}

function rsaPkcs1Decrypt(input, keyPem) {
  const key = crypto.createPrivateKey(keyPem);
  const jwk = key.export({ format: 'jwk' });
  const b64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const n = BigInt('0x' + b64u(jwk.n).toString('hex'));
  const d = BigInt('0x' + b64u(jwk.d).toString('hex'));
  const k = (n.toString(2).length + 7) >> 3;
  const c = BigInt('0x' + (input.toString('hex') || '0'));
  const modpow = (base, exp, mod) => {
    let r = 1n, b = base % mod;
    while (exp > 0n) {
      if (exp & 1n) r = (r * b) % mod;
      b = (b * b) % mod;
      exp >>= 1n;
    }
    return r;
  };
  let m = modpow(c, d, n).toString(16);
  if (m.length % 2) m = '0' + m;
  let buf = Buffer.from(m, 'hex');
  if (buf.length < k) buf = Buffer.concat([Buffer.alloc(k - buf.length), buf]);
  if (buf[0] !== 0x00 || buf[1] !== 0x02) throw new Error('bad RSA PKCS1 block');
  let i = 2;
  while (i < buf.length && buf[i] !== 0x00) i++;
  if (i >= buf.length) throw new Error('bad RSA PKCS1 padding');
  return buf.slice(i + 1);
}

function aesEngine() {
  const aes = {};
  function opt(o) { return typeof o === 'string' ? JSON.parse(o) : (o || {}); }
  function buf(data, fmt) {
    if (fmt === 'hex') return Buffer.from(String(data), 'hex');
    if (fmt === 'base64') return Buffer.from(String(data), 'base64');
    if (fmt === 'utf8') return Buffer.from(String(data), 'utf8');
    return Buffer.from(String(data), 'hex');
  }
  function out(b, fmt) {
    if (fmt === 'base64') return b.toString('base64');
    if (fmt === 'utf8') return b.toString('utf8');
    return b.toString('hex');
  }
  aes.decrypt = function (data, key, optJson) {
    const o = opt(optJson);
    const k = buf(key, o.keyFormat || 'hex');
    const iv = buf(o.iv || '', o.ivFormat || 'hex');
    const d = crypto.createDecipheriv('aes-' + (k.length * 8) + '-cbc', k, iv);
    if (String(o.padding || '').toLowerCase() === 'nopadding') d.setAutoPadding(false);
    let r = d.update(buf(data, o.input));
    r = Buffer.concat([r, d.final()]);
    return out(r, o.output || 'hex');
  };
  aes.encrypt = function (data, key, optJson) {
    const o = opt(optJson);
    const k = buf(key, o.keyFormat || 'hex');
    const iv = buf(o.iv || '', o.ivFormat || 'hex');
    const c = crypto.createCipheriv('aes-' + (k.length * 8) + '-cbc', k, iv);
    if (String(o.padding || '').toLowerCase() === 'nopadding') c.setAutoPadding(false);
    const r = Buffer.concat([c.update(buf(data, o.input)), c.final()]);
    return out(r, o.output || 'hex');
  };
  return aes;
}

const mycrypto = {
  hmac(algo, key, dataHex) {
    return crypto.createHmac(algo.replace('-', '').toLowerCase(), Buffer.from(String(key), 'utf8'))
      .update(Buffer.from(dataHex, 'hex')).digest('hex');
  },
  hash(algo, dataHex) {
    return crypto.createHash(algo.replace('-', '').toLowerCase()).update(Buffer.from(dataHex, 'hex')).digest('hex');
  },
  base64: {
    encode(hexStr) { return Buffer.from(hexStr, 'hex').toString('base64'); },
    decode(s) { return Buffer.from(String(s), 'base64').toString('hex'); },
  },
  aes: aesEngine(),
  rsa: {
    encrypt(data, keyPem, optJson) {
      const o = typeof optJson === 'string' ? JSON.parse(optJson) : (optJson || {});
      const input = o.input === 'utf8' ? Buffer.from(String(data), 'utf8') : Buffer.from(String(data), 'hex');
      const r = crypto.publicEncrypt({ key: String(keyPem), padding: crypto.constants.RSA_PKCS1_PADDING }, input);
      return o.output === 'hex' ? r.toString('hex') : r.toString('base64');
    },
    decrypt(data, keyPem, optJson) {
      const o = typeof optJson === 'string' ? JSON.parse(optJson) : (optJson || {});
      const input = o.input === 'hex' ? Buffer.from(String(data), 'hex') : Buffer.from(String(data), 'base64');
      let r;
      try {
        r = crypto.privateDecrypt({ key: String(keyPem), padding: crypto.constants.RSA_PKCS1_PADDING }, input);
      } catch (e) {
        r = rsaPkcs1Decrypt(input, String(keyPem));
      }
      return o.output === 'hex' ? r.toString('hex') : r.toString('utf8');
    },
  },
};

const myhttp = {
  request2(url, optJson) {
    const opt = optJson ? JSON.parse(optJson) : {};
    const args = ['-i', '-L', url];
    for (const k of Object.keys(opt.headers || {})) args.push('-H', `${k}: ${opt.headers[k]}`);
    const t = curl(args).toString('utf8');
    const i = t.indexOf('\r\n\r\n');
    const m = /HTTP\/[\d.]+ (\d+)/.exec(i > 0 ? t.slice(0, i) : '');
    return { status: m ? Number(m[1]) : 0, body: i > 0 ? t.slice(i + 4) : t };
  },
  post2(url, b64body, optJson) {
    const opt = optJson ? JSON.parse(optJson) : {};
    const args = ['-X', 'POST', url, '--data-binary', '@-'];
    for (const k of Object.keys(opt.headers || {})) args.push('-H', `${k}: ${opt.headers[k]}`);
    const out = curl(args, Buffer.from(b64body, 'base64'));
    return { status: 200, body: Buffer.from(out.toString('utf8'), 'utf8').toString('base64') };
  },
  post(url, body, optJson) {
    const opt = optJson ? JSON.parse(optJson) : {};
    const args = ['-X', 'POST', url, '--data-binary', '@-'];
    for (const k of Object.keys(opt.headers || {})) args.push('-H', `${k}: ${opt.headers[k]}`);
    return curl(args, Buffer.from(String(body || ''), 'utf8')).toString('utf8');
  },
};

const dir = __dirname;
const src = fs.readFileSync(path.join(dir, 'jcy.plain.js'), 'utf8');
const log = (...a) => { if (process.env.VERBOSE) process.stderr.write('[log] ' + a.map(String).join(' ') + '\n'); };
const store = {};
const fn = new Function('module', 'exports', 'ext', 'http', 'crypto', 'md5', 'log', 'timestamp',
  'setItem', 'getItem', 'parseJson', 'encodeUri',
  src + '\n;return {search: search, detail: detail, dec: jiongPortableDecrypt};');
const api = fn({ exports: {} }, {}, {}, myhttp, mycrypto, md5hex, log, () => Date.now(),
  (k, v) => { store[k] = v; }, (k) => store[k], (s) => (typeof s === 'string' ? JSON.parse(s) : s), (s) => encodeURIComponent(s));

const confPath = fs.existsSync(path.join(dir, 'titles.json')) ? path.join(dir, 'titles.json') : path.join(dir, 'jcy_config.json');
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
const out = {};
const problems = [];

function asObj(x) {
  if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return null; } }
  return x;
}

function queries(title) {
  const out = [title];
  const t1 = title.replace(/\s*(第[一二三四五六七八九十0-9]+[季期]|Season\s*\d+|S\d+)\s*$/i, '').trim();
  if (t1 && t1 !== title) out.push(t1);
  const t2 = t1.split(/\s+/)[0];
  if (t2 && out.indexOf(t2) < 0) out.push(t2);
  for (let n = 1; n <= 2; n++) {
    const t3 = t2.slice(0, t2.length - n);
    if (t3.length >= 4 && out.indexOf(t3) < 0) out.push(t3);
  }
  return out;
}

for (const title of conf.titles) {
  let cards = [];
  let lastErr = '';
  for (const q of queries(title)) {
    try {
      cards = asObj(api.search(q, 1)) || [];
      if (cards.length) break;
    } catch (e) { lastErr = e.message; }
  }
  if (!cards.length) { problems.push(`${title}: 无搜索结果${lastErr ? '（' + lastErr + '）' : ''}`); continue; }
  const wantSeason = /(第[一二三四五六七八九十0-9]+[季期]|Season\s*\d+|S\d+)/i.exec(title);
  if (wantSeason) {
    const withSeason = cards.filter((c) => String(c.name || '').indexOf(wantSeason[0]) >= 0);
    if (!withSeason.length) { problems.push(`${title}: 该源未上架这一季`); continue; }
    cards = withSeason;
  }
  let best = cards[0], bestScore = -1;
  for (const c of cards) {
    const cn = String(c.name || '');
    let s = cn === title ? 4 : (cn && (cn.includes(title) || title.includes(cn)) ? 2 : 0);
    if (wantSeason && cn.indexOf(wantSeason[0]) >= 0) s += 3;
    if (s > bestScore) { bestScore = s; best = c; }
  }
  let d = null;
  try { d = asObj(api.detail(best.id)); } catch (e) { problems.push(`${title}: detail ${e.message}`); }
  if (!d) continue;
  const eps = d.episodes || [];
  const names = [];
  const seen = {};
  for (const ep of eps) {
    const n = String((ep && ep.name) || (ep && ep.title) || '').trim();
    if (!n || seen[n]) continue;
    seen[n] = true;
    names.push(n);
  }
  out[title] = {
    id: d.id, name: d.name, remarks: d.remarks || '', pic: d.pic || '',
    episodes: names.length || eps.length,
    last: names.length ? names[names.length - 1] : '',
  };
}
fs.writeFileSync(path.join(dir, 'jcy_snapshot.json'), JSON.stringify(out, null, 1), 'utf8');
const probPath = path.join(dir, 'jcy_problems.txt');
if (problems.length) fs.writeFileSync(probPath, problems.join('\n'), 'utf8');
else if (fs.existsSync(probPath)) fs.unlinkSync(probPath);
process.stderr.write(`collected ${Object.keys(out).length}/${conf.titles.length}\n`);
if (problems.length) process.stderr.write('problems:\n' + problems.slice(0, 5).join('\n') + '\n');
