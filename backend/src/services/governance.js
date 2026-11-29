const { db, getSetting, setSetting, getReimbursementCap, getLocations, isMonthClosed } = require('../db');

// ============================================================================
// GOBERNANZA FINANCIERA: presupuestos por sede + motor de políticas + expediente
// ============================================================================
const DEFAULT_BUDGETS = { Hermosillo: 15000, Chihuahua: 10000, Mexicali: 10000 };
const DEFAULT_POLICY = {
    maxTripsPerDay: 4,        // viajes por colaborador por día
    maxTripsPerWeek: 15,      // viajes por colaborador por semana (lun-dom)
    highAmountMultiplier: 1.5 // monto > tope * N => bandera "monto atípico"
};

function readJson(key, fallback) {
    try {
        const parsed = JSON.parse(getSetting(key, ''));
        return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
        return fallback;
    }
}

function getBudgets() {
    const stored = readJson('budgets', {});
    const out = {};
    for (const loc of getLocations()) {
        const v = Number(stored[loc] !== undefined ? stored[loc] : DEFAULT_BUDGETS[loc] ?? 10000);
        out[loc] = Number.isFinite(v) && v >= 0 ? v : (DEFAULT_BUDGETS[loc] ?? 10000);
    }
    return out;
}

function setBudgets(input) {
    const clean = {};
    for (const [k, v] of Object.entries(input || {})) {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 100000000) throw new Error(`Presupuesto inválido para ${k}`);
        clean[String(k).slice(0, 60)] = Math.round(n * 100) / 100;
    }
    setSetting('budgets', JSON.stringify(clean));
}

function getPolicy() {
    const s = readJson('policy', {});
    const num = (v, d, min, max) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= min && n <= max ? n : d;
    };
    return {
        maxTripsPerDay: num(s.maxTripsPerDay, DEFAULT_POLICY.maxTripsPerDay, 1, 50),
        maxTripsPerWeek: num(s.maxTripsPerWeek, DEFAULT_POLICY.maxTripsPerWeek, 1, 200),
        highAmountMultiplier: num(s.highAmountMultiplier, DEFAULT_POLICY.highAmountMultiplier, 1, 20)
    };
}

function setPolicy(input) {
    const cur = getPolicy();
    const next = {
        maxTripsPerDay: Number(input?.maxTripsPerDay ?? cur.maxTripsPerDay),
        maxTripsPerWeek: Number(input?.maxTripsPerWeek ?? cur.maxTripsPerWeek),
        highAmountMultiplier: Number(input?.highAmountMultiplier ?? cur.highAmountMultiplier)
    };
    if (!(next.maxTripsPerDay >= 1 && next.maxTripsPerDay <= 50)) throw new Error('Máximo de viajes por día debe estar entre 1 y 50');
    if (!(next.maxTripsPerWeek >= 1 && next.maxTripsPerWeek <= 200)) throw new Error('Máximo de viajes por semana debe estar entre 1 y 200');
    if (!(next.highAmountMultiplier >= 1 && next.highAmountMultiplier <= 20)) throw new Error('El multiplicador de monto atípico debe estar entre 1 y 20');
    setSetting('policy', JSON.stringify(next));
}

function weekBounds(dateStr) {
    const d = new Date(`${dateStr}T12:00:00Z`);
    const day = d.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    const mon = new Date(d); mon.setUTCDate(d.getUTCDate() + diff);
    const sun = new Date(mon); sun.setUTCDate(mon.getUTCDate() + 6);
    return { start: mon.toISOString().slice(0, 10), end: sun.toISOString().slice(0, 10) };
}

/** Devuelve banderas de política para un viaje (ya insertado o por insertar con excludeId). */
function evaluatePolicy({ workerId, date, price, excludeId = null }) {
    const policy = getPolicy();
    const cap = getReimbursementCap();
    const flags = [];
    const ex = excludeId ? 'AND id != ?' : '';
    const exParams = excludeId ? [Number(excludeId)] : [];

    const day = db.prepare(`SELECT COUNT(*) AS c FROM trips WHERE UPPER(worker_id) = UPPER(?) AND date = ? AND status != 'rejected' ${ex}`)
        .get(workerId, date, ...exParams).c;
    if (day + 1 > policy.maxTripsPerDay) {
        flags.push({ code: 'max_trips_day', message: `Excede ${policy.maxTripsPerDay} viajes/día (lleva ${day + 1})` });
    }
    const wk = weekBounds(date);
    const week = db.prepare(`SELECT COUNT(*) AS c FROM trips WHERE UPPER(worker_id) = UPPER(?) AND date BETWEEN ? AND ? AND status != 'rejected' ${ex}`)
        .get(workerId, wk.start, wk.end, ...exParams).c;
    if (week + 1 > policy.maxTripsPerWeek) {
        flags.push({ code: 'max_trips_week', message: `Excede ${policy.maxTripsPerWeek} viajes/semana (lleva ${week + 1})` });
    }
    if (cap > 0 && Number(price) > cap * policy.highAmountMultiplier) {
        flags.push({ code: 'high_amount', message: `Monto atípico: supera ${policy.highAmountMultiplier}× el tope ($${cap})` });
    }
    return flags;
}

/** Gasto del mes por sede vs presupuesto (excluye rechazados). */
function budgetStatus(month) {
    const budgets = getBudgets();
    const rows = db.prepare(`
        SELECT destination AS loc, COUNT(*) AS trips, COALESCE(SUM(reimbursed_amount), 0) AS spent
        FROM trips WHERE date LIKE ? AND status != 'rejected' GROUP BY destination
    `).all(`${month}-%`);
    const spentBy = new Map(rows.map(r => [r.loc, r]));
    const today = new Date();
    const [y, m] = month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const isCurrent = today.getFullYear() === y && today.getMonth() + 1 === m;
    const elapsed = isCurrent ? Math.max(1, today.getDate()) : daysInMonth;

    const sedes = Object.keys(budgets).map(loc => {
        const spent = Math.round(Number(spentBy.get(loc)?.spent || 0) * 100) / 100;
        const budget = budgets[loc];
        const pct = budget > 0 ? Math.round((spent / budget) * 1000) / 10 : (spent > 0 ? 100 : 0);
        const projected = Math.round((spent / elapsed) * daysInMonth * 100) / 100;
        return {
            location: loc, budget, spent, pct, trips: Number(spentBy.get(loc)?.trips || 0),
            projected, burnRatePerDay: Math.round((spent / elapsed) * 100) / 100,
            level: pct >= 100 ? 'critical' : pct >= 80 ? 'warning' : 'ok'
        };
    });
    const totalBudget = sedes.reduce((s, x) => s + x.budget, 0);
    const totalSpent = sedes.reduce((s, x) => s + x.spent, 0);
    return { month, sedes, totalBudget, totalSpent, totalPct: totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 1000) / 10 : 0 };
}

function buildAuditDossier(month) {
    const like = `${month}-%`;
    const trips = db.prepare('SELECT * FROM trips WHERE date LIKE ? ORDER BY date, id').all(like);
    const active = trips.filter(t => t.status !== 'rejected');
    const approved = trips.filter(t => t.status === 'approved');
    const sum = (arr, f) => Math.round(arr.reduce((s, t) => s + Number(f(t) || 0), 0) * 100) / 100;

    const group = (arr, keyFn) => {
        const m = new Map();
        for (const t of arr) {
            const k = keyFn(t) || '—';
            const g = m.get(k) || { key: k, trips: 0, reported: 0, reimbursed: 0 };
            g.trips += 1; g.reported += Number(t.price); g.reimbursed += Number(t.reimbursed_amount);
            m.set(k, g);
        }
        return [...m.values()].map(g => ({ ...g, reported: Math.round(g.reported * 100) / 100, reimbursed: Math.round(g.reimbursed * 100) / 100 }))
            .sort((a, b) => b.reimbursed - a.reimbursed);
    };

    const workers = group(active, t => `${t.worker_id}|${t.worker_name}`).map(g => {
        const [id, name] = g.key.split('|');
        return { workerId: id, name, trips: g.trips, reported: g.reported, reimbursed: g.reimbursed };
    });
    const rejected = trips.filter(t => t.status === 'rejected');
    const closed = isMonthClosed(`${month}-01`);

    return {
        month,
        generatedAt: new Date().toISOString(),
        period: closed ? { closed: true, closedBy: closed.closed_by, closedAt: closed.closed_at, note: closed.note || '' } : { closed: false },
        totals: {
            trips: trips.length,
            approved: approved.length,
            pending: trips.filter(t => t.status === 'pending').length,
            rejected: rejected.length,
            reported: sum(active, t => t.price),
            reimbursed: sum(active, t => t.reimbursed_amount),
            approvedReimbursed: sum(approved, t => t.reimbursed_amount),
            paid: sum(approved.filter(t => t.paid_at), t => t.reimbursed_amount),
            unpaid: sum(approved.filter(t => !t.paid_at), t => t.reimbursed_amount),
            exceedingCapSaved: sum(active, t => Number(t.price) - Number(t.reimbursed_amount))
        },
        bySede: group(active, t => t.destination),
        byService: group(active, t => t.service),
        workers,
        budget: budgetStatus(month),
        flagged: trips.filter(t => t.duplicate_of_id || t.policy_flags).map(t => ({
            id: t.id, date: t.date, workerName: t.worker_name, price: Number(t.price), status: t.status,
            duplicateOfId: t.duplicate_of_id || null,
            policyFlags: (() => { try { return t.policy_flags ? JSON.parse(t.policy_flags) : []; } catch { return []; } })()
        })),
        rejections: group(rejected, t => (t.rejection_reason || 'Sin motivo').slice(0, 80)).map(g => ({ reason: g.key, count: g.trips })),
        paidTrips: approved.filter(t => t.paid_at).map(t => ({ id: t.id, workerName: t.worker_name, amount: Number(t.reimbursed_amount), paidAt: t.paid_at, reference: t.payment_reference || '' }))
    };
}

module.exports = {
    DEFAULT_BUDGETS, DEFAULT_POLICY,
    getBudgets, setBudgets, getPolicy, setPolicy,
    evaluatePolicy, budgetStatus, buildAuditDossier
};
