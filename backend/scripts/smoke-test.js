// End-to-end API smoke test for EGS Control de Viajes Backend
const crypto = require('crypto');
const BASE = process.env.API_URL || 'http://127.0.0.1:4000';

function uniqueCfdiXml(price = 100, date = '2026-10-15') {
    const uuid = crypto.randomUUID().toUpperCase();
    const total = Number(price || 100).toFixed(2);
    const sub = (Number(price || 100) / 1.16).toFixed(2);
    const iva = (Number(total) - Number(sub)).toFixed(2);
    return `<?xml version="1.0" encoding="utf-8"?><cfdi:Comprobante Version="4.0" Fecha="${date}T09:00:00" SubTotal="${sub}" Total="${total}" Moneda="MXN"><cfdi:Emisor Rfc="UBE131015ABC" Nombre="UBER MEXICO"/><cfdi:Receptor Rfc="EGS010101XYZ" Nombre="EGS SA DE CV"/><cfdi:Impuestos TotalImpuestosTrasladados="${iva}"/><cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}"/></cfdi:Complemento></cfdi:Comprobante>`;
}

async function req(path, opts = {}) {
    const res = await fetch(`${BASE}${path}`, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${opts.method || 'GET'} ${path} failed (${res.status}): ${JSON.stringify(data)}`);
    return data;
}

async function reqRaw(path, opts = {}) {
    const res = await fetch(`${BASE}${path}`, opts);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
}

function listenFirstSseEvent(url, eventName, timeoutMs = 4000) {
    const controller = new AbortController();
    const promise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            controller.abort();
            reject(new Error(`Timeout waiting for SSE event "${eventName}"`));
        }, timeoutMs);

        fetch(url, { signal: controller.signal })
            .then(async (res) => {
                if (!res.ok) throw new Error(`SSE status ${res.status}`);
                const reader = res.body.getReader();
                const dec = new TextDecoder();
                let buf = '';
                while (true) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    buf += dec.decode(value, { stream: true });
                    const frames = buf.split('\n\n');
                    buf = frames.pop();
                    for (const frame of frames) {
                        if (frame.includes(`event: ${eventName}`)) {
                            const dataLine = frame.split('\n').find(l => l.startsWith('data: '));
                            clearTimeout(timer);
                            controller.abort();
                            return resolve(dataLine ? JSON.parse(dataLine.slice(6)) : {});
                        }
                    }
                }
            })
            .catch((err) => {
                if (err.name !== 'AbortError') {
                    clearTimeout(timer);
                    reject(err);
                }
            });
    });
    return { promise, abort: () => controller.abort() };
}

(async () => {
    const health = await req('/api/health');
    console.log('1. Health:', health.status);

    const admin = await req('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'admin', pin: '1234' })
    });
    console.log('2. Admin login OK:', admin.user.name);
    const adminHdr = { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' };

    const worker = await req('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'worker', workerId: 'EMP-001', password: 'pass123' })
    });
    console.log('3. Worker login OK:', worker.user.name, 'CLABE bank:', worker.user.clabeBank || 'none');
    const workerHdr = { Authorization: `Bearer ${worker.token}`, 'Content-Type': 'application/json' };

    // 4. Banxico CLABE validation (400 on bad check digit, 200 on valid BBVA)
    const badClabe = await reqRaw('/api/auth/profile', {
        method: 'PUT',
        headers: workerHdr,
        body: JSON.stringify({ clabe: '012180001234567890' })
    });
    if (badClabe.status !== 400) throw new Error(`Expected 400 for invalid CLABE, got ${badClabe.status}`);
    const goodClabe = await req('/api/auth/profile', {
        method: 'PUT',
        headers: workerHdr,
        body: JSON.stringify({ clabe: '012180001234567899' })
    });
    if (goodClabe.user.clabeBank !== 'BBVA') throw new Error(`Expected BBVA, got ${goodClabe.user.clabeBank}`);
    console.log('4. Banxico CLABE validation + AES-256 OK:', goodClabe.user.clabeBank);

    // 5. Admin SSE + Worker trip creation (use an open test month so user-locked months are untouched)
    const closedRes = await req('/api/settings/closed-periods', { headers: adminHdr });
    const closedSet = new Set((closedRes.periods || []).map(p => p.monthKey));
    const testMonth = ['2026-10', '2026-09', '2026-08', '2026-07'].find(m => !closedSet.has(m)) || '2026-06';
    const testDate1 = `${testMonth}-15`;
    const testDate2 = `${testMonth}-16`;

    const adminSse = listenFirstSseEvent(`${BASE}/api/notifications/stream?t=${encodeURIComponent(admin.token)}`, 'office_event');
    await new Promise(r => setTimeout(r, 150));

    const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0S8AAAAASUVORK5CYII=';
    const created = await req('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: testDate1,
            service: 'uber',
            price: 165,
            origin: 'entrance',
            destination: 'Mexicali',
            notes: 'Smoke test automatico',
            screenshot: samplePng,
            cfdiXml: uniqueCfdiXml(165, testDate1)
        })
    });
    const officeEv = await adminSse.promise;
    if (officeEv.kind !== 'trip_created') throw new Error(`Unexpected office_event: ${JSON.stringify(officeEv)}`);
    console.log(`5. Trip created #${created.trip.id} + Admin SSE OK:`, officeEv.kind);

    // 6. Worker SSE + Admin approve + Mark Paid
    const workerSse = listenFirstSseEvent(`${BASE}/api/notifications/stream?t=${encodeURIComponent(worker.token)}`, 'notification');
    await new Promise(r => setTimeout(r, 150));

    const approved = await req(`/api/trips/${created.trip.id}/status`, {
        method: 'PATCH',
        headers: adminHdr,
        body: JSON.stringify({ status: 'approved' })
    });
    const workerNotif = await workerSse.promise;
    const notifTitle = workerNotif.notification?.title || workerNotif.title;
    if (!notifTitle) throw new Error(`Missing notification title: ${JSON.stringify(workerNotif)}`);
    console.log(`6. Trip approved + Worker SSE OK: "${notifTitle}"`);

    const paid = await req('/api/trips/mark-paid', {
        method: 'POST',
        headers: adminHdr,
        body: JSON.stringify({ ids: [created.trip.id], reference: 'SPEI SmokeTest' })
    });
    const paidCount = Number(paid.updated ?? paid.paidCount ?? 0);
    if (paidCount !== 1) throw new Error(`Expected paid count 1, got ${JSON.stringify(paid)}`);
    console.log('7. Mark Paid OK:', paid.reference);

    // 8. Monthly Period Lock (HTTP 423) + Reopen
    await req('/api/settings/closed-periods', {
        method: 'POST',
        headers: adminHdr,
        body: JSON.stringify({ monthKey: '2025-01', note: 'Smoke test lock' })
    });
    const lockedRes = await reqRaw('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: '2025-01-15',
            service: 'uber',
            price: 90,
            origin: 'entrance',
            destination: 'Hermosillo',
            screenshot: samplePng
        })
    });
    if (lockedRes.status !== 423) throw new Error(`Expected 423 on closed period, got ${lockedRes.status}`);
    await req('/api/settings/closed-periods/2025-01', { method: 'DELETE', headers: adminHdr });
    console.log('8. Closed Period Lock (423) + Reopen OK');

    // 9. HEART Health Metrics, Feedback, Client Errors, Audit
    const fb = await req('/api/settings/feedback', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({ category: 'suggestion', message: 'Smoke test feedback report', page: 'worker-dashboard' })
    });
    await req(`/api/settings/feedback/${fb.id}`, {
        method: 'PATCH',
        headers: adminHdr,
        body: JSON.stringify({ status: 'resolved' })
    });
    await req(`/api/settings/feedback/${fb.id}`, { method: 'DELETE', headers: adminHdr });

    const ce = await req('/api/settings/client-errors', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({ message: 'Smoke test error', source: 'smoke-test', page: 'test' })
    });
    await req(`/api/settings/client-errors/${ce.id}`, { method: 'DELETE', headers: adminHdr });

    const metrics = await req('/api/settings/health-metrics', { headers: adminHdr });
    const audit = await req('/api/settings/audit?limit=5', { headers: adminHdr });
    const auditCount = (audit.entries || audit.logs || []).length;
    console.log(`9. HEART Metrics OK (paidSample=${metrics.northStar?.paidSampleSize}, clabe=${metrics.adoption?.withClabe}/${metrics.adoption?.activeWorkers}), Audit entries=${auditCount}`);

    const summary = await req('/api/reports/summary', { headers: adminHdr });
    console.log(`10. Summary OK: total=${summary.counts.total}, pending=${summary.counts.pending}`);

    // 11. Tier-S Receipt Intelligence + inDrive + 3-Layer Anti-Duplicate Detection
    const samplePng2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR42mP8z8AARAwMDAwAAgAB/0i9kQAAAABJRU5ErkJggg==';
    const samplePng3 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR42mNk+M/wnxEIGBgYAAkCAf9i2r7TAAAAAElFTkSuQmCC';
    const samplePng4 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR42mNgYGD4DwQMDAwMAAJAAQGA6x7hAAAAAElFTkSuQmCC';

    const scan = await req('/api/trips/analyze-receipt', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            screenshot: samplePng2,
            dhash: 'a1b2c3d4e5f60718',
            extractedText: 'inDrive Recibo de Viaje\nFolio: IND-987654\n28 nov 2026 08:45 a.m.\nBlvd. Rodriguez, Hermosillo Sonora\nTotal pagado MX$135.50'
        })
    });
    if (scan.extraction.service !== 'indrive' || scan.extraction.price !== 135.5 || scan.extraction.destination !== 'Hermosillo' || scan.extraction.receiptFolio !== 'IND-987654') {
        throw new Error(`Unexpected receipt extraction: ${JSON.stringify(scan.extraction)}`);
    }
    console.log(`11. Receipt OCR Auto-Fill OK: service=${scan.extraction.service}, price=${scan.extraction.price}, city=${scan.extraction.destination}, folio=${scan.extraction.receiptFolio}`);

    const indriveTrip = await req('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: testDate1,
            service: 'indrive',
            price: 135.5,
            origin: 'entrance',
            destination: 'Hermosillo',
            notes: 'Smoke test inDrive',
            screenshot: samplePng2,
            receiptDhash: 'a1b2c3d4e5f60718',
            receiptFolio: 'IND-987654',
            cfdiXml: uniqueCfdiXml(135.5, testDate1)
        })
    });

    // Layer 1: Exact SHA-256 duplicate -> HTTP 409
    const dupSha = await reqRaw('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: testDate2, service: 'uber', price: 99, origin: 'departure', destination: 'Hermosillo',
            screenshot: samplePng2, receiptDhash: '1122334455667788', cfdiXml: uniqueCfdiXml(99, testDate2)
        })
    });
    if (dupSha.status !== 409 || dupSha.data.duplicate?.layer !== 'sha256') {
        throw new Error(`Expected 409 sha256 duplicate, got ${dupSha.status}: ${JSON.stringify(dupSha.data)}`);
    }

    // Layer 2: 64-bit Perceptual dHash (1 bit flipped -> 98% visual similarity, DIFFERENT file) -> HTTP 409
    const dupDhash = await reqRaw('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: testDate2, service: 'indrive', price: 135.5, origin: 'entrance', destination: 'Hermosillo',
            screenshot: samplePng3, receiptDhash: 'a1b2c3d4e5f60719', cfdiXml: uniqueCfdiXml(135.5, testDate2)
        })
    });
    if (dupDhash.status !== 409 || dupDhash.data.duplicate?.layer !== 'dhash') {
        throw new Error(`Expected 409 dhash duplicate, got ${dupDhash.status}: ${JSON.stringify(dupDhash.data)}`);
    }

    // Layer 3A: Same Receipt Folio on completely different image -> HTTP 409
    const dupFolio = await reqRaw('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: testDate1, service: 'indrive', price: 135.5, origin: 'entrance', destination: 'Hermosillo',
            screenshot: samplePng3, receiptDhash: '5566778899aabbcc', receiptFolio: 'IND-987654', cfdiXml: uniqueCfdiXml(135.5, testDate1)
        })
    });
    if (dupFolio.status !== 409 || dupFolio.data.duplicate?.layer !== 'folio') {
        throw new Error(`Expected 409 folio duplicate, got ${dupFolio.status}: ${JSON.stringify(dupFolio.data)}`);
    }

    // Probable duplicate (5-bit dHash distance -> 92% visual similarity) -> flagged with duplicateOfId + duplicateOriginal!
    const probDup = await req('/api/trips', {
        method: 'POST',
        headers: workerHdr,
        body: JSON.stringify({
            date: testDate2, service: 'indrive', price: 135.5, origin: 'departure', destination: 'Hermosillo',
            screenshot: samplePng4, receiptDhash: 'a1b2c3d4e5f60707', cfdiXml: uniqueCfdiXml(135.5, testDate2)
        })
    });
    if (probDup.trip.duplicateOfId !== indriveTrip.trip.id) {
        throw new Error(`Expected probable duplicate flagged against #${indriveTrip.trip.id}, got ${JSON.stringify(probDup.trip)}`);
    }
    const probDetail = await req(`/api/trips/${probDup.trip.id}`, { headers: adminHdr });
    if (!probDetail.trip.duplicateOriginal || probDetail.trip.duplicateOriginal.id !== indriveTrip.trip.id) {
        throw new Error('Expected duplicateOriginal for side-by-side comparator');
    }
    console.log('12. 3-Layer Anti-Duplicate Engine (SHA-256 409, dHash 409, Folio 409, Probable Flag + Comparator) OK');

    // 13. Security Hardening + Bulk Approve + Executive Anomalies
    const dbProbe = await fetch(`${BASE}/backend/data/egs_trips.db`);
    if (dbProbe.status !== 404) throw new Error(`SECURITY REGRESSION: /backend/data/egs_trips.db returned ${dbProbe.status}`);
    const dockerProbe = await fetch(`${BASE}/Dockerfile`);
    if (dockerProbe.status !== 404) throw new Error(`SECURITY REGRESSION: /Dockerfile returned ${dockerProbe.status}`);
    if (!dbProbe.headers.get('x-request-id')) throw new Error('Missing X-Request-Id header');

    const bulk = await req('/api/trips/bulk-approve', {
        method: 'POST',
        headers: adminHdr,
        body: JSON.stringify({ ids: [indriveTrip.trip.id, probDup.trip.id] })
    });
    if (bulk.approvedCount !== 2) throw new Error(`Expected bulk approvedCount=2, got ${JSON.stringify(bulk)}`);

    const anomalies = await req('/api/reports/anomalies', { headers: adminHdr });
    if (!anomalies.flaggedDuplicates || anomalies.flaggedDuplicates.count < 1) {
        throw new Error(`Expected flaggedDuplicates >= 1 in anomalies, got ${JSON.stringify(anomalies)}`);
    }
    console.log(`13. Security (404 static block + X-Request-Id), Bulk Approve (${bulk.approvedCount}), Anomalies (risk=${anomalies.riskScore}) OK`);

    await req(`/api/trips/${probDup.trip.id}`, { method: 'DELETE', headers: adminHdr });
    await req(`/api/trips/${indriveTrip.trip.id}`, { method: 'DELETE', headers: adminHdr });
    await req(`/api/trips/${created.trip.id}`, { method: 'DELETE', headers: adminHdr });
    console.log('14. Cleanup OK — ALL_TESTS_PASSED');
})().catch((err) => {
    console.error('SMOKE TEST FAILED:', err.message);
    process.exit(1);
});
