const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { signUploadUrl } = require('./upload-sign');

// ============================================================================
// EGS RECEIPT INTELLIGENCE & 3-LAYER ANTI-DUPLICATE ENGINE (TIER S)
// Layer 1: Cryptographic SHA-256 exact file digest (cross-worker)
// Layer 2: 64-bit Perceptual dHash (Hamming distance <= 6 catches crops,
//          WhatsApp recompression, retaken screenshots, cross-worker sharing)
// Layer 3: Logical receipt fingerprint (receipt folio OR worker+date+price+service)
// Extraction: Hybrid Gemini 2.5 Flash Vision + Mexican Uber/DiDi/inDrive parser
// ============================================================================

const DHASH_EXACT_MAX_DIST = 3;      // >= 95% visual similarity -> hard block
const DHASH_PROBABLE_MAX_DIST = 7;   // >= 89% visual similarity -> flagged warning

function computeSha256Buffer(buf) {
    if (!buf || !buf.length) return null;
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function decodeBase64DataUrl(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
    if (!match) return null;
    try {
        return {
            mimeType: match[1].toLowerCase(),
            base64: match[2],
            buffer: Buffer.from(match[2], 'base64')
        };
    } catch {
        return null;
    }
}

function computeSha256FromInput({ base64DataUrl, filePath }) {
    if (filePath && fs.existsSync(filePath)) {
        try {
            return computeSha256Buffer(fs.readFileSync(filePath));
        } catch {
            return null;
        }
    }
    const decoded = decodeBase64DataUrl(base64DataUrl);
    return decoded ? computeSha256Buffer(decoded.buffer) : null;
}

function normalizeDHash(raw) {
    const clean = String(raw || '').trim().toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{16}$/.test(clean)) return null;
    // Reject degenerate all-0 or all-f hashes (blank/solid images)
    if (clean === '0000000000000000' || clean === 'ffffffffffffffff') return null;
    return clean;
}

function hammingDistanceHex64(a, b) {
    if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
    let x = BigInt('0x' + a) ^ BigInt('0x' + b);
    let dist = 0;
    while (x > 0n) {
        x &= (x - 1n);
        dist++;
    }
    return dist;
}

function normalizeFolio(raw) {
    const clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (clean.length < 5 || clean.length > 48) return null;
    return clean;
}

function buildLogicalFingerprint({ workerId, date, price, service }) {
    const w = String(workerId || '').trim().toUpperCase();
    const d = String(date || '').trim();
    const p = Number(price);
    const s = String(service || '').trim().toLowerCase();
    if (!w || !d || !Number.isFinite(p) || p <= 0 || !s) return null;
    return `tx:${w}|${d}|${p.toFixed(2)}|${s}`;
}

function formatMatchedTrip(row, { layer, severity, similarity, reason }) {
    return {
        id: row.id,
        workerId: row.worker_id,
        workerName: row.worker_name,
        date: row.date,
        price: Number(row.price),
        service: row.service,
        status: row.status,
        screenshotUrl: signUploadUrl(row.screenshot_url),
        createdAt: row.created_at,
        layer,
        severity,
        similarity,
        reason
    };
}

/**
 * 3-Layer Duplicate Detection against all active (non-rejected) trips in SQLite.
 */
function findDuplicateMatches({
    db,
    sha256 = null,
    dhash = null,
    receiptFolio = null,
    workerId = null,
    date = null,
    price = null,
    service = null,
    excludeTripId = null
}) {
    const excludeClause = excludeTripId ? 'AND id != ?' : '';
    const baseParams = excludeTripId ? [Number(excludeTripId)] : [];

    // LAYER 1: Exact file SHA-256 (cross-worker!)
    if (sha256) {
        const row = db.prepare(`
            SELECT * FROM trips
            WHERE status != 'rejected' AND receipt_sha256 = ? ${excludeClause}
            ORDER BY id ASC LIMIT 1
        `).get(sha256, ...baseParams);
        if (row) {
            const crossWorker = workerId && row.worker_id.toUpperCase() !== String(workerId).toUpperCase();
            return {
                isDuplicate: true,
                severity: 'exact',
                match: formatMatchedTrip(row, {
                    layer: 'sha256',
                    severity: 'exact',
                    similarity: 100,
                    reason: crossWorker
                        ? `Archivo idéntico (100%) ya registrado por ${row.worker_name} (${row.worker_id}) en el Viaje #${row.id}`
                        : `Este mismo archivo ya fue enviado en el Viaje #${row.id} (${row.date})`
                })
            };
        }
    }

    // LAYER 2: 64-bit Perceptual Visual Hash (dHash) — catches crops, WhatsApp re-compression, retaken screenshots
    const cleanDhash = normalizeDHash(dhash);
    if (cleanDhash) {
        const candidates = db.prepare(`
            SELECT id, worker_id, worker_name, date, price, service, status, screenshot_url, created_at, receipt_dhash
            FROM trips
            WHERE status != 'rejected' AND receipt_dhash IS NOT NULL ${excludeClause}
            ORDER BY id DESC LIMIT 4000
        `).all(...baseParams);

        let bestRow = null;
        let bestDist = 64;
        for (const row of candidates) {
            const d = hammingDistanceHex64(cleanDhash, row.receipt_dhash);
            if (d < bestDist) {
                bestDist = d;
                bestRow = row;
                if (d === 0) break;
            }
        }

        if (bestRow && bestDist <= DHASH_PROBABLE_MAX_DIST) {
            const similarity = Math.round(((64 - bestDist) / 64) * 100);
            const severity = bestDist <= DHASH_EXACT_MAX_DIST ? 'exact' : 'probable';
            const crossWorker = workerId && bestRow.worker_id.toUpperCase() !== String(workerId).toUpperCase();
            return {
                isDuplicate: true,
                severity,
                match: formatMatchedTrip(bestRow, {
                    layer: 'dhash',
                    severity,
                    similarity,
                    reason: crossWorker
                        ? `Captura visualmente idéntica (${similarity}% similitud) al Viaje #${bestRow.id} de ${bestRow.worker_name}`
                        : `Captura visualmente igual (${similarity}% similitud) a tu Viaje #${bestRow.id} (${bestRow.date})`
                })
            };
        }
    }

    // LAYER 3A: Exact Receipt Folio / Trip ID extracted by AI/OCR
    const cleanFolio = normalizeFolio(receiptFolio);
    if (cleanFolio) {
        const row = db.prepare(`
            SELECT * FROM trips
            WHERE status != 'rejected' AND receipt_folio = ? ${excludeClause}
            ORDER BY id ASC LIMIT 1
        `).get(cleanFolio, ...baseParams);
        if (row) {
            return {
                isDuplicate: true,
                severity: 'exact',
                match: formatMatchedTrip(row, {
                    layer: 'folio',
                    severity: 'exact',
                    similarity: 100,
                    reason: `Folio de recibo ${cleanFolio} ya registrado en el Viaje #${row.id} (${row.worker_name})`
                })
            };
        }
    }

    // LAYER 3B: Logical transaction fingerprint (worker + date + price + service)
    const fp = buildLogicalFingerprint({ workerId, date, price, service });
    if (fp) {
        const row = db.prepare(`
            SELECT * FROM trips
            WHERE status != 'rejected'
              AND (
                  receipt_fingerprint = ?
                  OR (UPPER(worker_id) = UPPER(?) AND date = ? AND ABS(price - ?) < 0.01 AND service = ?)
              )
              ${excludeClause}
            ORDER BY id ASC LIMIT 1
        `).get(fp, workerId, date, Number(price), String(service).toLowerCase(), ...baseParams);
        if (row) {
            return {
                isDuplicate: true,
                severity: 'probable',
                match: formatMatchedTrip(row, {
                    layer: 'logical',
                    severity: 'probable',
                    similarity: 92,
                    reason: `Mismo monto ($${Number(row.price).toFixed(2)}), fecha (${row.date}) y servicio (${row.service}) que el Viaje #${row.id}`
                })
            };
        }
    }

    return { isDuplicate: false, severity: null, match: null };
}

// ============================================================================
// HEURISTIC RECEIPT PARSER (UBER / DIDI / INDRIVE — SPANISH & ENGLISH MXN)
// Works on PDF embedded text layer AND client-side Tesseract.js OCR text
// ============================================================================
const MONTHS_ES = {
    ene: 1, enero: 1, jan: 1, january: 1,
    feb: 2, febrero: 2, february: 2,
    mar: 3, marzo: 3, march: 3,
    abr: 4, abril: 4, apr: 4, april: 4,
    may: 5, mayo: 5,
    jun: 6, junio: 6, june: 6,
    jul: 7, julio: 7, july: 7,
    ago: 8, agosto: 8, aug: 8, august: 8,
    sep: 9, sept: 9, septiembre: 9, september: 9,
    oct: 10, octubre: 10, october: 10,
    nov: 11, noviembre: 11, november: 11,
    dic: 12, diciembre: 12, dec: 12, december: 12
};

function pad2(n) {
    return String(n).padStart(2, '0');
}

function parseReceiptTextHeuristics(rawText, allowedLocations = ['Hermosillo', 'Chihuahua', 'Mexicali']) {
    const text = String(rawText || '').replace(/\r/g, '\n');
    const lower = text.toLowerCase();
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

    // 1. Service detection (Uber / DiDi / inDrive)
    let service = null;
    if (/\bindriv(?:e|er)\b/i.test(text) || /in\s*drive/i.test(text)) {
        service = 'indrive';
    } else if (/\bdidi\b/i.test(text) || /didi\s*(express|pon|economy|protect|fleet)/i.test(text)) {
        service = 'didi';
    } else if (/\buber\b/i.test(text) || /uber\s*(x|flash|comfort|planet|black|pet|moto)/i.test(text)) {
        service = 'uber';
    }

    // 2. Price detection (prioritize "Total" / "Importe" / "Cobrado" / "Pagado")
    let price = null;
    const totalLineRe = /(?:total\s*pagado|total\s*a\s*pagar|importe\s*total|monto\s*total|pago\s*total|total|cobrado|tarifa\s*final|precio\s*final|pagaste)[^\d\n]{0,20}(?:mx\$|mxn|\$)?\s*(\d{1,4}(?:[.,]\d{3})*(?:[.,]\d{2})?)/i;
    for (const line of lines) {
        if (/subtotal|propina|descuento|cupon|cupón|promo|ahorro/i.test(line) && !/total\s*pagado|importe\s*total/i.test(line)) {
            continue;
        }
        const m = line.match(totalLineRe);
        if (m) {
            const val = parseMoneyToken(m[1]);
            if (val !== null && val >= 15 && val <= 5000) {
                price = val;
                break;
            }
        }
    }

    // Fallback: pick largest reasonable MX$ / $ amount on the receipt
    if (price === null) {
        const moneyRe = /(?:mx\$|\$|mxn\s*)(\d{1,4}(?:,\d{3})*(?:\.\d{2})?)/gi;
        const candidates = [];
        let m;
        while ((m = moneyRe.exec(text)) !== null) {
            const val = parseMoneyToken(m[1]);
            if (val !== null && val >= 20 && val <= 3500) candidates.push(val);
        }
        if (candidates.length > 0) {
            price = Math.max(...candidates);
        }
    }

    // 3. Date detection
    let date = null;
    const currentYear = new Date().getFullYear();

    // ISO YYYY-MM-DD
    const isoM = text.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
    if (isoM) {
        date = `${isoM[1]}-${pad2(isoM[2])}-${pad2(isoM[3])}`;
    }

    // DD/MM/YYYY or DD-MM-YYYY
    if (!date) {
        const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/);
        if (dmy) {
            date = `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
        }
    }

    // "28 nov 2026" / "28 de noviembre de 2026" / "28 nov."
    if (!date) {
        const esM = lower.match(/\b(0?[1-9]|[12]\d|3[01])\s*(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sept?(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?|jan|apr|aug|dec)\.?(?:\s*(?:de\s+|,\s*)?(20\d{2}))?\b/);
        if (esM) {
            const mo = MONTHS_ES[esM[2]];
            const yr = esM[3] ? Number(esM[3]) : currentYear;
            if (mo) date = `${yr}-${pad2(mo)}-${pad2(esM[1])}`;
        }
    }

    // "nov 28, 2026" / "Nov. 28"
    if (!date) {
        const enM = lower.match(/\b(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sept?(?:iembre)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(0?[1-9]|[12]\d|3[01])(?:\s*,?\s*(20\d{2}))?\b/);
        if (enM) {
            const mo = MONTHS_ES[enM[1]];
            const yr = enM[3] ? Number(enM[3]) : currentYear;
            if (mo) date = `${yr}-${pad2(mo)}-${pad2(enM[2])}`;
        }
    }

    // 4. Time detection (helps detect entrance vs departure)
    let time = null;
    let origin = null;
    const timeM = lower.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(a\.?\s*m\.?|p\.?\s*m\.?)?\b/);
    if (timeM) {
        let hr = Number(timeM[1]);
        const min = timeM[2];
        const ampm = (timeM[3] || '').replace(/\./g, '').replace(/\s/g, '');
        if (ampm === 'pm' && hr < 12) hr += 12;
        if (ampm === 'am' && hr === 12) hr = 0;
        time = `${pad2(hr)}:${min}`;
        origin = hr < 14 ? 'entrance' : 'departure';
    }

    // 5. Location / Sede detection
    let destination = null;
    for (const loc of allowedLocations) {
        if (lower.includes(loc.toLowerCase())) {
            destination = loc;
            break;
        }
    }
    if (!destination) {
        if (/\bsonora\b|\bhmo\b|\bblvd\.?\s*(?:rodriguez|rodríguez|kino|navarrete|morelos|colosio)/i.test(text)) {
            destination = 'Hermosillo';
        } else if (/\bchih\.?\b|\bperiferico\s+de\s+la\s+juventud\b/i.test(text)) {
            destination = 'Chihuahua';
        } else if (/\bmexicali\b|\bb\.?\s*c\.?\b|\bcalzada\s+cetys\b/i.test(text)) {
            destination = 'Mexicali';
        }
    }

    // 6. Receipt Folio / Trip ID
    let receiptFolio = null;
    const folioM = text.match(/(?:folio|id\s*de\s*viaje|trip\s*id|recibo\s*#?|orden\s*#?|referencia\s*#?)[\s:#-]*([A-Z0-9-]{6,32})/i);
    if (folioM) {
        receiptFolio = normalizeFolio(folioM[1]);
    }

    const foundFields = [service, price, date, destination].filter(Boolean).length;
    const confidence = foundFields >= 3 ? 0.85 : foundFields === 2 ? 0.68 : foundFields === 1 ? 0.45 : 0;

    return {
        engine: 'local-ocr',
        service,
        price,
        date,
        time,
        origin,
        destination,
        receiptFolio,
        confidence
    };
}

function parseMoneyToken(str) {
    if (!str) return null;
    let s = String(str).trim();
    // Handle comma decimal like 118,50 vs 1,180.50
    if (/^\d+,\d{2}$/.test(s)) {
        s = s.replace(',', '.');
    } else {
        s = s.replace(/,/g, '');
    }
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// ============================================================================
// GEMINI 2.5 FLASH VISION RECEIPT SCANNER (STRUCTURED JSON OUTPUT)
// ============================================================================
async function extractReceiptWithGemini({ base64DataUrl, apiKey, allowedLocations = ['Hermosillo', 'Chihuahua', 'Mexicali'] }) {
    const decoded = decodeBase64DataUrl(base64DataUrl);
    if (!decoded || !apiKey) return null;

    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const today = new Date().toISOString().split('T')[0];

    const prompt = [
        'Eres un auditor financiero experto en recibos de transporte en México (Uber, DiDi, inDrive, taxi).',
        'Analiza esta captura o recibo de viaje y devuelve EXCLUSIVAMENTE un objeto JSON válido con estas claves:',
        '{',
        '  "service": "uber" | "didi" | "indrive" | "otro",',
        '  "price": number | null (monto TOTAL FINAL pagado en MXN; ignora subtotales, tarifas estimadas o montos tachados),',
        `  "date": "YYYY-MM-DD" | null (fecha del viaje; si no aparece el año usa el más reciente respecto a ${today}),`,
        '  "time": "HH:MM" | null (hora en formato 24h),',
        `  "destination": ${JSON.stringify(allowedLocations)} | null (elige una sede si aparece la ciudad o calle reconocible en México, si no null),`,
        '  "receiptFolio": string | null (ID de viaje, folio o código único del recibo si es visible; si no null),',
        '  "notes": string | null (resumen breve de ruta o dirección principal, máx 80 caracteres),',
        '  "confidence": number (0.0 a 1.0)',
        '}',
        'No inventes valores. Si un dato no es legible o no aparece en la imagen, devuelve null.'
    ].join('\n');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9500);
    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
                contents: [{
                    parts: [
                        { text: prompt },
                        {
                            inline_data: {
                                mime_type: decoded.mimeType || 'image/jpeg',
                                data: decoded.base64
                            }
                        }
                    ]
                }],
                generationConfig: {
                    temperature: 0.1,
                    responseMimeType: 'application/json'
                }
            })
        });
        if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            throw new Error(`Gemini HTTP ${res.status}: ${errTxt.slice(0, 140)}`);
        }
        const json = await res.json();
        const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned);

        const svc = ['uber', 'didi', 'indrive', 'otro'].includes(String(parsed.service || '').toLowerCase())
            ? String(parsed.service).toLowerCase()
            : null;
        const priceNum = Number(parsed.price);
        const price = Number.isFinite(priceNum) && priceNum > 0 && priceNum < 50000
            ? Math.round(priceNum * 100) / 100
            : null;
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || '')) ? String(parsed.date) : null;
        const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(parsed.time || '')) ? String(parsed.time) : null;
        let origin = null;
        if (time) {
            const hr = Number(time.slice(0, 2));
            origin = hr < 14 ? 'entrance' : 'departure';
        }
        const destination = allowedLocations.includes(parsed.destination) ? parsed.destination : null;
        const receiptFolio = normalizeFolio(parsed.receiptFolio);
        const notes = parsed.notes ? String(parsed.notes).trim().slice(0, 120) : null;
        const confidence = Number.isFinite(Number(parsed.confidence))
            ? Math.max(0, Math.min(1, Number(parsed.confidence)))
            : 0.9;

        return {
            engine: 'gemini-flash',
            service: svc,
            price,
            date,
            time,
            origin,
            destination,
            receiptFolio,
            notes,
            confidence
        };
    } catch (err) {
        console.warn('[ReceiptIntel] Gemini extraction fallback:', err.message);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

module.exports = {
    DHASH_EXACT_MAX_DIST,
    DHASH_PROBABLE_MAX_DIST,
    computeSha256Buffer,
    computeSha256FromInput,
    normalizeDHash,
    hammingDistanceHex64,
    normalizeFolio,
    buildLogicalFingerprint,
    findDuplicateMatches,
    parseReceiptTextHeuristics,
    extractReceiptWithGemini
};
