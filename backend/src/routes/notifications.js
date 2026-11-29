const express = require('express');
const { db } = require('../db');
const { requireAuth, extractSessionToken, verifyActiveSession } = require('../middleware/auth');
const { subscribeWorkerNotifications, subscribeAdminEvents } = require('../services/audit');

const router = express.Router();

function format(n) {
    return {
        id: n.id,
        tripId: n.trip_id,
        type: n.type,
        title: n.title,
        message: n.message,
        createdAt: n.created_at,
        readAt: n.read_at || null
    };
}

// GET /api/notifications/stream — Flujo en tiempo real (Server-Sent Events) para colaboradores y Admin EGS
router.get('/stream', (req, res) => {
    const token = extractSessionToken(req, true);
    const user = verifyActiveSession(token);
    if (!user) {
        return res.status(401).json({ error: 'Sesión requerida' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let unsubscribe;
    if (user.role === 'admin') {
        const pending = db.prepare("SELECT COUNT(*) AS c FROM trips WHERE status = 'pending'").get().c;
        res.write(`event: ready\ndata: ${JSON.stringify({ role: 'admin', pending: Number(pending || 0) })}\n\n`);
        unsubscribe = subscribeAdminEvents((payload) => {
            res.write(`event: office_event\ndata: ${JSON.stringify(payload)}\n\n`);
        });
    } else {
        const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE worker_id = ? AND read_at IS NULL').get(user.workerId).c;
        res.write(`event: ready\ndata: ${JSON.stringify({ role: 'worker', unread: Number(unread || 0) })}\n\n`);
        unsubscribe = subscribeWorkerNotifications(user.workerId, (payload) => {
            res.write(`event: notification\ndata: ${JSON.stringify(payload)}\n\n`);
        });
    }

    const heartbeat = setInterval(() => {
        try { res.write(': ping\n\n'); } catch { /* ignore */ }
    }, 25000);
    if (heartbeat.unref) heartbeat.unref();

    req.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
    });
});

// GET /api/notifications
router.get('/', requireAuth, (req, res) => {
    if (req.user.role !== 'worker') return res.json({ notifications: [], unread: 0 });
    const rows = db.prepare('SELECT * FROM notifications WHERE worker_id = ? ORDER BY id DESC LIMIT 60').all(req.user.workerId);
    const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE worker_id = ? AND read_at IS NULL').get(req.user.workerId).c;
    res.json({ notifications: rows.map(format), unread: Number(unread || 0) });
});

router.post('/read-all', requireAuth, (req, res) => {
    if (req.user.role !== 'worker') return res.json({ updated: 0 });
    const info = db.prepare('UPDATE notifications SET read_at = ? WHERE worker_id = ? AND read_at IS NULL')
        .run(new Date().toISOString(), req.user.workerId);
    res.json({ updated: Number(info.changes || 0) });
});

module.exports = router;
