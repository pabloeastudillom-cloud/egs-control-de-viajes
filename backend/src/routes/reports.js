const express = require('express');
const { db, getReimbursementCap, decryptClabe } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { budgetStatus, buildAuditDossier, simulateWhatIf } = require('../services/governance');
const { answerExecutiveQuestion } = require('../services/copilot');

const router = express.Router();

function getWeekBounds() {
    const now = new Date();
    const day = now.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(now);
    monday.setDate(now.getDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return {
        start: monday.toISOString().split('T')[0],
        end: sunday.toISOString().split('T')[0]
    };
}

// GET /api/reports/summary
router.get('/summary', requireAuth, (req, res) => {
    const isWorker = req.user.role === 'worker';
    const week = getWeekBounds();
    const monthPrefix = new Date().toISOString().slice(0, 7);

    const rows = isWorker
        ? db.prepare('SELECT * FROM trips WHERE worker_id = ?').all(req.user.workerId)
        : db.prepare('SELECT * FROM trips').all();

    const activeRows = rows.filter(r => r.status !== 'rejected');
    const weekRows = activeRows.filter(r => r.date >= week.start && r.date <= week.end);
    const monthRows = activeRows.filter(r => r.date.startsWith(monthPrefix));

    const sum = (list, key) => list.reduce((acc, r) => acc + Number(r[key] || 0), 0);

    const reportedWeek = sum(weekRows, 'price');
    const reimbursedWeek = sum(weekRows, 'reimbursed_amount');
    const reportedMonth = sum(monthRows, 'price');
    const reimbursedMonth = sum(monthRows, 'reimbursed_amount');

    res.json({
        weekRange: week,
        reimbursementCap: getReimbursementCap(),
        counts: {
            total: rows.length,
            pending: rows.filter(r => r.status === 'pending').length,
            approved: rows.filter(r => r.status === 'approved').length,
            rejected: rows.filter(r => r.status === 'rejected').length,
            week: weekRows.length,
            month: monthRows.length
        },
        totals: {
            reportedWeek,
            reimbursedWeek,
            reportedMonth,
            reimbursedMonth,
            savingsMonth: Math.max(0, reportedMonth - reimbursedMonth)
        }
    });
});

// GET /api/reports/csv (Admin only)
router.get('/csv', requireAuth, requireAdmin, (req, res) => {
    const { start, end, status } = req.query;
    const conditions = [];
    const params = [];

    if (start) { conditions.push('date >= ?'); params.push(String(start)); }
    if (end) { conditions.push('date <= ?'); params.push(String(end)); }
    if (status) { conditions.push('status = ?'); params.push(String(status)); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM trips ${where} ORDER BY date ASC`).all(...params);

    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const fmtUpload = (iso) => {
        if (!iso) return '';
        const d = new Date(iso);
        return isNaN(d.getTime()) ? iso : d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
    };
    const headers = ['ID', 'Fecha Viaje', 'Fecha/Hora Subida', 'Trabajador', 'ID Trabajador', 'Servicio', 'Estado', 'Precio (MXN)', 'Reembolso (MXN)', 'Tipo/Origen', 'Ubicacion', 'Notas', 'Motivo Rechazo'];
    const lines = rows.map(r => [
        r.id, r.date, esc(fmtUpload(r.created_at)), esc(r.worker_name), r.worker_id, r.service, r.status,
        r.price, r.reimbursed_amount, esc(r.origin), esc(r.destination),
        esc(r.notes), esc(r.rejection_reason)
    ].join(','));

    const csv = '\uFEFFsep=,\n' + [headers.join(','), ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="egs_viajes_${start || 'inicio'}_${end || 'fin'}.csv"`);
    res.send(csv);
});

// GET /api/reports/anomalies (Admin executive intelligence)
router.get('/anomalies', requireAuth, requireAdmin, (req, res) => {
    const nowMs = Date.now();
    const cap = getReimbursementCap();

    // 1. Flagged duplicates (non-rejected trips with duplicate_of_id)
    const dupRows = db.prepare(`
        SELECT id, worker_id, worker_name, date, service, price, status, duplicate_of_id, duplicate_reason
        FROM trips
        WHERE status != 'rejected' AND duplicate_of_id IS NOT NULL
        ORDER BY date DESC, id DESC
    `).all();

    const flaggedDuplicates = {
        count: dupRows.length,
        items: dupRows.slice(0, 5).map(r => ({
            id: r.id,
            workerId: r.worker_id,
            workerName: r.worker_name,
            date: r.date,
            service: r.service,
            price: Number(r.price),
            status: r.status,
            duplicateOfId: Number(r.duplicate_of_id),
            duplicateReason: r.duplicate_reason || ''
        }))
    };

    // 2. Stale pending (> 24 hours)
    const pendingRows = db.prepare(`
        SELECT id, price, reimbursed_amount, created_at
        FROM trips
        WHERE status = 'pending'
    `).all();

    const staleCutoffMs = nowMs - 24 * 60 * 60 * 1000;
    let staleCount = 0;
    let staleTotalMxn = 0;
    let oldestMs = null;

    for (const r of pendingRows) {
        const ts = Date.parse(r.created_at);
        if (!Number.isFinite(ts) || ts >= staleCutoffMs) continue;
        staleCount += 1;
        staleTotalMxn += Number(r.reimbursed_amount || r.price || 0);
        if (oldestMs === null || ts < oldestMs) oldestMs = ts;
    }

    const stalePending = {
        count: staleCount,
        totalMxn: Math.round(staleTotalMxn * 100) / 100,
        oldestHours: oldestMs !== null ? Math.max(24, Math.floor((nowMs - oldestMs) / (60 * 60 * 1000))) : 0
    };

    // 3. High-cost outliers (last 30 days, non-rejected, price > cap * 1.5)
    const cutoffDate30d = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const outlierThreshold = cap > 0 ? Math.round(cap * 1.5 * 100) / 100 : null;
    const outlierRows = outlierThreshold !== null
        ? db.prepare(`
            SELECT id, worker_id, worker_name, date, service, price, reimbursed_amount, destination
            FROM trips
            WHERE status != 'rejected' AND date >= ? AND price > ?
            ORDER BY price DESC, date DESC
        `).all(cutoffDate30d, outlierThreshold)
        : [];

    const highCostOutliers = {
        count: outlierRows.length,
        threshold: outlierThreshold,
        items: outlierRows.slice(0, 5).map(r => ({
            id: r.id,
            workerId: r.worker_id,
            workerName: r.worker_name,
            date: r.date,
            service: r.service,
            price: Number(r.price),
            reimbursedAmount: Number(r.reimbursed_amount),
            destination: r.destination || ''
        }))
    };

    // 4. Active workers without valid 18-digit CLABE
    const activeWorkers = db.prepare(`
        SELECT id, worker_id, name, clabe
        FROM users
        WHERE role = 'worker' AND active = 1
    `).all();

    let workersWithoutClabe = 0;
    for (const w of activeWorkers) {
        const plain = String(decryptClabe(w.clabe) || '').trim();
        if (!/^\d{18}$/.test(plain)) {
            workersWithoutClabe += 1;
        }
    }

    // 5. Derived risk score
    let riskScore = 'low';
    if (flaggedDuplicates.count > 0 || stalePending.count >= 5 || highCostOutliers.count >= 3) {
        riskScore = 'high';
    } else if (stalePending.count > 0 || highCostOutliers.count > 0 || workersWithoutClabe > 0) {
        riskScore = 'medium';
    }

    res.json({
        flaggedDuplicates,
        stalePending,
        highCostOutliers,
        workersWithoutClabe,
        riskScore,
        reimbursementCap: cap,
        generatedAt: new Date(nowMs).toISOString()
    });
});

function validMonth(q) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(q || '')) ? String(q) : new Date().toISOString().slice(0, 7);
}

// GET /api/reports/budget?month=YYYY-MM — consumo de presupuesto por sede (burn-rate)
router.get('/budget', requireAuth, requireAdmin, (req, res) => {
    res.json(budgetStatus(validMonth(req.query.month)));
});

// GET /api/reports/audit-dossier?month=YYYY-MM — Expediente mensual de auditoría
router.get('/audit-dossier', requireAuth, requireAdmin, (req, res) => {
    res.json(buildAuditDossier(validMonth(req.query.month)));
});

// GET /api/reports/what-if — Simulador CFO de topes y políticas
router.get('/what-if', requireAuth, requireAdmin, (req, res) => {
    const cap = req.query.cap !== undefined ? Number(req.query.cap) : undefined;
    if (cap !== undefined && (!Number.isFinite(cap) || cap < 0 || cap > 50000)) {
        return res.status(400).json({ error: 'Tope simulado inválido' });
    }
    const maxTripsPerWeek = req.query.maxTripsPerWeek !== undefined ? Number(req.query.maxTripsPerWeek) : 0;
    const excludeWeekends = req.query.excludeWeekends === 'true' || req.query.excludeWeekends === '1';
    res.json(simulateWhatIf({ cap, maxTripsPerWeek, excludeWeekends }));
});

// POST /api/reports/copilot — Copiloto Ejecutivo "Ask EGS"
router.post('/copilot', requireAuth, requireAdmin, async (req, res) => {
    const question = String(req.body?.question || '').trim().slice(0, 400);
    if (question.length < 3) {
        return res.status(400).json({ error: 'Escribe una pregunta de al menos 3 caracteres.' });
    }
    const result = await answerExecutiveQuestion(question);
    res.json(result);
});

module.exports = router;
