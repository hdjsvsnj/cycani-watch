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
};
const myhttp = {
  request2(url) {
    const text = curl(['-i', '-L', url]).toString('utf8');
    const i = text.indexOf('\r\n\r\n');
    const head = i > 0 ? text.slice(0, i) : '';
    const body = i > 0 ? text.slice(i + 4) : text;
    const m = /HTTP\/[\d.]+ (\d+)/.exec(head);
    return { status: m ? Number(m[1]) : 0, body };
  },
  post2(url, b64body, optJson) {
    const opt = optJson ? JSON.parse(optJson) : {};
    const headers = opt.headers || {};
    const args = ['-X', 'POST', url, '--data-binary', '@-'];
    for (const k of Object.keys(headers)) args.push('-H', `${k}: ${headers[k]}`);
    const out = curl(args, Buffer.from(b64body, 'base64'));
    return { status: 200, body: out.toString('base64') };
  },
};

const dir = __dirname;
const src = fs.readFileSync(path.join(dir, 'ghg.plain.js'), 'utf8');
const log = (...a) => { if (process.env.VERBOSE) process.stderr.write('[log] ' + a.join(' ') + '\n'); };
const fn = new Function('module', 'exports', 'ext', 'http', 'crypto', 'md5', 'log', 'timestamp',
  src + '\n;return {search: search, detail: detail};');
const api = fn({ exports: {} }, {}, {}, myhttp, mycrypto, md5hex, log, () => Date.now());

const confPath = fs.existsSync(path.join(dir, 'titles.json')) ? path.join(dir, 'titles.json') : path.join(dir, 'ghg_config.json');
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
const out = {};
const problems = [];

function asObj(x) {
  if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return null; } }
  return x;
}
function clean(s) { return String(s || '').replace(/[#＃].*$/, '').trim(); }

for (const title of conf.titles) {
  let cards = [];
  try { cards = asObj(api.search(title, 1)) || []; } catch (e) { problems.push(`${title}: search ${e.message}`); continue; }
  if (!cards.length) { problems.push(`${title}: 无搜索结果`); continue; }
  let best = cards[0], bestScore = -1;
  for (const c of cards) {
    const cn = String(c.name || '');
    const s = cn === title ? 2 : (cn && (cn.includes(title) || title.includes(cn)) ? 1 : 0);
    if (s > bestScore) { bestScore = s; best = c; }
  }
  if(process.env.DBG) fs.writeFileSync(path.join(dir,'dbg_search.json'), JSON.stringify(cards.slice(0,2),null,1));
  let d = null;
  try { d = asObj(api.detail(best.id)); } catch (e) { problems.push(`${title}: detail ${e.message}`); }
  if(process.env.DBG) fs.writeFileSync(path.join(dir,'dbg_detail.json'), JSON.stringify(d,null,1));
  if (!d) continue;
  const eps = d.episodes || [];
  out[title] = {
    id: d.id, name: d.name, remarks: d.remarks || '', pic: d.pic || '',
    episodes: eps.length,
    last: eps.length ? eps[eps.length - 1].name : '',
  };
}
fs.writeFileSync(path.join(dir, 'ghg_snapshot.json'), JSON.stringify(out, null, 1), 'utf8');
if (problems.length) fs.writeFileSync(path.join(dir, 'ghg_problems.txt'), problems.join('\n'), 'utf8');
else if (fs.existsSync(path.join(dir, 'ghg_problems.txt'))) fs.unlinkSync(path.join(dir, 'ghg_problems.txt'));
process.stderr.write(`collected ${Object.keys(out).length}/${conf.titles.length}\n`);