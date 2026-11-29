const jwt = require('jsonwebtoken');
const { db } = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'egs-dev-secret-change-me';

function signToken(user) {
    return jwt.sign(
        {
            id: user.id,
            workerId: user.worker_id || user.workerId,
            name: user.name,
            role: user.role,
            tv: Number(user.token_version || 1)
        },
        JWT_SECRET,
        { expiresIn: '14d' }
    );
}

function extractSessionToken(req, allowQuery = false) {
    const header = String(req?.headers?.authorization || '');
    if (header.startsWith('Bearer ')) return header.slice(7).trim();
    if (allowQuery && req?.query?.t) return String(req.query.t).trim();
    return null;
}

function verifyActiveSession(token) {
    if (!token) return null;
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (!decoded || !decoded.id) return null;

        const user = db.prepare(
            'SELECT id, worker_id, name, role, active, token_version FROM users WHERE id = ?'
        ).get(decoded.id);

        if (!user || !user.active) return null;
        if (decoded.tv !== undefined && Number(decoded.tv) !== Number(user.token_version || 1)) {
            return null;
        }

        return {
            id: user.id,
            workerId: user.worker_id,
            name: user.name,
            role: user.role
        };
    } catch {
        return null;
    }
}

function requireAuth(req, res, next) {
    const token = extractSessionToken(req, false);
    if (!token) {
        return res.status(401).json({ error: 'Token de autenticación requerido' });
    }
    const decoded = verifyActiveSession(token);
    if (!decoded) {
        return res.status(401).json({ error: 'Sesión inválida o expirada' });
    }
    req.user = decoded;
    next();
}

function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Acceso restringido a administradores' });
    }
    next();
}

function signChallenge(user) {
    return jwt.sign({ purpose: '2fa', id: user.id }, JWT_SECRET, { expiresIn: '5m' });
}

function verifyChallenge(token) {
    try {
        const d = jwt.verify(token, JWT_SECRET);
        return d && d.purpose === '2fa' ? d : null;
    } catch {
        return null;
    }
}

module.exports = {
    signToken,
    signChallenge,
    verifyChallenge,
    extractSessionToken,
    verifyActiveSession,
    requireAuth,
    requireAdmin
};
