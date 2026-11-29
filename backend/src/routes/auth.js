const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, encryptSecret, normalizeClabe, getClabeBankName, encryptClabe, decryptClabe, bumpUserTokenVersion } = require('../db');
const { signToken, signChallenge, verifyChallenge, requireAuth, requireAdmin } = require('../middleware/auth');
const { logAudit } = require('../services/audit');
const totp = require('../services/totp');
const { decryptSecret } = require('../db');

const router = express.Router();

// Si el administrador tiene 2FA activo, devuelve un reto en lugar del token.
function twoFactorGate(res, user) {
    if (user && user.role === 'admin' && user.totp_enabled) {
        res.json({ twofaRequired: true, challenge: signChallenge(user) });
        return true;
    }
    return false;
}

// ========== BRUTE-FORCE PROTECTION (SQLite persistente, por cuenta + ventana 15 min) ==========
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

function getLockoutKey(arg1, arg2) {
    const id = arg2 !== undefined ? arg2 : arg1;
    return `login:${String(id || '').trim().toUpperCase()}`;
}

function checkLockout(key) {
    const row = db.prepare('SELECT attempts, locked_until FROM login_attempts WHERE lock_key = ?').get(key);
    if (!row) return null;
    const now = Date.now();
    if (row.locked_until && now < row.locked_until) {
        return Math.max(1, Math.ceil((row.locked_until - now) / 60000));
    }
    if (row.locked_until && now >= row.locked_until) {
        db.prepare('DELETE FROM login_attempts WHERE lock_key = ?').run(key);
    }
    return null;
}

function recordFailure(key, maxAttempts = MAX_FAILED_ATTEMPTS, lockMs = LOCKOUT_MS, windowMs = ATTEMPT_WINDOW_MS) {
    const now = Date.now();
    const row = db.prepare('SELECT attempts, updated_at FROM login_attempts WHERE lock_key = ?').get(key);
    const isExpired = row && row.updated_at && (now - row.updated_at > windowMs);
    const next = (!row || isExpired) ? 1 : (Number(row.attempts) || 0) + 1;
    const lockedUntil = next >= maxAttempts ? now + lockMs : null;
    db.prepare(`
        INSERT INTO login_attempts (lock_key, attempts, locked_until, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(lock_key) DO UPDATE SET attempts = excluded.attempts, locked_until = excluded.locked_until, updated_at = excluded.updated_at
    `).run(key, next, lockedUntil, now);
    if (Math.random() < 0.05) {
        db.prepare('DELETE FROM login_attempts WHERE updated_at < ?').run(now - 24 * 60 * 60 * 1000);
    }
    return Math.max(0, maxAttempts - next);
}

function clearLockout(key) {
    db.prepare('DELETE FROM login_attempts WHERE lock_key = ?').run(key);
}

function clearFailuresForIdentifier(identifier) {
    const key = getLockoutKey(identifier);
    db.prepare('DELETE FROM login_attempts WHERE lock_key = ? OR lock_key LIKE ?').run(key, `${key}::%`);
}

function hashRecoveryCode(code) {
    const clean = String(code || '').replace(/[^0-9]/g, '');
    return crypto.createHash('sha256').update(`egs-otp:${clean}`).digest('hex');
}

function generateSixDigitCode() {
    const raw = String(crypto.randomInt(100000, 1000000));
    return { raw, formatted: `${raw.slice(0, 3)}-${raw.slice(3)}` };
}

// ========== LOGIN (Unified Intelligent Login) ==========
// POST /api/auth/login
router.post('/login', (req, res) => {
    const { role, pin, workerId, identifier, password } = req.body || {};
    const rawId = String(identifier || workerId || '').trim();
    const rawSecret = password !== undefined && password !== '' ? String(password) : (pin !== undefined ? String(pin) : '');

    if ((role === 'admin' || (!rawId && pin)) && !rawId) {
        if (!pin) {
            return res.status(400).json({ error: 'Ingresa el PIN de administrador' });
        }
        const lockKey = getLockoutKey(req, 'ADMIN');
        const minsLeft = checkLockout(lockKey);
        if (minsLeft) {
            return res.status(429).json({
                error: `Demasiados intentos fallidos. Intenta nuevamente en ${minsLeft} min.`
            });
        }

        const admin = db.prepare("SELECT * FROM users WHERE role = 'admin' AND active = 1 LIMIT 1").get();
        if (!admin || !bcrypt.compareSync(String(pin), admin.password_hash)) {
            const left = recordFailure(lockKey);
            logAudit(req, 'auth.login_failed', { entity: 'auth', entityId: 'ADMIN', detail: 'Intento fallido de acceso a ADMIN', actor: { workerId: 'ADMIN', name: 'Intento fallido', role: 'admin' } });
            return res.status(401).json({
                error: left > 0
                    ? `PIN incorrecto (${left} intento${left !== 1 ? 's' : ''} restante${left !== 1 ? 's' : ''})`
                    : 'Cuenta bloqueada temporalmente por 10 minutos por seguridad.'
            });
        }
        clearLockout(lockKey);
        if (twoFactorGate(res, admin)) return;
        const token = signToken(admin);
        return res.json({
            token,
            user: {
                id: admin.id,
                workerId: admin.worker_id,
                name: admin.name,
                role: admin.role
            }
        });
    }

    if (!rawId || !rawSecret) {
        return res.status(400).json({ error: 'Ingresa tu número de cuenta y contraseña' });
    }

    const cleanId = rawId.toUpperCase() === 'ADMINISTRADOR' ? 'ADMIN' : rawId;
    const lockKey = getLockoutKey(req, cleanId);
    const minsLeft = checkLockout(lockKey);
    if (minsLeft) {
        return res.status(429).json({
            error: `Acceso bloqueado temporalmente (${minsLeft} min). Puedes usar "¿Olvidaste tu número de cuenta o contraseña?" para recuperarlo.`
        });
    }

    const user = db.prepare('SELECT * FROM users WHERE UPPER(worker_id) = UPPER(?) AND active = 1').get(cleanId);
    if (!user || !bcrypt.compareSync(rawSecret, user.password_hash)) {
        const left = recordFailure(lockKey);
        logAudit(req, 'auth.login_failed', { entity: 'auth', entityId: cleanId.slice(0, 32), detail: `Acceso rechazado para "${cleanId.slice(0, 32)}"`, actor: { workerId: cleanId.slice(0, 32), name: 'Intento fallido', role: '' } });
        return res.status(401).json({
            error: left > 0
                ? `Número de cuenta o contraseña incorrectos (${left} intento${left !== 1 ? 's' : ''} restante${left !== 1 ? 's' : ''})`
                : 'Acceso bloqueado por 10 minutos. Solicita un código de recuperación al administrador.'
        });
    }

    clearLockout(lockKey);
    if (twoFactorGate(res, user)) return;
    const token = signToken(user);
    const plainClabe = decryptClabe(user.clabe);
    return res.json({
        token,
        user: {
            id: user.id,
            workerId: user.worker_id,
            name: user.name,
            role: user.role,
            clabe: plainClabe,
            clabeBank: getClabeBankName(plainClabe)
        }
    });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
    const user = db.prepare('SELECT id, worker_id, name, role, clabe, active, created_at FROM users WHERE id = ?').get(req.user.id);
    if (!user || !user.active) {
        return res.status(401).json({ error: 'Usuario no disponible' });
    }
    const plainClabe = decryptClabe(user.clabe);
    res.json({
        user: {
            id: user.id,
            workerId: user.worker_id,
            name: user.name,
            role: user.role,
            clabe: plainClabe,
            clabeBank: getClabeBankName(plainClabe),
            createdAt: user.created_at
        }
    });
});

// PUT /api/auth/profile — Colaborador actualiza su CLABE SPEI (validada Banxico y cifrada AES-256)
router.put('/profile', requireAuth, (req, res) => {
    const current = db.prepare('SELECT clabe FROM users WHERE id = ?').get(req.user.id);
    if (!current) return res.status(404).json({ error: 'Usuario no encontrado' });

    let clabe = decryptClabe(current.clabe);
    if (req.body?.clabe !== undefined) {
        const parsed = normalizeClabe(req.body.clabe);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        clabe = parsed.value;
    }

    db.prepare('UPDATE users SET clabe = ? WHERE id = ?').run(encryptClabe(clabe), req.user.id);
    const clabeBank = getClabeBankName(clabe);
    res.json({ clabe, clabeBank, user: { clabe, clabeBank }, message: 'Datos actualizados correctamente' });
});

// PUT /api/auth/admin-pin
router.put('/admin-pin', requireAuth, requireAdmin, (req, res) => {
    const { currentPin, newPin } = req.body || {};
    if (!currentPin || !newPin || String(newPin).trim().length < 4) {
        return res.status(400).json({ error: 'El nuevo PIN debe tener al menos 4 caracteres' });
    }

    const admin = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!admin || !bcrypt.compareSync(String(currentPin), admin.password_hash)) {
        return res.status(401).json({ error: 'El PIN actual es incorrecto' });
    }

    const hash = bcrypt.hashSync(String(newPin).trim(), 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, admin.id);
    const nextVersion = bumpUserTokenVersion(admin.id);
    const token = signToken({ ...admin, token_version: nextVersion });
    res.json({ token, message: 'PIN de administrador actualizado correctamente' });
});

// ========== 2FA TOTP (Administrador) ==========
// POST /api/auth/login/2fa — segundo paso del login con código de la app autenticadora
router.post('/login/2fa', (req, res) => {
    const decoded = verifyChallenge(String(req.body?.challenge || ''));
    if (!decoded) return res.status(401).json({ error: 'El reto de verificación expiró. Inicia sesión de nuevo.' });

    const lockKey = `2fa:${decoded.id}`;
    const minsLeft = checkLockout(lockKey);
    if (minsLeft) return res.status(429).json({ error: `Demasiados intentos. Intenta en ${minsLeft} min.` });

    const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(decoded.id);
    if (!user || !user.totp_enabled || !totp.verifyToken(decryptSecret(user.totp_secret), req.body?.code)) {
        const left = recordFailure(lockKey);
        logAudit(req, 'auth.2fa_failed', { entity: 'auth', entityId: user ? user.worker_id : decoded.id, detail: 'Código 2FA incorrecto', actor: { workerId: user?.worker_id || '', name: 'Intento 2FA fallido', role: 'admin' } });
        return res.status(401).json({ error: left > 0 ? `Código incorrecto (${left} intento${left !== 1 ? 's' : ''} restante${left !== 1 ? 's' : ''})` : 'Bloqueado 10 minutos por seguridad.' });
    }
    clearLockout(lockKey);
    return res.json({
        token: signToken(user),
        user: { id: user.id, workerId: user.worker_id, name: user.name, role: user.role }
    });
});

// GET /api/auth/2fa/status
router.get('/2fa/status', requireAuth, requireAdmin, (req, res) => {
    const u = db.prepare('SELECT totp_enabled FROM users WHERE id = ?').get(req.user.id);
    res.json({ enabled: !!(u && u.totp_enabled) });
});

// POST /api/auth/2fa/setup — genera secreto pendiente (no activa hasta confirmar un código válido)
router.post('/2fa/setup', requireAuth, requireAdmin, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (u.totp_enabled) return res.status(400).json({ error: 'El 2FA ya está activo. Desactívalo primero para regenerarlo.' });
    const secret = totp.generateSecret();
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(encryptSecret(secret), u.id);
    res.json({ secret, otpauthUri: totp.otpauthUri(secret, u.worker_id) });
});

// POST /api/auth/2fa/enable { code }
router.post('/2fa/enable', requireAuth, requireAdmin, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!u.totp_secret) return res.status(400).json({ error: 'Primero genera el secreto 2FA.' });
    if (!totp.verifyToken(decryptSecret(u.totp_secret), req.body?.code)) {
        return res.status(400).json({ error: 'Código incorrecto. Revisa la hora de tu teléfono e intenta de nuevo.' });
    }
    db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(u.id);
    logAudit(req, 'auth.2fa_enabled', { entity: 'auth', entityId: u.worker_id, detail: '2FA TOTP activado para el administrador' });
    res.json({ enabled: true });
});

// POST /api/auth/2fa/disable { code }
router.post('/2fa/disable', requireAuth, requireAdmin, (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!u.totp_enabled || !totp.verifyToken(decryptSecret(u.totp_secret), req.body?.code)) {
        return res.status(400).json({ error: 'Código incorrecto.' });
    }
    db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(u.id);
    logAudit(req, 'auth.2fa_disabled', { entity: 'auth', entityId: u.worker_id, detail: '2FA TOTP desactivado' });
    res.json({ enabled: false });
});

// PUT /api/auth/change-password (Self-service for authenticated workers)
router.put('/change-password', requireAuth, (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).trim().length < 6) {
        return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user || !bcrypt.compareSync(String(currentPassword), user.password_hash)) {
        return res.status(401).json({ error: 'Tu contraseña actual es incorrecta' });
    }

    const cleanNew = String(newPassword).trim();
    db.prepare('UPDATE users SET password_hash = ?, password_enc = ? WHERE id = ?')
        .run(bcrypt.hashSync(cleanNew, 10), encryptSecret(cleanNew), user.id);
    const nextVersion = bumpUserTokenVersion(user.id);
    const token = signToken({ ...user, token_version: nextVersion });

    res.json({ token, message: 'Contraseña actualizada correctamente' });
});

// ========== SECURE RECOVERY WORKFLOW (6-DIGIT 15-MIN OTP) ==========

// POST /api/auth/recovery/request (Public — agent requests help for forgotten ID or password)
router.post('/recovery/request', (req, res) => {
    const identifier = String(req.body?.identifier || '').trim();
    const note = String(req.body?.note || '').trim().slice(0, 180);

    if (identifier.length < 2) {
        return res.status(400).json({ error: 'Escribe tu nombre completo o ID de trabajador' });
    }

    // Internal lookup (never leaked to caller to prevent user enumeration)
    let matched = db.prepare("SELECT * FROM users WHERE role = 'worker' AND active = 1 AND UPPER(worker_id) = UPPER(?)").get(identifier);
    if (!matched) {
        matched = db.prepare("SELECT * FROM users WHERE role = 'worker' AND active = 1 AND LOWER(name) LIKE LOWER(?) LIMIT 1").get(`%${identifier}%`);
    }

    const now = new Date().toISOString();
    db.prepare(`
        INSERT INTO recovery_requests (requested_identifier, matched_user_id, worker_id, worker_name, note, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'pending', ?)
    `).run(
        identifier,
        matched ? matched.id : null,
        matched ? matched.worker_id : null,
        matched ? matched.name : null,
        note,
        now
    );

    res.status(201).json({
        message: 'Solicitud enviada al administrador. Una vez validada tu identidad, te entregará un código temporal de 6 dígitos (válido por 15 minutos).'
    });
});

// POST /api/auth/recovery/verify (Public — agent enters 6-digit OTP + new password)
router.post('/recovery/verify', (req, res) => {
    const rawCode = String(req.body?.code || '').replace(/[^0-9]/g, '');
    const newPassword = String(req.body?.newPassword || '').trim();

    if (rawCode.length !== 6) {
        return res.status(400).json({ error: 'Ingresa el código temporal de 6 dígitos' });
    }
    if (newPassword.length < 6) {
        return res.status(400).json({ error: 'Tu nueva contraseña debe tener al menos 6 caracteres' });
    }

    const hash = hashRecoveryCode(rawCode);
    const nowIso = new Date().toISOString();
    const rec = db.prepare(`
        SELECT * FROM recovery_requests
        WHERE status = 'code_issued' AND code_hash = ? AND code_expires_at > ?
        ORDER BY id DESC LIMIT 1
    `).get(hash, nowIso);

    if (!rec || !rec.matched_user_id) {
        return res.status(400).json({ error: 'Código inválido o expirado. Solicita uno nuevo al administrador.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(rec.matched_user_id);
    if (!user) {
        return res.status(404).json({ error: 'Perfil de trabajador no activo' });
    }

    // Update password, revoke prior sessions, clear lockouts, mark OTP as consumed
    db.prepare('UPDATE users SET password_hash = ?, password_enc = ? WHERE id = ?')
        .run(bcrypt.hashSync(newPassword, 10), encryptSecret(newPassword), user.id);

    const nextVersion = bumpUserTokenVersion(user.id);

    db.prepare("UPDATE recovery_requests SET status = 'completed', code_hash = NULL, resolved_at = ? WHERE id = ?")
        .run(nowIso, rec.id);

    clearFailuresForIdentifier(user.worker_id);

    const token = signToken({ ...user, token_version: nextVersion });
    res.json({
        token,
        user: {
            id: user.id,
            workerId: user.worker_id,
            name: user.name,
            role: user.role
        },
        message: `Contraseña restablecida. Tu ID de trabajador es ${user.worker_id}.`
    });
});

// GET /api/auth/recovery/requests (Admin only)
router.get('/recovery/requests', requireAuth, requireAdmin, (_req, res) => {
    const rows = db.prepare(`
        SELECT id, requested_identifier, matched_user_id, worker_id, worker_name, note, status, code_expires_at, created_at
        FROM recovery_requests
        WHERE status IN ('pending', 'code_issued')
        ORDER BY id DESC
        LIMIT 30
    `).all();

    const nowIso = new Date().toISOString();
    res.json({
        requests: rows.map(r => ({
            id: r.id,
            requestedIdentifier: r.requested_identifier,
            matchedUserId: r.matched_user_id,
            workerId: r.worker_id,
            workerName: r.worker_name,
            note: r.note || '',
            status: r.status,
            expired: !!(r.code_expires_at && r.code_expires_at <= nowIso),
            codeExpiresAt: r.code_expires_at,
            createdAt: r.created_at
        }))
    });
});

// POST /api/auth/recovery/requests/:id/issue-code (Admin approves a request and gets 6-digit OTP)
router.post('/recovery/requests/:id/issue-code', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const rec = db.prepare('SELECT * FROM recovery_requests WHERE id = ?').get(id);
    if (!rec) return res.status(404).json({ error: 'Solicitud no encontrada' });

    let user = rec.matched_user_id
        ? db.prepare('SELECT * FROM users WHERE id = ?').get(rec.matched_user_id)
        : null;

    if (!user && req.body?.workerId) {
        user = db.prepare("SELECT * FROM users WHERE role = 'worker' AND UPPER(worker_id) = UPPER(?)").get(String(req.body.workerId).trim());
    }

    if (!user) {
        return res.status(400).json({ error: 'No se encontró un perfil coincidente. Selecciona el trabajador manualmente.' });
    }

    const { raw, formatted } = generateSixDigitCode();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare(`
        UPDATE recovery_requests
        SET matched_user_id = ?, worker_id = ?, worker_name = ?, code_hash = ?, code_expires_at = ?, status = 'code_issued'
        WHERE id = ?
    `).run(user.id, user.worker_id, user.name, hashRecoveryCode(raw), expiresAt, id);

    clearFailuresForIdentifier(user.worker_id);

    res.json({
        code: formatted,
        rawCode: raw,
        expiresAt,
        workerId: user.worker_id,
        workerName: user.name
    });
});

// POST /api/auth/recovery/issue-direct/:workerId (Admin generates 15-min OTP directly from profile)
router.post('/recovery/issue-direct/:workerId', requireAuth, requireAdmin, (req, res) => {
    const workerId = String(req.params.workerId || '').trim();
    const user = db.prepare("SELECT * FROM users WHERE role = 'worker' AND UPPER(worker_id) = UPPER(?)").get(workerId);
    if (!user) return res.status(404).json({ error: 'Trabajador no encontrado' });

    const { raw, formatted } = generateSixDigitCode();
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare(`
        INSERT INTO recovery_requests (requested_identifier, matched_user_id, worker_id, worker_name, note, code_hash, code_expires_at, status, created_at)
        VALUES (?, ?, ?, ?, 'Generado directamente por administrador', ?, ?, 'code_issued', ?)
    `).run(user.worker_id, user.id, user.worker_id, user.name, hashRecoveryCode(raw), expiresAt, nowIso);

    clearFailuresForIdentifier(user.worker_id);

    res.json({
        code: formatted,
        rawCode: raw,
        expiresAt,
        workerId: user.worker_id,
        workerName: user.name
    });
});

// DELETE /api/auth/recovery/requests/:id (Admin dismisses request)
router.delete('/recovery/requests/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    db.prepare("UPDATE recovery_requests SET status = 'dismissed', resolved_at = ? WHERE id = ?")
        .run(new Date().toISOString(), id);
    res.json({ dismissed: true });
});

module.exports = router;
