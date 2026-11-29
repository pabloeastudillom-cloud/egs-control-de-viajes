require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { verifyUploadRequest } = require('./services/upload-sign');

// Initialize DB & seed data
const { db } = require('./db');
const { startDailyBackupScheduler } = require('./services/auto-backup');
startDailyBackupScheduler();

const { UPLOADS_DIR } = require('./middleware/upload');
const authRoutes = require('./routes/auth');
const workersRoutes = require('./routes/workers');
const tripsRoutes = require('./routes/trips');
const settingsRoutes = require('./routes/settings');
const reportsRoutes = require('./routes/reports');
const notificationsRoutes = require('./routes/notifications');

const app = express();
const PORT = Number(process.env.PORT) || 4000;

// Proxy & fingerprinting hardening
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Per-request correlation ID
app.use((req, res, next) => {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
});

app.use(helmet({
    contentSecurityPolicy: false, // Allows CDN fonts & Chart.js on the web panel
    crossOriginResourcePolicy: { policy: 'cross-origin' } // Allows mobile app to load receipt images
}));
app.use(cors({
    origin: process.env.CORS_ORIGIN || '*',
    exposedHeaders: ['X-Request-Id', 'Retry-After']
}));
const IS_PROD = process.env.NODE_ENV === 'production';
if (IS_PROD) {
    // Logging estructurado (JSON por línea) para agregadores en producción
    app.use(morgan((tokens, req, res) => JSON.stringify({
        t: new Date().toISOString(),
        rid: res.getHeader('X-Request-Id') || null,
        method: tokens.method(req, res),
        url: String(tokens.url(req, res) || '').split('?')[0],
        status: Number(tokens.status(req, res)),
        ms: Number(tokens['response-time'](req, res)),
        ip: req.ip
    })));
} else {
    app.use(morgan('dev'));
}

// Compresión gzip sin dependencias (texto: JSON/HTML/CSS/JS/SVG) con control de backpressure
const zlib = require('zlib');
app.use((req, res, next) => {
    if (
        req.method === 'HEAD' ||
        !/\bgzip\b/i.test(req.headers['accept-encoding'] || '') ||
        req.path === '/api/notifications/stream'
    ) {
        return next();
    }
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const origWriteHead = res.writeHead.bind(res);
    let gz = null;
    let decided = false;
    let pausedBySocket = false;
    let endCb = null;
    let ended = false;

    function ensureDecision() {
        if (decided) return;
        decided = true;
        if (res.headersSent) return;
        const type = String(res.getHeader('Content-Type') || '');
        const compressible = /json|text\/|javascript|svg|xml/i.test(type);
        if (
            !compressible ||
            res.getHeader('Content-Encoding') ||
            res.statusCode === 204 ||
            res.statusCode === 304 ||
            res.statusCode === 206
        ) {
            return;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        gz = zlib.createGzip({ level: 6 });
        gz.on('data', (chunk) => {
            if (!origWrite(chunk)) {
                pausedBySocket = true;
                gz.pause();
            }
        });
        gz.on('drain', () => {
            if (!pausedBySocket) res.emit('drain');
        });
        gz.on('end', () => {
            if (!ended) {
                ended = true;
                if (typeof endCb === 'function') origEnd(endCb);
                else origEnd();
            }
        });
        gz.on('error', () => {
            if (!ended) {
                ended = true;
                origEnd();
            }
        });
        res.on('drain', () => {
            if (pausedBySocket && gz) {
                pausedBySocket = false;
                gz.resume();
            }
        });
        res.on('close', () => {
            if (gz && !gz.destroyed) gz.destroy();
        });
    }

    res.writeHead = (statusCode, reasonPhrase, headers) => {
        res.statusCode = statusCode;
        const hdrs = (typeof reasonPhrase === 'object' && reasonPhrase !== null)
            ? reasonPhrase
            : (typeof headers === 'object' && headers !== null ? headers : null);
        if (hdrs) {
            for (const [k, v] of Object.entries(hdrs)) {
                if (v !== undefined) res.setHeader(k, v);
            }
        }
        ensureDecision();
        return typeof reasonPhrase === 'string'
            ? origWriteHead(statusCode, reasonPhrase)
            : origWriteHead(statusCode);
    };

    res.write = (chunk, encoding, cb) => {
        ensureDecision();
        if (gz) return gz.write(chunk, encoding, cb);
        return origWrite(chunk, encoding, cb);
    };

    res.end = (chunk, encoding, cb) => {
        ensureDecision();
        if (gz) {
            endCb = typeof chunk === 'function' ? chunk : (typeof encoding === 'function' ? encoding : cb);
            if (chunk !== undefined && chunk !== null && chunk !== '' && typeof chunk !== 'function') {
                gz.write(chunk, typeof encoding === 'string' ? encoding : undefined);
            }
            gz.end();
            return res;
        }
        return origEnd(chunk, encoding, cb);
    };
    next();
});
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

/**
 * Zero-dependency sliding-window rate limiter keyed by client IP.
 */
function createRateLimiter({ windowMs, max, keyPrefix, skip }) {
    const hitsByClient = new Map();

    const sweepTimer = setInterval(() => {
        const cutoff = Date.now() - windowMs;
        for (const [key, timestamps] of hitsByClient.entries()) {
            while (timestamps.length > 0 && timestamps[0] <= cutoff) {
                timestamps.shift();
            }
            if (timestamps.length === 0) {
                hitsByClient.delete(key);
            }
        }
    }, windowMs);
    if (sweepTimer.unref) sweepTimer.unref();

    return (req, res, next) => {
        if (skip && skip(req)) return next();

        const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
        const key = `${keyPrefix}:${clientIp}`;
        const now = Date.now();
        const cutoff = now - windowMs;

        let timestamps = hitsByClient.get(key);
        if (!timestamps) {
            if (hitsByClient.size >= 10000) {
                const oldestKey = hitsByClient.keys().next().value;
                if (oldestKey !== undefined) hitsByClient.delete(oldestKey);
            }
            timestamps = [];
            hitsByClient.set(key, timestamps);
        }

        while (timestamps.length > 0 && timestamps[0] <= cutoff) {
            timestamps.shift();
        }

        if (timestamps.length >= max) {
            const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSec));
            res.setHeader('X-RateLimit-Limit', String(max));
            res.setHeader('X-RateLimit-Remaining', '0');
            return res.status(429).json({
                error: 'Demasiadas solicitudes. Por favor intenta nuevamente en unos segundos.',
                retryAfter: retryAfterSec
            });
        }

        timestamps.push(now);
        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - timestamps.length)));
        next();
    };
}

const authLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    keyPrefix: 'auth'
});

const apiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 300,
    keyPrefix: 'api',
    skip: (req) => req.path === '/notifications/stream' || req.path === '/notifications/stream/'
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/recovery', authLimiter);
app.use('/api', apiLimiter);

// Health check
app.get('/api/health', (_req, res) => {
    res.json({
        status: 'ok',
        service: 'EGS Control de Viajes API',
        version: '4.5.0',
        uptimeSec: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

// Bóveda de comprobantes: solo URLs firmadas (HMAC) vigentes pueden leer /uploads
app.use('/uploads', (req, res, next) => {
    const filename = decodeURIComponent((req.path || '').replace(/^\//, ''));
    if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
        return res.status(404).json({ error: 'Not found' });
    }
    if (!verifyUploadRequest(filename, req.query.exp, req.query.sig)) {
        return res.status(403).json({ error: 'Enlace del comprobante inválido o expirado' });
    }
    res.setHeader('Cache-Control', 'private, max-age=3600');
    next();
}, express.static(UPLOADS_DIR, { dotfiles: 'deny', index: false }));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/workers', workersRoutes);
app.use('/api/trips', tripsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/notifications', notificationsRoutes);

const BLOCKED_PREFIXES = ['/backend', '/mobile'];
const BLOCKED_EXTENSIONS = ['.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3', '.env', '.gs', '.md', '.yaml', '.yml', '.log'];
const BLOCKED_FILENAMES = new Set(['dockerfile', 'package.json', 'package-lock.json']);

/**
 * Blocks direct HTTP access to backend, mobile, dotfiles, DBs, configs, and docs
 * before serving the web frontend from WEB_DIR.
 */
function blockSensitiveStaticPaths(req, res, next) {
    let decoded;
    try {
        decoded = decodeURIComponent(req.path || '/');
    } catch {
        return res.status(404).json({ error: 'Not found' });
    }

    if (decoded.includes('\0')) {
        return res.status(404).json({ error: 'Not found' });
    }

    const normalized = path.posix.normalize(decoded.replace(/\\/g, '/'));
    const trimmed = normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
    const lower = trimmed.toLowerCase();
    const segments = lower.split('/').filter(Boolean);

    if (BLOCKED_PREFIXES.some(prefix => lower === prefix || lower.startsWith(`${prefix}/`))) {
        return res.status(404).json({ error: 'Not found' });
    }

    if (segments.some(seg => seg.startsWith('.'))) {
        return res.status(404).json({ error: 'Not found' });
    }

    if (BLOCKED_EXTENSIONS.some(ext => lower.endsWith(ext))) {
        return res.status(404).json({ error: 'Not found' });
    }

    const baseName = segments[segments.length - 1] || '';
    if (BLOCKED_FILENAMES.has(baseName) || baseName.startsWith('dockerfile.') || baseName.startsWith('.env')) {
        return res.status(404).json({ error: 'Not found' });
    }

    next();
}

// Serve the EGS Web Panel from parent directory (trip-tracker/)
const WEB_DIR = path.join(__dirname, '..', '..');
app.use(blockSensitiveStaticPaths);
app.use(express.static(WEB_DIR, {
    index: 'index.html',
    extensions: ['html'],
    dotfiles: 'deny'
}));

// Error handler
app.use((err, _req, res, _next) => {
    console.error('[API Error]', err);
    res.status(err.status || 500).json({ error: err.message || 'Error interno del servidor' });
});

const HOST = process.env.HOST;
const onListen = () => {
    console.log(`\n🚀 EGS Backend + Web Panel activo en:`);
    console.log(`   Local:   http://localhost:${PORT}`);
    console.log(`   API:     http://localhost:${PORT}/api/health\n`);
};
const server = HOST ? app.listen(PORT, HOST, onListen) : app.listen(PORT, onListen);

let isShuttingDown = false;
function gracefulShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`\n[Server] Señal ${signal} recibida. Cerrando servidor HTTP y SQLite...`);

    const forceTimer = setTimeout(() => {
        console.warn('[Server] Timeout de cierre; cerrando conexiones activas.');
        if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
        }
        try {
            if (db && db.isOpen !== false) db.close();
        } catch { /* ignore */ }
        process.exit(1);
    }, 8000);
    if (forceTimer.unref) forceTimer.unref();

    server.close((err) => {
        clearTimeout(forceTimer);
        if (err) {
            console.error('[Server] Error al cerrar HTTP server:', err.message);
        }
        try {
            if (db && db.isOpen !== false) {
                db.close();
                console.log('[DB] Conexión SQLite cerrada limpiamente.');
            }
        } catch (dbErr) {
            console.warn('[DB] Error cerrando SQLite:', dbErr.message);
        }
        process.exit(err ? 1 : 0);
    });

    if (typeof server.closeIdleConnections === 'function') {
        server.closeIdleConnections();
    }
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
