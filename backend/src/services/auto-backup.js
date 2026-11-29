const fs = require('fs');
const path = require('path');
const { db, DB_PATH, DATA_DIR } = require('../db');

const DAILY_DIR = path.join(DATA_DIR, 'backups', 'daily');
const MAX_DAILY_BACKUPS = 14;

function runDailyBackupIfNeeded() {
    try {
        fs.mkdirSync(DAILY_DIR, { recursive: true });
        const today = new Date().toISOString().split('T')[0];
        const target = path.join(DAILY_DIR, `egs_trips_${today}.db`);
        if (fs.existsSync(target)) return;

        try {
            const safeTarget = target.replace(/\\/g, '/');
            db.exec(`VACUUM INTO '${safeTarget}'`);
            console.log(`[Backup] Respaldo diario atómico (VACUUM INTO): ${path.basename(target)}`);
        } catch (vacErr) {
            console.warn('[Backup] VACUUM INTO falló, usando copia checkpoint:', vacErr.message);
            try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* ignore */ }
            if (fs.existsSync(DB_PATH)) {
                fs.copyFileSync(DB_PATH, target);
                console.log(`[Backup] Respaldo diario por copia guardado: ${path.basename(target)}`);
            }
        }

        const files = fs.readdirSync(DAILY_DIR)
            .filter(f => f.startsWith('egs_trips_') && f.endsWith('.db'))
            .sort();
        while (files.length > MAX_DAILY_BACKUPS) {
            const oldest = files.shift();
            try { fs.unlinkSync(path.join(DAILY_DIR, oldest)); } catch { /* ignore */ }
        }
    } catch (err) {
        console.warn('[Backup] Error en respaldo diario automático:', err.message);
    }
}

function startDailyBackupScheduler() {
    runDailyBackupIfNeeded();
    const timer = setInterval(runDailyBackupIfNeeded, 60 * 60 * 1000);
    if (timer.unref) timer.unref();
}

module.exports = { startDailyBackupScheduler, runDailyBackupIfNeeded };
