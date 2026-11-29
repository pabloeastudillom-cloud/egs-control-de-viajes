const { db } = require('../db');

const TIMEZONE = process.env.APP_TIMEZONE || 'America/Hermosillo';

const SERVICE_LABELS = {
    uber: 'Uber',
    didi: 'DiDi',
    indrive: 'inDrive',
    otro: 'Otro'
};

const moneyFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = (n) => moneyFmt.format(Number(n) || 0);
const serviceLabel = (key) => SERVICE_LABELS[key] || key || 'Otro';

function fmtDate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
}

function todayLocal(now = new Date()) {
    return now.toLocaleDateString('en-CA', { timeZone: TIMEZONE });
}

function logAudit(req, action, { entity = 'trip', entityId = null, detail = '', actor = null } = {}) {
    try {
        const u = actor || (req && req.user) || {};
        db.prepare(`
            INSERT INTO audit_log (at, actor_id, actor_name, actor_role, action, entity, entity_id, detail)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            new Date().toISOString(),
            String(u.workerId || ''),
            String(u.name || 'Sistema'),
            String(u.role || ''),
            action,
            entity,
            entityId === null || entityId === undefined ? null : String(entityId),
            String(detail || '').slice(0, 400)
        );
        if (Math.random() < 0.02) {
            db.exec('DELETE FROM audit_log WHERE id < (SELECT MAX(id) - 5000 FROM audit_log)');
        }
    } catch (err) {
        console.error('[Audit] No se pudo registrar:', err.message);
    }
}

// Bus en memoria para entregas en tiempo real por Server-Sent Events (SSE)
const workerListeners = new Map();
const adminListeners = new Set();

function subscribeWorkerNotifications(workerId, listener) {
    const key = String(workerId || '').trim().toUpperCase();
    if (!key || typeof listener !== 'function') return () => {};
    if (!workerListeners.has(key)) workerListeners.set(key, new Set());
    workerListeners.get(key).add(listener);
    return () => {
        const set = workerListeners.get(key);
        if (!set) return;
        set.delete(listener);
        if (set.size === 0) workerListeners.delete(key);
    };
}

function subscribeAdminEvents(listener) {
    if (typeof listener !== 'function') return () => {};
    adminListeners.add(listener);
    return () => { adminListeners.delete(listener); };
}

function emitAdminEvent(payload) {
    if (adminListeners.size === 0) return;
    for (const fn of adminListeners) {
        try { fn(payload); } catch { /* ignore */ }
    }
}

function emitWorkerNotification(workerId, payload) {
    const key = String(workerId || '').trim().toUpperCase();
    const set = workerListeners.get(key);
    if (!set || set.size === 0) return;
    for (const fn of set) {
        try { fn(payload); } catch { /* ignore */ }
    }
}

function notifyWorker(workerId, { tripId = null, type, title, message }) {
    try {
        const createdAt = new Date().toISOString();
        const cleanMsg = String(message).slice(0, 500);
        const info = db.prepare(`
            INSERT INTO notifications (worker_id, trip_id, type, title, message, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(String(workerId), tripId, type, title, cleanMsg, createdAt);
        const id = Number(info.lastInsertRowid);
        const unreadRow = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE worker_id = ? AND read_at IS NULL').get(String(workerId));
        emitWorkerNotification(workerId, {
            notification: {
                id,
                tripId,
                type,
                title,
                message: cleanMsg,
                createdAt,
                readAt: null
            },
            unread: Number(unreadRow?.c || 0)
        });
    } catch (err) {
        console.error('[Notificaciones] No se pudo crear aviso:', err.message);
    }
}

function notifyTripStatus(trip, status, { reason = '' } = {}) {
    const base = `${serviceLabel(trip.service)} del ${fmtDate(trip.date)} por ${money(trip.price)}`;
    if (status === 'approved') {
        notifyWorker(trip.worker_id, {
            tripId: trip.id,
            type: 'approved',
            title: 'Viaje aprobado',
            message: `Tu viaje de ${base} fue aprobado. Reembolso autorizado: ${money(trip.reimbursed_amount)}.`
        });
    } else if (status === 'rejected') {
        notifyWorker(trip.worker_id, {
            tripId: trip.id,
            type: 'rejected',
            title: 'Viaje rechazado',
            message: `Tu viaje de ${base} fue rechazado. Motivo: ${reason || 'sin motivo indicado'}.`
        });
    }
}

module.exports = {
    logAudit,
    notifyWorker,
    notifyTripStatus,
    subscribeWorkerNotifications,
    subscribeAdminEvents,
    emitAdminEvent,
    todayLocal,
    money,
    serviceLabel,
    fmtDate,
    TIMEZONE
};
