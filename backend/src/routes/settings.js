const express = require('express');
const {
    db,
    getReimbursementCap,
    getLocations,
    setSetting,
    formatTripRow,
    decryptClabe,
    getClabeBankName,
    getClosedPeriods,
    isMonthClosed,
    getGeminiApiKey,
    setGeminiApiKey
} = require('../db');
const { getBudgets, setBudgets, getPolicy, setPolicy } = require('../services/governance');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { logAudit, emitAdminEvent, todayLocal } = require('../services/audit');

const router = express.Router();

// GET /api/settings
router.get('/', requireAuth, (_req, res) => {
    const hasEnvGemini = !!String(process.env.GEMINI_API_KEY || '').trim();
    const hasGemini = !!getGeminiApiKey();
    res.json({
        reimbursementCap: getReimbursementCap(),
        locations: getLocations(),
        geminiConfigured: hasGemini,
        geminiSource: hasEnvGemini ? 'env' : (hasGemini ? 'db' : 'none')
    });
});

// PUT /api/settings (Admin only)
router.put('/', requireAuth, requireAdmin, (req, res) => {
    const { reimbursementCap, locations, geminiApiKey } = req.body || {};

    if (reimbursementCap !== undefined) {
        const capNum = Number(reimbursementCap);
        if (!Number.isFinite(capNum) || capNum < 0) {
            return res.status(400).json({ error: 'El tope de reembolso debe ser un número mayor o igual a 0' });
        }
        setSetting('reimbursement_cap', capNum);
    }

    if (Array.isArray(locations)) {
        const cleaned = locations.map(l => String(l).trim()).filter(Boolean);
        if (cleaned.length > 0) {
            setSetting('locations', JSON.stringify(cleaned));
        }
    }

    if (geminiApiKey !== undefined) {
        const cleanKey = String(geminiApiKey || '').trim();
        if (cleanKey && cleanKey.length < 16) {
            return res.status(400).json({ error: 'La clave API de Gemini parece inválida (muy corta).' });
        }
        setGeminiApiKey(cleanKey);
        logAudit(req, 'settings.gemini_key', {
            entity: 'settings',
            detail: cleanKey ? 'Clave Gemini Vision configurada y cifrada (AES-256)' : 'Clave Gemini Vision eliminada (modo OCR local)'
        });
    }

    logAudit(req, 'settings.update', { entity: 'settings', detail: 'Políticas y configuración actualizadas' });
    const hasEnvGemini = !!String(process.env.GEMINI_API_KEY || '').trim();
    const hasGemini = !!getGeminiApiKey();
    res.json({
        reimbursementCap: getReimbursementCap(),
        locations: getLocations(),
        geminiConfigured: hasGemini,
        geminiSource: hasEnvGemini ? 'env' : (hasGemini ? 'db' : 'none')
    });
});

// GET /api/settings/governance — presupuestos por sede y reglas de política
router.get('/governance', requireAuth, (_req, res) => {
    res.json({ budgets: getBudgets(), policy: getPolicy() });
});

// PUT /api/settings/governance (Admin)
router.put('/governance', requireAuth, requireAdmin, (req, res) => {
    try {
        if (req.body?.budgets) setBudgets(req.body.budgets);
        if (req.body?.policy) setPolicy(req.body.policy);
    } catch (err) {
        return res.status(400).json({ error: err.message });
    }
    logAudit(req, 'settings.governance', { entity: 'settings', detail: 'Presupuestos por sede / reglas de política actualizados' });
    res.json({ budgets: getBudgets(), policy: getPolicy() });
});

// GET /api/settings/audit
router.get('/audit', requireAuth, requireAdmin, (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 500);
    const conditions = [];
    const params = [];
    if (req.query.action) { conditions.push('action LIKE ?'); params.push(`${String(req.query.action)}%`); }
    if (req.query.q) {
        const like = `%${String(req.query.q).trim()}%`;
        conditions.push('(detail LIKE ? OR actor_name LIKE ? OR entity_id LIKE ?)');
        params.push(like, like, like);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM audit_log ${where} ORDER BY id DESC LIMIT ${limit}`).all(...params);
    res.json({
        entries: rows.map(r => ({
            id: r.id,
            at: r.at,
            actorId: r.actor_id,
            actorName: r.actor_name,
            actorRole: r.actor_role,
            action: r.action,
            entity: r.entity,
            entityId: r.entity_id,
            detail: r.detail
        }))
    });
});

// GET /api/settings/backup
router.get('/backup', requireAuth, requireAdmin, (_req, res) => {
    const workers = db.prepare("SELECT id, worker_id, name, role, clabe, active, created_at FROM users WHERE role = 'worker' ORDER BY id ASC").all();
    const trips = db.prepare('SELECT * FROM trips ORDER BY date DESC, id DESC').all().map(formatTripRow);
    const snapshot = {
        exportedAt: new Date().toISOString(),
        organization: 'EGS — Control de Viajes',
        settings: { reimbursementCap: getReimbursementCap(), locations: getLocations() },
        workers: workers.map(w => {
            const plainClabe = decryptClabe(w.clabe);
            return { id: w.id, workerId: w.worker_id, name: w.name, clabe: plainClabe, clabeBank: getClabeBankName(plainClabe), active: !!w.active, createdAt: w.created_at };
        }),
        trips
    };
    const dateTag = todayLocal();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="EGS_Viajes_Respaldo_${dateTag}.json"`);
    res.send(JSON.stringify(snapshot, null, 2));
});

// GET /api/settings/health-metrics — Métricas HEART reales
router.get('/health-metrics', requireAuth, requireAdmin, (_req, res) => {
    const now = Date.now();
    const thirtyDaysAgoIso = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
    const sevenDaysAgoIso = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();

    const paidRows = db.prepare('SELECT date, created_at, reviewed_at, paid_at FROM trips WHERE paid_at IS NOT NULL').all();
    let sumDaysExpToPaid = 0, cntExpToPaid = 0;
    let sumDaysSubToPaid = 0, cntSubToPaid = 0;
    let sumHrsRevToPaid = 0, cntHrsRevToPaid = 0;
    for (const r of paidRows) {
        const paidMs = Date.parse(r.paid_at);
        if (!Number.isFinite(paidMs)) continue;
        if (r.date && /^\d{4}-\d{2}-\d{2}/.test(r.date)) {
            const expMs = Date.parse(`${r.date.slice(0, 10)}T12:00:00Z`);
            if (Number.isFinite(expMs)) { sumDaysExpToPaid += Math.max(0, (paidMs - expMs) / 86400000); cntExpToPaid += 1; }
        }
        const subMs = Date.parse(r.created_at);
        if (Number.isFinite(subMs)) { sumDaysSubToPaid += Math.max(0, (paidMs - subMs) / 86400000); cntSubToPaid += 1; }
        if (r.reviewed_at) {
            const revMs = Date.parse(r.reviewed_at);
            if (Number.isFinite(revMs)) { sumHrsRevToPaid += Math.max(0, (paidMs - revMs) / 3600000); cntHrsRevToPaid += 1; }
        }
    }

    const reviewedRows = db.prepare("SELECT created_at, reviewed_at FROM trips WHERE status != 'pending' AND reviewed_at IS NOT NULL").all();
    let sumHrsToReview = 0, cntToReview = 0;
    for (const r of reviewedRows) {
        const subMs = Date.parse(r.created_at);
        const revMs = Date.parse(r.reviewed_at);
        if (Number.isFinite(subMs) && Number.isFinite(revMs)) { sumHrsToReview += Math.max(0, (revMs - subMs) / 3600000); cntToReview += 1; }
    }

    const countsRow = db.prepare(`
        SELECT COUNT(*) AS totalTrips,
            SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approvedCount,
            SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejectedCount,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingCount,
            SUM(CASE WHEN auto_approved = 1 THEN 1 ELSE 0 END) AS autoApprovedCount,
            SUM(CASE WHEN trust_lane = 'green' THEN 1 ELSE 0 END) AS greenLaneCount,
            SUM(CASE WHEN cfdi_verified = 1 AND status != 'rejected' THEN 1 ELSE 0 END) AS cfdiVerifiedCount
        FROM trips
    `).get();
    const totalTrips = Number(countsRow?.totalTrips || 0);
    const rejectedCount = Number(countsRow?.rejectedCount || 0);
    const activeTrips = Math.max(0, totalTrips - rejectedCount);
    const autoApprovedCount = Number(countsRow?.autoApprovedCount || 0);
    const greenLaneCount = Number(countsRow?.greenLaneCount || 0);
    const cfdiVerifiedCount = Number(countsRow?.cfdiVerifiedCount || 0);

    const topRejectionReasons = db.prepare(`
        SELECT COALESCE(NULLIF(TRIM(rejection_reason), ''), 'Sin motivo especificado') AS reason, COUNT(*) AS count
        FROM trips WHERE status = 'rejected' GROUP BY reason ORDER BY count DESC LIMIT 5
    `).all().map(r => ({ reason: r.reason, count: Number(r.count || 0) }));

    const activeWorkerRows = db.prepare("SELECT clabe FROM users WHERE role = 'worker' AND active = 1").all();
    const submitting30d = db.prepare('SELECT COUNT(DISTINCT worker_id) AS c FROM trips WHERE created_at >= ?').get(thirtyDaysAgoIso).c;
    const trips30d = db.prepare('SELECT COUNT(*) AS c FROM trips WHERE created_at >= ?').get(thirtyDaysAgoIso).c;
    const withClabe = activeWorkerRows.filter(r => /^\d{18}$/.test(decryptClabe(r.clabe))).length;

    const loginFailed30d = db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'auth.login_failed' AND at >= ?").get(thirtyDaysAgoIso).c;
    const recoveryRequests30d = db.prepare('SELECT COUNT(*) AS c FROM recovery_requests WHERE created_at >= ?').get(thirtyDaysAgoIso).c;
    const dupRow = db.prepare(`
        SELECT COALESCE(SUM(cnt - 1), 0) AS dups FROM (
            SELECT COUNT(*) AS cnt FROM trips WHERE status != 'rejected'
            GROUP BY worker_id, date, ROUND(price, 2), service HAVING cnt > 1
        )
    `).get();
    const openFeedbackCount = db.prepare("SELECT COUNT(*) AS c FROM feedback_reports WHERE status = 'open'").get().c;
    const clientErrors7d = db.prepare('SELECT COUNT(*) AS c FROM client_errors WHERE created_at >= ?').get(sevenDaysAgoIso).c;

    const r1 = (val, cnt) => (cnt > 0 ? Math.round((val / cnt) * 10) / 10 : null);

    res.json({
        northStar: {
            avgDaysExpenseToPaid: r1(sumDaysExpToPaid, cntExpToPaid),
            avgDaysSubmitToPaid: r1(sumDaysSubToPaid, cntSubToPaid),
            paidSampleSize: cntExpToPaid
        },
        speeds: {
            avgHoursToReview: r1(sumHrsToReview, cntToReview),
            avgHoursReviewToPaid: r1(sumHrsRevToPaid, cntHrsRevToPaid)
        },
        quality: {
            totalTrips,
            approvedCount: Number(countsRow?.approvedCount || 0),
            rejectedCount,
            pendingCount: Number(countsRow?.pendingCount || 0),
            rejectionRatePct: totalTrips > 0 ? Math.round((rejectedCount / totalTrips) * 1000) / 10 : 0,
            topRejectionReasons
        },
        adoption: {
            activeWorkers: activeWorkerRows.length,
            submitting30d: Number(submitting30d || 0),
            trips30d: Number(trips30d || 0),
            withClabe
        },
        friction: {
            loginFailed30d: Number(loginFailed30d || 0),
            recoveryRequests30d: Number(recoveryRequests30d || 0),
            possibleDuplicates: Number(dupRow?.dups || 0),
            openFeedbackCount: Number(openFeedbackCount || 0),
            clientErrors7d: Number(clientErrors7d || 0)
        },
        touchless: {
            autoApprovedCount,
            greenLaneCount,
            touchlessRatePct: totalTrips > 0 ? Math.round((autoApprovedCount / totalTrips) * 1000) / 10 : 0,
            cfdiVerifiedCount,
            deductibilityPct: activeTrips > 0 ? Math.round((cfdiVerifiedCount / activeTrips) * 1000) / 10 : 0
        }
    });
});

// Feedback & Bug Reports
router.post('/feedback', requireAuth, (req, res) => {
    const allowedCats = new Set(['bug', 'suggestion', 'question']);
    const rawCat = String(req.body?.category || 'bug').trim().toLowerCase();
    const category = allowedCats.has(rawCat) ? rawCat : 'bug';
    const message = String(req.body?.message || '').trim().slice(0, 1000);
    if (message.length < 5) {
        return res.status(400).json({ error: 'Describe el problema o sugerencia con al menos 5 caracteres' });
    }
    const page = String(req.body?.page || '').trim().slice(0, 60);
    const userAgent = String(req.body?.userAgent || req.headers['user-agent'] || '').trim().slice(0, 200);
    const now = new Date().toISOString();

    const info = db.prepare(`
        INSERT INTO feedback_reports (user_id, worker_id, user_name, user_role, category, message, page, user_agent, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(req.user.id, req.user.workerId || '', req.user.name || '', req.user.role || '', category, message, page, userAgent, now);

    const id = Number(info.lastInsertRowid);
    logAudit(req, 'feedback.create', { entity: 'feedback', entityId: id, detail: `${category}: ${message.slice(0, 120)}` });
    emitAdminEvent({ kind: 'feedback', id, category, userName: req.user.name || req.user.workerId || 'Usuario', message: message.slice(0, 100) });
    res.status(201).json({ id, ok: true });
});

router.get('/feedback', requireAuth, requireAdmin, (_req, res) => {
    const rows = db.prepare("SELECT * FROM feedback_reports ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, id DESC LIMIT 50").all();
    res.json({
        reports: rows.map(r => ({
            id: r.id, workerId: r.worker_id, userName: r.user_name, userRole: r.user_role,
            category: r.category, message: r.message, page: r.page, userAgent: r.user_agent,
            status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at || null
        }))
    });
});

router.patch('/feedback/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM feedback_reports WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Reporte no encontrado' });
    const status = req.body?.status === 'open' ? 'open' : 'resolved';
    const resolvedAt = status === 'resolved' ? new Date().toISOString() : null;
    db.prepare('UPDATE feedback_reports SET status = ?, resolved_at = ? WHERE id = ?').run(status, resolvedAt, id);
    res.json({ ok: true, id, status });
});

router.delete('/feedback/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM feedback_reports WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Reporte no encontrado' });
    res.json({ deleted: true, id });
});

// Client JS Errors Telemetry
router.post('/client-errors', requireAuth, (req, res) => {
    const message = String(req.body?.message || '').trim().slice(0, 400);
    if (!message) return res.status(400).json({ error: 'Mensaje requerido' });
    const source = String(req.body?.source || '').trim().slice(0, 200);
    const stack = String(req.body?.stack || '').trim().slice(0, 1200);
    const page = String(req.body?.page || '').trim().slice(0, 60);
    const userAgent = String(req.body?.userAgent || req.headers['user-agent'] || '').trim().slice(0, 200);
    const now = new Date().toISOString();

    const info = db.prepare(`
        INSERT INTO client_errors (user_id, worker_id, page, message, source, stack, user_agent, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.user.id, req.user.workerId || '', page, message, source, stack, userAgent, now);

    try { db.exec('DELETE FROM client_errors WHERE id < (SELECT MAX(id) - 200 FROM client_errors)'); } catch { /* ignore */ }
    res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

router.get('/client-errors', requireAuth, requireAdmin, (_req, res) => {
    const rows = db.prepare('SELECT * FROM client_errors ORDER BY id DESC LIMIT 30').all();
    res.json({
        errors: rows.map(r => ({
            id: r.id, workerId: r.worker_id, page: r.page, message: r.message,
            source: r.source, stack: r.stack, userAgent: r.user_agent, createdAt: r.created_at
        }))
    });
});

router.delete('/client-errors/:id', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const info = db.prepare('DELETE FROM client_errors WHERE id = ?').run(id);
    if (!info.changes) return res.status(404).json({ error: 'Error no encontrado' });
    res.json({ deleted: true, id });
});

// Closed Monthly Periods
router.get('/closed-periods', requireAuth, (_req, res) => {
    res.json({ periods: getClosedPeriods() });
});

router.post('/closed-periods', requireAuth, requireAdmin, (req, res) => {
    const monthKey = String(req.body?.monthKey || '').trim();
    const note = String(req.body?.note || '').trim().slice(0, 200);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
        return res.status(400).json({ error: 'Formato de mes inválido (usa YYYY-MM)' });
    }
    if (isMonthClosed(monthKey)) {
        return res.status(409).json({ error: `El periodo ${monthKey} ya se encuentra cerrado` });
    }
    const stats = db.prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(reimbursed_amount), 0) AS total FROM trips WHERE date LIKE ? AND status = 'approved'").get(`${monthKey}-%`);
    const now = new Date().toISOString();
    const total = Math.round(Number(stats?.total || 0) * 100) / 100;
    const count = Number(stats?.cnt || 0);

    db.prepare('INSERT INTO closed_periods (month_key, closed_by, closed_at, note, snapshot_total, snapshot_count) VALUES (?, ?, ?, ?, ?, ?)')
        .run(monthKey, req.user.name, now, note, total, count);
    logAudit(req, 'period.close', { entity: 'period', entityId: monthKey, detail: `Mes ${monthKey} cerrado (${count} aprobados · $${total.toFixed(2)})` });
    res.status(201).json({ period: { monthKey, closedBy: req.user.name, closedAt: now, note, snapshotTotal: total, snapshotCount: count } });
});

router.delete('/closed-periods/:monthKey', requireAuth, requireAdmin, (req, res) => {
    const monthKey = String(req.params.monthKey || '').trim();
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return res.status(400).json({ error: 'Formato de mes inválido' });
    const info = db.prepare('DELETE FROM closed_periods WHERE month_key = ?').run(monthKey);
    if (!info.changes) return res.status(404).json({ error: 'Ese periodo no está cerrado' });
    logAudit(req, 'period.reopen', { entity: 'period', entityId: monthKey, detail: `Mes ${monthKey} reabierto por ${req.user.name}` });
    res.json({ reopened: true, monthKey });
});

module.exports = router;
