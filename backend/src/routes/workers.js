const express = require('express');
const bcrypt = require('bcryptjs');
const { db, encryptSecret, decryptSecret, normalizeClabe, getClabeBankName, encryptClabe, decryptClabe } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { logAudit } = require('../services/audit');

const router = express.Router();

function computeNextWorkerId() {
    const totalWorkers = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'worker'").get().c;
    let nextNum = totalWorkers + 1;
    let candidate = `EMP-${String(nextNum).padStart(3, '0')}`;
    while (db.prepare('SELECT id FROM users WHERE UPPER(worker_id) = UPPER(?)').get(candidate)) {
        nextNum += 1;
        candidate = `EMP-${String(nextNum).padStart(3, '0')}`;
    }
    return { nextWorkerId: candidate, totalWorkers };
}

// GET /api/workers/next-id (Admin only)
router.get('/next-id', requireAuth, requireAdmin, (_req, res) => {
    res.json(computeNextWorkerId());
});

// GET /api/workers (Admin only)
router.get('/', requireAuth, requireAdmin, (_req, res) => {
    const workers = db.prepare(`
        SELECT id, worker_id, name, role, clabe, password_enc, active, created_at
        FROM users
        WHERE role = 'worker'
        ORDER BY name ASC
    `).all();

    res.json({
        workers: workers.map(w => {
            const plainClabe = decryptClabe(w.clabe);
            return {
                id: w.id,
                workerId: w.worker_id,
                name: w.name,
                role: w.role,
                clabe: plainClabe,
                clabeBank: getClabeBankName(plainClabe),
                password: decryptSecret(w.password_enc),
                active: !!w.active,
                createdAt: w.created_at
            };
        })
    });
});

// POST /api/workers (Admin only — supports automatic sequential workerId + firstName/lastName)
router.post('/', requireAuth, requireAdmin, (req, res) => {
    const body = req.body || {};
    const firstName = String(body.firstName || '').trim();
    const lastName = String(body.lastName || '').trim();
    const combinedName = [firstName, lastName].filter(Boolean).join(' ') || String(body.name || '').trim();
    const password = String(body.password || '');

    if (!combinedName || !password) {
        return res.status(400).json({ error: 'Nombre, apellido y contraseña son obligatorios' });
    }
    if (password.length < 4) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres' });
    }

    const requestedId = String(body.workerId || '').trim();
    const cleanId = requestedId || computeNextWorkerId().nextWorkerId;

    const exists = db.prepare('SELECT id FROM users WHERE UPPER(worker_id) = UPPER(?)').get(cleanId);
    if (exists) {
        return res.status(409).json({ error: 'Ya existe un trabajador con este ID' });
    }

    const hash = bcrypt.hashSync(password, 10);
    const enc = encryptSecret(password);
    const now = new Date().toISOString();
    const result = db.prepare(`
        INSERT INTO users (worker_id, name, role, password_hash, password_enc, active, created_at)
        VALUES (?, ?, 'worker', ?, ?, 1, ?)
    `).run(cleanId, combinedName, hash, enc, now);

    res.status(201).json({
        worker: {
            id: Number(result.lastInsertRowid),
            workerId: cleanId,
            name: combinedName,
            role: 'worker',
            password,
            active: true,
            createdAt: now
        }
    });
});

// PUT /api/workers/:id (Admin only)
router.put('/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const worker = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'worker'").get(id);
    if (!worker) {
        return res.status(404).json({ error: 'Trabajador no encontrado' });
    }

    const name = req.body.name ? String(req.body.name).trim() : worker.name;
    const prevClabe = decryptClabe(worker.clabe);
    let clabe = prevClabe;
    if (req.body.clabe !== undefined) {
        const parsedClabe = normalizeClabe(req.body.clabe);
        if (!parsedClabe.ok) {
            return res.status(400).json({ error: parsedClabe.error });
        }
        clabe = parsedClabe.value;
    }
    const active = typeof req.body.active === 'boolean' ? (req.body.active ? 1 : 0) : worker.active;
    const hasNewPass = !!(req.body.password && String(req.body.password).trim());
    const passwordHash = hasNewPass ? bcrypt.hashSync(String(req.body.password), 10) : worker.password_hash;
    const passwordEnc = hasNewPass ? encryptSecret(String(req.body.password)) : worker.password_enc;

    db.prepare('UPDATE users SET name = ?, clabe = ?, active = ?, password_hash = ?, password_enc = ? WHERE id = ?')
        .run(name, encryptClabe(clabe), active, passwordHash, passwordEnc, id);

    if (name !== worker.name) {
        db.prepare('UPDATE trips SET worker_name = ? WHERE worker_id = ?').run(name, worker.worker_id);
    }

    const changes = [];
    if (name !== worker.name) changes.push(`nombre "${worker.name}"→"${name}"`);
    if (clabe !== prevClabe) changes.push(clabe ? `CLABE ${getClabeBankName(clabe)} ****${clabe.slice(-4)}` : 'CLABE eliminada');
    if (hasNewPass) changes.push('contraseña');
    logAudit(req, 'worker.update', { entity: 'worker', entityId: worker.worker_id, detail: `${name} (${worker.worker_id})${changes.length ? ' · ' + changes.join(', ') : ''}` });

    res.json({
        worker: {
            id: worker.id,
            workerId: worker.worker_id,
            name,
            role: 'worker',
            clabe,
            clabeBank: getClabeBankName(clabe),
            password: decryptSecret(passwordEnc),
            active: !!active,
            createdAt: worker.created_at
        }
    });
});

// DELETE /api/workers/:id (Admin only)
router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const worker = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'worker'").get(id);
    if (!worker) {
        return res.status(404).json({ error: 'Trabajador no encontrado' });
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    res.json({ deleted: true });
});

module.exports = router;
