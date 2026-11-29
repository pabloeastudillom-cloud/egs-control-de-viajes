// ========== DATABASE LAYER (Backend API + Dexie.js Offline Fallback) ==========
const db = new Dexie('TripTrackerDB');

db.version(2).stores({
    trips: '++id, workerName, workerId, date, service, price, origin, destination, notes, screenshot, createdAt',
    workers: '++id, workerId, name, password, createdAt'
});

db.version(3).stores({
    trips: '++id, workerName, workerId, date, service, price, origin, destination, notes, screenshot, createdAt',
    workers: '++id, workerId, name, password, createdAt',
    offline_outbox: '++id, queueId, workerId, date, queuedAt'
});

// Session management (supports "Mantener sesión iniciada")
const Session = {
    _persist: true,
    setPersist(persist) { this._persist = !!persist; },
    _store() { return this._persist ? localStorage : sessionStorage; },
    setRole(role) {
        sessionStorage.removeItem('role');
        localStorage.removeItem('role');
        this._store().setItem('role', role);
    },
    getRole() { return sessionStorage.getItem('role') || localStorage.getItem('role'); },
    setWorker(worker) {
        sessionStorage.removeItem('worker');
        localStorage.removeItem('worker');
        this._store().setItem('worker', JSON.stringify(worker));
    },
    getWorker() {
        const w = sessionStorage.getItem('worker') || localStorage.getItem('worker');
        return w ? JSON.parse(w) : null;
    },
    clear() {
        sessionStorage.removeItem('role');
        sessionStorage.removeItem('worker');
        localStorage.removeItem('role');
        localStorage.removeItem('worker');
        if (typeof ApiClient !== 'undefined') ApiClient.setToken('');
    },
    isAdmin() { return this.getRole() === 'admin'; },
    isWorker() { return this.getRole() === 'worker'; },
    isLoggedIn() {
        if (!this.getRole()) return false;
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return !!ApiClient.getToken();
        }
        return true;
    }
};

// Worker CRUD
const WorkerDB = {
    async getNextWorkerId() {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.getNextWorkerId();
        }
        const workers = await db.workers.toArray();
        const existingIds = new Set(workers.map(w => String(w.workerId || '').toUpperCase()));
        let nextNum = workers.length + 1;
        let candidate = `EMP-${String(nextNum).padStart(3, '0')}`;
        while (existingIds.has(candidate)) {
            nextNum += 1;
            candidate = `EMP-${String(nextNum).padStart(3, '0')}`;
        }
        return {
            nextWorkerId: candidate,
            totalWorkers: workers.length
        };
    },

    async addWorker(worker) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.addWorker(worker);
        }
        worker.createdAt = new Date().toISOString();
        return await db.workers.add(worker);
    },

    async updateWorker(id, changes) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.updateWorker(id, changes);
        }
        return await db.workers.update(id, changes);
    },

    async deleteWorker(id) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.deleteWorker(id);
        }
        return await db.workers.delete(id);
    },

    async getWorkerById(workerId) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            const all = await ApiClient.getWorkers();
            return all.find(w => w.workerId === workerId) || null;
        }
        return await db.workers.where('workerId').equals(workerId).first();
    },

    async getAllWorkers() {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.getWorkers();
        }
        return await db.workers.orderBy('name').toArray();
    },

    async authenticate(workerId, password) {
        const worker = await this.getWorkerById(workerId);
        if (!worker) return null;
        if (worker.password !== password) return null;
        return worker;
    },

    async workerExists(workerId) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            const all = await ApiClient.getWorkers();
            return all.some(w => w.workerId.toUpperCase() === workerId.toUpperCase());
        }
        const count = await db.workers.where('workerId').equals(workerId).count();
        return count > 0;
    }
};

// Trip CRUD helpers
const TripDB = {
    _syncInFlight: false,

    async addTrip(trip) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            if (!navigator.onLine) {
                return await this.queueOfflineTrip(trip);
            }
            try {
                return await ApiClient.addTrip(trip);
            } catch (err) {
                // Queue offline ONLY on network/connectivity failure (no HTTP status)
                if (!err.status) {
                    return await this.queueOfflineTrip(trip);
                }
                throw err;
            }
        }
        trip.status = trip.status || (Session.isAdmin() ? 'approved' : 'pending');
        trip.createdAt = new Date().toISOString();
        return await db.trips.add(trip);
    },

    async markTripsPaid(ids, reference = '') {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.markTripsPaid(ids, reference);
        }
        const now = new Date().toISOString();
        let paidCount = 0;
        for (const id of ids) {
            const t = await db.trips.get(id);
            if (t && (t.status || 'approved') === 'approved' && !t.paidAt) {
                await db.trips.update(id, { paidAt: now, paidBy: 'Administrador', paymentReference: reference || 'Transferencia SPEI' });
                paidCount++;
            }
        }
        return { paidCount, paidAt: now, reference: reference || 'Transferencia SPEI' };
    },

    async getOfflineQueue(workerId = null) {
        try {
            const rows = await db.offline_outbox.orderBy('queuedAt').reverse().toArray();
            if (workerId) return rows.filter(r => r.workerId === workerId);
            return rows;
        } catch {
            return [];
        }
    },

    async queueOfflineTrip(trip) {
        const entry = {
            ...trip,
            queueId: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            status: 'queued',
            isQueuedOffline: true,
            queuedAt: new Date().toISOString(),
            createdAt: new Date().toISOString()
        };
        await db.offline_outbox.add(entry);
        return entry;
    },

    async removeOfflineTrip(queueId) {
        await db.offline_outbox.where('queueId').equals(queueId).delete();
    },

    async syncOfflineQueue() {
        if (this._syncInFlight) return { synced: 0, remaining: 0 };
        if (!navigator.onLine || typeof ApiClient === 'undefined' || !ApiClient.isEnabled() || !ApiClient.getToken()) {
            const q = await this.getOfflineQueue();
            return { synced: 0, remaining: q.length };
        }
        this._syncInFlight = true;
        let synced = 0;
        try {
            const items = await db.offline_outbox.orderBy('queuedAt').toArray();
            for (const item of items) {
                const payload = { ...item };
                delete payload.id;
                delete payload.queueId;
                delete payload.isQueuedOffline;
                delete payload.queuedAt;
                delete payload.status;
                try {
                    await ApiClient.addTrip(payload);
                    await db.offline_outbox.delete(item.id);
                    synced++;
                } catch (err) {
                    if (!err.status) break; // still offline
                    if (err.status === 409) {
                        // Already exists on server — drop duplicate from outbox
                        await db.offline_outbox.delete(item.id);
                        synced++;
                    }
                }
            }
        } finally {
            this._syncInFlight = false;
        }
        const remaining = (await this.getOfflineQueue()).length;
        return { synced, remaining };
    },

    async updateTrip(id, changes) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.updateTrip(id, changes);
        }
        return await db.trips.update(id, changes);
    },

    async updateStatus(id, status, rejectionReason = '') {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.updateTripStatus(id, status, rejectionReason);
        }
        return await db.trips.update(id, {
            status,
            rejectionReason: status === 'rejected' ? rejectionReason : null,
            reviewedAt: status === 'pending' ? null : new Date().toISOString()
        });
    },

    async deleteTrip(id) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.deleteTrip(id);
        }
        return await db.trips.delete(id);
    },

    async getTrip(id) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.getTrip(id);
        }
        const t = await db.trips.get(id);
        return t ? { ...t, status: t.status || 'approved' } : null;
    },

    async getAllTrips() {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.getTrips();
        }
        const rows = await db.trips.orderBy('date').reverse().toArray();
        return rows.map(t => ({ ...t, status: t.status || 'approved' }));
    },

    async getTripsByWorker(workerId) {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            return await ApiClient.getTrips({ workerId });
        }
        const all = await this.getAllTrips();
        return all.filter(t => t.workerId === workerId);
    },

    async getUniqueWorkers() {
        const trips = await this.getAllTrips();
        const workers = new Map();
        trips.forEach(t => {
            if (!workers.has(t.workerId)) {
                workers.set(t.workerId, { name: t.workerName, id: t.workerId });
            }
        });
        return Array.from(workers.values());
    },

    async getWorkerNames() {
        const workers = await WorkerDB.getAllWorkers();
        return workers.map(w => w.name);
    },

    getCurrentWeekRange() {
        const now = new Date();
        const day = now.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        const monday = new Date(now);
        monday.setDate(now.getDate() + diffToMonday);
        monday.setHours(0, 0, 0, 0);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        sunday.setHours(23, 59, 59, 999);
        return {
            start: monday.toISOString().split('T')[0],
            end: sunday.toISOString().split('T')[0]
        };
    },

    getCurrentWeek() {
        return this.getCurrentWeekRange();
    },

    getWeekRange(dateStr) {
        const date = new Date(dateStr + 'T12:00:00');
        const day = date.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        const monday = new Date(date);
        monday.setDate(date.getDate() + diffToMonday);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        return {
            start: monday.toISOString().split('T')[0],
            end: sunday.toISOString().split('T')[0]
        };
    },

    formatCurrency(amount) {
        return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(amount) || 0);
    },

    getReimbursement(price) {
        const cap = SettingsDB.getReimbursementCap();
        return Math.min(Number(price) || 0, cap);
    },

    formatPriceWithReimbursement(price) {
        const numPrice = Number(price) || 0;
        const cap = SettingsDB.getReimbursementCap();
        if (numPrice > cap) {
            return `<div class="price-cell-main">${this.formatCurrency(numPrice)}</div>
                    <div class="price-cell-sub capped">
                        Reemb. ${this.formatCurrency(cap)}
                        <span class="cap-pill">Topado</span>
                    </div>`;
        }
        return `<div class="price-cell-main">${this.formatCurrency(numPrice)}</div>
                <div class="price-cell-sub">Reemb. ${this.formatCurrency(numPrice)}</div>`;
    },

    formatStatusBadge(status, trip = null) {
        if (status === 'queued' || trip?.isQueuedOffline) {
            return '<span class="status-badge queued">📦 En cola (sin red)</span>';
        }
        const st = status || 'approved';
        if (st === 'pending') return '<span class="status-badge pending">Pendiente</span>';
        if (st === 'rejected') return '<span class="status-badge rejected">Rechazado</span>';
        if (trip && trip.paidAt) {
            return '<span class="status-badge paid">Pagado</span>';
        }
        return '<span class="status-badge approved">Aprobado</span>';
    },

    formatStatusLabel(status) {
        if (status === 'pending') return 'Pendiente';
        if (status === 'rejected') return 'Rechazado';
        return 'Aprobado';
    },

    formatTrustBadge(trip) {
        if (!trip || trip.trustScore === null || trip.trustScore === undefined) return '';
        const score = Number(trip.trustScore);
        const lane = trip.trustLane || (score >= 85 ? 'green' : (score >= 60 ? 'amber' : 'red'));
        const label = lane === 'green' ? 'Carril Verde' : (lane === 'amber' ? 'Revisar' : 'Riesgo');
        const autoTag = trip.autoApproved ? ' ⚡' : '';
        return `<span class="trust-pill ${lane}" title="Trust Score ${score}/100 (${label})">${score} · ${label}${autoTag}</span>`;
    },

    formatCfdiBadge(trip) {
        if (!trip || !trip.cfdiUuid) return '';
        return trip.cfdiVerified
            ? `<span class="cfdi-badge verified" title="CFDI 4.0 verificado · UUID ${this.escapeHtml(trip.cfdiUuid)}">CFDI ✓</span>`
            : `<span class="cfdi-badge" title="XML adjunto · UUID ${this.escapeHtml(trip.cfdiUuid)}">XML</span>`;
    },

    formatTripType(origin) {
        if (origin === 'entrance') return '<span class="type-pill entrance">↓ Entrada</span>';
        if (origin === 'departure') return '<span class="type-pill departure">↑ Salida</span>';
        return `<span class="type-pill">${this.escapeHtml(origin || '—')}</span>`;
    },

    formatTripTypePlain(origin) {
        if (origin === 'entrance') return 'Entrada';
        if (origin === 'departure') return 'Salida';
        return origin || '—';
    },

    formatServiceLabel(service) {
        const s = String(service || '').toLowerCase();
        if (s === 'uber') return 'Uber';
        if (s === 'didi') return 'DiDi';
        if (s === 'indrive') return 'inDrive';
        return 'Otro';
    },

    // Fast 64-bit Perceptual Difference Hash (dHash) on 9x8 grayscale canvas (<10ms)
    // Invariant to WhatsApp compression, resizing, minor crops, and brightness shifts
    computeImageDHash(dataUrl) {
        return new Promise((resolve) => {
            if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) {
                return resolve(null);
            }
            const img = new Image();
            img.onerror = () => resolve(null);
            img.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = 9;
                    canvas.height = 8;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, 9, 8);
                    const { data } = ctx.getImageData(0, 0, 9, 8);
                    let bits = '';
                    for (let y = 0; y < 8; y++) {
                        for (let x = 0; x < 8; x++) {
                            const i1 = (y * 9 + x) * 4;
                            const i2 = (y * 9 + x + 1) * 4;
                            const g1 = 0.299 * data[i1] + 0.587 * data[i1 + 1] + 0.114 * data[i1 + 2];
                            const g2 = 0.299 * data[i2] + 0.587 * data[i2 + 1] + 0.114 * data[i2 + 2];
                            bits += g1 > g2 ? '1' : '0';
                        }
                    }
                    let hex = '';
                    for (let i = 0; i < 64; i += 4) {
                        hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
                    }
                    resolve(hex);
                } catch {
                    resolve(null);
                }
            };
            img.src = dataUrl;
        });
    },

    // Extract clean embedded text from PDF receipts (Uber / DiDi email PDFs) in <50ms
    async extractPdfText(file) {
        try {
            if (!file) return '';
            const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
            if (!isPdf || typeof pdfjsLib === 'undefined') return '';
            pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            const page = await pdf.getPage(1);
            const content = await page.getTextContent();
            return (content.items || []).map(it => it.str || '').join('\n');
        } catch {
            return '';
        }
    },

    _tesseractPromise: null,
    loadTesseract() {
        if (typeof Tesseract !== 'undefined') return Promise.resolve(Tesseract);
        if (this._tesseractPromise) return this._tesseractPromise;
        this._tesseractPromise = new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
            script.async = true;
            script.onload = () => resolve(typeof Tesseract !== 'undefined' ? Tesseract : null);
            script.onerror = () => resolve(null);
            document.head.appendChild(script);
        });
        return this._tesseractPromise;
    },

    async runClientOcr(dataUrl) {
        try {
            const tess = await this.loadTesseract();
            if (!tess) return '';
            const result = await tess.recognize(dataUrl, 'spa+eng');
            return String(result?.data?.text || '').trim();
        } catch {
            return '';
        }
    },

    // Unified Tier-S Receipt Scanner: dHash + Gemini Vision OR PDF/Client OCR + 3-Layer Duplicate Check
    async scanReceiptSmart({ file = null, dataUrl, workerId = '', onStatus = null }) {
        const dhash = await this.computeImageDHash(dataUrl);
        if (!ApiClient.isEnabled() || !ApiClient.getToken() || !navigator.onLine) {
            return { dhash, extraction: null, duplicate: { isDuplicate: false }, geminiConfigured: false };
        }

        const pdfText = file ? await this.extractPdfText(file) : '';
        if (onStatus) onStatus(pdfText ? 'Leyendo recibo PDF y verificando duplicados...' : 'Analizando recibo y verificando duplicados...');

        let res = await ApiClient.analyzeReceipt({
            screenshot: dataUrl,
            dhash,
            extractedText: pdfText,
            workerId
        });

        // If exact duplicate already found, stop immediately (no need to run client OCR)
        if (res?.duplicate?.isDuplicate && res.duplicate.severity === 'exact') {
            return { ...res, dhash };
        }

        // Zero-config fallback: if server has no Gemini API key and we don't have PDF text yet,
        // run lazy Tesseract.js OCR in the browser and re-parse on the server!
        const hasExtracted = res?.extraction && (res.extraction.price || res.extraction.service);
        if (!res?.geminiConfigured && !pdfText && !hasExtracted) {
            if (onStatus) onStatus('Escaneando texto del ticket (OCR local)...');
            const ocrText = await this.runClientOcr(dataUrl);
            if (ocrText && ocrText.length >= 6) {
                res = await ApiClient.analyzeReceipt({
                    screenshot: dataUrl,
                    dhash,
                    extractedText: ocrText,
                    workerId
                });
            }
        }

        return { ...res, dhash };
    },

    getInitials(name) {
        if (!name) return '?';
        const parts = name.trim().split(/\s+/);
        if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
        return parts[0].slice(0, 2).toUpperCase();
    },

    escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    escapeJsAttr(str) {
        return String(str ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/"/g, '&quot;')
            .replace(/\r?\n/g, ' ');
    },

    localDateStr(d = new Date()) {
        const yr = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const da = String(d.getDate()).padStart(2, '0');
        return `${yr}-${mo}-${da}`;
    },

    // Mexican bank catalog (Banxico 3-digit prefix)
    CLABE_BANKS: {
        '002': 'Citibanamex', '012': 'BBVA', '014': 'Santander', '019': 'Banjercito',
        '021': 'HSBC', '030': 'Bajío', '036': 'Inbursa', '042': 'Mifel',
        '044': 'Scotiabank', '058': 'Banregio', '059': 'Invex', '060': 'Bansi',
        '062': 'Afirme', '072': 'Banorte', '106': 'Bank of America', '113': 'Ve por Más',
        '127': 'Azteca', '128': 'Autofin', '130': 'Compartamos', '132': 'Multiva',
        '133': 'Actinver', '136': 'Intercam', '137': 'BanCoppel', '138': 'ABC Capital',
        '140': 'Consubanco', '143': 'CIBanco', '145': 'Bbase', '150': 'Mizuho',
        '152': 'Bancrea', '166': 'Bienestar', '168': 'Hipotecaria Federal',
        '600': 'Monex', '616': 'Finamex', '638': 'Nu México', '646': 'STP',
        '659': 'Opciones Empresariales', '661': 'Albo / Klar', '680': 'Cristóbal Colón',
        '685': 'Fondo FIRA', '699': 'Fondeadora', '706': 'Arcus', '710': 'NVIO',
        '722': 'Mercado Pago', '723': 'Cuenca', '728': 'Spin by OXXO', '729': 'Ualá / ABC'
    },

    // Official Banxico CLABE validation (18 digits + mod-10 check digit)
    validateClabe(raw) {
        const clean = String(raw || '').replace(/[\s-]/g, '');
        if (!clean) return { ok: true, clean: '', bank: '', empty: true };
        if (!/^\d+$/.test(clean)) {
            return { ok: false, clean, bank: '', message: 'La CLABE solo debe contener dígitos.' };
        }
        if (clean.length < 18) {
            const bank = clean.length >= 3 ? (this.CLABE_BANKS[clean.slice(0, 3)] || '') : '';
            return { ok: false, clean, bank, message: `Faltan ${18 - clean.length} dígitos (${clean.length}/18).` };
        }
        if (clean.length > 18) {
            return { ok: false, clean, bank: '', message: 'La CLABE debe tener exactamente 18 dígitos.' };
        }
        const weights = [3, 7, 1];
        let sum = 0;
        for (let i = 0; i < 17; i++) {
            sum += (Number(clean[i]) * weights[i % 3]) % 10;
        }
        const expected = (10 - (sum % 10)) % 10;
        const actual = Number(clean[17]);
        const bank = this.CLABE_BANKS[clean.slice(0, 3)] || 'Banco en México';
        if (expected !== actual) {
            return {
                ok: false,
                clean,
                bank,
                message: `Dígito verificador Banxico inválido (esperado ${expected}, ingresado ${actual}). Revisa un número mal tecleado.`
            };
        }
        return { ok: true, clean, bank, message: `CLABE válida · ${bank}` };
    },

    // Fast client-side Laplacian blur & low-light quality check (<30ms)
    analyzeImageQuality(dataUrl) {
        return new Promise((resolve) => {
            if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) {
                return resolve({ ok: true, blurry: false, dark: false, score: 999 });
            }
            const img = new Image();
            img.onerror = () => resolve({ ok: true, blurry: false, dark: false, score: 999 });
            img.onload = () => {
                try {
                    const size = 200;
                    const scale = Math.min(1, size / Math.max(img.width || 1, img.height || 1));
                    const w = Math.max(16, Math.round(img.width * scale));
                    const h = Math.max(16, Math.round(img.height * scale));
                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, w, h);
                    const { data } = ctx.getImageData(0, 0, w, h);

                    const gray = new Float32Array(w * h);
                    let lumSum = 0;
                    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
                        const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
                        gray[p] = g;
                        lumSum += g;
                    }
                    const meanLum = lumSum / (w * h);

                    let lapSum = 0;
                    let lapSqSum = 0;
                    let count = 0;
                    for (let y = 1; y < h - 1; y++) {
                        for (let x = 1; x < w - 1; x++) {
                            const idx = y * w + x;
                            const lap = (
                                gray[idx - w] + gray[idx + w] + gray[idx - 1] + gray[idx + 1] - 4 * gray[idx]
                            );
                            lapSum += lap;
                            lapSqSum += lap * lap;
                            count++;
                        }
                    }
                    const meanLap = lapSum / Math.max(1, count);
                    const variance = (lapSqSum / Math.max(1, count)) - meanLap * meanLap;
                    const blurry = variance < 55;
                    const dark = meanLum < 42;
                    resolve({
                        ok: !blurry && !dark,
                        blurry,
                        dark,
                        score: Math.round(variance),
                        brightness: Math.round(meanLum)
                    });
                } catch {
                    resolve({ ok: true, blurry: false, dark: false, score: 999 });
                }
            };
            img.src = dataUrl;
        });
    },

    formatDate(dateStr) {
        if (!dateStr) return '—';
        const date = new Date(dateStr + 'T12:00:00');
        return date.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    },

    formatDateShort(dateStr) {
        if (!dateStr) return '—';
        const date = new Date(dateStr + 'T12:00:00');
        return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
    },

    formatUploadDateTime(isoStr) {
        if (!isoStr) return '—';
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '—';
        return d.toLocaleString('es-MX', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        });
    },

    formatUploadTime(isoStr) {
        if (!isoStr) return '—';
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '—';
        return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    },

    // Converts a PDF receipt (page 1) or image file into a lightweight compressed JPEG (<180KB)
    async processReceiptFile(file, maxWidth = 1280, quality = 0.78) {
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        if (isPdf) {
            return await this.compressPdfToImage(file, maxWidth, quality);
        }
        return await this.compressImage(file, maxWidth, quality);
    },

    async compressPdfToImage(file, maxWidth = 1280, quality = 0.78) {
        if (typeof pdfjsLib === 'undefined') {
            throw new Error('Visor PDF no disponible sin conexión a internet');
        }
        pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const page = await pdf.getPage(1);

        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(2, maxWidth / baseViewport.width);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;
        return canvas.toDataURL('image/jpeg', quality);
    },

    // Fast client-side image compression (<150ms) so mobile uploads take <0.5s
    compressImage(file, maxWidth = 1280, quality = 0.78) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
            reader.onload = (e) => {
                const img = new Image();
                img.onerror = () => resolve(e.target.result);
                img.onload = () => {
                    let { width, height } = img;
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);
                    try {
                        resolve(canvas.toDataURL('image/jpeg', quality));
                    } catch {
                        resolve(e.target.result);
                    }
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    },

    // Smart defaults remembered per worker for 10-15 second submission
    getWorkerPrefs(workerId) {
        try {
            const raw = localStorage.getItem(`egs_prefs_${workerId || 'default'}`);
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    },

    saveWorkerPrefs(workerId, prefs) {
        try {
            const prev = this.getWorkerPrefs(workerId);
            localStorage.setItem(`egs_prefs_${workerId || 'default'}`, JSON.stringify({ ...prev, ...prefs }));
        } catch {
            // ignore storage errors
        }
    },

    getSmartTripType() {
        const hour = new Date().getHours();
        return hour < 14 ? 'entrance' : 'departure';
    }
};

const SettingsDB = {
    getReimbursementCap() {
        const stored = localStorage.getItem('tt_reimbursement_cap');
        return stored !== null ? Number(stored) : 120;
    },
    setReimbursementCap(cap) {
        localStorage.setItem('tt_reimbursement_cap', cap);
    },
    async syncFromServer() {
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled() && ApiClient.getToken()) {
            try {
                const s = await ApiClient.getSettings();
                if (s && s.reimbursementCap !== undefined) {
                    this.setReimbursementCap(s.reimbursementCap);
                }
            } catch (err) {
                console.warn('[Settings] Error al sincronizar ajustes:', err.message);
            }
        }
    },
    async saveReimbursementCap(cap) {
        this.setReimbursementCap(cap);
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            await ApiClient.updateSettings({ reimbursementCap: cap });
        }
    }
};
