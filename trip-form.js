// ========== TRIP FORM PAGE ==========
const TripForm = {
    editingId: null,
    screenshotData: null,
    receiptDhash: null,
    receiptFolio: null,
    ocrMeta: null,
    cfdiXml: null,
    duplicateBlocked: false,

    async render(editId) {
        this.editingId = editId || null;
        this.screenshotData = null;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;
        this.cfdiXml = null;
        this.duplicateBlocked = false;
        const container = document.getElementById('page-add-trip');
        let trip = null;

        if (this.editingId) {
            trip = await TripDB.getTrip(this.editingId);
            if (trip && trip.screenshot) this.screenshotData = trip.screenshot;
        }

        const workers = await WorkerDB.getAllWorkers();
        const today = new Date().toISOString().split('T')[0];
        const cap = SettingsDB.getReimbursementCap();

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>${this.editingId ? 'Editar Viaje' : 'Registrar Nuevo Viaje'}</h1>
                    <p>${this.editingId ? 'Actualiza la información y comprobante del viaje seleccionado' : 'Captura un viaje de Uber, Didi u otro servicio de transporte'}</p>
                </div>
                <div class="page-header-actions">
                    <span class="meta-pill">Reembolso máximo por viaje: <strong>${TripDB.formatCurrency(cap)}</strong></span>
                </div>
            </div>

            <div class="card animate-in-delay-1">
                <form id="trip-form" onsubmit="TripForm.handleSubmit(event)">
                    <div class="form-grid">
                        <div class="form-group">
                            <label class="form-label" for="worker-name">Nombre del Trabajador <span class="required">*</span></label>
                            <input class="form-input" type="text" id="worker-name" name="workerName"
                                placeholder="Ej: Juan Pérez" required
                                value="${trip ? TripDB.escapeHtml(trip.workerName) : ''}"
                                list="worker-names-list"
                                autocomplete="off"
                                oninput="TripForm.autoFillWorkerId()">
                            <datalist id="worker-names-list">
                                ${workers.map(w => `<option value="${TripDB.escapeHtml(w.name)}" data-id="${TripDB.escapeHtml(w.workerId)}">`).join('')}
                            </datalist>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="worker-id">ID del Trabajador <span class="required">*</span></label>
                            <input class="form-input" type="text" id="worker-id" name="workerId"
                                placeholder="Ej: EMP-001" required
                                value="${trip ? TripDB.escapeHtml(trip.workerId) : ''}">
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="trip-date">Fecha <span class="required">*</span></label>
                            <input class="form-input" type="date" id="trip-date" name="date"
                                required value="${trip ? trip.date : today}">
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="trip-service">Servicio <span class="required">*</span></label>
                            <select class="form-select" id="trip-service" name="service" required>
                                <option value="uber" ${trip && trip.service === 'uber' ? 'selected' : ''}>Uber</option>
                                <option value="didi" ${trip && trip.service === 'didi' ? 'selected' : ''}>DiDi</option>
                                <option value="indrive" ${trip && trip.service === 'indrive' ? 'selected' : ''}>inDrive</option>
                                <option value="otro" ${trip && trip.service === 'otro' ? 'selected' : ''}>Otro</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="trip-price">Costo del Viaje (MXN) <span class="required">*</span></label>
                            <input class="form-input tabular-nums" type="number" id="trip-price" name="price"
                                placeholder="0.00" step="0.01" min="0" required
                                value="${trip ? trip.price : ''}"
                                oninput="TripForm.updateReimbursementPreview()">
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="trip-type">Tipo de Viaje <span class="required">*</span></label>
                            <select class="form-select" id="trip-type" name="tripType" required>
                                <option value="" disabled ${!trip ? 'selected' : ''}>Selecciona una opción...</option>
                                <option value="entrance" ${trip && trip.origin === 'entrance' ? 'selected' : ''}>Entrada (Entrance)</option>
                                <option value="departure" ${trip && trip.origin === 'departure' ? 'selected' : ''}>Salida (Departure)</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="trip-location">Ubicación <span class="required">*</span></label>
                            <select class="form-select" id="trip-location" name="location" required>
                                <option value="" disabled ${!trip ? 'selected' : ''}>Selecciona una ubicación...</option>
                                <option value="Hermosillo" ${trip && trip.destination === 'Hermosillo' ? 'selected' : ''}>Hermosillo</option>
                                <option value="Chihuahua" ${trip && trip.destination === 'Chihuahua' ? 'selected' : ''}>Chihuahua</option>
                                <option value="Mexicali" ${trip && trip.destination === 'Mexicali' ? 'selected' : ''}>Mexicali</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="trip-notes">Notas</label>
                            <input class="form-input" type="text" id="trip-notes" name="notes"
                                placeholder="Motivo o comentarios opcionales..."
                                value="${trip ? TripDB.escapeHtml(trip.notes || '') : ''}">
                        </div>

                        <!-- Live Reimbursement Calculation Preview -->
                        <div id="trip-reimb-preview" class="reimbursement-banner" style="display: none;"></div>

                        <div class="form-group full-width">
                            <label class="form-label">Comprobante (Imagen o PDF) <span class="required">*</span></label>
                            <div class="upload-area" id="upload-area">
                                <input type="file" id="screenshot-input" accept="image/*,application/pdf,.pdf" onchange="TripForm.handleFileSelect(event)">
                                <div class="upload-icon">
                                    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                        <polyline points="17 8 12 3 7 8"/>
                                        <line x1="12" y1="3" x2="12" y2="15"/>
                                    </svg>
                                </div>
                                <div class="upload-text">
                                    <strong>Arrastra un recibo de Uber, DiDi o inDrive (Imagen o PDF)</strong> — se lee y autocompleta automáticamente
                                </div>
                            </div>
                            <div id="admin-scan-banner" style="margin-top: 10px;"></div>
                            <div id="screenshot-preview" style="margin-top: 12px; text-align: center;">
                                ${this.screenshotData ? `
                                    <div class="upload-preview">
                                        <img src="${this.screenshotData}" alt="Captura">
                                        <button type="button" class="remove-image" onclick="TripForm.removeScreenshot()">✕</button>
                                    </div>
                                ` : ''}
                            </div>
                        </div>

                        <div class="form-group full-width">
                            <label class="form-label" for="trip-cfdi-input">Factura XML CFDI 4.0 ${this.editingId ? '(Opcional al editar)' : '<span class="required">*</span>'}</label>
                            <div class="config-row" style="align-items:center;">
                                <input class="form-input" type="file" id="trip-cfdi-input" accept=".xml,text/xml,application/xml" onchange="TripForm.handleCfdiSelect(event)">
                                <button type="button" class="btn btn-secondary btn-sm" id="cfdi-clear-btn" style="display:none;" onclick="TripForm.clearCfdi()">Quitar XML</button>
                            </div>
                            <div id="admin-cfdi-status" style="margin-top:6px;"></div>
                        </div>
                    </div>

                    <div id="admin-form-checklist" class="form-checklist-hint" style="margin-top: 18px;"></div>

                    <div class="btn-group" style="margin-top: 12px;">
                        <button type="submit" class="btn btn-primary" id="submit-trip-btn" disabled>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                                <polyline points="20 6 9 17 4 12"/>
                            </svg>
                            ${this.editingId ? 'Guardar Cambios' : 'Registrar Viaje'}
                        </button>
                        ${this.editingId ? `
                            <button type="button" class="btn btn-secondary" onclick="App.navigateTo('trips')">Cancelar</button>
                        ` : `
                            <button type="button" class="btn btn-secondary" onclick="TripForm.resetForm()">Limpiar Formulario</button>
                        `}
                    </div>
                </form>
            </div>
        `;

        this._workersCache = workers;
        this.setupDragDrop();
        const form = document.getElementById('trip-form');
        if (form) {
            form.addEventListener('input', () => this.updateSubmitState());
            form.addEventListener('change', () => this.updateSubmitState());
        }
        if (trip) this.updateReimbursementPreview();
        this.updateSubmitState();
    },

    getMissingFields() {
        const missing = [];
        const form = document.getElementById('trip-form');
        if (!form) return ['formulario'];
        if (!form.workerName.value.trim()) missing.push('nombre del trabajador');
        if (!form.workerId.value.trim()) missing.push('ID del trabajador');
        if (!form.date.value) missing.push('fecha');
        if (!form.service.value) missing.push('servicio');
        const price = parseFloat(form.price.value);
        if (isNaN(price) || price <= 0) missing.push('costo del viaje');
        if (!form.tripType.value) missing.push('tipo de viaje');
        if (!form.location.value) missing.push('ubicación');
        if (!this.screenshotData) missing.push('captura de pantalla');
        if (!this.editingId && !this.cfdiXml) missing.push('factura XML CFDI 4.0');
        return missing;
    },

    updateSubmitState() {
        const btn = document.getElementById('submit-trip-btn');
        const hint = document.getElementById('admin-form-checklist');
        const missing = this.getMissingFields();
        const forceDup = !!document.getElementById('admin-force-dup')?.checked;
        const blocked = this.duplicateBlocked && !forceDup;
        const ready = missing.length === 0 && !blocked;
        if (btn) btn.disabled = !ready;
        if (hint) {
            if (blocked) {
                hint.style.display = '';
                hint.className = 'form-checklist-hint blocked';
                hint.textContent = 'Bloqueado por ticket repetido (marca la casilla de autorización si deseas forzar el registro).';
            } else {
                hint.style.display = ready ? 'none' : '';
                hint.className = 'form-checklist-hint';
                hint.textContent = `Falta completar: ${missing.join(', ')}`;
            }
        }
    },

    autoFillWorkerId() {
        const nameVal = document.getElementById('worker-name')?.value?.trim();
        const idInput = document.getElementById('worker-id');
        if (!nameVal || !idInput || !this._workersCache) return;
        const match = this._workersCache.find(w => w.name.toLowerCase() === nameVal.toLowerCase());
        if (match) idInput.value = match.workerId;
    },

    updateReimbursementPreview() {
        const priceEl = document.getElementById('trip-price');
        const banner = document.getElementById('trip-reimb-preview');
        if (!priceEl || !banner) return;

        const price = parseFloat(priceEl.value);
        if (isNaN(price) || price <= 0) {
            banner.style.display = 'none';
            return;
        }

        const cap = SettingsDB.getReimbursementCap();
        const reimb = TripDB.getReimbursement(price);
        const isCapped = price > cap;

        banner.style.display = '';
        banner.className = `reimbursement-banner ${isCapped ? 'capped' : ''}`;
        banner.innerHTML = `
            <div>
                <div class="rb-title">${isCapped ? 'Se aplicará el tope corporativo' : 'Reembolso completo autorizado'}</div>
                <div class="rb-sub">${isCapped ? `El costo excede el límite de ${TripDB.formatCurrency(cap)} por ${TripDB.formatCurrency(price - cap)}` : `Dentro del límite vigente de ${TripDB.formatCurrency(cap)} por viaje`}</div>
            </div>
            <div class="rb-amount">${TripDB.formatCurrency(reimb)}</div>
        `;
    },

    setupDragDrop() {
        const area = document.getElementById('upload-area');
        if (!area) return;

        ['dragenter', 'dragover'].forEach(evt => {
            area.addEventListener(evt, e => { e.preventDefault(); area.classList.add('dragover'); });
        });
        ['dragleave', 'drop'].forEach(evt => {
            area.addEventListener(evt, e => { e.preventDefault(); area.classList.remove('dragover'); });
        });
        area.addEventListener('drop', e => {
            const file = e.dataTransfer.files[0];
            if (file && (file.type.startsWith('image/') || file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
                this.processFile(file);
            }
        });
    },

    handleFileSelect(event) {
        const file = event.target.files[0];
        if (file && (file.type.startsWith('image/') || file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
            this.processFile(file);
        }
    },

    async processFile(file) {
        const preview = document.getElementById('screenshot-preview');
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        if (isPdf && preview) {
            preview.innerHTML = `<div style="font-size: 0.85rem; color: var(--text-secondary);">Procesando y comprimiendo PDF...</div>`;
        }
        try {
            this.screenshotData = await TripDB.processReceiptFile(file, 1280, 0.78);
            const q = await TripDB.analyzeImageQuality(this.screenshotData);
            let qHtml = '';
            if (!q.ok) {
                const reason = q.blurry && q.dark ? 'Foto borrosa y con poca luz'
                    : q.blurry ? 'Imagen posiblemente borrosa'
                    : 'Imagen muy oscura';
                qHtml = `<div class="image-quality-pill warn">⚠ ${reason} — verifica que el monto sea legible</div>`;
            } else {
                qHtml = `<div class="image-quality-pill ok">✓ Comprobante nítido y legible</div>`;
            }
            preview.innerHTML = `
                <div class="upload-preview">
                    <img src="${this.screenshotData}" alt="Captura">
                    <button type="button" class="remove-image" onclick="TripForm.removeScreenshot()">✕</button>
                </div>
                ${qHtml}
            `;
            this.updateSubmitState();
            await this.runReceiptScan(file);
        } catch (err) {
            App.showToast(err.message || 'Error al procesar el archivo', 'error');
            if (preview) preview.innerHTML = '';
        }
    },

    async runReceiptScan(file) {
        const banner = document.getElementById('admin-scan-banner');
        const workerId = document.getElementById('worker-id')?.value?.trim() || '';
        this.duplicateBlocked = false;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;

        if (!this.screenshotData) return;
        const setBanner = (cls, html) => {
            if (banner) banner.innerHTML = `<div class="scan-status-banner ${cls}">${html}</div>`;
        };
        setBanner('scanning', '<span class="scan-spinner"></span><span>Escaneando recibo y verificando duplicados...</span>');

        try {
            const scan = await TripDB.scanReceiptSmart({
                file,
                dataUrl: this.screenshotData,
                workerId,
                onStatus: (msg) => setBanner('scanning', `<span class="scan-spinner"></span><span>${TripDB.escapeHtml(msg)}</span>`)
            });

            this.receiptDhash = scan.dhash || null;
            const ext = scan.extraction || {};
            const dup = scan.duplicate || {};
            this.receiptFolio = ext.receiptFolio || null;
            this.ocrMeta = ext.engine && ext.engine !== 'none' ? ext : null;

            const filled = [];
            if (ext.service && ['uber', 'didi', 'indrive', 'otro'].includes(ext.service)) {
                const el = document.getElementById('trip-service');
                if (el) el.value = ext.service;
                filled.push(TripDB.formatServiceLabel(ext.service));
            }
            if (ext.price && Number(ext.price) > 0) {
                const el = document.getElementById('trip-price');
                if (el) {
                    el.value = Number(ext.price).toFixed(2);
                    el.classList.remove('autofill-pulse');
                    el.offsetHeight;
                    el.classList.add('autofill-pulse');
                    this.updateReimbursementPreview();
                }
                filled.push(TripDB.formatCurrency(ext.price));
            }
            if (ext.date && /^\d{4}-\d{2}-\d{2}$/.test(ext.date)) {
                const el = document.getElementById('trip-date');
                if (el) el.value = ext.date;
                filled.push(TripDB.formatDateShort(ext.date));
            }
            if (ext.origin && ['entrance', 'departure'].includes(ext.origin)) {
                const el = document.getElementById('trip-type');
                if (el) el.value = ext.origin;
            }
            if (ext.destination && ['Hermosillo', 'Chihuahua', 'Mexicali'].includes(ext.destination)) {
                const el = document.getElementById('trip-location');
                if (el) el.value = ext.destination;
                filled.push(ext.destination);
            }
            if (ext.notes) {
                const el = document.getElementById('trip-notes');
                if (el && !el.value) el.value = ext.notes;
            }

            if (dup.isDuplicate && dup.severity === 'exact') {
                this.duplicateBlocked = true;
                setBanner('blocked', `
                    <div style="flex:1;">
                        <strong>🚫 Ticket repetido detectado (${dup.match?.similarity || 100}% coincidencia)</strong>
                        <div style="font-size:0.78rem;margin-top:2px;">${TripDB.escapeHtml(dup.match?.reason || 'Este comprobante ya existe.')}</div>
                        <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.76rem;margin-top:6px;cursor:pointer;">
                            <input type="checkbox" id="admin-force-dup" onchange="TripForm.updateSubmitState()">
                            <span>Autorizar de todos modos como administrador (quedará marcado como duplicado)</span>
                        </label>
                    </div>
                    ${dup.match?.id ? `<button type="button" class="btn btn-secondary btn-sm" onclick="TripList.showDetail(${Number(dup.match.id)})">Ver Viaje #${Number(dup.match.id)}</button>` : ''}
                `);
            } else if (dup.isDuplicate) {
                setBanner('warn', `
                    <div style="flex:1;">
                        <strong>⚠ Posible duplicado</strong>
                        <div style="font-size:0.78rem;margin-top:2px;">${TripDB.escapeHtml(dup.match?.reason || '')}</div>
                        ${filled.length ? `<div style="font-size:0.75rem;margin-top:3px;">✨ Autocompletado: ${TripDB.escapeHtml(filled.join(' · '))}</div>` : ''}
                    </div>
                    ${dup.match?.id ? `<button type="button" class="btn btn-secondary btn-sm" onclick="TripList.showDetail(${Number(dup.match.id)})">Ver #${Number(dup.match.id)}</button>` : ''}
                `);
            } else if (filled.length > 0) {
                const engineLabel = ext.engine === 'gemini-flash' ? 'IA Gemini' : 'Escáner OCR';
                setBanner('ok', `<span>✨ Autocompletado (${engineLabel}): <strong>${TripDB.escapeHtml(filled.join(' · '))}</strong> · Sin duplicados</span>`);
            } else {
                setBanner('ok', '<span>✓ Recibo verificado sin duplicados</span>');
            }
        } catch {
            if (banner) banner.innerHTML = '';
        }
        this.updateSubmitState();
    },

    async handleCfdiSelect(event) {
        const file = event.target?.files?.[0];
        const statusEl = document.getElementById('admin-cfdi-status');
        const clearBtn = document.getElementById('cfdi-clear-btn');
        if (!file) { this.clearCfdi(); return; }
        try {
            const xml = await file.text();
            if (ApiClient.isEnabled()) {
                const parsed = await ApiClient.parseCfdi(xml);
                if (parsed.duplicateTripId) {
                    this.cfdiXml = null;
                    if (statusEl) statusEl.innerHTML = `<div class="scan-status-banner blocked">🚫 ${TripDB.escapeHtml(parsed.duplicateReason || 'UUID duplicado')}</div>`;
                    if (clearBtn) clearBtn.style.display = '';
                    this.updateSubmitState();
                    return;
                }
                this.cfdiXml = xml;
                const priceEl = document.getElementById('trip-price');
                if (priceEl && !priceEl.value && parsed.total > 0) {
                    priceEl.value = Number(parsed.total).toFixed(2);
                    this.updateReimbursementPreview();
                }
                const dateEl = document.getElementById('trip-date');
                if (dateEl && parsed.fecha && /^\d{4}-\d{2}-\d{2}$/.test(parsed.fecha)) {
                    dateEl.value = parsed.fecha;
                }
                if (statusEl) {
                    statusEl.innerHTML = `<div class="scan-status-banner ok">✓ CFDI 4.0 válido · UUID <code>${TripDB.escapeHtml(parsed.uuid)}</code> · ${TripDB.formatCurrency(parsed.total)}${parsed.rfcEmisor ? ` · RFC ${TripDB.escapeHtml(parsed.rfcEmisor)}` : ''}</div>`;
                }
                if (clearBtn) clearBtn.style.display = '';
                this.updateSubmitState();
            } else {
                this.cfdiXml = xml;
                if (statusEl) statusEl.innerHTML = '<div class="scan-status-banner ok">✓ XML adjunto localmente</div>';
                if (clearBtn) clearBtn.style.display = '';
            }
        } catch (err) {
            this.cfdiXml = null;
            if (statusEl) statusEl.innerHTML = `<div class="scan-status-banner warn">⚠ ${TripDB.escapeHtml(err.message || 'XML CFDI inválido')}</div>`;
            if (clearBtn) clearBtn.style.display = '';
        }
        this.updateSubmitState();
    },

    clearCfdi() {
        this.cfdiXml = null;
        const inp = document.getElementById('trip-cfdi-input');
        if (inp) inp.value = '';
        const statusEl = document.getElementById('admin-cfdi-status');
        if (statusEl) statusEl.innerHTML = '';
        const clearBtn = document.getElementById('cfdi-clear-btn');
        if (clearBtn) clearBtn.style.display = 'none';
        this.updateSubmitState();
    },

    removeScreenshot() {
        this.screenshotData = null;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;
        this.cfdiXml = null;
        this.duplicateBlocked = false;
        const cfdiEl = document.getElementById('admin-cfdi-status');
        if (cfdiEl) cfdiEl.innerHTML = '';
        const cfdiBtn = document.getElementById('cfdi-clear-btn');
        if (cfdiBtn) cfdiBtn.style.display = 'none';
        const banner = document.getElementById('admin-scan-banner');
        if (banner) banner.innerHTML = '';
        document.getElementById('screenshot-preview').innerHTML = '';
        const input = document.getElementById('screenshot-input');
        if (input) input.value = '';
        this.updateSubmitState();
    },

    async handleSubmit(event) {
        event.preventDefault();
        const missing = this.getMissingFields();
        if (missing.length > 0) {
            App.showToast(`Falta completar: ${missing.join(', ')}`, 'error');
            return;
        }
        const form = event.target;
        const tripData = {
            workerName: form.workerName.value.trim(),
            workerId: form.workerId.value.trim(),
            date: form.date.value,
            service: form.service.value,
            price: parseFloat(form.price.value),
            origin: form.tripType.value,
            destination: form.location.value,
            notes: form.notes.value.trim(),
            screenshot: this.screenshotData,
            receiptDhash: this.receiptDhash,
            receiptFolio: this.receiptFolio,
            ocrMeta: this.ocrMeta,
            cfdiXml: this.cfdiXml,
            forceDuplicate: !!document.getElementById('admin-force-dup')?.checked
        };

        try {
            if (this.editingId) {
                await TripDB.updateTrip(this.editingId, tripData);
                App.showToast('Viaje actualizado correctamente', 'success');
                App.navigateTo('trips');
            } else {
                const saved = await TripDB.addTrip(tripData);
                if (saved?.isQueuedOffline) {
                    App.showToast('Sin conexión: viaje guardado en cola local y se enviará al volver la red.', 'info');
                } else {
                    App.showToast('Viaje registrado correctamente', 'success');
                }
                this.resetForm();
            }
        } catch (err) {
            App.showToast(err.message || 'Error al guardar el viaje', 'error');
            console.error(err);
        }
    },

    resetForm() {
        const form = document.getElementById('trip-form');
        if (form) {
            form.reset();
            const today = new Date().toISOString().split('T')[0];
            document.getElementById('trip-date').value = today;
        }
        const banner = document.getElementById('trip-reimb-preview');
        if (banner) banner.style.display = 'none';
        this.screenshotData = null;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;
        this.cfdiXml = null;
        this.duplicateBlocked = false;
        const cfdiEl = document.getElementById('admin-cfdi-status');
        if (cfdiEl) cfdiEl.innerHTML = '';
        const cfdiBtn = document.getElementById('cfdi-clear-btn');
        if (cfdiBtn) cfdiBtn.style.display = 'none';
        const scanBanner = document.getElementById('admin-scan-banner');
        if (scanBanner) scanBanner.innerHTML = '';
        document.getElementById('screenshot-preview').innerHTML = '';
        this.updateSubmitState();
    }
};
