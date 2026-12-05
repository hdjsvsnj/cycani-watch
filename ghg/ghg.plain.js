/* 囧次元  version: 1.0.0
 * Lanerc QuickJS ES2020 source.
 * 包：com.dskiow.cjsq.p1 1.0.14（versionCode 115）。业务接口在 myuko / zhuque 网关，
 * 域名不写死在包里，启动时向寻址节点拉 polyvision。
 * 包内 api.security.appId=316890437103771648 的引导密钥已换，旧主密钥解不开它的协商包。
 * 同一网关仍接受平台 appId，搜索、详情、正片已在这条线上对过（第 1 集返回可播 MP4）。
 * ext.base 可强制指定网关根地址。
 */
'use strict';

var JCY_ADDRESSING_APP = '2090640174649008128';
var JCY_ADDRESSING_NODES = ['101.32.65.111', '43.162.221.241', '43.162.187.126'];
var JCY_BASE_PINNED = typeof ext !== 'undefined' && ext && ext.base;
var JCY_BASE_READY = !!JCY_BASE_PINNED;

var GHG_BASE = JCY_BASE_PINNED || 'http://1.14.219.185:7090';
var GHG_APP_ID = '315891530526580736';
var GHG_PLATFORM = 'android';
var GHG_SIGN_SECRET = 'b7a599975b90ac560466fa8a3021f';
var GHG_MASTER_SECRET = '7b94a2ab809388c89cdee6751701e638';
var GHG_DEVICE_ID = (typeof ext !== 'undefined' && ext && ext.deviceId) ||
    '84d6225e041919f4130165a94f177383bd0607d7428a65112bd5d70585d20fd6';
var GHG_DEVICE_SECRET = (typeof ext !== 'undefined' && ext && ext.deviceSecret) ||
    'aaf3670b972bbac9002cf6ca073cc2f156eb2861d4a7f2dc05b6c7a54b746ad8';
var GHG_MAGIC_B64 = 'ghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/abcdef';
var GHG_SESSION_UNTIL = 0;
var GHG_NONCE_COUNTER = 0;
// 逐档解析清晰度时的档位数上限：站点通常 ≤4 档，封顶防极端返回把 play() 拖成分钟级。
var GHG_MAX_QUALITIES = 6;
// 起播解析的时间预算（毫秒）：ghg 不是嗅探源，宿主 PlayerScreen 的 15s 起播看门狗在解析阶段也在计时，
// 而每档解析要 5~6 次串行加密 POST。已解出至少一档后累计耗时超过预算就不再解析剩余档位，
// 宁可少几档可切，也不能让「明明能解析出来」的一集被看门狗自动换源。
var GHG_RESOLVE_BUDGET_MS = 7000;

function ghgNow() {
    return typeof timestamp === 'function' ? Number(timestamp()) : Date.now();
}

function ghgConcat() {
    var out = [];
    for (var ai = 0; ai < arguments.length; ai++) {
        var part = arguments[ai] || [];
        for (var i = 0; i < part.length; i++) out.push(part[i] & 255);
    }
    return out;
}

function ghgSlice(a, start, end) {
    var out = [];
    var stop = end == null ? a.length : Math.min(end, a.length);
    for (var i = Math.max(0, start || 0); i < stop; i++) out.push(a[i] & 255);
    return out;
}

function ghgAscii(s) {
    var out = [];
    s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255);
    return out;
}

function ghgUtf8Encode(s) {
    s = String(s == null ? '' : s);
    var out = [];
    for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
            var low = s.charCodeAt(i + 1);
            if (low >= 0xdc00 && low <= 0xdfff) {
                c = 0x10000 + ((c - 0xd800) << 10) + (low - 0xdc00);
                i++;
            }
        }
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >>> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >>> 12), 0x80 | ((c >>> 6) & 63), 0x80 | (c & 63));
        else out.push(0xf0 | (c >>> 18), 0x80 | ((c >>> 12) & 63), 0x80 | ((c >>> 6) & 63), 0x80 | (c & 63));
    }
    return out;
}

function ghgUtf8Decode(a) {
    var out = '';
    for (var i = 0; i < a.length;) {
        var c = a[i++] & 255;
        var cp;
        if (c < 0x80) cp = c;
        else if ((c & 0xe0) === 0xc0 && i < a.length) cp = ((c & 31) << 6) | (a[i++] & 63);
        else if ((c & 0xf0) === 0xe0 && i + 1 < a.length) cp = ((c & 15) << 12) | ((a[i++] & 63) << 6) | (a[i++] & 63);
        else if ((c & 0xf8) === 0xf0 && i + 2 < a.length) cp = ((c & 7) << 18) | ((a[i++] & 63) << 12) | ((a[i++] & 63) << 6) | (a[i++] & 63);
        else cp = 0xfffd;
        if (cp <= 0xffff) out += String.fromCharCode(cp);
        else {
            cp -= 0x10000;
            out += String.fromCharCode(0xd800 | (cp >>> 10), 0xdc00 | (cp & 1023));
        }
    }
    return out;
}

function ghgBytesToHex(a) {
    var chars = '0123456789abcdef';
    var out = '';
    for (var i = 0; i < a.length; i++) {
        var v = a[i] & 255;
        out += chars[(v >>> 4) & 15] + chars[v & 15];
    }
    return out;
}

function ghgHexToBytes(s) {
    s = String(s || '').replace(/\s+/g, '');
    var out = [];
    for (var i = 0; i + 1 < s.length; i += 2) out.push(parseInt(s.substr(i, 2), 16) & 255);
    return out;
}

function ghgStdB64Encode(a) {
    return String(crypto.base64.encode(ghgBytesToHex(a), { input: 'hex' }));
}

function ghgStdB64Decode(s) {
    return ghgHexToBytes(String(crypto.base64.decode(String(s || ''), { output: 'hex' })));
}

function ghgHmac(secret, bytes) {
    return ghgHexToBytes(String(crypto.hmac('SHA-256', String(secret), ghgBytesToHex(bytes), {
        keyFormat: 'utf8', input: 'hex', output: 'hex'
    })));
}

function ghgEqual(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= (a[i] ^ b[i]);
    return diff === 0;
}

function ghgU64be(n) {
    n = Math.floor(Number(n));
    var hi = Math.floor(n / 0x100000000) >>> 0;
    var lo = (n - hi * 0x100000000) >>> 0;
    return [(hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255,
        (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255];
}

function ghgReadU16be(a, o) { return ((a[o] << 8) | a[o + 1]) >>> 0; }
function ghgReadU32be(a, o) { return (((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0); }
function ghgReadU32le(a, o) { return (((a[o]) | (a[o + 1] << 8) | (a[o + 2] << 16) | (a[o + 3] << 24)) >>> 0); }
function ghgWriteU32be(out, v) { out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
function ghgWriteU32le(out, v) { out.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }

function ghgMagicB64Encode(data) {
    var out = '';
    for (var i = 0; i < data.length; i += 3) {
        var a = data[i] & 255;
        var hasB = i + 1 < data.length;
        var hasC = i + 2 < data.length;
        var b = hasB ? data[i + 1] & 255 : 0;
        var c = hasC ? data[i + 2] & 255 : 0;
        var n = (a << 16) | (b << 8) | c;
        out += GHG_MAGIC_B64[(n >>> 18) & 63] + GHG_MAGIC_B64[(n >>> 12) & 63];
        if (hasB) out += GHG_MAGIC_B64[(n >>> 6) & 63];
        if (hasC) out += GHG_MAGIC_B64[n & 63];
    }
    return ghgAscii(out);
}

function ghgMagicB64Decode(data) {
    var text = '';
    for (var ti = 0; ti < data.length; ti++) text += String.fromCharCode(data[ti] & 255);
    var inverse = {};
    for (var j = 0; j < 64; j++) inverse[GHG_MAGIC_B64[j]] = j;
    var out = [];
    for (var i = 0; i < text.length; i += 4) {
        var a = inverse[text[i]], b = inverse[text[i + 1]];
        var hasC = i + 2 < text.length, hasD = i + 3 < text.length;
        var c = hasC ? inverse[text[i + 2]] : 0, d = hasD ? inverse[text[i + 3]] : 0;
        out.push(((a << 2) | (b >>> 4)) & 255);
        if (hasC) out.push((((b & 15) << 4) | (c >>> 2)) & 255);
        if (hasD) out.push((((c & 3) << 6) | d) & 255);
    }
    return out;
}

function ghgXorCipher(input, key, encrypting) {
    if (key.length !== 8) throw new Error('XOR key length');
    var out = [], feedback = 0x5a;
    for (var i = 0; i < input.length; i++) {
        var mixed = (feedback + i) & 255;
        if (encrypting) {
            var value = (input[i] ^ key[i & 7] ^ mixed) & 255;
            var cipher = ((value << 3) | (value >>> 5)) & 255;
            out.push(cipher); feedback = cipher;
        } else {
            var cv = input[i] & 255;
            var rv = ((cv >>> 3) | (cv << 5)) & 255;
            out.push((rv ^ key[i & 7] ^ mixed) & 255); feedback = cv;
        }
    }
    return out;
}

function ghgRc4(input, key) {
    if (key.length !== 16) throw new Error('RC4 key length');
    var state = [], i, j = 0;
    for (i = 0; i < 256; i++) state[i] = (i + 13) & 255;
    for (i = 0; i < 256; i++) {
        j = (j + state[i] + (i ^ 0xaa) + key[i & 15]) & 255;
        var t = state[i]; state[i] = state[j]; state[j] = t;
    }
    var out = []; i = 0x11; j = 0x22;
    for (var off = 0; off < input.length; off++) {
        i = (i + j + 1) & 255;
        j = (j + state[i]) & 255;
        var sw = state[i]; state[i] = state[j]; state[j] = sw;
        var index = ((state[i] + state[j]) ^ key[off & 15]) & 255;
        out.push((input[off] ^ state[index]) & 255);
    }
    return out;
}

var GHG_TEA_DELTA = 0xb7e15163 >>> 0;

function ghgTeaDecrypt(input, key) {
    if (key.length !== 16 || !input.length || input.length % 8) throw new Error('TEA input');
    var k = [ghgReadU32be(key, 0), ghgReadU32be(key, 4), ghgReadU32be(key, 8), ghgReadU32be(key, 12)];
    var out = [];
    for (var o = 0; o < input.length; o += 8) {
        var v0 = ghgReadU32be(input, o), v1 = ghgReadU32be(input, o + 4);
        var sum = Math.imul(GHG_TEA_DELTA, 32) >>> 0;
        for (var round = 0; round < 32; round++) {
            var right = ((((v0 << 5) >>> 0) + k[2]) >>> 0) ^ ((v0 + sum) >>> 0) ^ (((v0 >>> 3) + k[3]) >>> 0);
            v1 = (v1 - right) >>> 0;
            var left = ((((v1 << 5) >>> 0) + k[0]) >>> 0) ^ ((v1 + sum) >>> 0) ^ (((v1 >>> 3) + k[1]) >>> 0);
            v0 = (v0 - left) >>> 0;
            sum = (sum - GHG_TEA_DELTA) >>> 0;
        }
        ghgWriteU32be(out, v0); ghgWriteU32be(out, v1);
    }
    return ghgUnpad(out, 8, 'TEA');
}

function ghgRotl32(v, n) { return ((v << n) | (v >>> (32 - n))) >>> 0; }

function ghgChaChaQr(s, a, b, c, d) {
    s[a] = (s[a] + s[b]) >>> 0; s[d] = ghgRotl32(s[d] ^ s[a], 15);
    s[c] = (s[c] + s[d]) >>> 0; s[b] = ghgRotl32(s[b] ^ s[c], 11);
    s[a] = (s[a] + s[b]) >>> 0; s[d] = ghgRotl32(s[d] ^ s[a], 9);
    s[c] = (s[c] + s[d]) >>> 0; s[b] = ghgRotl32(s[b] ^ s[c], 6);
}

function ghgChaChaBlock(key, nonce, counter) {
    var constants = ghgAscii('mAgic CHACha ROu');
    var initial = [], i;
    for (i = 0; i < 4; i++) initial.push(ghgReadU32le(constants, i * 4));
    for (i = 0; i < 8; i++) initial.push(ghgReadU32le(key, i * 4));
    initial.push(counter >>> 0);
    for (i = 0; i < 3; i++) initial.push(ghgReadU32le(nonce, i * 4));
    var s = initial.slice();
    for (var round = 0; round < 10; round++) {
        ghgChaChaQr(s, 0, 4, 8, 12); ghgChaChaQr(s, 1, 5, 9, 13);
        ghgChaChaQr(s, 2, 6, 10, 14); ghgChaChaQr(s, 3, 7, 11, 15);
        ghgChaChaQr(s, 0, 5, 10, 15); ghgChaChaQr(s, 1, 6, 11, 12);
        ghgChaChaQr(s, 2, 7, 8, 13); ghgChaChaQr(s, 3, 4, 9, 14);
    }
    var out = [];
    for (i = 0; i < 16; i++) ghgWriteU32le(out, (s[i] + initial[i]) >>> 0);
    return out;
}

function ghgChaCha(input, keyMaterial) {
    if (keyMaterial.length !== 44) throw new Error('ChaCha key length');
    var key = ghgSlice(keyMaterial, 0, 32), nonce = ghgSlice(keyMaterial, 32, 44), out = [];
    for (var off = 0, counter = 1; off < input.length; off += 64, counter++) {
        var stream = ghgChaChaBlock(key, nonce, counter);
        var size = Math.min(64, input.length - off);
        for (var i = 0; i < size; i++) out.push((input[off + i] ^ stream[i]) & 255);
    }
    return out;
}

function ghgUnpad(out, block, label) {
    var pad = out[out.length - 1] & 255;
    if (pad < 1 || pad > block || pad > out.length) throw new Error(label + ' padding');
    for (var i = out.length - pad; i < out.length; i++) if ((out[i] & 255) !== pad) throw new Error(label + ' padding bytes');
    return ghgSlice(out, 0, out.length - pad);
}

// libmagic_cipher.so .rodata+0x3160, 4168-byte custom Blowfish P/S seed.
var GHG_BF_INIT_B64 = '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';
var GHG_BF_INIT_WORDS = null;

function ghgBlowfishInitialWords() {
    if (GHG_BF_INIT_WORDS) return GHG_BF_INIT_WORDS;
    var raw = ghgStdB64Decode(GHG_BF_INIT_B64), words = [];
    if (raw.length !== 0x1048) throw new Error('Blowfish seed length');
    for (var o = 0; o < raw.length; o += 4) words.push(ghgReadU32le(raw, o));
    GHG_BF_INIT_WORDS = words;
    return words;
}

function ghgCreateBlowfish(key) {
    if (!key.length) throw new Error('Blowfish key');
    var initial = ghgBlowfishInitialWords();
    var p = initial.slice(0, 18);
    var s = [initial.slice(18, 274), initial.slice(274, 530), initial.slice(530, 786), initial.slice(786, 1042)];
    function f(v) {
        var a = v >>> 24, b = (v >>> 16) & 255, c = (v >>> 8) & 255, d = v & 255;
        return ((((s[0][a] + s[1][b]) >>> 0) ^ s[2][c]) + s[3][d]) >>> 0;
    }
    function enc(left, right) {
        for (var r = 0; r < 16; r++) {
            left = (left ^ p[r]) >>> 0;
            right = (right ^ f(left)) >>> 0;
            var t = left; left = right; right = t;
        }
        var sw = left; left = right; right = sw;
        right = (right ^ p[16]) >>> 0;
        left = (left ^ p[17]) >>> 0;
        return [left, right];
    }
    function dec(left, right) {
        for (var r = 17; r > 1; r--) {
            left = (left ^ p[r]) >>> 0;
            right = (right ^ f(left)) >>> 0;
            var t = left; left = right; right = t;
        }
        var sw = left; left = right; right = sw;
        right = (right ^ p[1]) >>> 0;
        left = (left ^ p[0]) >>> 0;
        return [left, right];
    }
    var keyOffset = 0;
    for (var i = 0; i < 18; i++) {
        var word = 0;
        for (var j = 0; j < 4; j++) {
            word = ((word << 8) | key[keyOffset]) >>> 0;
            keyOffset = (keyOffset + 1) % key.length;
        }
        p[i] = (p[i] ^ word) >>> 0;
    }
    var left = 0, right = 0, pair;
    for (i = 0; i < 18; i += 2) {
        pair = enc(left, right); left = pair[0]; right = pair[1];
        p[i] = left; p[i + 1] = right;
    }
    for (var box = 0; box < 4; box++) {
        for (i = 0; i < 256; i += 2) {
            pair = enc(left, right); left = pair[0]; right = pair[1];
            s[box][i] = left; s[box][i + 1] = right;
        }
    }
    return { decryptBlock: dec };
}

function ghgBlowfishDecrypt(input, key, cipher) {
    if (key.length !== 16 || !input.length || input.length % 8) throw new Error('Blowfish input');
    cipher = cipher || ghgCreateBlowfish(key);
    var out = [];
    for (var o = 0; o < input.length; o += 8) {
        var pair = cipher.decryptBlock(ghgReadU32be(input, o), ghgReadU32be(input, o + 4));
        ghgWriteU32be(out, pair[0]); ghgWriteU32be(out, pair[1]);
    }
    return ghgUnpad(out, 8, 'Blowfish');
}

function ghgEncryptV3(plain, nowSeconds) {
    var slot = Math.floor(Number(nowSeconds == null ? ghgNow() / 1000 : nowSeconds) / 3600);
    var slotBytes = ghgU64be(slot);
    var mask = ghgHmac(GHG_DEVICE_SECRET, ghgConcat(slotBytes, ghgAscii('wire-code-mask')));
    var clear = [0x03, 0x82, 0x82, 0x82];
    var wire = [clear[0], clear[1] ^ mask[0], clear[2] ^ mask[1], clear[3] ^ mask[2]];
    var body = ghgMagicB64Encode(ghgMagicB64Encode(ghgMagicB64Encode(plain)));
    var packet = ghgConcat([3, 0], slotBytes, [4], wire, [0, 6, 0, 0, 0, 0, 0, 0], body);
    return ghgConcat(packet, ghgHmac(GHG_DEVICE_SECRET, ghgConcat(ghgAscii('payload-integrity'), packet)));
}

function ghgInspectV3(packet, secret) {
    secret = secret || GHG_DEVICE_SECRET;
    if (!packet || packet.length < 58 || packet[0] !== 3) throw new Error('not esdk-v3');
    var packetEnd = packet.length - 32;
    var bare = ghgSlice(packet, 0, packetEnd), tag = ghgSlice(packet, packetEnd);
    var expected = ghgHmac(secret, ghgConcat(ghgAscii('payload-integrity'), bare));
    if (!ghgEqual(tag, expected)) throw new Error('bad esdk tag');
    var slotBytes = ghgSlice(packet, 2, 10);
    var mask = ghgHmac(secret, ghgConcat(slotBytes, ghgAscii('wire-code-mask')));
    var codeLen = packet[10] & 255, wire = ghgSlice(packet, 11, 11 + codeLen), code = [wire[0]];
    for (var ci = 1; ci < wire.length; ci++) code.push((wire[ci] ^ mask[ci - 1]) & 255);
    var off = 11 + codeLen;
    var keyBlobLen = ghgReadU16be(packet, off); off += 2;
    var keyBlob = ghgSlice(packet, off, off + keyBlobLen); off += keyBlobLen;
    var keys = [], ko = 0;
    while (ko < keyBlob.length) {
        if (ko + 2 > keyBlob.length) throw new Error('truncated key length');
        var kl = ghgReadU16be(keyBlob, ko); ko += 2;
        if (ko + kl > keyBlob.length) throw new Error('truncated key');
        keys.push(ghgSlice(keyBlob, ko, ko + kl)); ko += kl;
    }
    return { flags: packet[1] & 255, code: code, keys: keys, body: ghgSlice(packet, off, packetEnd) };
}

function ghgDecryptV3(packet, secret) {
    var parsed = ghgInspectV3(packet, secret);
    var count = parsed.code[0] & 255;
    var algorithms = ghgSlice(parsed.code, 1);
    if (count !== algorithms.length || parsed.keys.length !== algorithms.length) throw new Error('esdk chain mismatch');
    var blowfishCache = {};
    function chain(input) {
        var value = input;
        for (var i = algorithms.length - 1; i >= 0; i--) {
            var alg = algorithms[i], key = parsed.keys[i];
            if (alg === 0x82) value = ghgMagicB64Decode(value);
            else if (alg === 0xe4) value = ghgXorCipher(value, key, false);
            else if (alg === 0x19) value = ghgRc4(value, key);
            else if (alg === 0x3b) value = ghgChaCha(value, key);
            else if (alg === 0x9a) value = ghgTeaDecrypt(value, key);
            else if (alg === 0x75) {
                var cacheKey = ghgBytesToHex(key);
                var bf = blowfishCache[cacheKey];
                if (!bf) bf = blowfishCache[cacheKey] = ghgCreateBlowfish(key);
                value = ghgBlowfishDecrypt(value, key, bf);
            } else throw new Error('unknown esdk algorithm 0x' + alg.toString(16));
        }
        return value;
    }
    var body = parsed.body;
    if ((parsed.flags & 1) !== 0) {
        if (body.length < 12 || ghgUtf8Decode(ghgSlice(body, 0, 4)) !== 'ECSM') throw new Error('bad ECSM');
        var chunks = ghgReadU32be(body, 8), o = 12, joined = [];
        for (var n = 0; n < chunks; n++) {
            if (o + 4 > body.length) throw new Error('ECSM length');
            var len = ghgReadU32be(body, o); o += 4;
            if (o + len > body.length) throw new Error('ECSM chunk');
            joined = ghgConcat(joined, chain(ghgSlice(body, o, o + len))); o += len;
        }
        return joined;
    }
    return chain(body);
}

function ghgNonce(now) {
    GHG_NONCE_COUNTER++;
    return String(md5(String(now) + ':' + String(Math.random()) + ':' + String(GHG_NONCE_COUNTER))).substr(0, 32);
}

function ghgHttpPacket(path, bodyObject, negotiateRequest) {
    var now = ghgNow();
    var plain = JSON.stringify(bodyObject == null ? {} : bodyObject);
    var packet = ghgEncryptV3(ghgUtf8Encode(plain), Math.floor(now / 1000));
    var headers = {
        'Content-Type': 'application/octet-stream',
        'Accept': 'application/json',
        'X-App-Id': GHG_APP_ID,
        'X-Platform': GHG_PLATFORM,
        'X-Encrypted': 'esdk-v3',
        'X-Device-Id': GHG_DEVICE_ID
    };
    if (!negotiateRequest) {
        var nonce = ghgNonce(now);
        headers['X-Timestamp'] = String(now);
        headers['X-Nonce'] = nonce;
        headers['X-Signature'] = String(md5(String(now) + nonce + GHG_APP_ID + GHG_SIGN_SECRET));
    }
    if (typeof ext !== 'undefined' && ext && ext.ghgFingerprint && typeof ext.ghgFingerprint === 'object') {
        if (ext.ghgFingerprint.value) headers['X-Device-Fingerprint'] = String(ext.ghgFingerprint.value);
        if (ext.ghgFingerprint.signature) headers['X-FP-Sign'] = String(ext.ghgFingerprint.signature);
        if (ext.ghgFingerprint.algorithm != null) headers['X-FP-Algo'] = String(ext.ghgFingerprint.algorithm);
    }
    var response = http.post2(GHG_BASE + path, ghgStdB64Encode(packet), JSON.stringify({
        headers: headers,
        bodyEncoding: 'base64',
        responseEncoding: 'base64',
        timeout: negotiateRequest ? 12000 : 20000
    }));
    if (!response || !response.body) throw new Error('HTTP ' + path + ' failed' + (response ? ': ' + response.status : ''));
    var raw = ghgStdB64Decode(response.body), decoded = raw;
    if (raw.length && raw[0] === 3) decoded = ghgDecryptV3(raw, GHG_DEVICE_SECRET);
    var text = ghgUtf8Decode(decoded);
    var parsed;
    try { parsed = JSON.parse(text); }
    catch (e) { throw new Error('invalid JSON from ' + path + ': ' + text.substr(0, 160)); }
    return parsed;
}

function jcyJoinEndpoint(ep) {
    if (!ep || !ep.host) return '';
    var proto = String(ep.protocol || 'https');
    var port = Number(ep.port || 0);
    var usual = proto === 'https' ? 443 : 80;
    return proto + '://' + ep.host + (port && port !== usual ? ':' + port : '');
}

// 囧次元把 API 根地址放在寻址信封的 polyvision，不写死域名。
// HTTP 节点握手比 HTTPS 稳，优先用它；ext.base 一旦给出就不再改。
function jcyEnsureBase() {
    if (JCY_BASE_PINNED || JCY_BASE_READY) return GHG_BASE;
    var i, j, response, parsed, list, httpUrl, httpsUrl, url;
    for (i = 0; i < JCY_ADDRESSING_NODES.length; i++) {
        try {
            response = http.request2(
                'http://' + JCY_ADDRESSING_NODES[i] + ':8080/api/v1/resolve?app_id=' + JCY_ADDRESSING_APP,
                JSON.stringify({ timeout: 4000 })
            );
            parsed = JSON.parse(response && response.body || '');
            list = parsed && parsed.data && parsed.data.endpoints && parsed.data.endpoints.polyvision;
            if (!list || !list.length) continue;
            httpUrl = '';
            httpsUrl = '';
            for (j = 0; j < list.length; j++) {
                url = jcyJoinEndpoint(list[j]);
                if (!url) continue;
                if (list[j].protocol === 'http' && !httpUrl) httpUrl = url;
                if (list[j].protocol === 'https' && !httpsUrl) httpsUrl = url;
            }
            if (httpUrl || httpsUrl) {
                GHG_BASE = httpUrl || httpsUrl;
                JCY_BASE_READY = true;
                return GHG_BASE;
            }
        } catch (e) {}
    }
    JCY_BASE_READY = true;
    return GHG_BASE;
}

function ghgNegotiate(force) {
    jcyEnsureBase();
    var now = ghgNow();
    if (!force && GHG_SESSION_UNTIL > now) return true;
    var result;
    try {
        result = ghgHttpPacket('/api/v1/app/client/auth/negotiate', {
            deviceId: GHG_DEVICE_ID, platform: GHG_PLATFORM
        }, true);
    } catch (firstError) {
        var old = GHG_DEVICE_SECRET;
        try {
            GHG_DEVICE_SECRET = GHG_MASTER_SECRET;
            result = ghgHttpPacket('/api/v1/app/client/auth/negotiate', {
                deviceId: GHG_DEVICE_ID, platform: GHG_PLATFORM
            }, true);
        } finally {
            if (!result || !result.data || !result.data.deviceSecret) GHG_DEVICE_SECRET = old;
        }
    }
    if (!result || result.code !== 200 || !result.data) throw new Error('negotiate: ' + (result && result.msg || 'failed'));
    if (result.data.deviceSecret) GHG_DEVICE_SECRET = String(result.data.deviceSecret);
    GHG_SESSION_UNTIL = now + 4 * 60 * 1000;
    return true;
}

function ghgCall(path, bodyObject, retried) {
    ghgNegotiate(false);
    var result = ghgHttpPacket(path, bodyObject, false);
    if (!retried && result && Number(result.code) === 4020) {
        ghgNegotiate(true);
        return ghgCall(path, bodyObject, true);
    }
    if (!result || Number(result.code) !== 200 || result.success === false) {
        throw new Error(path + ': ' + (result && (result.msg || result.message) || 'request failed'));
    }
    return result.data;
}

function ghgSign(videoId, code, episodeNum, action, params) {
    return ghgCall('/api/v1/app/client/resolve/sign', {
        videoId: String(videoId), code: String(code), episodeNum: Number(episodeNum),
        action: String(action), params: params
    });
}

function ghgUnwrapSign(data) {
    var v = data;
    if (v && v.sign != null) v = v.sign;
    if (v && v.data && v.data.sign != null) v = v.data.sign;
    return v;
}

function ghgMapVideo(v) {
    v = v || {};
    return {
        id: String(v.id == null ? (v.videoId == null ? (v.vid == null ? '' : v.vid) : v.videoId) : v.id),
        name: String(v.title || v.name || v.videoName || v.vod_name || ''),
        pic: String(v.coverUrl || v.posterUrl || v.cover || v.poster || v.pic || v.image || v.vod_pic || ''),
        type: String(v.categoryName || v.channelName || v.typeName || v.type || v.category || ''),
        year: v.year == null ? '' : String(v.year),
        remarks: String(v.updateSchedule || v.customText || v.remarks || v.vod_continu ||
            (v.currentEpisodes ? ('更新至' + v.currentEpisodes) : '')),
        desc: String(v.description || v.desc || v.content || '')
    };
}

function ghgMapList(list) {
    var out = [];
    list = Array.isArray(list) ? list : [];
    for (var i = 0; i < list.length; i++) {
        var item = ghgMapVideo(list[i]);
        if (item.id && item.name) out.push(item);
    }
    return out;
}

function config() {
    return JSON.stringify({ browseOnly: false });
}

function ghgExt() {
    return (typeof ext !== 'undefined' && ext && typeof ext === 'object') ? ext : {};
}

function ghgBoolean(value, fallback) {
    if (value == null || value === '') return !!fallback;
    if (value === true || value === 1) return true;
    if (value === false || value === 0) return false;
    var normalized = String(value).toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
    return !!fallback;
}

// 分类 key = 站点 categoryId。这套 id 同时用于在 search() 里区分「分类浏览」与「关键字搜索」：
// App 浏览分类 tab 时把 categoryId 当作 search() 的 keyword 传进来，而 /video/search 只认真实
// 片名、拿一串 categoryId 当关键字必然搜空（正是「分类不显示」的根因）。
var GHG_CATEGORIES = [
    { key: '', title: '推荐' },
    { key: '316207249407696896', title: '日漫' },
    { key: '316207250154283008', title: '国漫' },
    { key: '316207250745679872', title: '剧场' }
];

function ghgIsCategoryId(value) {
    var v = String(value == null ? '' : value);
    if (!v) return false;
    for (var i = 0; i < GHG_CATEGORIES.length; i++) {
        if (GHG_CATEGORIES[i].key && GHG_CATEGORIES[i].key === v) return true;
    }
    return false;
}

// App 首页扁平流下会写死渲染一段「热门更新」分区，其「更多 ›」写死跳到 tabKey「最近更新」
// （见客户端 HomeScreen home_section_hot → onSwitchTab("最近更新")）。本站分类里并没有这一项，
// 旧版把「最近更新」当真实片名丢给 /video/search 必搜空 → 首页报「该源暂时打不开，点重试」。
// 这些 App 内建首页导航词统一落回推荐流（categoryId 空）——正是「热门更新」横滑那批数据的超集，
// 点「更多」即看整份推荐流且能继续翻页。只匹配 App 真正会生成的固定串，避免误伤同名真实搜索。
var GHG_HOME_NAV_KEYWORDS = ['\u6700\u8FD1\u66F4\u65B0', '\u70ED\u95E8\u66F4\u65B0'];
var GHG_HOT_NAV_KEYWORD = '\u70ED\u95E8\u699C\u5355';
// 首页「轮播推荐」段的 key。识别它的新宿主拿去当 hero；不识别的旧包会把它当 tabKey 丢给
// search()，所以 search() 里也要像 home nav 关键词一样把它落回推荐流，而不是拿它去搜片名。
var GHG_HERO_SECTION_KEY = '__hero__';
var GHG_HOME_MIN_ITEMS = 6;
var GHG_HOME_SECTION_LIMIT = 12;
var GHG_HOME_HERO_ITEMS = 6;

function ghgIsHomeNavKeyword(value) {
    var v = String(value == null ? '' : value);
    for (var i = 0; i < GHG_HOME_NAV_KEYWORDS.length; i++) {
        if (GHG_HOME_NAV_KEYWORDS[i] === v) return true;
    }
    return false;
}

function ghgShuffle(list) {
    var out = Array.isArray(list) ? list.slice() : [];
    for (var i = out.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
}

function ghgHotRawVideos(items) {
    items = Array.isArray(items) ? items : [];
    var out = [];
    for (var i = 0; i < items.length; i++) {
        if (items[i] && items[i].video) out.push(items[i].video);
    }
    return out;
}

function ghgBrowseHot(categoryId, page) {
    var data = ghgCall('/api/v1/app/client/home/hot', {
        categoryId: String(categoryId == null ? '' : categoryId),
        pageIndex: Math.max(1, Number(page) || 1),
        pageSize: 30
    });
    return ghgMapList(ghgHotRawVideos(data && data.hotPlay && data.hotPlay.items));
}

function ghgHomeCategoryItems(primary, fallback, category, limit) {
    var out = [], seen = {};
    function append(list) {
        list = ghgShuffle(list);
        for (var i = 0; i < list.length && out.length < limit; i++) {
            var raw = list[i] || {};
            if (String(raw.categoryId || '') !== category.key &&
                String(raw.categoryName || '') !== category.title) continue;
            var mapped = ghgMapVideo(raw);
            if (!mapped.id || !mapped.name || seen[mapped.id]) continue;
            seen[mapped.id] = true;
            out.push(mapped);
        }
    }
    append(primary);
    append(fallback);
    return out;
}

function ghgHomeMappedItems(list, limit) {
    var out = [], seen = {};
    list = ghgShuffle(list);
    for (var i = 0; i < list.length && out.length < limit; i++) {
        var mapped = ghgMapVideo(list[i] || {});
        if (!mapped.id || !mapped.name || !mapped.pic || seen[mapped.id]) continue;
        seen[mapped.id] = true;
        out.push(mapped);
    }
    return out;
}

function ghgHomeMixedItems(primary, fallback, limit) {
    var merged = [], i;
    primary = Array.isArray(primary) ? primary : [];
    fallback = Array.isArray(fallback) ? fallback : [];
    for (i = 0; i < primary.length; i++) merged.push(primary[i]);
    for (i = 0; i < fallback.length; i++) merged.push(fallback[i]);
    return ghgHomeMappedItems(merged, limit);
}

function ghgHomeCall(path, body) {
    try { return ghgCall(path, body); }
    catch (e) {
        if (typeof log === 'function') log('ghg home endpoint ' + path + ': ' + e);
        return null;
    }
}

function categories() {
    return JSON.stringify(GHG_CATEGORIES);
}

// 分类浏览走 /home/recommend + categoryId：这是站点唯一能「无关键字列整分类」的入口，按
// categoryId 返回整齐分页（每页 30、页间不重复，实测可翻多页），loadMore 直接续 pageIndex。
// categoryId 传空即「猜你喜欢」推荐流（首页/精选兜底同一份数据）。
function ghgBrowseCategory(categoryId, page) {
    var data = ghgCall('/api/v1/app/client/home/recommend', {
        categoryId: String(categoryId == null ? '' : categoryId),
        tags: [],
        pageIndex: Math.max(1, Number(page) || 1),
        pageSize: 30
    });
    var guess = data && data.guessYouLike;
    return ghgMapList(guess && guess.videos);
}

// 关键字搜索走 /video/search（只认真实片名；categoryId 在此无过滤作用，恒传空）。
function ghgSearchInternal(keyword, page) {
    var data = ghgCall('/api/v1/app/client/video/search', {
        keyword: String(keyword || ''),
        pageIndex: Math.max(1, Number(page) || 1),
        pageSize: 30,
        categoryId: '',
        tags: ''
    });
    return ghgMapList(data && data.videos);
}

function search(keyword, page) {
    try {
        var kw = String(keyword == null ? '' : keyword);
        // 空 key（精选兜底）、分类 id（分类 tab 浏览）、App 内建首页导航词（「最近更新」等，
        // 见 ghgIsHomeNavKeyword）、hero 段 key（旧包不识别时会传进来）都不是可搜的片名
        // → 一律走推荐/分类流；其余按真实关键字搜索。
        if (kw === '' || ghgIsCategoryId(kw)) return JSON.stringify(ghgBrowseCategory(kw, page));
        if (kw === GHG_HOT_NAV_KEYWORD) return JSON.stringify(ghgBrowseHot('', page));
        if (kw === GHG_HERO_SECTION_KEY || ghgIsHomeNavKeyword(kw)) return JSON.stringify(ghgBrowseCategory('', page));
        return JSON.stringify(ghgSearchInternal(kw, page));
    } catch (e) { if (typeof log === 'function') log('ghg search: ' + e); return '[]'; }
}

function searchFiltered(category, filtersJson, page) {
    try { return JSON.stringify(ghgBrowseCategory(category, page)); }
    catch (e) { if (typeof log === 'function') log('ghg category: ' + e); return '[]'; }
}

// 首页不能只把 recommend 的 30 条塞进单一 section：Lanerc 的分区模式会把首段
// 前 5 张当 hero、再只显示 12 张横滑，且整个精选页不分页，结果 30 条只露出 17 条。
// 各分区内容在 homeSections() 每次被调用时洗牌（宿主对首页结果有 3 天缓存，实际只在下拉刷新时重洗）；
// 不再使用 banner/list 的「精选」轮播参数，hero 从推荐+热播混合池洗牌抽 6 部（不排除已在其它分区
// 出现过的作品）。home/hot → 热播横滑，home/recommend → 分类分区。
// 某分类少于 6 条时不硬铺小分区，统一换成 12 条「随便看看」混合推荐；这样只需两次首页
// 请求，不会为了补 2 张卡再串行请求一次、撞上宿主首次加载的时间预算。
// 需要旧的空分区 → search("") 无限分页模式时，仍可显式传 ext.ghgHomeMode="flat"。
function homeSections() {
    if (String(ghgExt().ghgHomeMode || '').toLowerCase() === 'flat' ||
        ghgBoolean(ghgExt().ghgFlatHome, false)) return '[]';
    try {
        var recommendData = ghgHomeCall('/api/v1/app/client/home/recommend', {
            categoryId: '', tags: [], pageIndex: 1, pageSize: 30
        });
        // 第一次调用连协商都没成（ghgNegotiate 成功才会把 GHG_SESSION_UNTIL 推到未来）说明服务端
        // 不可达，第二次调用只会再触发一轮最多 ~24s 的协商重试，直接跳过，别让首页白等两轮。
        var hotData = GHG_SESSION_UNTIL > ghgNow() ? ghgHomeCall('/api/v1/app/client/home/hot', {
            categoryId: '', pageIndex: 1, pageSize: 20
        }) : null;

        var guess = recommendData && recommendData.guessYouLike || {};
        var recommendRaw = Array.isArray(guess.videos) ? guess.videos : [];
        var hotPlay = hotData && hotData.hotPlay || {};
        var hotRaw = ghgHotRawVideos(hotPlay.items);
        var hotItems = ghgHomeMappedItems(hotRaw, 20);
        var hotKey = GHG_HOT_NAV_KEYWORD;
        if (hotItems.length < GHG_HOME_MIN_ITEMS) {
            // hot 接口失败/条目不足 → 用推荐流补足。此时「更多 ›」不能再指回刚失败的 hot 接口，
            // key 改成首页导航词（search() 里落回推荐流），点进去看到的才是这段数据的超集。
            hotItems = ghgHomeMixedItems(hotRaw, recommendRaw, 20);
            hotKey = GHG_HOME_NAV_KEYWORDS[0];
        }
        var sections = [];
        var needsMixedSection = false;

        if (hotItems.length >= GHG_HOME_MIN_ITEMS) {
            sections.push({
                title: '热播榜',
                key: hotKey,
                items: hotItems
            });
        }

        // 主池用 recommend，hot 仅用来补足（两池各自洗牌后再按分类过滤，不保留服务端顺序），
        // 剧场等小分类在 recommend 里不足 3×列数时用热播榜补齐。
        for (var ci = 1; ci < GHG_CATEGORIES.length; ci++) {
            var category = GHG_CATEGORIES[ci];
            var categoryItems = ghgHomeCategoryItems(
                recommendRaw, hotRaw, category, GHG_HOME_SECTION_LIMIT
            );
            if (categoryItems.length >= GHG_HOME_MIN_ITEMS) {
                sections.push({
                    title: category.title === '剧场' ? '剧场动画' : (category.title + '推荐'),
                    key: category.key,
                    items: categoryItems
                });
            } else needsMixedSection = true;
        }

        if (needsMixedSection) {
            var mixedItems = ghgHomeMixedItems(recommendRaw, hotRaw, GHG_HOME_SECTION_LIMIT);
            if (mixedItems.length >= GHG_HOME_MIN_ITEMS) {
                sections.push({ title: '随便看看', key: '\u6700\u8FD1\u66F4\u65B0', items: mixedItems });
            }
        }

        // 当热播或分类字段临时缺失时，至少保留一段可用的推荐列表，不让首页空白。
        if (!sections.length && recommendRaw.length >= GHG_HOME_MIN_ITEMS) {
            var fallbackItems = ghgHomeMappedItems(recommendRaw, 20);
            if (fallbackItems.length >= GHG_HOME_MIN_ITEMS) {
                sections.push({
                    title: '随机推荐',
                    key: '\u6700\u8FD1\u66F4\u65B0',
                    items: fallbackItems
                });
            }
        }

        var heroes = ghgHomeMixedItems(recommendRaw, hotRaw, GHG_HOME_HERO_ITEMS);
        if (heroes.length >= GHG_HOME_MIN_ITEMS) {
            sections.push({ title: '轮播推荐', key: GHG_HERO_SECTION_KEY, items: heroes });
        }
        return JSON.stringify(sections);
    } catch (e) {
        if (typeof log === 'function') log('ghg home: ' + e);
        return '[]';
    }
}

function detail(id) {
    try {
        var data = ghgCall('/api/v1/app/client/video/detail', { videoId: String(id) });
        var v = data && data.video || {};
        var players = Array.isArray(v.player) && v.player.length ? v.player : [{ playerCode: v.playerName || 'cn', playerName: '在线播放' }];
        var episodes = [];
        for (var pi = 0; pi < players.length; pi++) {
            var player = players[pi] || {};
            var code = String(player.playerCode || 'cn');
            var epData = ghgCall('/api/v1/app/client/resolve/episodes', { videoId: String(id), code: code });
            var list = epData && epData.episodes;
            if (!Array.isArray(list)) continue;
            for (var ei = 0; ei < list.length; ei++) {
                var ep = list[ei] || {};
                episodes.push({
                    name: String(ep.episodeName || ep.episodeNum || (ei + 1)),
                    url: JSON.stringify({
                        videoId: String(id), code: code,
                        episodeNum: Number(ep.episodeNum || (ei + 1)),
                        episodeName: String(ep.episodeName || ep.episodeNum || (ei + 1))
                    }),
                    route: String(player.playerName || code)
                });
            }
        }
        // 详情元数据复用 ghgMapVideo（与 search 同口径）：补齐 type/year/remarks——旧版只回
        // id/name/pic/desc/episodes，把年份/类型/更新状态丢了，播放页详情头那几枚 meta chip
        // （PlayerDetailPane HeroBlock 读 item.year/type/remarks）恒空。desc 以 mapped 为准、
        // 空则回退 v.description。
        var mapped = ghgMapVideo(v);
        return JSON.stringify({
            id: mapped.id || String(id),
            name: mapped.name || String(v.title || ''),
            pic: mapped.pic || String(v.coverUrl || v.posterUrl || ''),
            type: mapped.type,
            year: mapped.year,
            remarks: mapped.remarks,
            desc: mapped.desc || String(v.description || ''),
            episodes: episodes
        });
    } catch (e) {
        if (typeof log === 'function') log('ghg detail: ' + e);
        return JSON.stringify({ id: String(id || ''), name: '', pic: '', desc: String(e), episodes: [] });
    }
}

// 相关推荐（App 播放页「相关推荐」区，见 PlayerViewModel.related → JsSourceRepository.related）：
// 站点 /home/recommend 只给一段「猜你喜欢」、没有「本片相关」专用接口，故用推荐流当相关推荐、
// 剔除当前正在看的这一部，保证播放页该区非空。返回与 search() 同格式的数组（JsParsers.parseList 解析）。
function related(id) {
    try {
        var self = String(id == null ? '' : id);
        var list = ghgBrowseCategory('', 1);
        var out = [];
        for (var i = 0; i < list.length && out.length < 20; i++) {
            if (list[i] && list[i].id && list[i].id !== self) out.push(list[i]);
        }
        return JSON.stringify(out);
    } catch (e) { if (typeof log === 'function') log('ghg related: ' + e); return '[]'; }
}

function ghgParseMaybeJson(value) {
    if (value == null) return null;
    if (typeof value === 'object') return value;
    try { return JSON.parse(String(value)); } catch (_) { return null; }
}

function ghgFetchUpstream(signInfo) {
    var upstreamHeaders = {};
    var suppliedHeaders = signInfo && signInfo.headers || {};
    for (var hk in suppliedHeaders) upstreamHeaders[hk] = suppliedHeaders[hk];
    // 官方 Lua 解析器固定用 okhttp/3.12.1 请求上游。实时差分验证：只删掉该 UA，
    // 同一集会从真实 c2c6fd... 片源稳定降级到 cbba9e... 占位流。
    if (!upstreamHeaders['User-Agent'] && !upstreamHeaders['user-agent']) {
        upstreamHeaders['User-Agent'] = 'okhttp/3.12.1';
    }
    var response = http.request2(String(signInfo.api_url || ''), JSON.stringify({
        headers: upstreamHeaders,
        responseEncoding: 'base64',
        timeout: 15000,
        noCookie: true
    }));
    if (!response || !response.body) throw new Error('upstream HTTP ' + (response && response.status));
    return { base64: String(response.body), text: ghgUtf8Decode(ghgStdB64Decode(response.body)) };
}

function ghgNormalizePlayType(type, url) {
    var normalized = String(type || '').toLowerCase();
    if (normalized === 'hls') return 'm3u8';
    if (normalized === 'm3u8' || normalized === 'mp4') return normalized;
    var value = String(url || '');
    if (/\.m3u8(?:[?#]|$)/i.test(value)) return 'm3u8';
    if (/\.mp4(?:[?#]|$)/i.test(value)) return 'mp4';
    return 'auto';
}

// 上游反盗链降级页也会返回形式完整、HTTP 200 的 HLS，只验 #EXTM3U 会误判成成功。
// 该 hash 已在「同一请求只改 User-Agent」的差分测试中确认为占位流，因此在源内显式拒绝：
// 宁可让 App 走播放失败/换线重试，也不把占位内容伪装成正片。
var GHG_REJECTED_MEDIA_MARKERS = ['cbba9e161619a9c3de90b29f519c1bf9'];
// 占位流被拒时抛出的错误文案；ghgResolvePlay 据此识别「确定性失败」——同一集同一档换 token
// 再兑换还是同一条占位流，重试只是白跑，直接跳下一档。
var GHG_REJECTED_MEDIA_ERROR = 'rejected anti-hotlink fallback media';

function ghgIsRejectedMediaUrl(url) {
    var value = String(url == null ? '' : url).toLowerCase();
    for (var i = 0; i < GHG_REJECTED_MEDIA_MARKERS.length; i++) {
        if (value.indexOf(GHG_REJECTED_MEDIA_MARKERS[i]) >= 0) return true;
    }
    return false;
}

function ghgIsRejectedMediaError(error) {
    var text = error && error.message != null ? error.message : error;
    return String(text == null ? '' : text).indexOf(GHG_REJECTED_MEDIA_ERROR) >= 0;
}

function ghgResolvedMedia(url, type, headers) {
    var value = String(url == null ? '' : url);
    if (!value) throw new Error('empty media URL');
    if (ghgIsRejectedMediaUrl(value)) throw new Error(GHG_REJECTED_MEDIA_ERROR);
    var result = { url: value, type: ghgNormalizePlayType(type, value) };
    if (headers && typeof headers === 'object') result.headers = headers;
    return result;
}

// 站点画质字符串（"1080p"/"720p"/"蓝光"/"超清"…）→ 排序权重，用于把 resolutions 从高到低排列、
// 并据此挑默认起播档。识别不出就当 0（排到最后）。
function ghgQualityRank(quality) {
    var q = String(quality == null ? '' : quality).toLowerCase();
    if (/2160|4k|uhd|超高清/.test(q)) return 2160;
    if (/1440|2k/.test(q)) return 1440;
    var m = q.match(/(\d{3,4})\s*p/) || q.match(/(\d{3,4})/);
    if (m) return parseInt(m[1], 10) || 0;
    if (/蓝光|bd|fhd|超清/.test(q)) return 1080;
    if (/hd|高清/.test(q)) return 720;
    if (/流畅|sd|标清/.test(q)) return 360;
    return 0;
}

// 站点画质字符串 → App 清晰度面板 chip 友好档位名。识别不出就用原始文案兜底（面板仍能显示）。
function ghgQualityLabel(quality) {
    var raw = String(quality == null ? '' : quality).trim();
    var rank = ghgQualityRank(raw);
    if (rank >= 2160) return '4K';
    if (rank >= 1440) return '2K';
    if (rank >= 1080) return '1080P';
    if (rank >= 720) return '720P';
    if (rank >= 480) return '480P';
    if (rank >= 360) return '360P';
    return raw || '\u9ED8\u8BA4';
}

// `resolve/qualities` returns the exact exchange key expected by the server
// (for example `1080p`).  Do not translate it to a display label: the official
// client also exchanges the raw value, while `超清`/`高清` selects a different
// resolver branch and falls back to the upstream HLS.
function ghgQualityApiValue(quality) {
    return String(quality == null ? '' : quality);
}

// Android 接口使用 quality，桌面 1.4.4 的选择器与部分兼容网关使用
// resolution/value/name。统一在本地取交换值，不改写服务端给出的原始值。
function ghgQualityValue(item) {
    if (item == null) return '';
    if (typeof item !== 'object') return String(item);
    return String(item.quality != null ? item.quality :
        (item.resolution != null ? item.resolution :
            (item.value != null ? item.value : (item.name != null ? item.name : ''))));
}

// 档位在 resolutions[].name / 清晰度面板里的名字：优先用 ghgQualityLabel 归一化名（"1080P"）——宿主
// PlayerViewModel.switchResolution / applyPreferredQuality 按 name 精确匹配、SettingsStore.lastQuality
// 跨源记忆的也是归一化名，用服务端原始 label（"蓝光 1080P"）会让上次记住的档在本源匹配不上。
// 只有归一化识别不出（ghgQualityLabel 兜底回原串/「默认」的情况）才用服务端 label。
function ghgQualityDisplayLabel(item) {
    var value = ghgQualityValue(item);
    if (ghgQualityRank(value) >= 360) return ghgQualityLabel(value);
    var label = (item && typeof item === 'object' && item.label != null) ? String(item.label).trim() : '';
    return label || ghgQualityLabel(value);
}

function ghgQualityVipOnly(item) {
    if (!item || typeof item !== 'object') return false;
    return ghgBoolean(item.isVipOnly != null ? item.isVipOnly :
        (item.vipOnly != null ? item.vipOnly : item.vip), false);
}

function ghgQualityDefault(item) {
    if (!item || typeof item !== 'object') return false;
    return ghgBoolean(item.isDefault != null ? item.isDefault : item.default, false);
}

// 服务端档位对象 → 解析/挑档统一用的条目；seq 是服务端原始下标，排序时同 rank 用它保序
// （QuickJS 的 Array#sort 不保证稳定）。已解析的 resolved 元素也带同一组字段，ghgPickPrimary 两边通吃。
function ghgQualityEntry(item, seq) {
    return {
        quality: ghgQualityValue(item),
        label: ghgQualityDisplayLabel(item),
        isDefault: ghgQualityDefault(item),
        vipOnly: ghgQualityVipOnly(item),
        seq: Number(seq) || 0
    };
}

// 高→低排序：清晰度面板按「高→低」列档。
function ghgCompareQualityDesc(a, b) {
    return (ghgQualityRank(b.quality) - ghgQualityRank(a.quality)) || (a.seq - b.seq);
}

// 从「高→低」排好序的档位列表里挑默认起播档，三级回退：
//   1. ext.ghgQuality / ext.quality 显式偏好（匹配服务端交换值或归一化档名，忽略大小写）；
//   2. 服务端 isDefault 标记，但只在该档 ≤1080P 时采纳——服务端把 4K 标默认会覆盖省流量策略；
//   3. 第一个 ≤1080P 的档（即 1080P，或没有 1080P 时的最高可用档）；全是 4K/2K 时退回列表首个（最高档）。
// 解析前用它决定先解析哪档，解析后再用它在 resolved 里挑起播档（首选档解析失败时自然落到下一级）。
function ghgPickPrimary(list, preferredQuality) {
    var i;
    if (!list || !list.length) return null;
    if (preferredQuality) {
        for (i = 0; i < list.length; i++) {
            if (String(list[i].quality).toLowerCase() === preferredQuality ||
                String(list[i].label).toLowerCase() === preferredQuality) return list[i];
        }
    }
    for (i = 0; i < list.length; i++) {
        if (list[i].isDefault && ghgQualityRank(list[i].quality) <= 1080) return list[i];
    }
    for (i = 0; i < list.length; i++) {
        if (ghgQualityRank(list[i].quality) <= 1080) return list[i];
    }
    return list[0];
}

// 拉这一集的可选清晰度档位 + 兑换令牌。exchangeToken 是「用清晰度换真实播放地址」的一次性凭据
// （见 ghgResolveQuality）；逐档解析时每一档都可能要一枚新鲜 token，故单独抽出便于按需重取。
function ghgFetchQualities(videoId, code, episodeNum) {
    var q = ghgCall('/api/v1/app/client/resolve/qualities', {
        videoId: videoId, code: code, episodeNum: episodeNum
    });
    if (typeof ext !== 'undefined' && ext && ext.ghgDebug && typeof log === 'function') {
        log('ghg debug qualities=' + JSON.stringify(q));
    }
    var qualities = q && (q.qualities || q.resolutions);
    if (!Array.isArray(qualities) || !qualities.length || !q.exchangeToken) throw new Error('no qualities');
    q.qualities = qualities;
    return q;
}

// 把「某一个清晰度档位」解析成终态、可直接播放的地址。链路（与旧版单档一致）：
//   exchange → 有 playUrl 直接用；否则 originalUrl → get_api_url 签名取上游 → 解出 url 或
//   playAddr 列表逐条 process_url。返回 { url, type[, headers] }，解析不出则抛错。
function ghgResolveQuality(videoId, code, episodeNum, quality, exchangeToken) {
    var exchange = ghgCall('/api/v1/app/client/resolve/exchange', {
        videoId: videoId, code: code, episodeNum: episodeNum,
        quality: ghgQualityApiValue(quality || '1080p'), exchangeToken: String(exchangeToken)
    });
    if (typeof ext !== 'undefined' && ext && ext.ghgDebug && typeof log === 'function') {
        log('ghg debug exchange[' + String(quality) + ']=' + JSON.stringify(exchange));
    }
    if (exchange && exchange.playUrl) {
        return ghgResolvedMedia(exchange.playUrl, exchange.type, exchange.headers);
    }
    var source = String(exchange && exchange.originalUrl || '');
    if (!source) throw new Error('exchange source missing');
    var signed = ghgUnwrapSign(ghgSign(videoId, code, episodeNum, 'get_api_url', source));
    signed = ghgParseMaybeJson(signed) || signed;
    if (!signed || !signed.api_url) throw new Error('get_api_url failed');
    var upstream = ghgFetchUpstream(signed);
    var payload = ghgParseMaybeJson(upstream.text);
    // `is_new_api` belongs to the signed resolver response, not to the transport
    // representation of the upstream body.  The upstream may be plaintext JSON
    // on both resolver families; forcing this flag from `payload` sends
    // `process_url` down the wrong branch and can yield the site's anti-piracy
    // intro playlist instead of the official MP4 URL.
    // 先信 signed.is_new_api；但服务端下发过错误标志（见 ghgProcessPlayAddrs 的兜底），所以
    // 这里只决定「先试哪个分支」，不是唯一分支。
    var isNewApi = signed.is_new_api === true || String(signed.is_new_api || '').toLowerCase() === 'true';
    // Debug/compatibility override: a few legacy gateways expose the opposite
    // process_url contract even when get_api_url reports the new resolver.
    if (ghgExt().ghgIsNewApi != null) isNewApi = ghgBoolean(ghgExt().ghgIsNewApi, isNewApi);
    if (typeof ext !== 'undefined' && ext && ext.ghgDebug && typeof log === 'function') {
        log('ghg debug signed=' + JSON.stringify(signed) + ' upstream=' + String(upstream.text).substr(0, 500) + ' isNewApi=' + isNewApi);
    }
    if (!payload) {
        var decrypted = ghgUnwrapSign(ghgSign(videoId, code, episodeNum, 'decrypt_response', upstream.base64));
        payload = ghgParseMaybeJson(decrypted);
    }
    if (!payload) throw new Error('upstream JSON failed');
    if (payload.url) {
        return ghgResolvedMedia(payload.url, payload.type, payload.headers);
    }
    var playAddrs = payload.data && payload.data.playAddr;
    if (!Array.isArray(playAddrs) || !playAddrs.length) throw new Error('no playAddr');
    // Prefer H.264, then highest descriptive resolution; process_url validates/decrypts the address server-side.
    playAddrs = playAddrs.slice().sort(function (a, b) {
        var ac = /264|h264|avc/i.test(String(a && a.vcodec || '')) ? 1 : 0;
        var bc = /264|h264|avc/i.test(String(b && b.vcodec || '')) ? 1 : 0;
        var ar = parseInt(String(a && (a.height || a.desc || a.title) || '').replace(/\D/g, ''), 10) || 0;
        var br = parseInt(String(b && (b.height || b.desc || b.title) || '').replace(/\D/g, ''), 10) || 0;
        return (bc - ac) || (br - ar);
    });
    var state = { lastError: '', rejected: false };
    var media = ghgProcessPlayAddrs(videoId, code, episodeNum, playAddrs, isNewApi, state);
    // 运行时兜底：服务端下发过错误的 is_new_api 标志。按签名给的分支跑完整份 playAddr 全失败、
    // 或只解出反盗链占位流（ghgResolvedMedia 拒掉）时，用相反分支再跑一遍 process_url——
    // 标志对的服务端多花几次请求，标志错的服务端才能自愈；占位流仍会被 ghgResolvedMedia 拒掉。
    if (!media) media = ghgProcessPlayAddrs(videoId, code, episodeNum, playAddrs, !isNewApi, state);
    if (media) return media;
    var message = state.lastError || 'process_url failed';
    // 两个分支里只要出现过占位流就把标记带出去，让 ghgResolvePlay 按确定性失败处理（不换 token 重试）。
    if (state.rejected && !ghgIsRejectedMediaError(message)) message = GHG_REJECTED_MEDIA_ERROR + ' / ' + message;
    throw new Error(message);
}

// 逐条 playAddr 走 process_url（服务端校验/解密地址），解出第一条可用地址即返回，全失败返回 null。
// state.lastError 记录最后一次失败原因；state.rejected 标记是否命中过反盗链占位流。
function ghgProcessPlayAddrs(videoId, code, episodeNum, playAddrs, isNewApi, state) {
    for (var ai = 0; ai < playAddrs.length; ai++) {
        try {
            var processed = ghgUnwrapSign(ghgSign(videoId, code, episodeNum, 'process_url', {
                playAddr: playAddrs[ai], is_new_api: isNewApi
            }));
            processed = ghgParseMaybeJson(processed) || processed;
            if (typeof ext !== 'undefined' && ext && ext.ghgDebug && typeof log === 'function') {
                log('ghg debug process[' + (isNewApi ? 'new' : 'old') + '][' + ai + ']=' + JSON.stringify(processed));
            }
            if (processed && processed.url) return ghgResolvedMedia(processed.url, processed.type, processed.headers || {});
        } catch (e) {
            if (ghgIsRejectedMediaError(e)) state.rejected = true;
            state.lastError = String(e);
        }
    }
    return null;
}

// 起播解析：逐档把站点清晰度解析成终态可直接播放的地址，凑齐 ≥2 档就交给 App 播放页「清晰度」
// 按钮手动切档（PlayerViewModel.switchResolution 只换 url、不回源，故每档都必须是可直接播放的地址）。
// 默认起播档见 ghgPickPrimary（偏好 → isDefault 且 ≤1080P → ≤1080P 最高档），它排在解析顺序最前；
// 整段解析受 GHG_RESOLVE_BUDGET_MS 时间预算约束，超预算只交出已解出的档。只解析出一档（如本站免费
// 只有 1080P、4K 属会员档 exchange 报「该清晰度需要开通会员」）则退化为普通单地址、不出清晰度按钮。
function ghgResolvePlay(flag) {
    var startedAt = ghgNow();
    var f = ghgParseMaybeJson(flag);
    if (!f || !f.videoId) throw new Error('invalid episode flag');
    var videoId = String(f.videoId), code = String(f.code || 'cn'), episodeNum = Number(f.episodeNum || 1);

    var first = ghgFetchQualities(videoId, code, episodeNum);
    // 先剔除会员专属档（isVipOnly=true）：本源用脚本内置设备身份、非会员账号，会员档 exchange 必被
    // 服务端拒（「该清晰度需要开通会员」）——留着它只会让每次起播白跑几趟失败请求（换 token 重试 ×2
    // + 重取 qualities）才轮到免费档。全是会员档的极端情况才兜底整表照试（给个明确错误）。
    var playable = [], everything = [];
    for (var qi = 0; qi < first.qualities.length; qi++) {
        var entry = ghgQualityEntry(first.qualities[qi], qi);
        if (!entry.quality) continue;
        everything.push(entry);
        if (!entry.vipOnly) playable.push(entry);
    }
    if (!playable.length) playable = everything;
    if (!playable.length) throw new Error('no usable qualities');
    playable.sort(ghgCompareQualityDesc);

    // 解析顺序：默认起播档排最前，其余保持高→低。这样时间预算内至少先拿到用户最想要的那一档，
    // 而不是先花时间解 4K 再被预算截断。
    var preferredQuality = String(ghgExt().ghgQuality || ghgExt().quality || '').toLowerCase();
    var favorite = ghgPickPrimary(playable, preferredQuality);
    var order = [favorite];
    for (var oi = 0; oi < playable.length; oi++) {
        if (playable[oi] !== favorite) order.push(playable[oi]);
    }

    var resolved = [];    // { quality, label, isDefault, seq, url, type, headers }
    var seenUrl = {};
    // exchangeToken 是兑换凭据。桌面版的每个 resolution 都经过独立解析；
    // 服务端也可把 token 实施为一次性。上一档成功后继续复用已消费 token，会让
    // 下一档先稳定失败一次。第一档用初始 token，后续每档先取新 token。
    var nextToken = first.exchangeToken;
    var cap = Math.min(order.length, GHG_MAX_QUALITIES);
    resolveLoop:
    for (var i = 0; i < cap; i++) {
        var target = order[i];
        // 时间预算：已解出至少一档（解析顺序保证它是最想要的档）后，累计耗时超预算就不再解析剩余档位。
        if (resolved.length && ghgNow() - startedAt > GHG_RESOLVE_BUDGET_MS) {
            if (typeof log === 'function') {
                log('ghg quality budget: ' + resolved.length + ' resolved in ' + (ghgNow() - startedAt) +
                    'ms, skipping ' + (cap - i) + ' remaining');
            }
            break;
        }
        var one = null;
        for (var attempt = 0; attempt < 2 && !one; attempt++) {
            if (!nextToken) {
                // 重取 token 本身失败（qualities 接口挂了）→ 后面每档都拿不到 token，再试只是白跑，直接收工。
                try { nextToken = ghgFetchQualities(videoId, code, episodeNum).exchangeToken; }
                catch (tokenError) {
                    if (typeof log === 'function') log('ghg exchangeToken refresh: ' + tokenError);
                    break resolveLoop;
                }
            }
            var token = nextToken;
            nextToken = null;
            try {
                one = ghgResolveQuality(videoId, code, episodeNum, target.quality, token);
            } catch (e) {
                var deterministic = ghgIsRejectedMediaError(e);
                if ((attempt === 1 || deterministic) && typeof log === 'function') {
                    log('ghg quality "' + target.quality + '": ' + e);
                }
                // 反盗链占位流是确定性失败：换 token 再兑换还是同一条占位流，不重试、直接下一档。
                if (deterministic) break;
            }
        }
        if (!one || !one.url) continue;
        if (seenUrl[one.url]) continue;      // 不同档位回到同一地址 → 只保留一档
        seenUrl[one.url] = true;
        resolved.push({
            quality: target.quality, label: target.label, isDefault: target.isDefault, seq: target.seq,
            url: one.url, type: one.type, headers: one.headers
        });
    }
    if (!resolved.length) throw new Error('all qualities failed');

    // 解析顺序把默认档提到了最前，输出前恢复高→低（清晰度面板按高→低列档），再按同一套三级回退挑起播档
    // ——首选档若解析失败，这里会自然落到下一级。
    resolved.sort(ghgCompareQualityDesc);
    var primary = ghgPickPrimary(resolved, preferredQuality);
    var result = { url: primary.url, type: primary.type };
    if (primary.headers) result.headers = primary.headers;
    // 两档及以上才交出 resolutions（App 清晰度按钮需 ≥2 档才出现）；headers 不进档位对象
    // ——App 的 PlayResolution 只认 name/url/type，切档沿用顶层 headers。
    if (resolved.length >= 2) {
        result.resolutions = resolved.map(function (r) {
            return { name: r.label || ghgQualityLabel(r.quality), url: r.url, type: r.type };
        });
    }
    return result;
}

function play(flag) {
    try { return JSON.stringify(ghgResolvePlay(flag)); }
    catch (e) {
        if (typeof log === 'function') log('ghg play: ' + e);
        return JSON.stringify({ url: '', type: 'auto', error: String(e) });
    }
}

// Test-only surface; harmless in QuickJS and convenient for deterministic fixtures.
var __ghgTest = {
    utf8Encode: ghgUtf8Encode, utf8Decode: ghgUtf8Decode,
    magicBase64Encode: ghgMagicB64Encode, magicBase64Decode: ghgMagicB64Decode,
    xorCipher: ghgXorCipher, rc4Cipher: ghgRc4, teaDecrypt: ghgTeaDecrypt,
    chacha: ghgChaCha, blowfishDecrypt: ghgBlowfishDecrypt,
    encryptV3: ghgEncryptV3, decryptV3: ghgDecryptV3,
    normalizePlayType: ghgNormalizePlayType,
    isRejectedMediaUrl: ghgIsRejectedMediaUrl, resolvedMedia: ghgResolvedMedia,
    qualityRank: ghgQualityRank, qualityLabel: ghgQualityLabel,
    qualityValue: ghgQualityValue, qualityDisplayLabel: ghgQualityDisplayLabel,
    qualityVipOnly: ghgQualityVipOnly, qualityDefault: ghgQualityDefault,
    qualityEntry: ghgQualityEntry, pickPrimary: ghgPickPrimary,
    isRejectedMediaError: ghgIsRejectedMediaError,
    isHomeNavKeyword: ghgIsHomeNavKeyword, shuffle: ghgShuffle,
    call: ghgCall, fetchUpstream: ghgFetchUpstream, fetchQualities: ghgFetchQualities,
    resolveQuality: ghgResolveQuality, resolvePlay: ghgResolvePlay
};
