const fs = require('fs');
const path = require('path');
const express = require('express');
const { db, getReimbursementCap, getLocations, getGeminiApiKey, formatTripRow, isMonthClosed } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { upload, saveBase64Image, UPLOADS_DIR } = require('../middleware/upload');
const { logAudit, notifyWorker, notifyTripStatus, emitAdminEvent, money, serviceLabel, fmtDate } = require('../services/audit');
const {
    computeSha256FromInput,
    normalizeDHash,
    normalizeFolio,
    buildLogicalFingerprint,
    findDuplicateMatches,
    parseReceiptTextHeuristics,
    extractReceiptWithGemini
} = require('../services/receipt-intel');

const { signUploadUrl } = require('../services/upload-sign');
const { evaluatePolicy, budgetStatus, computeTrustScore } = require('../services/governance');
const { parseCfdiXml, findDuplicateCfdi } = require('../services/cfdi');

const router = express.Router();
const VALID_SERVICES = ['uber', 'didi', 'indrive', 'otro'];
const STATUS_LABELS = { pending: 'Pendiente', approved: 'Aprobado', rejected: 'Rechazado' };

function tryDeleteOrphanUpload(fileUrl, ignoreTripId = null) {
    if (!fileUrl || typeof fileUrl !== 'string' || !fileUrl.startsWith('/uploads/')) return;
    try {
        const query = ignoreTripId
            ? 'SELECT 1 FROM trips WHERE screenshot_url = ? AND id != ? LIMIT 1'
            : 'SELECT 1 FROM trips WHERE screenshot_url = ? LIMIT 1';
        const params = ignoreTripId ? [fileUrl, ignoreTripId] : [fileUrl];
        const shared = db.prepare(query).get(...params);
        if (!shared) {
            const filename = path.basename(fileUrl);
            const targetPath = path.join(UPLOADS_DIR, filename);
            if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
        }
    } catch { /* ignore */ }
}

function optionalScreenshotUpload(req, res, next) {
    const ct = req.headers['content-type'] || '';
    if (ct.includes('multipart/form-data')) {
        return upload.single('screenshot')(req, res, (err) => {
            if (err) return res.status(400).json({ error: err.message });
            next();
        });
    }
    next();
}

// GET /api/trips
router.get('/', requireAuth, (req, res) => {
    const { workerId, service, status, dateFrom, dateTo, search } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.role === 'worker') {
        conditions.push('worker_id = ?');
        params.push(req.user.workerId);
    } else if (workerId) {
        conditions.push('worker_id = ?');
        params.push(String(workerId));
    }

    if (service) { conditions.push('service = ?'); params.push(String(service)); }
    if (status) { conditions.push('status = ?'); params.push(String(status)); }
    if (dateFrom) { conditions.push('date >= ?'); params.push(String(dateFrom)); }
    if (dateTo) { conditions.push('date <= ?'); params.push(String(dateTo)); }
    if (search) {
        const like = `%${String(search).trim()}%`;
        conditions.push('(worker_name LIKE ? OR worker_id LIKE ? OR destination LIKE ? OR origin LIKE ? OR notes LIKE ?)');
        params.push(like, like, like, like, like);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.prepare(`SELECT * FROM trips ${where} ORDER BY date DESC, id DESC`).all(...params);
    res.json({ trips: rows.map(formatTripRow) });
});

// POST /api/trips/mark-paid — Marca viajes aprobados como Pagados / Transferidos y avisa al colaborador en vivo
router.post('/mark-paid', requireAuth, requireAdmin, (req, res) => {
    const { ids, reference = '' } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos un viaje aprobado' });
    }
    if (ids.length > 200) {
        return res.status(400).json({ error: 'Máximo 200 viajes por lote de pago' });
    }
    const cleanIds = [...new Set(ids.map(n => Number(n)).filter(n => Number.isInteger(n) && n > 0))];
    const cleanRef = String(reference || '').trim().slice(0, 80);
    const now = new Date().toISOString();

    const paidRows = [];
    db.exec('BEGIN');
    try {
        const updateStmt = db.prepare(`
            UPDATE trips
            SET paid_at = ?, paid_by = ?, payment_reference = ?
            WHERE id = ? AND status = 'approved' AND paid_at IS NULL
        `);
        for (const id of cleanIds) {
            const row = db.prepare("SELECT * FROM trips WHERE id = ? AND status = 'approved' AND paid_at IS NULL").get(id);
            if (!row) continue;
            updateStmt.run(now, req.user.name, cleanRef, id);
            paidRows.push(row);
        }
        db.exec('COMMIT');
    } catch {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: 'No se pudo registrar el pago en lote' });
    }

    let totalPaid = 0;
    for (const r of paidRows) {
        totalPaid += Number(r.reimbursed_amount || r.price || 0);
        notifyWorker(r.worker_id, {
            tripId: r.id,
            type: 'approved',
            title: 'Reembolso pagado',
            message: `Tu reembolso de ${serviceLabel(r.service)} (${fmtDate(r.date)}) por ${money(r.reimbursed_amount || r.price)} fue marcado como pagado${cleanRef ? ` · Ref: ${cleanRef}` : ''}.`
        });
    }

    if (paidRows.length > 0) {
        logAudit(req, 'trip.mark_paid', {
            entityId: paidRows.map(r => r.id).join(','),
            detail: `${paidRows.length} reembolso(s) pagado(s) · ${money(totalPaid)}${cleanRef ? ` · ref: ${cleanRef}` : ''}`
        });
    }

    res.json({ updated: paidRows.length, paidAt: now, paidBy: req.user.name, reference: cleanRef, totalPaid });
});

// POST /api/trips/bulk-approve — Aprueba en lote viajes pendientes fuera de periodos cerrados
router.post('/bulk-approve', requireAuth, requireAdmin, (req, res) => {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos un viaje pendiente para aprobar' });
    }
    const cleanIds = [...new Set(ids.map(n => Number(n)).filter(n => Number.isInteger(n) && n > 0))];
    if (cleanIds.length === 0) {
        return res.status(400).json({ error: 'IDs de viaje inválidos' });
    }
    if (cleanIds.length > 200) {
        return res.status(400).json({ error: 'Máximo 200 viajes por lote de aprobación' });
    }

    const now = new Date().toISOString();
    const approvedRows = [];
    let skippedClosed = 0;
    let totalReimbursed = 0;

    db.exec('BEGIN');
    try {
        const selectStmt = db.prepare("SELECT * FROM trips WHERE id = ? AND status = 'pending'");
        const updateStmt = db.prepare(`
            UPDATE trips
            SET status = 'approved', reviewed_by = ?, reviewed_at = ?, rejection_reason = NULL
            WHERE id = ? AND status = 'pending'
        `);
        for (const id of cleanIds) {
            const row = selectStmt.get(id);
            if (!row) continue;
            if (isMonthClosed(row.date)) {
                skippedClosed += 1;
                continue;
            }
            updateStmt.run(req.user.name, now, id);
            approvedRows.push(row);
            totalReimbursed += Number(row.reimbursed_amount || row.price || 0);
        }
        db.exec('COMMIT');
    } catch {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: 'No se pudo completar la aprobación en lote' });
    }

    for (const row of approvedRows) {
        notifyTripStatus(row, 'approved');
    }

    if (approvedRows.length > 0) {
        logAudit(req, 'trip.bulk_approve', {
            entityId: approvedRows.map(r => r.id).join(','),
            detail: `${approvedRows.length} viaje(s) aprobado(s) en lote · ${money(totalReimbursed)}${skippedClosed > 0 ? ` · ${skippedClosed} omitido(s) por periodo cerrado` : ''}`
        });
    }

    res.json({
        approvedCount: approvedRows.length,
        skippedClosed,
        totalReimbursed: Math.round(totalReimbursed * 100) / 100
    });
});

// POST /api/trips/parse-cfdi — Valida un XML CFDI 4.0 y detecta UUID duplicado
router.post('/parse-cfdi', requireAuth, (req, res) => {
    const xml = typeof req.body?.xml === 'string' ? req.body.xml : '';
    const parsed = parseCfdiXml(xml);
    if (!parsed.valid) {
        return res.status(400).json({ error: parsed.error || 'XML CFDI inválido' });
    }
    const dup = findDuplicateCfdi(db, parsed.uuid);
    res.json({
        ...parsed,
        duplicateTripId: dup ? Number(dup.id) : null,
        duplicateReason: dup ? `El UUID ${parsed.uuid} ya está vinculado al Viaje #${dup.id} (${dup.worker_name})` : null
    });
});

// POST /api/trips/analyze-receipt — Hybrid AI/OCR Auto-Fill + 3-Layer Anti-Duplicate Scan
router.post('/analyze-receipt', requireAuth, async (req, res) => {
    const body = req.body || {};
    const screenshot = typeof body.screenshot === 'string' ? body.screenshot : '';
    const dhash = normalizeDHash(body.dhash);
    const extractedText = typeof body.extractedText === 'string' ? body.extractedText.slice(0, 12000) : '';
    const workerId = req.user.role === 'admin'
        ? String(body.workerId || '').trim()
        : req.user.workerId;

    const sha256 = computeSha256FromInput({ base64DataUrl: screenshot });
    const locations = getLocations();
    const apiKey = getGeminiApiKey();

    let extraction = null;
    if (apiKey && screenshot.startsWith('data:image')) {
        extraction = await extractReceiptWithGemini({
            base64DataUrl: screenshot,
            apiKey,
            allowedLocations: locations
        });
    }

    if (!extraction && extractedText.trim().length >= 4) {
        extraction = parseReceiptTextHeuristics(extractedText, locations);
    }

    const effectiveDate = extraction?.date || (body.date ? String(body.date).trim() : null);
    const effectivePrice = extraction?.price ?? (Number(body.price) > 0 ? Number(body.price) : null);
    const effectiveService = extraction?.service || (body.service ? String(body.service).trim().toLowerCase() : null);
    const effectiveFolio = extraction?.receiptFolio || normalizeFolio(body.receiptFolio);

    const duplicate = findDuplicateMatches({
        db,
        sha256,
        dhash,
        receiptFolio: effectiveFolio,
        workerId,
        date: effectiveDate,
        price: effectivePrice,
        service: effectiveService
    });

    res.json({
        geminiConfigured: !!apiKey,
        extraction: extraction || {
            engine: apiKey ? 'gemini-flash' : 'none',
            service: null,
            price: null,
            date: null,
            time: null,
            origin: null,
            destination: null,
            receiptFolio: null,
            confidence: 0
        },
        duplicate,
        hashes: { sha256, dhash }
    });
});

// GET /api/trips/:id
router.get('/:id', requireAuth, (req, res) => {
    const row = db.prepare('SELECT * FROM trips WHERE id = ?').get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Viaje no encontrado' });

    if (req.user.role !== 'admin' && row.worker_id !== req.user.workerId) {
        return res.status(403).json({ error: 'No tienes permiso para ver este viaje' });
    }

    const trip = formatTripRow(row);
    if (row.duplicate_of_id) {
        const orig = db.prepare('SELECT * FROM trips WHERE id = ?').get(Number(row.duplicate_of_id));
        if (orig) {
            trip.duplicateOriginal = {
                id: orig.id,
                workerId: orig.worker_id,
                workerName: orig.worker_name,
                date: orig.date,
                service: orig.service,
                price: Number(orig.price),
                status: orig.status,
                screenshotUrl: signUploadUrl(orig.screenshot_url),
                createdAt: orig.created_at
            };
        }
    }

    res.json({ trip });
});

// POST /api/trips
router.post('/', requireAuth, optionalScreenshotUpload, (req, res) => {
    const body = req.body || {};
    const isAdmin = req.user.role === 'admin';

    const workerId = isAdmin ? String(body.workerId || '').trim() : req.user.workerId;
    const workerName = isAdmin ? String(body.workerName || '').trim() : req.user.name;
    const date = String(body.date || '').trim();
    const service = String(body.service || '').trim().toLowerCase();
    const price = Number(body.price);
    const origin = String(body.origin || '').trim();
    const destination = String(body.destination || '').trim();
    const notes = String(body.notes || '').trim();

    if (!workerId || !workerName || !date || !VALID_SERVICES.includes(service) || !Number.isFinite(price) || price <= 0 || !origin || !destination) {
        return res.status(400).json({ error: 'Completa todos los campos obligatorios (fecha, servicio, monto, tipo de viaje y ubicación)' });
    }

    const closedPeriod = isMonthClosed(date);
    if (closedPeriod) {
        return res.status(423).json({
            error: `El periodo ${closedPeriod.month_key} ya fue cerrado oficialmente por ${closedPeriod.closed_by}. No se pueden agregar viajes en ese mes.`
        });
    }

    // 3-Layer Anti-Duplicate Verification BEFORE saving receipt to disk
    const receiptSha256 = computeSha256FromInput({
        base64DataUrl: body.screenshot,
        filePath: req.file ? req.file.path : null
    });
    const receiptDhash = normalizeDHash(body.receiptDhash || body.dhash);
    const receiptFolio = normalizeFolio(body.receiptFolio);
    const receiptFingerprint = buildLogicalFingerprint({ workerId, date, price, service });

    const dupCheck = findDuplicateMatches({
        db,
        sha256: receiptSha256,
        dhash: receiptDhash,
        receiptFolio,
        workerId,
        date,
        price,
        service
    });

    if (dupCheck.isDuplicate && dupCheck.severity === 'exact' && !(isAdmin && body.forceDuplicate)) {
        if (req.file && fs.existsSync(req.file.path)) {
            try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
        }
        logAudit(req, 'trip.duplicate_blocked', {
            entityId: dupCheck.match?.id || null,
            detail: `Bloqueado ticket repetido de ${workerName} (${workerId}): ${dupCheck.match?.reason || 'duplicado exacto'}`
        });
        return res.status(409).json({
            error: `Ticket repetido bloqueado: ${dupCheck.match?.reason || 'Este comprobante ya fue registrado anteriormente.'}`,
            code: 'DUPLICATE_RECEIPT',
            duplicate: dupCheck.match
        });
    }

    let screenshotUrl = null;
    try {
        if (req.file) {
            screenshotUrl = `/uploads/${req.file.filename}`;
        } else if (body.screenshot) {
            screenshotUrl = saveBase64Image(body.screenshot);
        }
    } catch (err) {
        return res.status(400).json({ error: err.message });
    }

    if (!screenshotUrl) {
        return res.status(400).json({ error: 'Debes subir la captura de pantalla del recibo para enviar el viaje' });
    }

    // Factura Fiscal CFDI 4.0 XML: obligatoria para Admin, opcional para Agentes
    const rawCfdiXml = typeof body.cfdiXml === 'string' ? body.cfdiXml.trim() : '';
    if (isAdmin && !rawCfdiXml) {
        if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path); } catch { /* ignore */ } }
        tryDeleteOrphanUpload(screenshotUrl);
        return res.status(400).json({ error: 'Debes adjuntar la factura XML CFDI 4.0 para registrar el viaje' });
    }
    let cfdiUuid = null;
    let cfdiRfcEmisor = null;
    let cfdiTotal = null;
    let cfdiVerified = 0;
    if (rawCfdiXml) {
        const parsedCfdi = parseCfdiXml(rawCfdiXml);
        if (!parsedCfdi.valid) {
            if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path); } catch { /* ignore */ } }
            tryDeleteOrphanUpload(screenshotUrl);
            return res.status(400).json({ error: parsedCfdi.error || 'XML CFDI inválido' });
        }
        const dupCfdi = findDuplicateCfdi(db, parsedCfdi.uuid);
        if (dupCfdi) {
            if (req.file && fs.existsSync(req.file.path)) { try { fs.unlinkSync(req.file.path); } catch { /* ignore */ } }
            tryDeleteOrphanUpload(screenshotUrl);
            return res.status(409).json({
                error: `Factura CFDI repetida: el UUID ${parsedCfdi.uuid} ya está registrado en el Viaje #${dupCfdi.id}.`,
                code: 'DUPLICATE_CFDI',
                duplicateTripId: Number(dupCfdi.id)
            });
        }
        cfdiUuid = parsedCfdi.uuid;
        cfdiRfcEmisor = parsedCfdi.rfcEmisor || '';
        cfdiTotal = parsedCfdi.total;
        cfdiVerified = Math.abs(parsedCfdi.total - price) <= 2 ? 1 : 0;
    }

    const cap = getReimbursementCap();
    const reimbursed = cap > 0 ? Math.min(price, cap) : price;
    const now = new Date().toISOString();
    const duplicateOfId = dupCheck.isDuplicate ? dupCheck.match.id : null;
    const duplicateReason = dupCheck.isDuplicate ? dupCheck.match.reason : null;
    const ocrMetaJson = body.ocrMeta && typeof body.ocrMeta === 'object'
        ? JSON.stringify(body.ocrMeta).slice(0, 1000)
        : null;

    const policyFlags = evaluatePolicy({ workerId, date, price });
    const policyFlagsJson = policyFlags.length ? JSON.stringify(policyFlags) : null;
    const trust = computeTrustScore({
        workerId,
        date,
        price,
        hasScreenshot: !!screenshotUrl,
        duplicateOfId,
        policyFlags,
        cfdiAttached: !!cfdiUuid,
        cfdiVerified: !!cfdiVerified
    });
    const trustSignalsJson = JSON.stringify(trust.signals || []);

    let status = isAdmin && ['pending', 'approved', 'rejected'].includes(body.status)
        ? body.status
        : (isAdmin ? 'approved' : 'pending');
    let autoApproved = 0;
    let reviewedBy = status === 'pending' ? null : req.user.name;
    let reviewedAt = status === 'pending' ? null : now;

    if (!isAdmin && trust.eligibleForAutoApprove) {
        status = 'approved';
        autoApproved = 1;
        reviewedBy = 'EGS Green Lane (IA)';
        reviewedAt = now;
    }

    const budgetMonth = date.slice(0, 7);
    const budgetBefore = /^\d{4}-\d{2}$/.test(budgetMonth) ? budgetStatus(budgetMonth) : null;

    const result = db.prepare(`
        INSERT INTO trips (
            worker_id, worker_name, date, service, price, reimbursed_amount, cap_applied,
            origin, destination, notes, screenshot_url, status, reviewed_by, reviewed_at, created_at,
            receipt_sha256, receipt_dhash, receipt_folio, receipt_fingerprint,
            duplicate_of_id, duplicate_reason, ocr_meta, policy_flags,
            trust_score, trust_lane, trust_signals, auto_approved,
            cfdi_uuid, cfdi_rfc_emisor, cfdi_total, cfdi_verified
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        workerId, workerName, date, service, price, reimbursed, cap,
        origin, destination, notes, screenshotUrl, status, reviewedBy, reviewedAt, now,
        receiptSha256, receiptDhash, receiptFolio, receiptFingerprint,
        duplicateOfId, duplicateReason, ocrMetaJson, policyFlagsJson,
        trust.score, trust.lane, trustSignalsJson, autoApproved,
        cfdiUuid, cfdiRfcEmisor, cfdiTotal, cfdiVerified
    );

    // Alerta de presupuesto: cruce de 80% / 100% de la sede
    if (budgetBefore) {
        const after = budgetStatus(budgetMonth);
        const b = budgetBefore.sedes.find(s => s.location === destination);
        const a = after.sedes.find(s => s.location === destination);
        if (a && b && a.level !== b.level && a.level !== 'ok') {
            emitAdminEvent({ kind: 'budget_alert', location: a.location, pct: a.pct, level: a.level, month: budgetMonth });
            logAudit(req, 'budget.alert', { entity: 'budget', entityId: a.location, detail: `${a.location} ${budgetMonth}: ${a.pct}% del presupuesto (${a.level})` });
        }
    }

    const created = db.prepare('SELECT * FROM trips WHERE id = ?').get(Number(result.lastInsertRowid));
    logAudit(req, autoApproved ? 'trip.auto_approve' : 'trip.create', {
        entityId: created.id,
        detail: `${workerName} (${workerId}) · ${serviceLabel(service)} · ${money(price)} · ${date} · ${destination} · Trust ${trust.score}/100 (${trust.lane})${autoApproved ? ' · ⚡ CARRÍL VERDE AUTO-APROBADO' : ''}${duplicateOfId ? ` · ⚠ POSIBLE DUPLICADO DE #${duplicateOfId}` : ''}`
    });
    const formatted = formatTripRow(created);
    if (autoApproved) {
        notifyWorker(workerId, {
            tripId: formatted.id,
            type: 'approved',
            title: 'Viaje auto-aprobado (Carril Verde)',
            message: `Tu viaje de ${serviceLabel(service)} (${fmtDate(date)}) por ${money(reimbursed)} pasó con Trust Score ${trust.score}/100 y quedó aprobado al instante.`
        });
    }
    if (!isAdmin) {
        emitAdminEvent({
            kind: 'trip_created',
            trip: {
                id: formatted.id,
                workerId: formatted.workerId,
                workerName: formatted.workerName,
                service: formatted.service,
                serviceLabel: serviceLabel(formatted.service),
                price: formatted.price,
                destination: formatted.destination,
                date: formatted.date,
                duplicateOfId: formatted.duplicateOfId,
                duplicateReason: formatted.duplicateReason,
                trustScore: formatted.trustScore,
                trustLane: formatted.trustLane,
                autoApproved: formatted.autoApproved
            }
        });
    }
    res.status(201).json({ trip: formatted });
});

// PUT /api/trips/:id
router.put('/:id', requireAuth, optionalScreenshotUpload, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Viaje no encontrado' });

    const closedExisting = isMonthClosed(existing.date);
    if (closedExisting) {
        return res.status(423).json({ error: `El periodo ${closedExisting.month_key} está cerrado y bloqueado para ediciones.` });
    }

    const isAdmin = req.user.role === 'admin';
    if (!isAdmin) {
        if (existing.worker_id !== req.user.workerId) {
            return res.status(403).json({ error: 'Sin permiso para editar este viaje' });
        }
        if (existing.status !== 'pending') {
            return res.status(400).json({ error: 'Solo puedes editar viajes en estado pendiente' });
        }
    }

    const body = req.body || {};
    const workerId = isAdmin && body.workerId ? String(body.workerId).trim() : existing.worker_id;
    const workerName = isAdmin && body.workerName ? String(body.workerName).trim() : existing.worker_name;
    const date = body.date ? String(body.date).trim() : existing.date;
    const closedTarget = isMonthClosed(date);
    if (closedTarget) {
        return res.status(423).json({ error: `No puedes mover un viaje al periodo cerrado ${closedTarget.month_key}.` });
    }
    const service = body.service && VALID_SERVICES.includes(body.service) ? body.service : existing.service;
    const price = body.price !== undefined ? Number(body.price) : existing.price;
    const origin = body.origin !== undefined ? String(body.origin).trim() : existing.origin;
    const destination = body.destination !== undefined ? String(body.destination).trim() : existing.destination;
    const notes = body.notes !== undefined ? String(body.notes).trim() : existing.notes;

    if (!Number.isFinite(price) || price <= 0) {
        return res.status(400).json({ error: 'El monto del viaje debe ser un número mayor a 0' });
    }
    const priceChanged = Math.abs(Number(price) - Number(existing.price)) > 0.004;
    if (existing.paid_at && priceChanged) {
        return res.status(400).json({ error: 'No se puede cambiar el monto de un viaje que ya fue marcado como Pagado' });
    }

    let screenshotUrl = existing.screenshot_url;
    try {
        if (req.file) {
            screenshotUrl = `/uploads/${req.file.filename}`;
        } else if (body.screenshot === null || body.screenshot === '') {
            screenshotUrl = null;
        } else if (body.screenshot && body.screenshot !== existing.screenshot_url) {
            screenshotUrl = saveBase64Image(body.screenshot) || existing.screenshot_url;
        }
    } catch (err) {
        return res.status(400).json({ error: err.message });
    }

    const cap = existing.status === 'approved' && !priceChanged ? existing.cap_applied : getReimbursementCap();
    const reimbursed = cap > 0 ? Math.min(price, cap) : price;

    db.prepare(`
        UPDATE trips
        SET worker_id = ?, worker_name = ?, date = ?, service = ?, price = ?,
            reimbursed_amount = ?, cap_applied = ?, origin = ?, destination = ?,
            notes = ?, screenshot_url = ?
        WHERE id = ?
    `).run(workerId, workerName, date, service, price, reimbursed, cap, origin, destination, notes, screenshotUrl, id);

    if (existing.screenshot_url && screenshotUrl !== existing.screenshot_url) {
        tryDeleteOrphanUpload(existing.screenshot_url, id);
    }

    logAudit(req, 'trip.update', { entityId: id, detail: `${workerName} · ${serviceLabel(service)} · ${money(price)}` });
    const updated = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    res.json({ trip: formatTripRow(updated) });
});

// PATCH /api/trips/:id/status (Admin approval workflow)
router.patch('/:id/status', requireAuth, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Viaje no encontrado' });

    const closedPeriod = isMonthClosed(existing.date);
    if (closedPeriod) {
        return res.status(423).json({ error: `El periodo ${closedPeriod.month_key} está cerrado. Reábrelo para cambiar el estado.` });
    }

    const { status, rejectionReason } = req.body || {};
    if (!['pending', 'approved', 'rejected'].includes(status)) {
        return res.status(400).json({ error: 'Estado inválido (usa pending, approved o rejected)' });
    }

    const now = new Date().toISOString();
    const reviewedBy = status === 'pending' ? null : req.user.name;
    const reviewedAt = status === 'pending' ? null : now;
    const reason = status === 'rejected' ? String(rejectionReason || '').trim() : null;

    db.prepare(`
        UPDATE trips
        SET status = ?, reviewed_by = ?, reviewed_at = ?, rejection_reason = ?
        WHERE id = ?
    `).run(status, reviewedBy, reviewedAt, reason, id);

    const updated = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    if (existing.status !== status) {
        notifyTripStatus(updated, status, { reason });
    }
    logAudit(req, `trip.${status === 'approved' ? 'approve' : status === 'rejected' ? 'reject' : 'reopen'}`, {
        entityId: id,
        detail: `${existing.worker_name} (${existing.worker_id}) · ${money(existing.price)} · ${STATUS_LABELS[existing.status]}→${STATUS_LABELS[status]}`
    });
    res.json({ trip: formatTripRow(updated) });
});

// DELETE /api/trips/:id
router.delete('/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Viaje no encontrado' });

    const closedPeriod = isMonthClosed(existing.date);
    if (closedPeriod) {
        return res.status(423).json({ error: `El periodo ${closedPeriod.month_key} está cerrado y no permite eliminar viajes.` });
    }

    const isAdmin = req.user.role === 'admin';
    if (!isAdmin) {
        if (existing.worker_id !== req.user.workerId) {
            return res.status(403).json({ error: 'Sin permiso para eliminar este viaje' });
        }
        if (existing.status !== 'pending') {
            return res.status(400).json({ error: 'No puedes eliminar un viaje ya revisado' });
        }
    }

    db.prepare('DELETE FROM trips WHERE id = ?').run(id);
    if (existing.screenshot_url) tryDeleteOrphanUpload(existing.screenshot_url, id);
    logAudit(req, 'trip.delete', { entityId: id, detail: `${existing.worker_name} (${existing.worker_id}) · ${money(existing.price)}` });
    res.json({ deleted: true });
});

module.exports = router;
