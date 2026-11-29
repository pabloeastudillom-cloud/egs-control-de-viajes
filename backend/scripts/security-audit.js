// Auditoría de seguridad, gobernanza y rendimiento de EGS (se ejecuta vía `npm test`)
const crypto = require('crypto');
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const totp = require('../src/services/totp');

const BASE = process.env.API_URL || 'http://127.0.0.1:4000';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0S8AAAAASUVORK5CYII=', 'base64');
let step = 0;
const ok = (msg) => console.log(`  ✓ ${++step}. ${msg}`);

function uniquePng() {
    return `data:image/png;base64,${Buffer.concat([PNG, crypto.randomBytes(12)]).toString('base64')}`;
}
function randDhash() {
    let h = crypto.randomBytes(8).toString('hex');
    return h === '0000000000000000' ? 'a5a5a5a5a5a5a5a5' : h;
}
function uniqueCfdiXml(price = 85, date = '2026-04-06') {
    const uuid = crypto.randomUUID().toUpperCase();
    const total = Number(price || 85).toFixed(2);
    const sub = (Number(price || 85) / 1.16).toFixed(2);
    const iva = (Number(total) - Number(sub)).toFixed(2);
    return `<?xml version="1.0" encoding="utf-8"?><cfdi:Comprobante Version="4.0" Fecha="${date}T09:15:00" SubTotal="${sub}" Total="${total}" Moneda="MXN"><cfdi:Emisor Rfc="UBE131015ABC" Nombre="UBER MEXICO"/><cfdi:Receptor Rfc="EGS010101XYZ" Nombre="EGS SA DE CV"/><cfdi:Impuestos TotalImpuestosTrasladados="${iva}"/><cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}"/></cfdi:Complemento></cfdi:Comprobante>`;
}
async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (body) h['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, headers: res.headers };
}
function assert(cond, msg) { if (!cond) throw new Error(`FALLO: ${msg}`); }

async function login(identifier, password) {
    const r = await call('/api/auth/login', { method: 'POST', body: { identifier, password } });
    assert(r.status === 200, `login ${identifier} (${r.status}: ${JSON.stringify(r.data)})`);
    return r.data;
}

(async () => {
    console.log('Auditoría EGS — seguridad / gobernanza / rendimiento');
    const admin = await login('ADMIN', '1234');
    const worker = await login('EMP-001', 'pass123');
    const worker2 = await login('EMP-002', 'pass123');
    const created = [];
    const mkTrip = async (token, extra = {}) => {
        const { cfdiXml, ...rest } = extra;
        const r = await call('/api/trips', {
            method: 'POST', token,
            body: {
                service: 'uber',
                origin: 'entrance',
                destination: 'Hermosillo',
                screenshot: uniquePng(),
                receiptDhash: randDhash(),
                cfdiXml: cfdiXml !== undefined ? cfdiXml : uniqueCfdiXml(extra.price || 85, extra.date || '2026-04-06'),
                ...rest
            }
        });
        assert(r.status === 201, `crear viaje (${r.status}: ${JSON.stringify(r.data)})`);
        created.push(r.data.trip.id);
        return r.data.trip;
    };

    try {
        // ---- R1: Bóveda de comprobantes ----
        const t1 = await mkTrip(worker.token, { date: '2026-02-10', price: 95 });
        assert(/\?exp=\d+&sig=[0-9a-f]{32}$/.test(t1.screenshotUrl), 'screenshotUrl debe venir firmada');
        const fileUrl = t1.screenshotUrl;
        const good = await fetch(`${BASE}${fileUrl}`);
        assert(good.status === 200, `URL firmada válida debe dar 200 (dio ${good.status})`);
        const bare = await fetch(`${BASE}${fileUrl.split('?')[0]}`);
        assert(bare.status === 403, `/uploads sin firma debe dar 403 (dio ${bare.status})`);
        const tampered = await fetch(`${BASE}${fileUrl.replace(/sig=([0-9a-f])/, (_, c) => `sig=${c === '0' ? '1' : '0'}`)}`);
        assert(tampered.status === 403, `firma alterada debe dar 403 (dio ${tampered.status})`);
        const expired = await fetch(`${BASE}${fileUrl.replace(/exp=\d+/, 'exp=1000')}`);
        assert(expired.status === 403, `URL expirada/manipulada debe dar 403 (dio ${expired.status})`);
        ok('/uploads protegido: firma válida 200 · sin firma/alterada/expirada 403');

        for (const p of ['/backend/data/egs_trips.db', '/backend/.env', '/mobile/package.json', '/Dockerfile', '/.git/HEAD']) {
            const r = await fetch(`${BASE}${p}`);
            assert(r.status === 404, `${p} debe dar 404 (dio ${r.status})`);
        }
        ok('Archivos internos (/backend, /mobile, Dockerfile, dotfiles) → 404');

        const gz = await fetch(`${BASE}/index.html`, { headers: { 'Accept-Encoding': 'gzip' } });
        assert(gz.headers.get('content-encoding') === 'gzip', 'index.html debe ir comprimido con gzip');
        const gzApi = await fetch(`${BASE}/api/health`, { headers: { 'Accept-Encoding': 'gzip' } });
        assert(gzApi.headers.get('content-encoding') === 'gzip', '/api/health debe ir con gzip');
        assert((await gzApi.json()).status === 'ok', 'cuerpo gzip legible');
        ok('Compresión gzip activa (HTML y JSON) y legible');

        // Revocación JWT + cambio de contraseña autoservicio
        const chg = await call('/api/auth/change-password', { method: 'PUT', token: worker2.token, body: { currentPassword: 'pass123', newPassword: 'nueva-clave-1' } });
        assert(chg.status === 200, `cambio de contraseña (${chg.status})`);
        const old = await call('/api/auth/me', { token: worker2.token });
        assert(old.status === 401, `token anterior debe quedar revocado (dio ${old.status})`);
        const w2b = await login('EMP-002', 'nueva-clave-1');
        const back = await call('/api/auth/change-password', { method: 'PUT', token: w2b.token, body: { currentPassword: 'nueva-clave-1', newPassword: 'pass123' } });
        assert(back.status === 200, 'restaurar contraseña');
        const w2c = await login('EMP-002', 'pass123');
        ok('Cambio de contraseña autoservicio + revocación inmediata de sesiones JWT');

        // ---- 2FA TOTP ----
        const setup = await call('/api/auth/2fa/setup', { method: 'POST', token: admin.token });
        assert(setup.status === 200 && setup.data.secret && setup.data.otpauthUri.startsWith('otpauth://totp/'), '2FA setup');
        const badEnable = await call('/api/auth/2fa/enable', { method: 'POST', token: admin.token, body: { code: '000000' } });
        assert(badEnable.status === 400, '2FA no debe activarse con código inválido');
        const en = await call('/api/auth/2fa/enable', { method: 'POST', token: admin.token, body: { code: totp.generateToken(setup.data.secret) } });
        assert(en.status === 200 && en.data.enabled, '2FA enable');
        const step1 = await call('/api/auth/login', { method: 'POST', body: { identifier: 'ADMIN', password: '1234' } });
        assert(step1.data.twofaRequired && step1.data.challenge && !step1.data.token, 'login admin debe pedir 2FA y no entregar token');
        const bad2fa = await call('/api/auth/login/2fa', { method: 'POST', body: { challenge: step1.data.challenge, code: '123456' === totp.generateToken(setup.data.secret) ? '654321' : '123456' } });
        assert(bad2fa.status === 401, 'código 2FA incorrecto debe dar 401');
        const good2fa = await call('/api/auth/login/2fa', { method: 'POST', body: { challenge: step1.data.challenge, code: totp.generateToken(setup.data.secret) } });
        assert(good2fa.status === 200 && good2fa.data.token, '2FA correcto entrega token');
        const adminTok = good2fa.data.token;
        const dis = await call('/api/auth/2fa/disable', { method: 'POST', token: adminTok, body: { code: totp.generateToken(setup.data.secret) } });
        assert(dis.status === 200 && dis.data.enabled === false, '2FA disable');
        const plain = await call('/api/auth/login', { method: 'POST', body: { identifier: 'ADMIN', password: '1234' } });
        assert(plain.data.token, 'tras desactivar 2FA el login vuelve a ser directo');
        const A = plain.data.token;
        ok('2FA TOTP: setup → enable → reto en login → código malo 401 → código bueno → disable');

        // ---- R2: Políticas ----
        const origGov = (await call('/api/settings/governance', { token: A })).data;
        const setGov = await call('/api/settings/governance', { method: 'PUT', token: A, body: { policy: { maxTripsPerDay: 1, maxTripsPerWeek: 50, highAmountMultiplier: 1.5 } } });
        assert(setGov.status === 200 && setGov.data.policy.maxTripsPerDay === 1, 'configurar política');
        const badGov = await call('/api/settings/governance', { method: 'PUT', token: A, body: { policy: { maxTripsPerDay: 0 } } });
        assert(badGov.status === 400, 'política inválida debe rechazarse (400)');
        await mkTrip(w2c.token, { date: '2026-02-11', price: 70 });
        const p2 = await mkTrip(w2c.token, { date: '2026-02-11', price: 71 });
        assert(p2.policyFlags.some(f => f.code === 'max_trips_day'), 'segundo viaje del día debe marcar max_trips_day');
        const p3 = await mkTrip(w2c.token, { date: '2026-02-12', price: 500 });
        assert(p3.policyFlags.some(f => f.code === 'high_amount'), 'monto atípico (>1.5× tope) debe marcarse');
        await call('/api/settings/governance', { method: 'PUT', token: A, body: { policy: origGov.policy } });
        ok('Motor de políticas: máx. viajes/día y monto atípico marcados; validación de límites');

        // ---- R2: Presupuestos 80% / 100% ----
        await call('/api/settings/governance', { method: 'PUT', token: A, body: { budgets: { ...origGov.budgets, Chihuahua: 100 } } });
        const b0 = (await call('/api/reports/budget?month=2026-03', { token: A })).data.sedes.find(s => s.location === 'Chihuahua');
        assert(b0.level === 'ok' && b0.budget === 100, 'presupuesto inicial ok');
        await mkTrip(worker.token, { date: '2026-03-05', price: 85, destination: 'Chihuahua' });
        const b1 = (await call('/api/reports/budget?month=2026-03', { token: A })).data.sedes.find(s => s.location === 'Chihuahua');
        assert(b1.level === 'warning' && b1.pct === 85, `85% debe ser warning (fue ${b1.level} ${b1.pct})`);
        await mkTrip(worker.token, { date: '2026-03-06', price: 30, destination: 'Chihuahua' });
        const b2 = (await call('/api/reports/budget?month=2026-03', { token: A })).data.sedes.find(s => s.location === 'Chihuahua');
        assert(b2.level === 'critical' && b2.pct >= 100, `>=100% debe ser critical (fue ${b2.level})`);
        assert(b2.projected >= b2.spent && b2.burnRatePerDay > 0, 'burn-rate y proyección calculados');
        await call('/api/settings/governance', { method: 'PUT', token: A, body: { budgets: origGov.budgets } });
        ok('Presupuesto por sede: ok → 80% warning → 100% critical con burn-rate');

        // ---- R2: Expediente ----
        const d = (await call('/api/reports/audit-dossier?month=2026-02', { token: A })).data;
        assert(d.totals.trips >= 4 && d.bySede.length >= 1 && d.workers.length >= 2 && d.budget && d.flagged.length >= 2, 'expediente con totales, sedes, colaboradores, presupuesto y marcados');
        const denied = await call('/api/reports/audit-dossier?month=2026-02', { token: worker.token });
        assert(denied.status === 403, 'colaborador no debe acceder al expediente');
        ok(`Expediente mensual: ${d.totals.trips} viajes, ${d.flagged.length} marcados; acceso solo admin`);

        // ---- v39: Green Lane (Trust Score) + CFDI 4.0 + What-If ----
        await call('/api/settings/governance', { method: 'PUT', token: A, body: { policy: { ...origGov.policy, autoApproveEnabled: true, autoApproveMinScore: 90 } } });
        const glClean = await mkTrip(worker.token, { date: '2026-04-06', price: 85 }); // lunes limpio
        assert(glClean.trustLane === 'green' && glClean.trustScore >= 90 && glClean.autoApproved === true && glClean.status === 'approved', `Carril Verde debe auto-aprobar viaje limpio (score=${glClean.trustScore}, lane=${glClean.trustLane}, status=${glClean.status})`);
        const glWknd = await mkTrip(worker.token, { date: '2026-04-04', price: 85 }); // sábado
        assert(glWknd.status === 'pending' && glWknd.autoApproved === false && glWknd.trustScore < 90, 'Viaje en fin de semana no debe auto-aprobarse');
        await call('/api/settings/governance', { method: 'PUT', token: A, body: { policy: origGov.policy } });
        ok(`Carril Verde (Trust Score): limpio ${glClean.trustScore}/100 auto-aprobado · fin de semana ${glWknd.trustScore}/100 en revisión`);

        const sampleUuid = crypto.randomUUID().toUpperCase();
        const sampleXml = `<?xml version="1.0" encoding="utf-8"?><cfdi:Comprobante Version="4.0" Fecha="2026-04-07T09:15:00" SubTotal="73.28" Total="85.00" Moneda="MXN"><cfdi:Emisor Rfc="UBE131015ABC" Nombre="UBER MEXICO"/><cfdi:Receptor Rfc="EGS010101XYZ" Nombre="EGS SA DE CV"/><cfdi:Impuestos TotalImpuestosTrasladados="11.72"/><cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${sampleUuid}"/></cfdi:Complemento></cfdi:Comprobante>`;
        const cfdiParse = await call('/api/trips/parse-cfdi', { method: 'POST', token: worker.token, body: { xml: sampleXml } });
        assert(cfdiParse.status === 200 && cfdiParse.data.uuid === sampleUuid && cfdiParse.data.total === 85, 'parse-cfdi debe extraer UUID y total');
        const cfdiTrip = await mkTrip(worker.token, { date: '2026-04-07', price: 85, cfdiXml: sampleXml });
        assert(cfdiTrip.cfdiVerified === true && cfdiTrip.cfdiUuid === sampleUuid, 'viaje con CFDI válido debe marcarse cfdiVerified=true');
        const dupCfdi = await call('/api/trips', {
            method: 'POST', token: worker.token,
            body: { service: 'uber', origin: 'entrance', destination: 'Hermosillo', date: '2026-04-08', price: 85, screenshot: uniquePng(), receiptDhash: randDhash(), cfdiXml: sampleXml }
        });
        const workerNoCfdi = await call('/api/trips', {
            method: 'POST', token: worker.token,
            body: { service: 'uber', origin: 'entrance', destination: 'Hermosillo', date: '2026-04-08', price: 85, screenshot: uniquePng(), receiptDhash: randDhash() }
        });
        assert(workerNoCfdi.status === 201 && workerNoCfdi.data.trip?.id, `agente debe poder subir viaje sin XML (dio ${workerNoCfdi.status})`);
        created.push(workerNoCfdi.data.trip.id);
        const adminNoCfdi = await call('/api/trips', {
            method: 'POST', token: A,
            body: { workerId: 'EMP-001', workerName: 'Carlos López', service: 'uber', origin: 'entrance', destination: 'Hermosillo', date: '2026-04-09', price: 85, screenshot: uniquePng(), receiptDhash: randDhash() }
        });
        assert(adminNoCfdi.status === 400, `admin sin factura XML debe rechazarse con 400 (dio ${adminNoCfdi.status})`);
        assert(dupCfdi.status === 409 && dupCfdi.data.code === 'DUPLICATE_CFDI', `UUID CFDI repetido debe dar 409 (dio ${dupCfdi.status})`);
        ok('Validador CFDI 4.0 XML: opcional para agentes (201), obligatorio para admin (400) y bloqueo 409 duplicado');

        const wi = await call('/api/reports/what-if?cap=80&excludeWeekends=true', { token: A });
        assert(wi.status === 200 && wi.data.simulatedCap === 80 && wi.data.savings >= 0 && Array.isArray(wi.data.bySede), 'What-If CFO debe proyectar ahorro');
        ok('Simulador CFO What-If verificado');

        // ---- Activos estáticos + gzip (backpressure) + 304 + HEAD ----
        const baseUrl = new URL(BASE);
        const webRoot = path.resolve(__dirname, '..', '..');
        const rawReq = (reqPath, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
            const req = http.request({
                hostname: baseUrl.hostname,
                port: baseUrl.port || 80,
                path: reqPath,
                method,
                headers: { 'Accept-Encoding': 'gzip, deflate, br', ...headers },
                timeout: 5000
            }, (res) => {
                const chunks = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
            });
            req.on('timeout', () => { req.destroy(new Error(`Timeout en ${method} ${reqPath}`)); });
            req.on('error', reject);
            req.end();
        });

        const compressibleAssets = [
            ['/', 'index.html'],
            ['/sw.js', 'sw.js'],
            ['/index.css?v=43', 'index.css'],
            ['/app.js?v=43', 'app.js'],
            ['/dashboard.js?v=43', 'dashboard.js'],
            ['/reports.js?v=43', 'reports.js']
        ];
        let rootEtag = null;
        for (const [reqPath, diskRel] of compressibleAssets) {
            const r = await rawReq(reqPath);
            assert(r.status === 200, `${reqPath} debe dar 200 (dio ${r.status})`);
            assert(r.headers['content-encoding'] === 'gzip', `${reqPath} debe venir con gzip`);
            const decoded = zlib.gunzipSync(r.body);
            const diskSize = fs.statSync(path.join(webRoot, diskRel)).size;
            assert(decoded.length === diskSize, `${reqPath} tamaño descomprimido (${decoded.length}) debe igualar disco (${diskSize})`);
            if (reqPath === '/') rootEtag = r.headers.etag;
        }
        const imgRes = await rawReq('/assets/egs-login-bg.jpg');
        assert(imgRes.status === 200, `/assets/egs-login-bg.jpg debe dar 200 (dio ${imgRes.status})`);
        assert(imgRes.headers['content-encoding'] !== 'gzip', 'imagen binaria no debe recomprimirse con gzip');
        assert(rootEtag, 'ETag en / requerido para prueba 304');
        const res304 = await rawReq('/', { headers: { 'If-None-Match': rootEtag } });
        assert(res304.status === 304 && res304.body.length === 0, `304 debe venir vacío (status=${res304.status}, bytes=${res304.body.length})`);
        assert(res304.headers['content-encoding'] !== 'gzip', '304 no debe llevar Content-Encoding: gzip');
        const headRes = await rawReq('/', { method: 'HEAD' });
        assert(headRes.status === 200, `HEAD / debe responder 200 sin colgarse (dio ${headRes.status})`);
        ok('Activos estáticos (>=16 KB) con gzip backpressure, imagen binaria, 304 y HEAD verificados');

        // ---- Latencia ----
        const times = [];
        for (let i = 0; i < 60; i++) {
            const t0 = process.hrtime.bigint();
            const r = await call('/api/trips', { token: A });
            times.push(Number(process.hrtime.bigint() - t0) / 1e6);
            assert(r.status === 200, 'GET /api/trips');
        }
        times.sort((a, b) => a - b);
        const p95 = times[Math.floor(times.length * 0.95) - 1];
        assert(p95 < 50, `p95 de GET /api/trips = ${p95.toFixed(1)}ms (límite 50ms)`);
        ok(`Latencia GET /api/trips: p95 = ${p95.toFixed(1)} ms (< 50 ms)`);

        for (const id of created) await call(`/api/trips/${id}`, { method: 'DELETE', token: A });
        console.log('SECURITY_AUDIT_PASSED');
    } catch (err) {
        for (const id of created) { try { await call(`/api/trips/${id}`, { method: 'DELETE', token: admin.token }); } catch { /* ignore */ } }
        throw err;
    }
})().catch((err) => {
    console.error('AUDITORÍA FALLÓ:', err.message);
    process.exit(1);
});
