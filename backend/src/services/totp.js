const crypto = require('crypto');

// TOTP (RFC 6238) sin dependencias: SHA-1, 6 dígitos, paso de 30 s.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
    let bits = 0, value = 0, out = '';
    for (const byte of buf) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            out += B32[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
}

function base32Decode(str) {
    const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0, value = 0;
    const out = [];
    for (const ch of clean) {
        value = (value << 5) | B32.indexOf(ch);
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(out);
}

function generateSecret() {
    return base32Encode(crypto.randomBytes(20));
}

function hotp(secretB32, counter) {
    const key = base32Decode(secretB32);
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(counter));
    const h = crypto.createHmac('sha1', key).update(buf).digest();
    const off = h[h.length - 1] & 0xf;
    const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
    return String(bin % 1000000).padStart(6, '0');
}

function generateToken(secretB32, atMs = Date.now()) {
    return hotp(secretB32, Math.floor(atMs / 30000));
}

/** Acepta ventana de ±1 paso (tolerancia de reloj de 30 s). */
function verifyToken(secretB32, code, atMs = Date.now()) {
    const clean = String(code || '').replace(/\D/g, '');
    if (clean.length !== 6 || !secretB32) return false;
    const step = Math.floor(atMs / 30000);
    for (let d = -1; d <= 1; d++) {
        const expected = hotp(secretB32, step + d);
        if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) return true;
    }
    return false;
}

function otpauthUri(secretB32, account, issuer = 'EGS Control de Viajes') {
    return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

module.exports = { generateSecret, generateToken, verifyToken, otpauthUri };
