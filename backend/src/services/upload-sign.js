const crypto = require('crypto');

// Bóveda de comprobantes: URLs firmadas HMAC-SHA256 con expiración.
const SECRET = crypto.createHash('sha256')
    .update(`egs-upload-sign-v1:${process.env.JWT_SECRET || 'egs-dev-secret-change-me'}`)
    .digest();
const TTL_SEC = Number(process.env.UPLOAD_URL_TTL_SEC) || 6 * 60 * 60;

function sig(filename, exp) {
    return crypto.createHmac('sha256', SECRET).update(`${filename}|${exp}`).digest('hex').slice(0, 32);
}

/** `/uploads/x.jpg` -> `/uploads/x.jpg?exp=...&sig=...` (otros valores se devuelven intactos). */
function signUploadUrl(url) {
    if (!url || typeof url !== 'string' || !url.startsWith('/uploads/')) return url || null;
    const filename = url.slice('/uploads/'.length).split('?')[0];
    const exp = Math.floor(Date.now() / 1000) + TTL_SEC;
    return `/uploads/${filename}?exp=${exp}&sig=${sig(filename, exp)}`;
}

function verifyUploadRequest(filename, exp, signature) {
    const e = Number(exp);
    if (!filename || !Number.isFinite(e) || e < Math.floor(Date.now() / 1000)) return false;
    const expected = sig(filename, e);
    const given = String(signature || '');
    if (given.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

module.exports = { signUploadUrl, verifyUploadRequest, TTL_SEC };
