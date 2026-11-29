const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { signUploadUrl } = require('./services/upload-sign');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const SECRET_KEY = crypto
    .createHash('sha256')
    .update(process.env.JWT_SECRET || 'egs-dev-secret-change-me')
    .digest();

function encryptSecret(plain) {
    if (!plain) return null;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', SECRET_KEY, iv);
    const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(payload) {
    if (!payload || typeof payload !== 'string') return '';
    try {
        const [ivHex, tagHex, dataHex] = payload.split(':');
        if (!ivHex || !tagHex || !dataHex) return '';
        const decipher = crypto.createDecipheriv('aes-256-gcm', SECRET_KEY, Buffer.from(ivHex, 'hex'));
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
        return dec.toString('utf8');
    } catch {
        return '';
    }
}

const DATA_DIR = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'egs_trips.db');
const db = new DatabaseSync(DB_PATH);

// Performance & integrity pragmas
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

// Initialize schema
db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        worker_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin', 'worker')),
        password_hash TEXT NOT NULL,
        password_enc TEXT DEFAULT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        token_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        worker_id TEXT NOT NULL,
        worker_name TEXT NOT NULL,
        date TEXT NOT NULL,
        service TEXT NOT NULL CHECK(service IN ('uber', 'didi', 'indrive', 'otro')),
        price REAL NOT NULL,
        reimbursed_amount REAL NOT NULL,
        cap_applied REAL NOT NULL,
        origin TEXT DEFAULT '',
        destination TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        screenshot_url TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
        reviewed_by TEXT DEFAULT NULL,
        reviewed_at TEXT DEFAULT NULL,
        rejection_reason TEXT DEFAULT NULL,
        created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_trips_worker_id ON trips(worker_id);
    CREATE INDEX IF NOT EXISTS idx_trips_date ON trips(date);
    CREATE INDEX IF NOT EXISTS idx_trips_status ON trips(status);

    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recovery_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        requested_identifier TEXT NOT NULL,
        matched_user_id INTEGER DEFAULT NULL,
        worker_id TEXT DEFAULT NULL,
        worker_name TEXT DEFAULT NULL,
        note TEXT DEFAULT '',
        code_hash TEXT DEFAULT NULL,
        code_expires_at TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'code_issued', 'completed', 'dismissed')),
        created_at TEXT NOT NULL,
        resolved_at TEXT DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_recovery_status ON recovery_requests(status);

    CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        actor_id TEXT DEFAULT '',
        actor_name TEXT DEFAULT '',
        actor_role TEXT DEFAULT '',
        action TEXT NOT NULL,
        entity TEXT DEFAULT '',
        entity_id TEXT DEFAULT NULL,
        detail TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);

    CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        worker_id TEXT NOT NULL,
        trip_id INTEGER DEFAULT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read_at TEXT DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notif_worker ON notifications(worker_id, read_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
        lock_key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER DEFAULT NULL,
        updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feedback_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER DEFAULT NULL,
        worker_id TEXT DEFAULT '',
        user_name TEXT DEFAULT '',
        user_role TEXT DEFAULT '',
        category TEXT NOT NULL DEFAULT 'bug' CHECK(category IN ('bug', 'suggestion', 'question')),
        message TEXT NOT NULL,
        page TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved')),
        created_at TEXT NOT NULL,
        resolved_at TEXT DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback_reports(status, created_at);

    CREATE TABLE IF NOT EXISTS client_errors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER DEFAULT NULL,
        worker_id TEXT DEFAULT '',
        page TEXT DEFAULT '',
        message TEXT NOT NULL,
        source TEXT DEFAULT '',
        stack TEXT DEFAULT '',
        user_agent TEXT DEFAULT '',
        created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_client_errors_at ON client_errors(created_at);

    CREATE TABLE IF NOT EXISTS closed_periods (
        month_key TEXT PRIMARY KEY,
        closed_by TEXT NOT NULL,
        closed_at TEXT NOT NULL,
        note TEXT DEFAULT '',
        snapshot_total REAL NOT NULL DEFAULT 0,
        snapshot_count INTEGER NOT NULL DEFAULT 0
    );
`);

// Safe migrations for existing databases
try { db.exec('ALTER TABLE users ADD COLUMN password_enc TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec("ALTER TABLE users ADD COLUMN clabe TEXT DEFAULT '';"); } catch { /* exists */ }
try { db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE users ADD COLUMN totp_secret TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN paid_at TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN paid_by TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec("ALTER TABLE trips ADD COLUMN payment_reference TEXT DEFAULT '';"); } catch { /* exists */ }

// Atomic DDL upgrade so existing DBs accept 'indrive' in trips.service CHECK constraint
(function migrateTripsServiceCheck() {
    const meta = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'trips'").get();
    if (!meta || !meta.sql || meta.sql.includes("'indrive'")) return;
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN');
    try {
        db.exec(`
            CREATE TABLE trips_migrated (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                worker_id TEXT NOT NULL,
                worker_name TEXT NOT NULL,
                date TEXT NOT NULL,
                service TEXT NOT NULL CHECK(service IN ('uber', 'didi', 'indrive', 'otro')),
                price REAL NOT NULL,
                reimbursed_amount REAL NOT NULL,
                cap_applied REAL NOT NULL,
                origin TEXT DEFAULT '',
                destination TEXT DEFAULT '',
                notes TEXT DEFAULT '',
                screenshot_url TEXT DEFAULT NULL,
                status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
                reviewed_by TEXT DEFAULT NULL,
                reviewed_at TEXT DEFAULT NULL,
                rejection_reason TEXT DEFAULT NULL,
                created_at TEXT NOT NULL,
                paid_at TEXT DEFAULT NULL,
                paid_by TEXT DEFAULT NULL,
                payment_reference TEXT DEFAULT ''
            );
            INSERT INTO trips_migrated (
                id, worker_id, worker_name, date, service, price, reimbursed_amount, cap_applied,
                origin, destination, notes, screenshot_url, status, reviewed_by, reviewed_at,
                rejection_reason, created_at, paid_at, paid_by, payment_reference
            )
            SELECT
                id, worker_id, worker_name, date, service, price, reimbursed_amount, cap_applied,
                origin, destination, notes, screenshot_url, status, reviewed_by, reviewed_at,
                rejection_reason, created_at, paid_at, paid_by, payment_reference
            FROM trips;
            DROP TABLE trips;
            ALTER TABLE trips_migrated RENAME TO trips;
            CREATE INDEX IF NOT EXISTS idx_trips_worker_id ON trips(worker_id);
            CREATE INDEX IF NOT EXISTS idx_trips_date ON trips(date);
            CREATE INDEX IF NOT EXISTS idx_trips_status ON trips(status);
        `);
        db.exec('COMMIT');
        console.log('[DB] Migración atómica trips.service (+inDrive) completada.');
    } catch (err) {
        db.exec('ROLLBACK');
        console.error('[DB] Error migrando trips.service:', err.message);
    } finally {
        db.exec('PRAGMA foreign_keys = ON;');
    }
})();

// Receipt intelligence & 3-layer anti-duplicate columns
try { db.exec('ALTER TABLE trips ADD COLUMN receipt_sha256 TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN receipt_dhash TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN receipt_folio TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN receipt_fingerprint TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN duplicate_of_id INTEGER DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN duplicate_reason TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN ocr_meta TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN policy_flags TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN trust_score INTEGER DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN trust_lane TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN trust_signals TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN auto_approved INTEGER NOT NULL DEFAULT 0;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN cfdi_uuid TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN cfdi_rfc_emisor TEXT DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN cfdi_total REAL DEFAULT NULL;'); } catch { /* exists */ }
try { db.exec('ALTER TABLE trips ADD COLUMN cfdi_verified INTEGER NOT NULL DEFAULT 0;'); } catch { /* exists */ }

try { db.exec('CREATE INDEX IF NOT EXISTS idx_trips_sha256 ON trips(receipt_sha256);'); } catch { /* exists */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_trips_dhash ON trips(receipt_dhash);'); } catch { /* exists */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_trips_fingerprint ON trips(receipt_fingerprint);'); } catch { /* exists */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_trips_folio ON trips(receipt_folio);'); } catch { /* exists */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_trips_cfdi_uuid ON trips(cfdi_uuid);'); } catch { /* exists */ }

function bumpUserTokenVersion(userId) {
    if (!userId) return 1;
    db.prepare('UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = ?').run(userId);
    const row = db.prepare('SELECT token_version FROM users WHERE id = ?').get(userId);
    return row ? Number(row.token_version || 1) : 1;
}

function getSetting(key, fallback = null) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : fallback;
}

function setSetting(key, value) {
    const now = new Date().toISOString();
    db.prepare(`
        INSERT INTO settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, String(value), now);
}

function getReimbursementCap() {
    const raw = getSetting('reimbursement_cap', process.env.DEFAULT_REIMBURSEMENT_CAP || '120');
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? num : 120;
}

function getLocations() {
    const raw = getSetting('locations', '["Hermosillo","Chihuahua","Mexicali"]');
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : ['Hermosillo', 'Chihuahua', 'Mexicali'];
    } catch {
        return ['Hermosillo', 'Chihuahua', 'Mexicali'];
    }
}

function formatTripRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        workerId: row.worker_id,
        workerName: row.worker_name,
        date: row.date,
        service: row.service,
        price: Number(row.price),
        reimbursedAmount: Number(row.reimbursed_amount),
        capApplied: Number(row.cap_applied),
        origin: row.origin || '',
        destination: row.destination || '',
        notes: row.notes || '',
        screenshot: signUploadUrl(row.screenshot_url),
        screenshotUrl: signUploadUrl(row.screenshot_url),
        status: row.status,
        reviewedBy: row.reviewed_by || null,
        reviewedAt: row.reviewed_at || null,
        rejectionReason: row.rejection_reason || null,
        paidAt: row.paid_at || null,
        paidBy: row.paid_by || null,
        paymentReference: row.payment_reference || '',
        receiptSha256: row.receipt_sha256 || null,
        receiptDhash: row.receipt_dhash || null,
        receiptFolio: row.receipt_folio || null,
        duplicateOfId: row.duplicate_of_id ? Number(row.duplicate_of_id) : null,
        duplicateReason: row.duplicate_reason || null,
        policyFlags: row.policy_flags ? (() => { try { return JSON.parse(row.policy_flags); } catch { return []; } })() : [],
        ocrMeta: row.ocr_meta ? (() => { try { return JSON.parse(row.ocr_meta); } catch { return null; } })() : null,
        trustScore: row.trust_score !== null && row.trust_score !== undefined ? Number(row.trust_score) : null,
        trustLane: row.trust_lane || null,
        trustSignals: row.trust_signals ? (() => { try { return JSON.parse(row.trust_signals); } catch { return []; } })() : [],
        autoApproved: !!row.auto_approved,
        cfdiUuid: row.cfdi_uuid || null,
        cfdiRfcEmisor: row.cfdi_rfc_emisor || null,
        cfdiTotal: row.cfdi_total !== null && row.cfdi_total !== undefined ? Number(row.cfdi_total) : null,
        cfdiVerified: !!row.cfdi_verified,
        createdAt: row.created_at
    };
}

function getGeminiApiKey() {
    const envKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (envKey) return envKey;
    const stored = getSetting('gemini_api_key', '');
    if (!stored) return '';
    return decryptSecret(stored) || '';
}

function setGeminiApiKey(rawKey) {
    const clean = String(rawKey || '').trim();
    if (!clean) {
        db.prepare("DELETE FROM settings WHERE key = 'gemini_api_key'").run();
        return;
    }
    setSetting('gemini_api_key', encryptSecret(clean));
}

const CLABE_ENC_KEY = crypto.createHash('sha256').update(`egs-clabe-v1:${process.env.JWT_SECRET || 'egs-dev-secret-change-me'}`).digest();

const CLABE_BANKS = {
    '002': 'Citibanamex', '012': 'BBVA', '014': 'Santander', '019': 'Banjercito',
    '021': 'HSBC', '030': 'BanBajío', '036': 'Inbursa', '042': 'Mifel',
    '044': 'Scotiabank', '058': 'Banregio', '059': 'Invex', '060': 'Banca Mifel',
    '062': 'Afirme', '072': 'Banorte', '127': 'Banco Azteca', '128': 'Autofin',
    '130': 'Compartamos', '137': 'BanCoppel', '140': 'Consubanco',
    '166': 'Banco del Bienestar', '638': 'Nu México', '646': 'STP',
    '659': 'Klar', '722': 'Mercado Pago W', '728': 'Spin by OXXO'
};

function getClabeBankName(clabe) {
    const clean = String(clabe || '').replace(/\D/g, '');
    if (clean.length < 3) return '';
    return CLABE_BANKS[clean.slice(0, 3)] || 'Banco en México';
}

function validateClabeCheckDigit(clabe18) {
    const weights = [3, 7, 1];
    let sum = 0;
    for (let i = 0; i < 17; i++) {
        sum += (Number(clabe18[i]) * weights[i % 3]) % 10;
    }
    const expected = (10 - (sum % 10)) % 10;
    return expected === Number(clabe18[17]);
}

function normalizeClabe(raw) {
    const cleaned = String(raw ?? '').replace(/[\s-]+/g, '').trim();
    if (!cleaned) return { ok: true, value: '', bank: '' };
    if (!/^\d{18}$/.test(cleaned)) {
        return { ok: false, error: 'La CLABE interbancaria debe tener exactamente 18 dígitos numéricos' };
    }
    if (!validateClabeCheckDigit(cleaned)) {
        return { ok: false, error: 'La CLABE no es válida (el dígito verificador Banxico no coincide; revisa los 18 dígitos)' };
    }
    return { ok: true, value: cleaned, bank: getClabeBankName(cleaned) };
}

function encryptClabe(plain) {
    if (!plain) return '';
    if (String(plain).startsWith('enc:v1:')) return String(plain);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', CLABE_ENC_KEY, iv);
    const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptClabe(stored) {
    if (!stored) return '';
    const s = String(stored);
    if (!s.startsWith('enc:v1:')) return s;
    const parts = s.split(':');
    if (parts.length !== 5) return '';
    try {
        const iv = Buffer.from(parts[2], 'hex');
        const tag = Buffer.from(parts[3], 'hex');
        const data = Buffer.from(parts[4], 'hex');
        const decipher = crypto.createDecipheriv('aes-256-gcm', CLABE_ENC_KEY, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
        return '';
    }
}

function isMonthClosed(dateOrMonth) {
    const mk = String(dateOrMonth || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mk)) return null;
    return db.prepare('SELECT * FROM closed_periods WHERE month_key = ?').get(mk) || null;
}

function getClosedPeriods() {
    return db.prepare('SELECT * FROM closed_periods ORDER BY month_key DESC').all().map(r => ({
        monthKey: r.month_key,
        closedBy: r.closed_by,
        closedAt: r.closed_at,
        note: r.note || '',
        snapshotTotal: Number(r.snapshot_total || 0),
        snapshotCount: Number(r.snapshot_count || 0)
    }));
}

function seedInitialData() {
    const now = new Date().toISOString();

    // Seed default settings
    if (getSetting('reimbursement_cap') === null) {
        setSetting('reimbursement_cap', process.env.DEFAULT_REIMBURSEMENT_CAP || '120');
    }
    if (getSetting('locations') === null) {
        setSetting('locations', JSON.stringify(['Hermosillo', 'Chihuahua', 'Mexicali']));
    } else {
        const currentLocs = getLocations();
        if (!currentLocs.includes('Mexicali')) {
            setSetting('locations', JSON.stringify([...currentLocs, 'Mexicali']));
        }
    }

    // Seed default admin if missing
    const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin'").get();
    if (!existingAdmin) {
        const adminPin = process.env.DEFAULT_ADMIN_PIN || '1234';
        const hash = bcrypt.hashSync(adminPin, 10);
        db.prepare(`
            INSERT INTO users (worker_id, name, role, password_hash, active, created_at)
            VALUES (?, ?, 'admin', ?, 1, ?)
        `).run('ADMIN', 'Administrador EGS', hash, now);
    }

    // Seed demo workers & trips if empty
    const workerCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'worker'").get().c;
    if (workerCount === 0) {
        const defaultPassHash = bcrypt.hashSync('pass123', 10);
        const defaultPassEnc = encryptSecret('pass123');
        const demoWorkers = [
            { workerId: 'EMP-001', name: 'Carlos López', clabe: '012180001234567899' },
            { workerId: 'EMP-002', name: 'María García', clabe: '072760004567890124' },
            { workerId: 'EMP-003', name: 'Roberto Hernández', clabe: '014760002345678900' },
            { workerId: 'EMP-004', name: 'Ana Martínez', clabe: '638180000123456784' },
            { workerId: 'EMP-005', name: 'Jorge Ramírez', clabe: '' },
            { workerId: 'EMP-006', name: 'Laura Sánchez', clabe: '' }
        ];
        const insertWorker = db.prepare(`
            INSERT INTO users (worker_id, name, role, clabe, password_hash, password_enc, active, created_at)
            VALUES (?, ?, 'worker', ?, ?, ?, 1, ?)
        `);
        for (const w of demoWorkers) {
            insertWorker.run(w.workerId, w.name, encryptClabe(w.clabe || ''), defaultPassHash, defaultPassEnc, now);
        }

        const cap = getReimbursementCap();
        const insertTrip = db.prepare(`
            INSERT INTO trips (
                worker_id, worker_name, date, service, price, reimbursed_amount, cap_applied,
                origin, destination, notes, screenshot_url, status, reviewed_by, reviewed_at, rejection_reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
        `);

        const today = new Date();
        const daysAgo = (n) => {
            const d = new Date(today);
            d.setDate(d.getDate() - n);
            return d.toISOString().split('T')[0];
        };

        const sampleTrips = [
            { w: demoWorkers[0], d: 0, s: 'uber', p: 148.50, o: 'entrance', dest: 'Hermosillo', n: 'Turno matutino', st: 'pending' },
            { w: demoWorkers[1], d: 0, s: 'didi', p: 96.00, o: 'departure', dest: 'Hermosillo', n: 'Salida cierre de jornada', st: 'pending' },
            { w: demoWorkers[2], d: 1, s: 'uber', p: 185.00, o: 'entrance', dest: 'Chihuahua', n: 'Tarifa dinámica por lluvia', st: 'pending' },
            { w: demoWorkers[0], d: 1, s: 'didi', p: 112.00, o: 'departure', dest: 'Hermosillo', n: 'Regreso a domicilio', st: 'approved' },
            { w: demoWorkers[3], d: 2, s: 'uber', p: 164.00, o: 'entrance', dest: 'Chihuahua', n: 'Visita técnica', st: 'approved' },
            { w: demoWorkers[4], d: 2, s: 'otro', p: 90.00, o: 'departure', dest: 'Hermosillo', n: 'Taxi ejecutivo', st: 'approved' },
            { w: demoWorkers[5], d: 3, s: 'uber', p: 240.00, o: 'entrance', dest: 'Chihuahua', n: 'Sin comprobante claro', st: 'rejected', reason: 'Falta captura legible del monto total' },
            { w: demoWorkers[1], d: 4, s: 'didi', p: 105.00, o: 'entrance', dest: 'Hermosillo', n: 'Entrada oficina', st: 'approved' },
            { w: demoWorkers[2], d: 5, s: 'uber', p: 138.00, o: 'departure', dest: 'Chihuahua', n: 'Salida tarde', st: 'approved' },
            { w: demoWorkers[3], d: 6, s: 'didi', p: 88.50, o: 'entrance', dest: 'Hermosillo', n: 'Junta con cliente', st: 'approved' }
        ];

        for (const t of sampleTrips) {
            const reimb = Math.min(t.p, cap);
            const reviewedBy = t.st === 'pending' ? null : 'Administrador EGS';
            const reviewedAt = t.st === 'pending' ? null : now;
            insertTrip.run(
                t.w.workerId, t.w.name, daysAgo(t.d), t.s, t.p, reimb, cap,
                t.o, t.dest, t.n, t.st, reviewedBy, reviewedAt, t.reason || null, now
            );
        }
        console.log('[DB] Datos iniciales (Admin + 6 trabajadores + 10 viajes) creados.');
    }

    // Backfill password_enc for existing demo workers created before migration
    const missingEnc = db.prepare("SELECT id, password_hash FROM users WHERE role = 'worker' AND password_enc IS NULL").all();
    for (const row of missingEnc) {
        if (bcrypt.compareSync('pass123', row.password_hash)) {
            db.prepare('UPDATE users SET password_enc = ? WHERE id = ?').run(encryptSecret('pass123'), row.id);
        }
    }
}

seedInitialData();

module.exports = {
    db,
    DB_PATH,
    DATA_DIR,
    getSetting,
    setSetting,
    getReimbursementCap,
    getLocations,
    formatTripRow,
    encryptSecret,
    decryptSecret,
    normalizeClabe,
    getClabeBankName,
    encryptClabe,
    decryptClabe,
    isMonthClosed,
    getClosedPeriods,
    getGeminiApiKey,
    setGeminiApiKey,
    bumpUserTokenVersion
};
