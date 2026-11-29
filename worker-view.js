// ========== WORKER VIEW (Express 15-Second Portal) ==========
const WorkerView = {
    screenshotData: null,
    receiptDhash: null,
    receiptFolio: null,
    ocrMeta: null,
    duplicateBlocked: false,
    selectedService: 'uber',
    selectedType: 'entrance',
    selectedLocation: 'Hermosillo',
    selectedDateMode: 'today',
    _pasteHandler: null,

    async renderDashboard() {
        const container = document.getElementById('page-worker-dashboard');
        const worker = Session.getWorker();
        if (!worker) return;

        const allTrips = await TripDB.getTripsByWorker(worker.workerId);
        const weekRange = TripDB.getCurrentWeekRange();
        const cap = SettingsDB.getReimbursementCap();
        const activeTrips = allTrips.filter(t => t.status !== 'rejected');
        const weekTrips = activeTrips.filter(t => t.date >= weekRange.start && t.date <= weekRange.end);
        const reportadoWeek = weekTrips.reduce((s, t) => s + Number(t.price), 0);
        const totalWeek = weekTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const reportadoAll = activeTrips.reduce((s, t) => s + Number(t.price), 0);
        const totalAll = activeTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);

        const uberTrips = weekTrips.filter(t => t.service === 'uber');
        const didiTrips = weekTrips.filter(t => t.service === 'didi');
        const indriveTrips = weekTrips.filter(t => t.service === 'indrive');
        const otherTrips = weekTrips.filter(t => t.service === 'otro');

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Hola, ${TripDB.escapeHtml(worker.name)}</h1>
                    <p>Resumen semanal (${TripDB.formatDateShort(weekRange.start)} — ${TripDB.formatDateShort(weekRange.end)})</p>
                </div>
                <div class="page-header-actions">
                    <span class="meta-pill">Reembolso máximo por viaje: <strong>${TripDB.formatCurrency(cap)}</strong></span>
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('worker-add-trip')">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        Registrar viaje
                    </button>
                </div>
            </div>

            <div class="stats-grid animate-in-delay-1">
                <div class="stat-card accent">
                    <div class="stat-card-top">
                        <span class="stat-label">Mi Reembolso Semanal</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
                        </span>
                    </div>
                    <div class="stat-value">${TripDB.formatCurrency(totalWeek)}</div>
                    <div class="stat-sub"><span>${TripDB.formatDateShort(weekRange.start)} — ${TripDB.formatDateShort(weekRange.end)}</span><span>Rep: ${TripDB.formatCurrency(reportadoWeek)}</span></div>
                </div>
                <div class="stat-card success">
                    <div class="stat-card-top">
                        <span class="stat-label">Viajes Esta Semana</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                        </span>
                    </div>
                    <div class="stat-value">${weekTrips.length}</div>
                    <div class="stat-sub"><span>Semana ${TripDB.formatDateShort(weekRange.start)} — ${TripDB.formatDateShort(weekRange.end)}</span></div>
                </div>
                <div class="stat-card warning">
                    <div class="stat-card-top">
                        <span class="stat-label">Reembolso Acumulado</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
                        </span>
                    </div>
                    <div class="stat-value">${TripDB.formatCurrency(totalAll)}</div>
                    <div class="stat-sub"><span>De ${TripDB.formatCurrency(reportadoAll)} reportados</span></div>
                </div>
                <div class="stat-card">
                    <div class="stat-card-top">
                        <span class="stat-label">Costo Promedio</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                        </span>
                    </div>
                    <div class="stat-value">${activeTrips.length > 0 ? TripDB.formatCurrency(reportadoAll / activeTrips.length) : '$0.00'}</div>
                    <div class="stat-sub"><span>Histórico (${allTrips.length} viajes)</span></div>
                </div>
            </div>

            <div class="two-col-grid animate-in-delay-2">
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Por Servicio (Semana)</h2>
                            <div class="card-subtitle">Distribución de tu reembolso semanal</div>
                        </div>
                    </div>
                    ${Dashboard.renderServiceBar('Uber', uberTrips, totalWeek, 'uber')}
                    ${Dashboard.renderServiceBar('DiDi', didiTrips, totalWeek, 'didi')}
                    ${Dashboard.renderServiceBar('inDrive', indriveTrips, totalWeek, 'indrive')}
                    ${Dashboard.renderServiceBar('Otro', otherTrips, totalWeek, 'otro')}
                </div>
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Últimos Viajes</h2>
                            <div class="card-subtitle">Haz clic en cualquier registro para ver detalle</div>
                        </div>
                        <button class="btn btn-secondary btn-sm" onclick="App.navigateTo('worker-trips')">Ver todos</button>
                    </div>
                    ${this.renderRecentTrips(allTrips.slice(0, 5))}
                </div>
            </div>

            <div class="card animate-in-delay-2" style="margin-top: 18px;">
                <div class="card-header">
                    <div>
                        <h2>Cuenta Bancaria para Reembolsos (CLABE SPEI)</h2>
                        <div class="card-subtitle">Se cifra con AES-256 y se valida con dígito verificador oficial de Banxico</div>
                    </div>
                    ${worker.clabeBank ? `<span class="meta-pill">${TripDB.escapeHtml(worker.clabeBank)}</span>` : ''}
                </div>
                <form onsubmit="WorkerView.saveClabe(event)" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-start;">
                    <div style="flex:1;min-width:240px;">
                        <input type="text" id="w-clabe-input" class="form-input tabular-nums" inputmode="numeric" maxlength="22"
                            placeholder="18 dígitos (ej. 012180001234567899)"
                            value="${TripDB.escapeHtml(worker.clabe || '')}"
                            oninput="WorkerView.updateClabeHint()">
                        <div id="w-clabe-hint" style="font-size:0.76rem;margin-top:5px;color:var(--text-muted);">
                            ${worker.clabe ? `CLABE registrada · ${TripDB.escapeHtml(worker.clabeBank || 'Banco en México')}` : 'Sin CLABE registrada aún. Agrégala para recibir tus reembolsos por SPEI.'}
                        </div>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm" id="w-clabe-save-btn" style="height:40px;">Guardar CLABE</button>
                </form>
            </div>

            ${ApiClient.isEnabled() ? `
                <div class="card animate-in-delay-2" style="margin-top: 18px;">
                    <div class="card-header">
                        <div>
                            <h2>Seguridad de la Cuenta · Cambiar Contraseña</h2>
                            <div class="card-subtitle">Al cambiarla se cierran automáticamente las sesiones anteriores por seguridad</div>
                        </div>
                    </div>
                    <form onsubmit="WorkerView.changeMyPassword(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;align-items:end;">
                        <div class="form-group">
                            <label class="form-label" style="font-size:0.75rem;">Contraseña actual</label>
                            <input type="password" id="w-cur-pass" class="form-input" required placeholder="Actual">
                        </div>
                        <div class="form-group">
                            <label class="form-label" style="font-size:0.75rem;">Nueva contraseña (mín. 6)</label>
                            <input type="password" id="w-new-pass" class="form-input" required minlength="6" placeholder="Nueva contraseña">
                        </div>
                        <div class="form-group">
                            <label class="form-label" style="font-size:0.75rem;">Confirmar nueva</label>
                            <input type="password" id="w-conf-pass" class="form-input" required minlength="6" placeholder="Repite contraseña">
                        </div>
                        <button type="submit" class="btn btn-secondary btn-sm" id="w-pass-save-btn" style="height:40px;">Actualizar contraseña</button>
                    </form>
                </div>
            ` : ''}
        `;
        this.updateClabeHint();
    },

    async changeMyPassword(e) {
        e.preventDefault();
        const cur = document.getElementById('w-cur-pass')?.value || '';
        const next = document.getElementById('w-new-pass')?.value || '';
        const conf = document.getElementById('w-conf-pass')?.value || '';
        if (next.length < 6) { App.showToast('La nueva contraseña debe tener al menos 6 caracteres.', 'error'); return; }
        if (next !== conf) { App.showToast('Las contraseñas nuevas no coinciden.', 'error'); return; }
        const btn = document.getElementById('w-pass-save-btn');
        if (btn) btn.disabled = true;
        try {
            await ApiClient.changePassword(cur, next);
            App.showToast('Contraseña actualizada · inicia sesión nuevamente por seguridad.', 'success');
            App.logout();
        } catch (err) {
            App.showToast(err.message || 'No se pudo cambiar la contraseña', 'error');
            if (btn) btn.disabled = false;
        }
    },

    updateClabeHint() {
        const input = document.getElementById('w-clabe-input');
        const hint = document.getElementById('w-clabe-hint');
        if (!input || !hint) return;
        const val = input.value.trim();
        if (!val) {
            hint.style.color = 'var(--text-muted)';
            hint.textContent = 'Sin CLABE registrada aún. Agrégala para recibir tus reembolsos por SPEI.';
            return;
        }
        const check = TripDB.validateClabe(val);
        if (check.ok) {
            hint.style.color = 'var(--success)';
            hint.textContent = `✓ ${check.message}`;
        } else {
            hint.style.color = 'var(--danger)';
            hint.textContent = `⚠ ${check.message}${check.bank ? ` (${check.bank})` : ''}`;
        }
    },

    async saveClabe(e) {
        e.preventDefault();
        const input = document.getElementById('w-clabe-input');
        const btn = document.getElementById('w-clabe-save-btn');
        const raw = (input?.value || '').trim();
        const check = TripDB.validateClabe(raw);
        if (!check.ok) {
            App.showToast(check.message, 'error');
            return;
        }
        if (btn) btn.disabled = true;
        try {
            if (ApiClient.isEnabled()) {
                const res = await ApiClient.updateMyProfile({ clabe: check.clean });
                const cur = Session.getWorker() || {};
                Session.setWorker({
                    ...cur,
                    clabe: res.user?.clabe || check.clean,
                    clabeBank: res.user?.clabeBank || check.bank || ''
                });
            } else {
                const cur = Session.getWorker() || {};
                Session.setWorker({ ...cur, clabe: check.clean, clabeBank: check.bank || '' });
            }
            App.showToast(check.clean ? `CLABE guardada (${check.bank})` : 'CLABE eliminada', 'success');
            await this.renderDashboard();
        } catch (err) {
            App.showToast(err.message || 'No se pudo guardar la CLABE', 'error');
            if (btn) btn.disabled = false;
        }
    },

    renderRecentTrips(trips) {
        if (trips.length === 0) {
            return `
                <div class="empty-state" style="padding: 28px 12px;">
                    <p style="font-size: 0.9rem;">No tienes viajes registrados todavía</p>
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('worker-add-trip')">Registrar Primer Viaje</button>
                </div>
            `;
        }
        const currentWeek = TripDB.getCurrentWeekRange();
        const groups = this.groupTripsByWeek(trips);

        return groups.map(g => {
            const isCurrent = g.start === currentWeek.start;
            const title = isCurrent
                ? `Semana actual (${TripDB.formatDateShort(g.start)} — ${TripDB.formatDateShort(g.end)})`
                : `Semana del ${TripDB.formatDateShort(g.start)} — ${TripDB.formatDateShort(g.end)}`;
            return `
                <div class="week-group" style="margin-bottom: 14px;">
                    <div class="week-group-header" style="padding: 7px 12px; margin-bottom: 6px;">
                        <span class="week-group-title" style="font-size: 0.8rem;">${title}</span>
                        <span class="week-group-meta">${g.trips.length} viaje${g.trips.length !== 1 ? 's' : ''} · <strong>${TripDB.formatCurrency(g.reimb)}</strong></span>
                    </div>
                    ${g.trips.map(t => `
                        <div class="worker-rank-row" style="cursor: pointer;" onclick="TripList.showDetail(${t.id})">
                            <div>
                                <div style="font-size: 0.88rem; font-weight: 600; color: var(--text-primary);">${TripDB.formatDate(t.date)}</div>
                                <div style="font-size: 0.78rem; color: var(--text-muted);">${TripDB.escapeHtml(TripDB.formatTripTypePlain(t.origin))} · ${TripDB.escapeHtml(t.destination || '—')}</div>
                                <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 2px;">Subido: ${TripDB.formatUploadDateTime(t.createdAt)}</div>
                            </div>
                            <div style="text-align: right;">
                                <div>${TripDB.formatPriceWithReimbursement(t.price)}</div>
                                <div style="display: flex; gap: 5px; justify-content: flex-end; margin-top: 4px;">
                                    ${TripDB.formatStatusBadge(t.status, t)}
                                    <span class="badge badge-${t.service}">${TripDB.formatServiceLabel(t.service)}</span>
                                </div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        }).join('');
    },

    groupTripsByWeek(trips) {
        const map = new Map();
        trips.forEach(t => {
            const range = TripDB.getWeekRange(t.date);
            if (!map.has(range.start)) {
                map.set(range.start, { start: range.start, end: range.end, trips: [], reimb: 0, reported: 0 });
            }
            const g = map.get(range.start);
            g.trips.push(t);
            if (t.status !== 'rejected') {
                g.reimb += TripDB.getReimbursement(t.price);
                g.reported += Number(t.price);
            }
        });
        return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
    },

    // ========== EXPRESS 10–15 SECOND UPLOAD VIEW ==========
    async renderAddTrip() {
        const container = document.getElementById('page-worker-add-trip');
        const worker = Session.getWorker();
        if (!worker) return;

        const prefs = TripDB.getWorkerPrefs(worker.workerId);
        this.selectedService = prefs.service || 'uber';
        this.selectedLocation = prefs.destination || 'Hermosillo';
        this.selectedType = TripDB.getSmartTripType();
        this.selectedDateMode = 'today';
        this.screenshotData = null;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;
        this.cfdiXml = null;
        this.duplicateBlocked = false;

        const today = new Date().toISOString().split('T')[0];
        const cap = SettingsDB.getReimbursementCap();

        container.innerHTML = `
            <div class="express-shell animate-in">
                <div class="page-header" style="margin-bottom: 18px; padding-bottom: 14px;">
                    <div class="page-header-left">
                        <h1>Registrar viaje</h1>
                        <p>${TripDB.escapeHtml(worker.name)} · ${TripDB.escapeHtml(worker.workerId)}</p>
                    </div>
                    <div class="page-header-actions">
                        <span class="meta-pill">Reembolso máximo por viaje: <strong>${TripDB.formatCurrency(cap)}</strong></span>
                    </div>
                </div>

                <div class="express-card">
                    <form id="worker-trip-form" onsubmit="WorkerView.handleSubmit(event)">
                        <!-- RECEIPT -->
                        <div class="express-step-label">
                            <span>Comprobante <span class="required">*</span></span>
                            <span class="express-step-hint">JPG, PNG, PDF o Ctrl+V</span>
                        </div>
                        <div class="express-upload" id="w-upload-area">
                            <input type="file" id="w-screenshot-input" accept="image/*,application/pdf,.pdf" onchange="WorkerView.handleFile(event)">
                            <div id="w-upload-inner" style="display: flex; align-items: center; gap: 12px; width: 100%; justify-content: center;">
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="color: var(--accent-text); flex-shrink: 0;">
                                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                                    <circle cx="12" cy="13" r="4"/>
                                </svg>
                                <div style="text-align: left;">
                                    <div style="font-weight: 600; font-size: 0.9rem; color: var(--text-primary);">Adjuntar captura o recibo PDF</div>
                                    <div style="font-size: 0.76rem; color: var(--text-muted);">Uber, DiDi o inDrive · se lee y autocompleta automáticamente</div>
                                </div>
                            </div>
                        </div>
                        <div id="w-scan-banner" style="margin-bottom: 14px;"></div>

                        <!-- MANDATORY CFDI 4.0 XML -->
                        <div class="express-field-block" style="margin-bottom: 16px;">
                            <div class="express-step-label">
                                <span>Factura XML CFDI 4.0 <span class="required">*</span></span>
                                <span class="express-step-hint">Obligatoria · Validación SAT</span>
                            </div>
                            <div class="config-row" style="align-items:center;">
                                <input class="form-input" type="file" id="w-cfdi-input" accept=".xml,text/xml,application/xml" onchange="WorkerView.handleCfdiSelect(event)">
                                <button type="button" class="btn btn-secondary btn-sm" id="w-cfdi-clear-btn" style="display:none;" onclick="WorkerView.clearCfdi()">Quitar XML</button>
                            </div>
                            <div id="w-cfdi-status" style="margin-top:6px;"></div>
                        </div>

                        <!-- PRICE -->
                        <div class="express-step-label">
                            <span>Monto (MXN) <span class="required">*</span></span>
                        </div>
                        <div class="express-price-box">
                            <span class="express-price-prefix">$</span>
                            <input class="express-price-input" type="number" inputmode="decimal" id="w-trip-price"
                                step="0.01" min="0" required placeholder="0.00"
                                oninput="WorkerView.updatePreview()">
                        </div>
                        <div class="quick-amount-row">
                            ${[80, 100, 120, 150].map(amt => `
                                <button type="button" class="quick-amount-chip" onclick="WorkerView.setQuickPrice(${amt})">$${amt}</button>
                            `).join('')}
                        </div>
                        <div id="w-reimb-preview" class="reimbursement-banner" style="display: none; margin-bottom: 16px;"></div>

                        <div class="express-divider"></div>

                        <!-- SERVICE -->
                        <div class="express-field-block">
                            <div class="express-step-label">
                                <span>Servicio <span class="required">*</span></span>
                            </div>
                            <div class="pill-group cols-4" id="w-service-pills">
                                ${['uber', 'didi', 'indrive', 'otro'].map(s => `
                                    <button type="button" class="pill-option ${this.selectedService === s ? 'active' : ''}"
                                        data-val="${s}" onclick="WorkerView.pickPill('service', '${s}')">
                                        ${TripDB.formatServiceLabel(s)}
                                    </button>
                                `).join('')}
                            </div>
                        </div>

                        <!-- TRIP TYPE -->
                        <div class="express-field-block">
                            <div class="express-step-label">
                                <span>Tipo de viaje <span class="required">*</span></span>
                            </div>
                            <div class="pill-group cols-2" id="w-type-pills">
                                <button type="button" class="pill-option ${this.selectedType === 'entrance' ? 'active' : ''}"
                                    data-val="entrance" onclick="WorkerView.pickPill('type', 'entrance')">↓ Entrada</button>
                                <button type="button" class="pill-option ${this.selectedType === 'departure' ? 'active' : ''}"
                                    data-val="departure" onclick="WorkerView.pickPill('type', 'departure')">↑ Salida</button>
                            </div>
                        </div>

                        <!-- LOCATION -->
                        <div class="express-field-block">
                            <div class="express-step-label">
                                <span>Ubicación <span class="required">*</span></span>
                            </div>
                            <div class="pill-group cols-3" id="w-loc-pills">
                                ${['Hermosillo', 'Chihuahua', 'Mexicali'].map(loc => `
                                    <button type="button" class="pill-option ${this.selectedLocation === loc ? 'active' : ''}"
                                        data-val="${loc}" onclick="WorkerView.pickPill('location', '${loc}')">${loc}</button>
                                `).join('')}
                            </div>
                        </div>

                        <!-- DATE -->
                        <div class="express-field-block">
                            <div class="express-step-label">
                                <span>Fecha del viaje <span class="required">*</span></span>
                            </div>
                            <div class="date-quick-bar">
                                <button type="button" class="pill-option active" id="w-date-today" onclick="WorkerView.setQuickDate('today')">Hoy</button>
                                <button type="button" class="pill-option" id="w-date-yesterday" onclick="WorkerView.setQuickDate('yesterday')">Ayer</button>
                                <input class="form-input" type="date" id="w-trip-date" value="${today}" required
                                    onchange="WorkerView.onManualDate()">
                            </div>
                        </div>

                        <!-- Optional Notes -->
                        <button type="button" class="notes-toggle-btn" id="w-notes-toggle" onclick="WorkerView.toggleNotes()">
                            + Agregar nota (opcional)
                        </button>
                        <div id="w-notes-wrap" style="display: none; margin-bottom: 14px;">
                            <input class="form-input" type="text" id="w-trip-notes" placeholder="Comentarios adicionales...">
                        </div>

                        <div id="w-form-checklist" class="form-checklist-hint">
                            Falta: comprobante, factura XML, monto
                        </div>

                        <button type="submit" class="btn btn-primary express-submit-btn" id="w-submit-btn" disabled>
                            Enviar viaje
                        </button>
                    </form>
                </div>
            </div>
        `;

        // Drag & Drop + Clipboard Paste (Ctrl+V)
        const area = document.getElementById('w-upload-area');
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

        if (this._pasteHandler) document.removeEventListener('paste', this._pasteHandler);
        this._pasteHandler = (e) => {
            if (App.currentPage !== 'worker-add-trip') return;
            const items = e.clipboardData?.items || [];
            for (const item of items) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                        this.processFile(file);
                        App.showToast('Captura pegada del portapapeles', 'success');
                    }
                    break;
                }
            }
        };
        document.addEventListener('paste', this._pasteHandler);
        this.updateSubmitState();
    },

    getMissingFields() {
        const missing = [];
        const price = parseFloat(document.getElementById('w-trip-price')?.value);
        const dateVal = document.getElementById('w-trip-date')?.value;
        if (!this.screenshotData) missing.push('captura del recibo');
        if (!this.cfdiXml) missing.push('factura XML CFDI 4.0');
        if (isNaN(price) || price <= 0) missing.push('costo del viaje');
        if (!this.selectedService) missing.push('servicio');
        if (!this.selectedType) missing.push('tipo de viaje');
        if (!this.selectedLocation) missing.push('ubicación');
        if (!dateVal) missing.push('fecha');
        return missing;
    },

    updateSubmitState() {
        const btn = document.getElementById('w-submit-btn');
        const hint = document.getElementById('w-form-checklist');
        const missing = this.getMissingFields();
        const ready = missing.length === 0 && !this.duplicateBlocked;
        if (btn) btn.disabled = !ready;
        if (hint) {
            if (this.duplicateBlocked) {
                hint.style.display = '';
                hint.className = 'form-checklist-hint blocked';
                hint.textContent = 'Envío bloqueado: este comprobante ya fue registrado anteriormente.';
            } else {
                hint.style.display = ready ? 'none' : '';
                hint.className = 'form-checklist-hint';
                hint.textContent = `Falta completar: ${missing.join(', ')}`;
            }
        }
    },

    pickPill(group, val) {
        if (group === 'service') this.selectedService = val;
        if (group === 'type') this.selectedType = val;
        if (group === 'location') this.selectedLocation = val;

        const map = { service: 'w-service-pills', type: 'w-type-pills', location: 'w-loc-pills' };
        const host = document.getElementById(map[group]);
        if (!host) return;
        host.querySelectorAll('.pill-option').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.val === val);
        });
        this.updateSubmitState();
    },

    setQuickPrice(amount) {
        const input = document.getElementById('w-trip-price');
        if (!input) return;
        input.value = amount;
        this.updatePreview();
        input.focus();
    },

    setQuickDate(mode) {
        const d = new Date();
        if (mode === 'yesterday') d.setDate(d.getDate() - 1);
        const dateEl = document.getElementById('w-trip-date');
        if (dateEl) dateEl.value = d.toISOString().split('T')[0];
        document.getElementById('w-date-today')?.classList.toggle('active', mode === 'today');
        document.getElementById('w-date-yesterday')?.classList.toggle('active', mode === 'yesterday');
        this.updateSubmitState();
    },

    onManualDate() {
        document.getElementById('w-date-today')?.classList.remove('active');
        document.getElementById('w-date-yesterday')?.classList.remove('active');
        this.updateSubmitState();
    },

    toggleNotes() {
        const wrap = document.getElementById('w-notes-wrap');
        const btn = document.getElementById('w-notes-toggle');
        if (!wrap) return;
        const open = wrap.style.display === 'none';
        wrap.style.display = open ? '' : 'none';
        if (btn) btn.textContent = open ? '− Ocultar nota' : '+ Agregar nota (opcional)';
        if (open) document.getElementById('w-trip-notes')?.focus();
    },

    updatePreview() {
        const price = parseFloat(document.getElementById('w-trip-price')?.value);
        const banner = document.getElementById('w-reimb-preview');
        this.updateSubmitState();
        if (!banner) return;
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
                <div class="rb-title">${isCapped ? 'Tope corporativo aplicado' : 'Reembolso completo'}</div>
                <div class="rb-sub">${isCapped ? `Límite máximo por viaje: ${TripDB.formatCurrency(cap)}` : 'Dentro del límite autorizado'}</div>
            </div>
            <div class="rb-amount">${TripDB.formatCurrency(reimb)}</div>
        `;
    },

    handleFile(e) {
        const file = e.target.files[0];
        if (file && (file.type.startsWith('image/') || file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
            this.processFile(file);
        }
    },

    async processFile(file) {
        const inner = document.getElementById('w-upload-inner');
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        if (isPdf && inner) {
            inner.innerHTML = `<div style="font-size: 0.85rem; color: var(--text-secondary);">Procesando y comprimiendo PDF...</div>`;
        }
        try {
            this.screenshotData = await TripDB.processReceiptFile(file, 1280, 0.78);
            const q = await TripDB.analyzeImageQuality(this.screenshotData);
            const qBadge = !q.ok
                ? `<div class="image-quality-pill warn" style="margin-top:6px;">⚠ ${q.blurry && q.dark ? 'Foto borrosa y oscura' : q.blurry ? 'Posible foto borrosa' : 'Foto muy oscura'} — revisa que el monto se lea bien</div>`
                : `<div class="image-quality-pill ok" style="margin-top:6px;">✓ Comprobante nítido</div>`;
            const area = document.getElementById('w-upload-area');
            if (area && inner) {
                area.classList.add('has-image');
                inner.style.justifyContent = 'space-between';
                inner.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <img class="express-thumb" src="${this.screenshotData}" alt="Recibo">
                        <div style="text-align: left;">
                            <div style="font-weight: 700; font-size: 0.88rem; color: var(--success);">${isPdf ? 'PDF convertido y comprimido' : 'Comprobante listo'}</div>
                            <div style="font-size: 0.74rem; color: var(--text-secondary);">Toca para cambiar archivo</div>
                            ${qBadge}
                        </div>
                    </div>
                    <button type="button" class="btn btn-ghost-danger btn-sm" style="position: relative; z-index: 2;"
                        onclick="event.stopPropagation(); WorkerView.clearScreenshot();">Quitar</button>
                `;
            }
            this.updateSubmitState();
            await this.runReceiptScan(file);
        } catch (err) {
            App.showToast(err.message || 'No se pudo procesar el archivo', 'error');
            this.clearScreenshot();
        }
    },

    async runReceiptScan(file) {
        const banner = document.getElementById('w-scan-banner');
        const worker = Session.getWorker();
        this.duplicateBlocked = false;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;

        if (!this.screenshotData) return;
        const setBanner = (cls, html) => {
            if (banner) banner.innerHTML = `<div class="scan-status-banner ${cls}">${html}</div>`;
        };
        setBanner('scanning', '<span class="scan-spinner"></span><span>Analizando recibo y verificando si ya fue registrado...</span>');

        try {
            const scan = await TripDB.scanReceiptSmart({
                file,
                dataUrl: this.screenshotData,
                workerId: worker?.workerId || '',
                onStatus: (msg) => setBanner('scanning', `<span class="scan-spinner"></span><span>${TripDB.escapeHtml(msg)}</span>`)
            });

            this.receiptDhash = scan.dhash || null;
            const ext = scan.extraction || {};
            const dup = scan.duplicate || {};
            this.receiptFolio = ext.receiptFolio || null;
            this.ocrMeta = ext.engine && ext.engine !== 'none' ? ext : null;

            const filledParts = [];
            if (ext.service && ['uber', 'didi', 'indrive', 'otro'].includes(ext.service)) {
                this.pickPill('service', ext.service);
                filledParts.push(TripDB.formatServiceLabel(ext.service));
            }
            if (ext.price && Number(ext.price) > 0) {
                const priceEl = document.getElementById('w-trip-price');
                if (priceEl) {
                    priceEl.value = Number(ext.price).toFixed(2);
                    priceEl.classList.remove('autofill-pulse');
                    priceEl.offsetHeight;
                    priceEl.classList.add('autofill-pulse');
                    this.updatePreview();
                }
                filledParts.push(TripDB.formatCurrency(ext.price));
            }
            if (ext.date && /^\d{4}-\d{2}-\d{2}$/.test(ext.date)) {
                const dateEl = document.getElementById('w-trip-date');
                if (dateEl) {
                    dateEl.value = ext.date;
                    this.onManualDate();
                }
                filledParts.push(TripDB.formatDateShort(ext.date));
            }
            if (ext.origin && ['entrance', 'departure'].includes(ext.origin)) {
                this.pickPill('type', ext.origin);
            }
            if (ext.destination && ['Hermosillo', 'Chihuahua', 'Mexicali'].includes(ext.destination)) {
                this.pickPill('location', ext.destination);
                filledParts.push(ext.destination);
            }
            if (ext.notes) {
                const notesEl = document.getElementById('w-trip-notes');
                const wrap = document.getElementById('w-notes-wrap');
                if (notesEl && !notesEl.value) {
                    notesEl.value = ext.notes;
                    if (wrap) wrap.style.display = '';
                }
            }

            if (dup.isDuplicate && dup.severity === 'exact') {
                this.duplicateBlocked = true;
                setBanner('blocked', `
                    <div>
                        <strong>🚫 Ticket repetido detectado (${dup.match?.similarity || 100}% coincidencia)</strong>
                        <div style="font-size:0.78rem;margin-top:2px;">${TripDB.escapeHtml(dup.match?.reason || 'Este comprobante ya fue enviado anteriormente.')}</div>
                    </div>
                `);
                App.showToast('Ticket repetido detectado — no se puede enviar dos veces', 'error');
            } else if (dup.isDuplicate) {
                setBanner('warn', `
                    <div>
                        <strong>⚠ Posible ticket repetido</strong>
                        <div style="font-size:0.78rem;margin-top:2px;">${TripDB.escapeHtml(dup.match?.reason || 'Muy similar a un viaje previo.')} Si realmente es otro viaje, puedes enviarlo y el administrador lo verificará.</div>
                        ${filledParts.length ? `<div style="font-size:0.75rem;margin-top:4px;opacity:0.9;">✨ Autocompletado: ${TripDB.escapeHtml(filledParts.join(' · '))}</div>` : ''}
                    </div>
                `);
            } else if (filledParts.length > 0) {
                const engineLabel = ext.engine === 'gemini-flash' ? 'IA Gemini' : 'Escáner OCR';
                setBanner('ok', `
                    <div>
                        <strong>✨ Autocompletado (${engineLabel}): ${TripDB.escapeHtml(filledParts.join(' · '))}</strong>
                        <div style="font-size:0.76rem;margin-top:2px;opacity:0.88;">Recibo verificado sin duplicados · confirma los datos antes de enviar.</div>
                    </div>
                `);
            } else {
                setBanner('ok', `
                    <div>
                        <strong>✓ Verificación anti-duplicados aprobada</strong>
                        <div style="font-size:0.76rem;margin-top:2px;opacity:0.85;">Recibo único · completa el monto si no se detectó automáticamente.</div>
                    </div>
                `);
                document.getElementById('w-trip-price')?.focus();
            }
        } catch {
            if (banner) banner.innerHTML = '';
        }
        this.updateSubmitState();
    },

    clearScreenshot() {
        this.screenshotData = null;
        this.receiptDhash = null;
        this.receiptFolio = null;
        this.ocrMeta = null;
        this.cfdiXml = null;
        this.duplicateBlocked = false;
        const banner = document.getElementById('w-scan-banner');
        if (banner) banner.innerHTML = '';
        const input = document.getElementById('w-screenshot-input');
        if (input) input.value = '';
        const area = document.getElementById('w-upload-area');
        const inner = document.getElementById('w-upload-inner');
        if (area && inner) {
            area.classList.remove('has-image');
            inner.style.justifyContent = 'center';
            inner.innerHTML = `
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="color: var(--accent-text); flex-shrink: 0;">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                    <circle cx="12" cy="13" r="4"/>
                </svg>
                <div style="text-align: left;">
                    <div style="font-weight: 600; font-size: 0.9rem; color: var(--text-primary);">Adjuntar captura del recibo</div>
                    <div style="font-size: 0.76rem; color: var(--text-muted);">Selecciona una imagen o arrástrala aquí</div>
                </div>
            `;
        }
        this.updateSubmitState();
    },

    async handleCfdiSelect(event) {
        const file = event.target?.files?.[0];
        const statusEl = document.getElementById('w-cfdi-status');
        const clearBtn = document.getElementById('w-cfdi-clear-btn');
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
                const priceEl = document.getElementById('w-trip-price');
                if (priceEl && !priceEl.value && parsed.total > 0) {
                    priceEl.value = Number(parsed.total).toFixed(2);
                    this.updatePreview();
                }
                const dateEl = document.getElementById('w-trip-date');
                if (dateEl && parsed.fecha && /^\d{4}-\d{2}-\d{2}$/.test(parsed.fecha)) {
                    dateEl.value = parsed.fecha;
                    this.onManualDate();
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
        const inp = document.getElementById('w-cfdi-input');
        if (inp) inp.value = '';
        const statusEl = document.getElementById('w-cfdi-status');
        if (statusEl) statusEl.innerHTML = '';
        const clearBtn = document.getElementById('w-cfdi-clear-btn');
        if (clearBtn) clearBtn.style.display = 'none';
        this.updateSubmitState();
    },

    async handleSubmit(e) {
        e.preventDefault();
        const missing = this.getMissingFields();
        if (missing.length > 0) {
            App.showToast(`Falta completar: ${missing.join(', ')}`, 'error');
            return;
        }
        const worker = Session.getWorker();
        const btn = document.getElementById('w-submit-btn');
        const price = parseFloat(document.getElementById('w-trip-price').value);

        const trip = {
            workerName: worker.name,
            workerId: worker.workerId,
            date: document.getElementById('w-trip-date').value,
            service: this.selectedService,
            price,
            origin: this.selectedType,
            destination: this.selectedLocation,
            notes: (document.getElementById('w-trip-notes')?.value || '').trim(),
            screenshot: this.screenshotData,
            receiptDhash: this.receiptDhash,
            receiptFolio: this.receiptFolio,
            ocrMeta: this.ocrMeta,
            cfdiXml: this.cfdiXml
        };

        // Remember preferences for next trip (<10s next time!)
        TripDB.saveWorkerPrefs(worker.workerId, {
            service: this.selectedService,
            destination: this.selectedLocation
        });

        if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }
        try {
            const saved = await TripDB.addTrip(trip);
            if (saved?.isQueuedOffline) {
                App.showToast('Sin conexión: viaje guardado en cola local y se enviará automáticamente al volver la red.', 'info');
            } else if (saved?.autoApproved) {
                App.showToast('⚡ Viaje auto-aprobado al instante (Carril Verde)', 'success');
            } else {
                App.showToast('Viaje enviado para aprobación', 'success');
            }
            this.screenshotData = null;
            this.cfdiXml = null;
            await this.renderAddTrip();
        } catch (err) {
            App.showToast(err.message || 'Error al guardar el viaje', 'error');
            if (btn) { btn.disabled = false; btn.textContent = 'Enviar viaje'; }
        }
    },

    async renderMyTrips() {
        const container = document.getElementById('page-worker-trips');
        const worker = Session.getWorker();
        const serverTrips = await TripDB.getTripsByWorker(worker.workerId);
        const queuedTrips = await TripDB.getOfflineQueue(worker.workerId);
        const trips = [...queuedTrips, ...serverTrips];
        const activeTrips = trips.filter(t => t.status !== 'rejected');
        const reportado = activeTrips.reduce((s, t) => s + Number(t.price), 0);
        const total = activeTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);

        const currentWeek = TripDB.getCurrentWeekRange();
        const weekGroups = this.groupTripsByWeek(trips);

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Mis Viajes</h1>
                    <p>Historial semanal de ${TripDB.escapeHtml(worker.name)}</p>
                </div>
                <div class="page-header-actions">
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('worker-add-trip')">+ Subir Viaje</button>
                </div>
            </div>
            ${queuedTrips.length > 0 ? `
                <div class="offline-sync-banner animate-in">
                    <div>
                        <strong>📦 ${queuedTrips.length} viaje(s) en cola sin conexión</strong>
                        <div style="font-size:0.78rem;color:var(--text-secondary);">Se enviarán automáticamente cuando regrese internet.</div>
                    </div>
                    <button class="btn btn-primary btn-sm" onclick="App.triggerOfflineSync(true)">Sincronizar ahora</button>
                </div>
            ` : ''}
            <div class="card animate-in-delay-1">
                <div class="filters-bar">
                    <div class="filter-field" style="min-width: 220px;">
                        <label class="filter-label" for="w-filter-week">Semana</label>
                        <select class="form-select" id="w-filter-week" onchange="WorkerView.filterTrips()">
                            <option value="">Todas las semanas</option>
                            ${weekGroups.map(g => {
                                const isCur = g.start === currentWeek.start;
                                const label = isCur
                                    ? `Semana actual (${TripDB.formatDateShort(g.start)} — ${TripDB.formatDateShort(g.end)})`
                                    : `Semana ${TripDB.formatDateShort(g.start)} — ${TripDB.formatDateShort(g.end)}`;
                                return `<option value="${g.start}|${g.end}">${label}</option>`;
                            }).join('')}
                        </select>
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="w-filter-service">Servicio</label>
                        <select class="form-select" id="w-filter-service" onchange="WorkerView.filterTrips()">
                            <option value="">Todos</option>
                            <option value="uber">Uber</option>
                            <option value="didi">DiDi</option>
                            <option value="indrive">inDrive</option>
                            <option value="otro">Otro</option>
                        </select>
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="w-filter-from">Desde fecha</label>
                        <input class="form-input" type="date" id="w-filter-from" onchange="WorkerView.filterTrips()">
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="w-filter-to">Hasta fecha</label>
                        <input class="form-input" type="date" id="w-filter-to" onchange="WorkerView.filterTrips()">
                    </div>
                    <button class="btn btn-secondary btn-sm" style="height: 36px;" onclick="WorkerView.clearTripFilters()">Limpiar</button>
                </div>
                <div id="w-trip-table"></div>
            </div>
        `;
        this.displayTrips(trips, reportado, total);
    },

    async filterTrips() {
        const worker = Session.getWorker();
        const serverTrips = await TripDB.getTripsByWorker(worker.workerId);
        const queuedTrips = await TripDB.getOfflineQueue(worker.workerId);
        let trips = [...queuedTrips, ...serverTrips];
        const weekVal = document.getElementById('w-filter-week')?.value || '';
        const service = document.getElementById('w-filter-service').value;
        const from = document.getElementById('w-filter-from').value;
        const to = document.getElementById('w-filter-to').value;
        if (weekVal) {
            const [wStart, wEnd] = weekVal.split('|');
            trips = trips.filter(t => t.date >= wStart && t.date <= wEnd);
        }
        if (service) trips = trips.filter(t => t.service === service);
        if (from) trips = trips.filter(t => t.date >= from);
        if (to) trips = trips.filter(t => t.date <= to);
        const active = trips.filter(t => t.status !== 'rejected');
        const reportado = active.reduce((s, t) => s + Number(t.price), 0);
        const total = active.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        this.displayTrips(trips, reportado, total);
    },

    clearTripFilters() {
        const ids = ['w-filter-week', 'w-filter-service', 'w-filter-from', 'w-filter-to'];
        ids.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        this.filterTrips();
    },

    displayTrips(trips, reportado, total) {
        const el = document.getElementById('w-trip-table');
        if (trips.length === 0) {
            el.innerHTML = '<div class="empty-state"><p>No hay viajes registrados para estos filtros</p></div>';
            return;
        }
        const currentWeek = TripDB.getCurrentWeekRange();
        const groups = this.groupTripsByWeek(trips);

        el.innerHTML = `
            <div class="summary-strip">
                <span>Total: <strong>${trips.length}</strong> viaje${trips.length !== 1 ? 's' : ''}</span>
                <span>Semanas: <strong>${groups.length}</strong></span>
                <span>Reportado: <strong>${TripDB.formatCurrency(reportado)}</strong></span>
                <span>Reembolso estimado: <span class="highlight-accent">${TripDB.formatCurrency(total)}</span></span>
            </div>
            ${groups.map(g => {
                const isCur = g.start === currentWeek.start;
                const heading = isCur
                    ? `Semana actual · ${TripDB.formatDateShort(g.start)} — ${TripDB.formatDateShort(g.end)}`
                    : `Semana del ${TripDB.formatDateShort(g.start)} — ${TripDB.formatDateShort(g.end)}`;
                return `
                    <div class="week-group">
                        <div class="week-group-header">
                            <span class="week-group-title">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color: var(--accent-text);"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                                ${heading}
                            </span>
                            <span class="week-group-meta">${g.trips.length} viaje${g.trips.length !== 1 ? 's' : ''} · Reembolso: <strong>${TripDB.formatCurrency(g.reimb)}</strong></span>
                        </div>
                        <div class="table-wrapper">
                            <table class="data-table">
                                <thead><tr><th>Fecha</th><th>Servicio</th><th>Estado</th><th>Monto / Reembolso</th><th>Tipo / Ubicación</th><th style="text-align:right;">Detalle</th></tr></thead>
                                <tbody>
                                    ${g.trips.map(t => `
                                        <tr>
                                            <td style="white-space: nowrap;">
                                                <div>${TripDB.formatDate(t.date)}</div>
                                                <div style="font-size: 0.72rem; color: var(--text-muted);">Subido: ${TripDB.formatUploadDateTime(t.createdAt)}</div>
                                            </td>
                                            <td><span class="badge badge-${t.service}">${TripDB.formatServiceLabel(t.service)}</span></td>
                                            <td>
                                                ${TripDB.formatStatusBadge(t.status, t)}
                                                <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">
                                                    ${TripDB.formatCfdiBadge(t)}
                                                    ${t.autoApproved ? TripDB.formatTrustBadge(t) : ''}
                                                </div>
                                                ${(t.policyFlags || []).map(f => `<div class="policy-flag-pill" title="${TripDB.escapeHtml(f.message)}">⚑ ${TripDB.escapeHtml(f.message)}</div>`).join('')}
                                                ${t.status === 'rejected' && t.rejectionReason ? `<div style="font-size: 0.72rem; color: var(--danger); margin-top: 3px;">${TripDB.escapeHtml(t.rejectionReason)}</div>` : ''}
                                            </td>
                                            <td>${TripDB.formatPriceWithReimbursement(t.price)}</td>
                                            <td style="color: var(--text-secondary);">${TripDB.formatTripType(t.origin)} · ${TripDB.escapeHtml(t.destination || '—')}</td>
                                            <td style="text-align:right;">
                                                ${t.isQueuedOffline ? `
                                                    <button class="btn btn-ghost-danger btn-sm" onclick="WorkerView.discardQueuedTrip('${TripDB.escapeJsAttr(t.queueId)}')">Descartar</button>
                                                ` : `
                                                    <button class="btn-icon btn-secondary" onclick="TripList.showDetail(${t.id})" title="Ver comprobante">
                                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                                    </button>
                                                `}
                                            </td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>
                `;
            }).join('')}
        `;
    },

    async discardQueuedTrip(queueId) {
        App.confirmModal({
            title: 'Descartar viaje en cola',
            message: 'Este viaje aún no se ha enviado al servidor. ¿Deseas descartarlo de la cola local?',
            confirmText: 'Descartar',
            danger: true,
            onConfirm: async () => {
                await TripDB.removeOfflineTrip(queueId);
                App.showToast('Viaje descartado de la cola local', 'info');
                await this.renderMyTrips();
            }
        });
    },

    // ========== LIVE NOTIFICATIONS INBOX ==========
    async renderNotifications() {
        const container = document.getElementById('page-worker-notifications');
        if (!container) return;

        let notifications = [];
        let unreadCount = 0;
        if (ApiClient.isEnabled()) {
            try {
                const res = await ApiClient.getNotifications();
                notifications = res.notifications || [];
                unreadCount = Number(res.unread ?? res.unreadCount ?? 0);
            } catch (err) {
                App.showToast(err.message || 'No se pudieron cargar los avisos', 'error');
            }
        }

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Avisos y Notificaciones</h1>
                    <p>Actualizaciones en tiempo real sobre tus viajes y reembolsos</p>
                </div>
                <div class="page-header-actions">
                    ${unreadCount > 0 ? `<button class="btn btn-secondary btn-sm" onclick="WorkerView.markAllNotificationsRead()">Marcar todo como leído</button>` : ''}
                </div>
            </div>
            <div class="card animate-in-delay-1">
                ${notifications.length === 0 ? `
                    <div class="empty-state" style="padding:36px 16px;">
                        <p>No tienes avisos todavía. Cuando el administrador apruebe, rechace o pague un viaje, aparecerá aquí al instante.</p>
                    </div>
                ` : `
                    <div class="notif-list">
                        ${notifications.map(n => `
                            <div class="notif-item ${n.readAt ? '' : 'unread'} notif-${TripDB.escapeHtml(n.type || 'info')}">
                                <div class="notif-dot"></div>
                                <div class="notif-body">
                                    <div class="notif-title">${TripDB.escapeHtml(n.title)}</div>
                                    <div class="notif-msg">${TripDB.escapeHtml(n.message)}</div>
                                    <div class="notif-time">${TripDB.formatUploadDateTime(n.createdAt)}</div>
                                </div>
                                ${n.tripId ? `<button class="btn btn-secondary btn-sm" onclick="TripList.showDetail(${Number(n.tripId)})">Ver viaje</button>` : ''}
                            </div>
                        `).join('')}
                    </div>
                `}
            </div>
        `;

        if (unreadCount > 0 && ApiClient.isEnabled()) {
            ApiClient.markNotificationsRead().then(() => {
                App._lastUnreadCount = 0;
                App.updateNotificationBadge(0);
            }).catch(() => {});
        }
    },

    async markAllNotificationsRead() {
        if (!ApiClient.isEnabled()) return;
        await ApiClient.markNotificationsRead();
        App._lastUnreadCount = 0;
        App.updateNotificationBadge(0);
        await this.renderNotifications();
    }
};
