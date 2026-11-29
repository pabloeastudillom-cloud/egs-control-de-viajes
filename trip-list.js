// ========== TRIP LIST PAGE ==========
const TripList = {
    currentSort: { field: 'date', asc: false },
    filters: { search: '', worker: '', service: '', status: '', dateFrom: '', dateTo: '' },
    selectedIds: new Set(),
    quickFilter: '',
    _visibleTrips: [],
    _visibleIds: [],
    _activeDetailId: null,

    async render() {
        const container = document.getElementById('page-trips');
        const workers = await TripDB.getUniqueWorkers();

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Historial de Viajes</h1>
                    <p>Consulta, filtra, audita y descarga comprobantes de todos los viajes registrados</p>
                </div>
                <div class="page-header-actions">
                    <button class="btn btn-secondary btn-sm" onclick="TripList.saveCurrentViewModal()">Guardar vista</button>
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('add-trip')">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        Registrar Viaje
                    </button>
                </div>
            </div>

            <div class="card animate-in-delay-1">
                <div class="filters-bar">
                    <div class="filter-field grow">
                        <label class="filter-label" for="filter-search">Buscar</label>
                        <div class="search-wrap" style="min-width: 0;">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                            <input class="form-input" type="search" id="filter-search" placeholder="Trabajador, ID, ubicación o nota..." value="${TripDB.escapeHtml(this.filters.search)}" oninput="TripList.applyFilters()">
                        </div>
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="filter-worker">Trabajador</label>
                        <select class="form-select" id="filter-worker" onchange="TripList.applyFilters()">
                            <option value="">Todos</option>
                            ${workers.map(w => `<option value="${TripDB.escapeHtml(w.id)}" ${this.filters.worker === w.id ? 'selected' : ''}>${TripDB.escapeHtml(w.name)} (${TripDB.escapeHtml(w.id)})</option>`).join('')}
                        </select>
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="filter-service">Servicio</label>
                        <select class="form-select" id="filter-service" onchange="TripList.applyFilters()">
                            <option value="">Todos</option>
                            <option value="uber" ${this.filters.service === 'uber' ? 'selected' : ''}>Uber</option>
                            <option value="didi" ${this.filters.service === 'didi' ? 'selected' : ''}>DiDi</option>
                            <option value="indrive" ${this.filters.service === 'indrive' ? 'selected' : ''}>inDrive</option>
                            <option value="otro" ${this.filters.service === 'otro' ? 'selected' : ''}>Otro</option>
                        </select>
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="filter-status">Estado</label>
                        <select class="form-select" id="filter-status" onchange="TripList.applyFilters()">
                            <option value="">Todos</option>
                            <option value="pending" ${this.filters.status === 'pending' ? 'selected' : ''}>Pendientes</option>
                            <option value="approved" ${this.filters.status === 'approved' ? 'selected' : ''}>Aprobados</option>
                            <option value="rejected" ${this.filters.status === 'rejected' ? 'selected' : ''}>Rechazados</option>
                        </select>
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="filter-date-from">Desde fecha</label>
                        <input class="form-input" type="date" id="filter-date-from" value="${this.filters.dateFrom}" onchange="TripList.applyFilters()">
                    </div>
                    <div class="filter-field">
                        <label class="filter-label" for="filter-date-to">Hasta fecha</label>
                        <input class="form-input" type="date" id="filter-date-to" value="${this.filters.dateTo}" onchange="TripList.applyFilters()">
                    </div>
                    <button class="btn btn-secondary btn-sm" style="height: 36px;" onclick="TripList.clearFilters()">Limpiar</button>
                </div>
                <div id="saved-views-bar" class="saved-views-bar"></div>
                <div id="trip-quick-chips" class="quick-filter-chips"></div>
                <div id="trip-table-container"></div>
            </div>
            <div id="trip-bulk-bar"></div>
        `;

        await this.loadTrips();
    },

    async loadTrips() {
        let baseTrips = await TripDB.getAllTrips();

        if (this.filters.search) {
            const q = this.filters.search.toLowerCase();
            baseTrips = baseTrips.filter(t =>
                (t.workerName || '').toLowerCase().includes(q) ||
                (t.workerId || '').toLowerCase().includes(q) ||
                (t.destination || '').toLowerCase().includes(q) ||
                (t.origin || '').toLowerCase().includes(q) ||
                (t.notes || '').toLowerCase().includes(q)
            );
        }
        if (this.filters.worker) {
            baseTrips = baseTrips.filter(t => t.workerId === this.filters.worker);
        }
        if (this.filters.service) {
            baseTrips = baseTrips.filter(t => t.service === this.filters.service);
        }
        if (this.filters.status) {
            baseTrips = baseTrips.filter(t => (t.status || 'approved') === this.filters.status);
        }
        if (this.filters.dateFrom) {
            baseTrips = baseTrips.filter(t => t.date >= this.filters.dateFrom);
        }
        if (this.filters.dateTo) {
            baseTrips = baseTrips.filter(t => t.date <= this.filters.dateTo);
        }

        const isDuplicateTrip = (t) => !!t.duplicateOfId && (this.filters.status === 'rejected' || (t.status || 'approved') !== 'rejected');
        const isUnpaidApproved = (t) => (t.status || 'approved') === 'approved' && !t.paidAt;
        const isGreenLaneTrip = (t) => t.trustLane === 'green' || !!t.autoApproved;
        const isRiskTrip = (t) => t.trustLane === 'red' || !!t.duplicateOfId || (Array.isArray(t.policyFlags) && t.policyFlags.length > 0);

        const allCount = baseTrips.length;
        const duplicatesCount = baseTrips.filter(isDuplicateTrip).length;
        const unpaidCount = baseTrips.filter(isUnpaidApproved).length;
        const greenCount = baseTrips.filter(isGreenLaneTrip).length;
        const riskCount = baseTrips.filter(isRiskTrip).length;

        this.renderSavedViews();
        this.renderQuickChips({ allCount, duplicatesCount, unpaidCount, greenCount, riskCount });

        let trips = baseTrips;
        if (this.quickFilter === 'duplicates') {
            trips = baseTrips.filter(isDuplicateTrip);
        } else if (this.quickFilter === 'unpaid') {
            trips = baseTrips.filter(isUnpaidApproved);
        } else if (this.quickFilter === 'green') {
            trips = baseTrips.filter(isGreenLaneTrip);
        } else if (this.quickFilter === 'risk') {
            trips = baseTrips.filter(isRiskTrip);
        }

        trips.sort((a, b) => {
            let valA = a[this.currentSort.field] ?? '';
            let valB = b[this.currentSort.field] ?? '';
            if (this.currentSort.field === 'price') { valA = Number(valA); valB = Number(valB); }
            if (valA < valB) return this.currentSort.asc ? -1 : 1;
            if (valA > valB) return this.currentSort.asc ? 1 : -1;
            return 0;
        });

        this._visibleTrips = trips;
        this._visibleIds = trips.map(t => Number(t.id));
        const visibleIdSet = new Set(this._visibleIds);
        for (const id of [...this.selectedIds]) {
            if (!visibleIdSet.has(id)) this.selectedIds.delete(id);
        }

        const isAdmin = typeof Session !== 'undefined' && Session.isAdmin();
        const totalReported = trips.reduce((s, t) => s + Number(t.price), 0);
        const totalReimbursed = trips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const pendingCount = trips.filter(t => t.status === 'pending').length;

        const tableContainer = document.getElementById('trip-table-container');

        if (trips.length === 0) {
            tableContainer.innerHTML = `
                <div class="empty-state">
                    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                    </svg>
                    <p>No se encontraron viajes con los filtros actuales</p>
                </div>
            `;
            this.renderBulkActionBar();
            return;
        }

        const sortIcon = (field) => {
            if (this.currentSort.field !== field) return '';
            return this.currentSort.asc ? ' ↑' : ' ↓';
        };

        const allSelected = trips.length > 0 && trips.every(t => this.selectedIds.has(Number(t.id)));
        const someSelected = !allSelected && trips.some(t => this.selectedIds.has(Number(t.id)));

        tableContainer.innerHTML = `
            <div class="summary-strip">
                <span>Resultados: <strong>${trips.length}</strong> viaje${trips.length !== 1 ? 's' : ''}</span>
                <span>Reportado: <strong>${TripDB.formatCurrency(totalReported)}</strong></span>
                <span>Reembolso autorizado: <span class="highlight-accent">${TripDB.formatCurrency(totalReimbursed)}</span></span>
                <span>Pendientes: <strong>${pendingCount}</strong></span>
            </div>
            <div class="table-wrapper">
                <table class="data-table">
                    <thead>
                        <tr>
                            ${isAdmin ? `
                                <th class="trip-check-col" style="width: 40px; text-align: center; cursor: default;">
                                    <input type="checkbox" id="trip-select-all" class="trip-checkbox" aria-label="Seleccionar todos los viajes visibles" ${allSelected ? 'checked' : ''} onchange="TripList.toggleSelectAll(this.checked)">
                                </th>
                            ` : ''}
                            <th onclick="TripList.sort('date')">Fecha${sortIcon('date')}</th>
                            <th onclick="TripList.sort('workerName')">Trabajador${sortIcon('workerName')}</th>
                            <th onclick="TripList.sort('service')">Servicio${sortIcon('service')}</th>
                            <th>Estado</th>
                            <th onclick="TripList.sort('price')">Monto / Reembolso${sortIcon('price')}</th>
                            <th>Tipo / Origen</th>
                            <th>Ubicación</th>
                            <th style="text-align: right;">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${trips.map(t => {
                            const isChecked = this.selectedIds.has(Number(t.id));
                            return `
                            <tr data-trip-id="${t.id}" class="${isChecked ? 'row-selected' : ''}">
                                ${isAdmin ? `
                                    <td class="trip-check-col" style="text-align: center;" onclick="event.stopPropagation()">
                                        <input type="checkbox" class="trip-checkbox" data-select-id="${t.id}" aria-label="Seleccionar viaje #${t.id}" ${isChecked ? 'checked' : ''} onchange="TripList.toggleSelect(${t.id}, this.checked)">
                                    </td>
                                ` : ''}
                                <td style="white-space: nowrap;">
                                    <div>${TripDB.formatDate(t.date)}</div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted);">Subido: ${TripDB.formatUploadDateTime(t.createdAt)}</div>
                                </td>
                                <td>
                                    <div class="pii-mask" style="font-weight: 600; color: var(--text-primary);">${TripDB.escapeHtml(t.workerName)}</div>
                                    <div class="pii-mask" style="font-size: 0.74rem; color: var(--text-muted);">${TripDB.escapeHtml(t.workerId)}</div>
                                </td>
                                <td>
                                    <span class="badge badge-${t.service}">${TripDB.formatServiceLabel(t.service)}</span>
                                    ${t.screenshot ? `<span title="Incluye evidencia adjunta" style="margin-left: 5px; color: var(--text-muted); vertical-align: middle;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg></span>` : ''}
                                </td>
                                <td>
                                    ${TripDB.formatStatusBadge(t.status, t)}
                                    <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">
                                        ${TripDB.formatTrustBadge(t)}
                                        ${TripDB.formatCfdiBadge(t)}
                                    </div>
                                    ${t.duplicateOfId ? `<div style="margin-top:4px;"><span class="dup-pill" title="${TripDB.escapeHtml(t.duplicateReason || '')}">⚠ Duplicado #${Number(t.duplicateOfId)}</span></div>` : ''}
                                    ${(t.policyFlags || []).map(f => `<div class="policy-flag-pill" title="${TripDB.escapeHtml(f.message)}">⚑ ${TripDB.escapeHtml(f.message)}</div>`).join('')}
                                </td>
                                <td>${TripDB.formatPriceWithReimbursement(t.price)}</td>
                                <td>${TripDB.formatTripType(t.origin)}</td>
                                <td style="color: var(--text-secondary);">${TripDB.escapeHtml(t.destination || '—')}</td>
                                <td>
                                    <div class="btn-group" style="justify-content: flex-end;">
                                        ${(t.status || 'approved') === 'pending' ? `
                                            <button class="btn-icon btn-ghost-success" onclick="TripList.approveTrip(${t.id})" title="Aprobar viaje">
                                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>
                                            </button>
                                            <button class="btn-icon btn-ghost-danger" onclick="TripList.rejectTrip(${t.id})" title="Rechazar viaje">
                                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                                            </button>
                                        ` : ''}
                                        <button class="btn-icon btn-secondary" onclick="TripList.showDetail(${t.id})" title="Ver detalle y comprobante">
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                        </button>
                                        <button class="btn-icon btn-secondary" onclick="TripList.editTrip(${t.id})" title="Editar viaje">
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                        </button>
                                        <button class="btn-icon btn-ghost-danger" onclick="TripList.deleteTrip(${t.id})" title="Eliminar viaje">
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        `;

        const selectAllEl = document.getElementById('trip-select-all');
        if (selectAllEl) selectAllEl.indeterminate = someSelected;
        this.renderBulkActionBar();
    },

    renderQuickChips({ allCount, duplicatesCount, unpaidCount, greenCount = 0, riskCount = 0 }) {
        const el = document.getElementById('trip-quick-chips');
        if (!el) return;
        el.innerHTML = `
            <button type="button" class="quick-chip ${this.quickFilter === '' ? 'active' : ''}" onclick="TripList.setQuickFilter('')">
                <span>Todos</span>
                <span class="chip-count">${allCount}</span>
            </button>
            <button type="button" class="quick-chip chip-green ${this.quickFilter === 'green' ? 'active' : ''}" onclick="TripList.setQuickFilter('green')">
                <span>⚡ Carril Verde</span>
                <span class="chip-count">${greenCount}</span>
            </button>
            <button type="button" class="quick-chip chip-warn ${this.quickFilter === 'risk' ? 'active' : ''}" onclick="TripList.setQuickFilter('risk')">
                <span>🛡 Alertas / Riesgo</span>
                <span class="chip-count">${riskCount}</span>
            </button>
            <button type="button" class="quick-chip chip-warn ${this.quickFilter === 'duplicates' ? 'active' : ''}" onclick="TripList.setQuickFilter('duplicates')">
                <span>⚠ Solo duplicados</span>
                <span class="chip-count">${duplicatesCount}</span>
            </button>
            <button type="button" class="quick-chip chip-info ${this.quickFilter === 'unpaid' ? 'active' : ''}" onclick="TripList.setQuickFilter('unpaid')">
                <span>💳 Aprobados sin pagar</span>
                <span class="chip-count">${unpaidCount}</span>
            </button>
        `;
    },

    getSavedViews() {
        try {
            const parsed = JSON.parse(localStorage.getItem('egs_saved_views') || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    },

    renderSavedViews() {
        const host = document.getElementById('saved-views-bar');
        if (!host) return;
        const views = this.getSavedViews();
        if (views.length === 0) {
            host.innerHTML = '';
            return;
        }
        host.innerHTML = `
            <span class="saved-views-label">Vistas guardadas:</span>
            ${views.map((v, idx) => `
                <span class="saved-view-pill">
                    <button type="button" onclick="TripList.applySavedView(${idx})">${TripDB.escapeHtml(v.name)}</button>
                    <button type="button" class="saved-view-del" title="Eliminar vista" onclick="TripList.deleteSavedView(${idx})">×</button>
                </span>
            `).join('')}
        `;
    },

    saveCurrentViewModal() {
        const body = `
            <div class="form-group">
                <label class="form-label" for="saved-view-name">Nombre de la vista rápida</label>
                <input type="text" id="saved-view-name" class="form-input" maxlength="40" placeholder="Ej. Pendientes Hermosillo o Carril Verde">
            </div>
        `;
        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
            <button type="button" class="btn btn-primary" id="save-view-confirm">Guardar vista</button>
        `;
        App.openModal('Guardar vista de filtros', body, footer);
        document.getElementById('saved-view-name')?.focus();
        document.getElementById('save-view-confirm')?.addEventListener('click', () => {
            const name = (document.getElementById('saved-view-name')?.value || '').trim();
            if (name.length < 2) {
                App.showToast('Escribe un nombre para la vista', 'error');
                return;
            }
            const views = this.getSavedViews();
            views.unshift({ name, filters: { ...this.filters }, quickFilter: this.quickFilter || '' });
            localStorage.setItem('egs_saved_views', JSON.stringify(views.slice(0, 8)));
            App.closeModal();
            this.renderSavedViews();
            App.showToast(`Vista "${name}" guardada`, 'success');
        });
    },

    applySavedView(idx) {
        const v = this.getSavedViews()[idx];
        if (!v) return;
        this.filters = { search: '', worker: '', service: '', status: '', dateFrom: '', dateTo: '', ...(v.filters || {}) };
        this.quickFilter = v.quickFilter || '';
        this.render();
    },

    deleteSavedView(idx) {
        const views = this.getSavedViews();
        views.splice(idx, 1);
        localStorage.setItem('egs_saved_views', JSON.stringify(views));
        this.renderSavedViews();
    },

    setQuickFilter(mode) {
        this.quickFilter = mode || '';
        this.loadTrips();
    },

    toggleSelect(id, checked) {
        const numId = Number(id);
        if (checked) this.selectedIds.add(numId);
        else this.selectedIds.delete(numId);

        const row = document.querySelector(`tr[data-trip-id="${numId}"]`);
        if (row) row.classList.toggle('row-selected', !!checked);

        const selectAllEl = document.getElementById('trip-select-all');
        if (selectAllEl) {
            const allSelected = this._visibleTrips.length > 0 && this._visibleTrips.every(t => this.selectedIds.has(Number(t.id)));
            const someSelected = !allSelected && this._visibleTrips.some(t => this.selectedIds.has(Number(t.id)));
            selectAllEl.checked = allSelected;
            selectAllEl.indeterminate = someSelected;
        }
        this.renderBulkActionBar();
    },

    toggleSelectAll(checked) {
        for (const t of this._visibleTrips) {
            const numId = Number(t.id);
            if (checked) this.selectedIds.add(numId);
            else this.selectedIds.delete(numId);
        }
        document.querySelectorAll('input.trip-checkbox[data-select-id]').forEach(cb => {
            cb.checked = !!checked;
            const row = cb.closest('tr');
            if (row) row.classList.toggle('row-selected', !!checked);
        });
        const selectAllEl = document.getElementById('trip-select-all');
        if (selectAllEl) selectAllEl.indeterminate = false;
        this.renderBulkActionBar();
    },

    clearSelection() {
        this.selectedIds.clear();
        document.querySelectorAll('input.trip-checkbox[data-select-id]').forEach(cb => {
            cb.checked = false;
            const row = cb.closest('tr');
            if (row) row.classList.remove('row-selected');
        });
        const selectAllEl = document.getElementById('trip-select-all');
        if (selectAllEl) {
            selectAllEl.checked = false;
            selectAllEl.indeterminate = false;
        }
        this.renderBulkActionBar();
    },

    renderBulkActionBar() {
        const container = document.getElementById('trip-bulk-bar');
        if (!container) return;
        const isAdmin = typeof Session !== 'undefined' && Session.isAdmin();
        if (!isAdmin || this.selectedIds.size === 0) {
            container.innerHTML = '';
            return;
        }

        const selectedTrips = this._visibleTrips.filter(t => this.selectedIds.has(Number(t.id)));
        const pendingCount = selectedTrips.filter(t => (t.status || 'approved') === 'pending').length;
        const unpaidCount = selectedTrips.filter(t => (t.status || 'approved') === 'approved' && !t.paidAt).length;
        const totalReimb = selectedTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);

        container.innerHTML = `
            <div class="bulk-action-bar" role="region" aria-label="Acciones en lote">
                <div class="bulk-bar-info">
                    <span class="bulk-bar-count">${selectedTrips.length} seleccionado${selectedTrips.length !== 1 ? 's' : ''}</span>
                    <span class="bulk-bar-meta">${TripDB.formatCurrency(totalReimb)} reembolso est.</span>
                </div>
                <div class="bulk-bar-actions">
                    <button type="button" class="btn btn-primary btn-sm" ${pendingCount === 0 ? 'disabled' : ''} onclick="TripList.bulkApproveSelected()" title="${pendingCount > 0 ? `Aprobar ${pendingCount} viaje(s) pendiente(s)` : 'No hay viajes pendientes seleccionados'}">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>
                        Aprobar seleccionados${pendingCount > 0 ? ` (${pendingCount})` : ''}
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" ${unpaidCount === 0 ? 'disabled' : ''} onclick="TripList.bulkMarkPaidSelected()" title="${unpaidCount > 0 ? `Marcar ${unpaidCount} viaje(s) aprobado(s) como pagados` : 'No hay viajes aprobados sin pagar seleccionados'}">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
                        Marcar pagados${unpaidCount > 0 ? ` (${unpaidCount})` : ''}
                    </button>
                    <button type="button" class="btn btn-ghost-danger btn-sm" onclick="TripList.clearSelection()">
                        Limpiar selección
                    </button>
                </div>
            </div>
        `;
    },

    async bulkApproveSelected() {
        const pendingTrips = this._visibleTrips.filter(
            t => this.selectedIds.has(Number(t.id)) && (t.status || 'approved') === 'pending'
        );
        if (pendingTrips.length === 0) {
            App.showToast('No hay viajes pendientes en tu selección', 'info');
            return;
        }
        const ids = pendingTrips.map(t => Number(t.id));
        const totalReimb = pendingTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);

        App.confirmModal({
            title: 'Aprobar viajes seleccionados',
            message: `¿Aprobar <strong>${ids.length}</strong> viaje${ids.length !== 1 ? 's' : ''} pendiente${ids.length !== 1 ? 's' : ''} por un reembolso estimado de <strong>${TripDB.formatCurrency(totalReimb)}</strong>? Se notificará en vivo a cada colaborador.`,
            confirmText: `Aprobar (${ids.length})`,
            onConfirm: async () => {
                if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
                    const res = await ApiClient.bulkApproveTrips(ids);
                    const approvedCount = Number(res?.approvedCount || 0);
                    const skippedClosed = Number(res?.skippedClosed || 0);
                    const reimbursed = Number(res?.totalReimbursed || 0);
                    if (approvedCount > 0) {
                        const skipMsg = skippedClosed > 0 ? ` · ${skippedClosed} omitido(s) por periodo cerrado` : '';
                        App.showToast(`${approvedCount} viaje(s) aprobado(s) · ${TripDB.formatCurrency(reimbursed)}${skipMsg}`, 'success');
                    } else if (skippedClosed > 0) {
                        App.showToast(`${skippedClosed} viaje(s) pertenecen a un periodo cerrado y no pudieron aprobarse`, 'error');
                    } else {
                        App.showToast('No había viajes pendientes elegibles para aprobar', 'info');
                    }
                } else {
                    for (const id of ids) {
                        await TripDB.updateStatus(id, 'approved');
                    }
                    App.showToast(`${ids.length} viaje(s) aprobado(s) para reembolso`, 'success');
                }
                this.selectedIds.clear();
                await this.loadTrips();
            }
        });
    },

    async bulkMarkPaidSelected() {
        const unpaidTrips = this._visibleTrips.filter(
            t => this.selectedIds.has(Number(t.id)) && (t.status || 'approved') === 'approved' && !t.paidAt
        );
        if (unpaidTrips.length === 0) {
            App.showToast('No hay viajes aprobados sin pagar en tu selección', 'info');
            return;
        }
        const ids = unpaidTrips.map(t => Number(t.id));
        const totalReimb = unpaidTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const workersCount = new Set(unpaidTrips.map(t => t.workerId)).size;

        App.openPaymentModal({
            title: `Marcar ${ids.length} viaje${ids.length !== 1 ? 's' : ''} como Pagados`,
            summaryHtml: `
                <div><strong>${ids.length}</strong> reembolso${ids.length !== 1 ? 's' : ''} aprobado${ids.length !== 1 ? 's' : ''} · <strong>${workersCount}</strong> colaborador${workersCount !== 1 ? 'es' : ''}</div>
                <div style="font-size:0.84rem;color:var(--text-secondary);margin-top:3px;">
                    Total a dispersar: <strong>${TripDB.formatCurrency(totalReimb)}</strong>
                </div>
            `,
            onConfirm: async (ref) => {
                await TripDB.markTripsPaid(ids, ref);
                this.selectedIds.clear();
                App.showToast(`${ids.length} reembolso(s) marcados como pagados y notificados`, 'success');
                await this.loadTrips();
                if (App.currentPage === 'reports' && typeof Reports !== 'undefined') await Reports.render();
            }
        });
    },

    applyFilters() {
        this.filters.search = document.getElementById('filter-search').value.trim();
        this.filters.worker = document.getElementById('filter-worker').value;
        this.filters.service = document.getElementById('filter-service').value;
        this.filters.status = document.getElementById('filter-status')?.value || '';
        this.filters.dateFrom = document.getElementById('filter-date-from').value;
        this.filters.dateTo = document.getElementById('filter-date-to').value;
        this.loadTrips();
    },

    clearFilters() {
        this.filters = { search: '', worker: '', service: '', status: '', dateFrom: '', dateTo: '' };
        this.quickFilter = '';
        this.selectedIds.clear();
        document.getElementById('filter-search').value = '';
        document.getElementById('filter-worker').value = '';
        document.getElementById('filter-service').value = '';
        if (document.getElementById('filter-status')) document.getElementById('filter-status').value = '';
        document.getElementById('filter-date-from').value = '';
        document.getElementById('filter-date-to').value = '';
        this.loadTrips();
    },

    async approveTrip(id) {
        try {
            await TripDB.updateStatus(id, 'approved');
            App.showToast('Viaje aprobado para reembolso', 'success');
            if (App.currentPage === 'dashboard') await Dashboard.render();
            if (App.currentPage === 'trips') await this.loadTrips();
        } catch (err) {
            App.showToast(err.message || 'Error al aprobar viaje', 'error');
        }
    },

    async rejectTrip(id) {
        const presets = [
            'Comprobante borroso o ilegible',
            'El monto no coincide con el recibo',
            'Viaje fuera de política o duplicado'
        ];
        const body = `
            <div class="form-group">
                <label class="form-label">Motivo del rechazo (visible para el colaborador)</label>
                <div class="pay-preset-row" style="margin-bottom:8px;">
                    ${presets.map(p => `<button type="button" class="btn btn-secondary btn-sm reject-preset-btn" data-val="${TripDB.escapeHtml(p)}">${TripDB.escapeHtml(p)}</button>`).join('')}
                </div>
                <input type="text" id="reject-reason-input" class="form-input" value="Comprobante borroso o ilegible" maxlength="240" placeholder="Escribe el motivo del rechazo...">
            </div>
        `;
        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
            <button type="button" class="btn btn-danger" id="reject-confirm-btn">Confirmar Rechazo</button>
        `;
        App.openModal('Rechazar viaje', body, footer);
        const input = document.getElementById('reject-reason-input');
        document.querySelectorAll('.reject-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => { if (input) input.value = btn.dataset.val; });
        });
        document.getElementById('reject-confirm-btn')?.addEventListener('click', async () => {
            const reason = (input?.value || '').trim();
            try {
                await TripDB.updateStatus(id, 'rejected', reason);
                App.closeModal();
                App.showToast('Viaje marcado como rechazado', 'info');
                if (App.currentPage === 'dashboard') await Dashboard.render();
                if (App.currentPage === 'trips') await this.loadTrips();
            } catch (err) {
                App.showToast(err.message || 'Error al rechazar viaje', 'error');
            }
        });
    },

    async markSinglePaid(id) {
        const trip = await TripDB.getTrip(id);
        if (!trip) return;
        const reimb = TripDB.getReimbursement(trip.price);
        App.openPaymentModal({
            title: `Marcar Viaje #${trip.id} como Pagado`,
            summaryHtml: `
                <div><strong>${TripDB.escapeHtml(trip.workerName)}</strong> (${TripDB.escapeHtml(trip.workerId)})</div>
                <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:2px;">
                    ${TripDB.formatDate(trip.date)} · Reembolso: <strong>${TripDB.formatCurrency(reimb)}</strong>
                </div>
            `,
            onConfirm: async (ref) => {
                await TripDB.markTripsPaid([id], ref);
                App.showToast('Reembolso marcado como pagado y notificado al colaborador', 'success');
                if (App.currentPage === 'dashboard') await Dashboard.render();
                if (App.currentPage === 'trips') await this.loadTrips();
                if (App.currentPage === 'reports' && typeof Reports !== 'undefined') await Reports.render();
            }
        });
    },

    sort(field) {
        if (this.currentSort.field === field) {
            this.currentSort.asc = !this.currentSort.asc;
        } else {
            this.currentSort = { field, asc: true };
        }
        this.loadTrips();
    },

    async showDetail(id) {
        const trip = await TripDB.getTrip(id);
        if (!trip) return;

        const isAdmin = Session.isAdmin();
        const reimb = TripDB.getReimbursement(trip.price);
        const cap = SettingsDB.getReimbursementCap();
        const isCapped = Number(trip.price) > cap;

        const body = document.getElementById('modal-body');
        body.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; padding-right: 32px;">
                <div>
                    <h2 style="margin: 0; padding: 0;">Detalle del Viaje #${trip.id}</h2>
                    <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 2px;">
                        Registrado el ${trip.createdAt ? new Date(trip.createdAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : 'Desconocido'}
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    ${TripDB.formatStatusBadge(trip.status, trip)}
                    ${TripDB.formatTrustBadge(trip)}
                    ${TripDB.formatCfdiBadge(trip)}
                    <span class="badge badge-${trip.service}">${TripDB.formatServiceLabel(trip.service)}</span>
                </div>
            </div>

            ${trip.trustScore !== null && trip.trustScore !== undefined && Array.isArray(trip.trustSignals) && trip.trustSignals.length > 0 ? `
                <div class="trust-signals-box">
                    <strong>Análisis de Confianza (${trip.trustScore}/100):</strong>
                    <span>${trip.trustSignals.map(s => `${TripDB.escapeHtml(s.label)} (${s.delta > 0 ? '+' : ''}${s.delta})`).join(' · ')}</span>
                </div>
            ` : ''}

            ${trip.cfdiUuid ? `
                <div class="cfdi-detail-box">
                    <strong>Factura Fiscal CFDI 4.0 ${trip.cfdiVerified ? 'Verificada ✓' : 'Adjunta'}</strong>
                    <div>UUID: <code class="tabular-nums">${TripDB.escapeHtml(trip.cfdiUuid)}</code>${trip.cfdiRfcEmisor ? ` · Emisor: ${TripDB.escapeHtml(trip.cfdiRfcEmisor)}` : ''}${trip.cfdiTotal ? ` · Total XML: ${TripDB.formatCurrency(trip.cfdiTotal)}` : ''}</div>
                </div>
            ` : ''}

            ${trip.status === 'rejected' && trip.rejectionReason ? `
                <div class="login-error" style="margin: 0 0 14px 0;">
                    <strong>Motivo de rechazo:</strong> ${TripDB.escapeHtml(trip.rejectionReason)}
                </div>
            ` : ''}

            ${trip.duplicateOfId ? `
                <div class="dup-compare-card">
                    <div class="dup-compare-head">
                        <div>
                            <strong>⚠ Alerta Anti-Duplicados · Coincide con Viaje #${Number(trip.duplicateOfId)}</strong>
                            <div style="font-size:0.78rem;color:var(--text-secondary);margin-top:2px;">${TripDB.escapeHtml(trip.duplicateReason || 'Posible ticket repetido')}</div>
                        </div>
                        ${isAdmin && (trip.status || 'approved') !== 'rejected' ? `
                            <button class="btn btn-danger btn-sm" onclick="TripList.quickRejectDuplicate(${trip.id}, ${Number(trip.duplicateOfId)})">Rechazar por duplicado</button>
                        ` : ''}
                    </div>
                    ${trip.duplicateOriginal ? `
                        <div class="dup-compare-grid">
                            <div class="dup-compare-col">
                                <div class="dup-compare-label">Este ticket (#${trip.id} · ${TripDB.formatDateShort(trip.date)} · ${TripDB.formatCurrency(trip.price)})</div>
                                ${trip.screenshot
                                    ? `<img src="${trip.screenshot}" alt="Ticket actual" onclick="App.showImageViewer('${TripDB.escapeJsAttr(trip.screenshot)}')">`
                                    : '<div style="font-size:0.78rem;color:var(--text-muted);padding:16px 0;">Sin imagen</div>'}
                            </div>
                            <div class="dup-compare-col">
                                <div class="dup-compare-label">Original (#${trip.duplicateOriginal.id} · ${TripDB.escapeHtml(trip.duplicateOriginal.workerName)} · ${TripDB.formatDateShort(trip.duplicateOriginal.date)} · ${TripDB.formatCurrency(trip.duplicateOriginal.price)})</div>
                                ${trip.duplicateOriginal.screenshot
                                    ? `<img src="${trip.duplicateOriginal.screenshot}" alt="Ticket original" onclick="App.showImageViewer('${TripDB.escapeJsAttr(trip.duplicateOriginal.screenshot)}')">`
                                    : '<div style="font-size:0.78rem;color:var(--text-muted);padding:16px 0;">Sin imagen</div>'}
                            </div>
                        </div>
                    ` : ''}
                </div>
            ` : ''}

            ${trip.paidAt ? `
                <div class="paid-receipt-card">
                    <div class="paid-receipt-badge">✓ Reembolso Pagado</div>
                    <div class="paid-receipt-meta">
                        <span>Referencia: <strong>${TripDB.escapeHtml(trip.paymentReference || 'Transferencia SPEI')}</strong></span>
                        <span>Fecha: <strong>${TripDB.formatUploadDateTime(trip.paidAt)}</strong></span>
                        ${trip.paidBy ? `<span>Autorizó: <strong>${TripDB.escapeHtml(trip.paidBy)}</strong></span>` : ''}
                    </div>
                </div>
            ` : ''}

            <div class="reimbursement-banner ${isCapped ? 'capped' : ''}" style="margin-bottom: 16px;">
                <div>
                    <div class="rb-title">${isCapped ? 'Reembolso topado por política' : 'Reembolso autorizado al 100%'}</div>
                    <div class="rb-sub">Costo reportado: ${TripDB.formatCurrency(trip.price)} · Límite vigente: ${TripDB.formatCurrency(cap)}</div>
                </div>
                <div class="rb-amount">${TripDB.formatCurrency(reimb)}</div>
            </div>

            <div class="detail-grid">
                <div class="detail-item">
                    <div class="detail-label">Trabajador</div>
                    <div class="detail-value">${TripDB.escapeHtml(trip.workerName)}</div>
                </div>
                <div class="detail-item">
                    <div class="detail-label">ID Trabajador</div>
                    <div class="detail-value tabular-nums">${TripDB.escapeHtml(trip.workerId)}</div>
                </div>
                <div class="detail-item">
                    <div class="detail-label">Fecha del Viaje</div>
                    <div class="detail-value">${TripDB.formatDate(trip.date)}</div>
                </div>
                <div class="detail-item">
                    <div class="detail-label">Hora de Subida</div>
                    <div class="detail-value tabular-nums">${TripDB.formatUploadDateTime(trip.createdAt)}</div>
                </div>
                <div class="detail-item">
                    <div class="detail-label">Tipo / Origen</div>
                    <div class="detail-value">${TripDB.formatTripType(trip.origin)}</div>
                </div>
                <div class="detail-item">
                    <div class="detail-label">Ubicación / Destino</div>
                    <div class="detail-value">${TripDB.escapeHtml(trip.destination || '—')}</div>
                </div>
                ${trip.notes ? `
                    <div class="detail-item full">
                        <div class="detail-label">Notas Adicionales</div>
                        <div class="detail-value">${TripDB.escapeHtml(trip.notes)}</div>
                    </div>
                ` : ''}
            </div>

            ${trip.screenshot ? `
                <div class="detail-screenshot">
                    <div class="detail-label" style="margin-bottom: 8px;">Evidencia Adjunta (clic para ampliar)</div>
                    <img src="${trip.screenshot}" alt="Captura del viaje" onclick="App.showImageViewer('${trip.screenshot.replace(/'/g, "\\'")}')">
                </div>
            ` : ''}

            <div class="btn-group" style="margin-top: 22px;">
                <button class="btn btn-secondary btn-sm" onclick="TripList.printReceipt(${trip.id})">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                    Comprobante PDF
                </button>
                ${isAdmin ? `
                    ${(trip.status || 'approved') === 'approved' && !trip.paidAt ? `<button class="btn btn-primary btn-sm" onclick="TripList.markSinglePaid(${trip.id})">Marcar Pagado</button>` : ''}
                    ${(trip.status || 'approved') !== 'approved' ? `<button class="btn btn-ghost-success btn-sm" onclick="TripList.approveTrip(${trip.id}); App.closeModal();">Aprobar</button>` : ''}
                    ${(trip.status || 'approved') !== 'rejected' ? `<button class="btn btn-ghost-danger btn-sm" onclick="TripList.rejectTrip(${trip.id})">Rechazar</button>` : ''}
                    <button class="btn btn-secondary btn-sm" onclick="TripList.editTrip(${trip.id}); App.closeModal();">Editar</button>
                    <button class="btn btn-ghost-danger btn-sm" onclick="TripList.deleteTrip(${trip.id})">Eliminar</button>
                ` : ''}
            </div>
            ${isAdmin ? `
                <div class="triage-keybar" aria-label="Atajos de revisión con teclado">
                    <span><kbd class="kbd-chip">←</kbd><kbd class="kbd-chip">→</kbd> Viaje ant./sig.</span>
                    <span><kbd class="kbd-chip">A</kbd> Aprobar</span>
                    <span><kbd class="kbd-chip">R</kbd> Rechazar</span>
                    <span><kbd class="kbd-chip">P</kbd> Pagar</span>
                    <span><kbd class="kbd-chip">Esc</kbd> Cerrar</span>
                </div>
            ` : ''}
        `;

        this._activeDetailId = Number(trip.id);
        this._activeDetailTrip = trip;
        document.getElementById('modal-overlay').classList.add('active');
    },

    async handleDetailKeydown(e) {
        if (!this._activeDetailId || !Session.isAdmin()) return;
        const tag = (e.target?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        const id = this._activeDetailId;
        const trip = this._activeDetailTrip;
        const key = e.key;

        if (key === 'ArrowRight' || key === 'ArrowLeft') {
            const list = this._visibleIds && this._visibleIds.length ? this._visibleIds : [];
            const idx = list.indexOf(id);
            if (idx === -1 || list.length < 2) return;
            e.preventDefault();
            const nextIdx = key === 'ArrowRight' ? (idx + 1) % list.length : (idx - 1 + list.length) % list.length;
            await this.showDetail(list[nextIdx]);
            return;
        }
        const lower = key.toLowerCase();
        if (lower === 'a' && trip && (trip.status || 'approved') !== 'approved') {
            e.preventDefault();
            await this.approveTrip(id);
            App.closeModal();
        } else if (lower === 'r' && trip && (trip.status || 'approved') !== 'rejected') {
            e.preventDefault();
            await this.rejectTrip(id);
        } else if (lower === 'p' && trip && (trip.status || 'approved') === 'approved' && !trip.paidAt) {
            e.preventDefault();
            await this.markSinglePaid(id);
        }
    },

    async printReceipt(id) {
        const trip = await TripDB.getTrip(id);
        if (!trip) return;

        const reimb = TripDB.getReimbursement(trip.price);
        const cap = SettingsDB.getReimbursementCap();
        const saved = Math.max(0, Number(trip.price) - reimb);

        const printWindow = window.open('', '_blank');
        printWindow.document.write(`
            <!DOCTYPE html>
            <html lang="es">
                <head>
                    <meta charset="UTF-8">
                    <title>Comprobante de Viaje #${trip.id} — ${TripDB.escapeHtml(trip.workerName)}</title>
                    <style>
                        * { box-sizing: border-box; }
                        body { font-family: 'Segoe UI', -apple-system, Helvetica, Arial, sans-serif; color: #0f172a; padding: 40px; max-width: 780px; margin: 0 auto; line-height: 1.5; }
                        .doc-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 18px; margin-bottom: 26px; }
                        .brand { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; color: #0f172a; }
                        .brand-sub { font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: 0.08em; margin-top: 2px; }
                        .folio { text-align: right; font-size: 12px; color: #475569; }
                        .folio strong { display: block; font-size: 15px; color: #0f172a; }
                        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 24px; margin-bottom: 24px; padding: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; }
                        .field-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; font-weight: 700; }
                        .field-val { font-size: 14px; font-weight: 600; color: #0f172a; margin-top: 2px; }
                        .summary-box { border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; margin-bottom: 24px; }
                        .summary-row { display: flex; justify-content: space-between; padding: 12px 18px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
                        .summary-row:last-child { border-bottom: none; background: #eff6ff; font-weight: 700; font-size: 16px; color: #1d4ed8; }
                        .evidence { margin-top: 22px; }
                        .evidence h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; margin-bottom: 10px; }
                        .screenshot { max-width: 100%; max-height: 440px; border: 1px solid #cbd5e1; border-radius: 8px; }
                        .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 56px; }
                        .sig-line { border-top: 1px solid #94a3b8; padding-top: 8px; text-align: center; font-size: 12px; color: #475569; }
                        .footer { margin-top: 36px; text-align: center; color: #94a3b8; font-size: 11px; border-top: 1px solid #e2e8f0; padding-top: 14px; }
                    </style>
                </head>
                <body>
                    <div class="doc-header">
                        <div>
                            <div class="brand">EGS — Control de Viajes</div>
                            <div class="brand-sub">Comprobante Oficial de Reembolso de Transporte</div>
                        </div>
                        <div class="folio">
                            <strong>Folio #${String(trip.id).padStart(5, '0')}</strong>
                            Emitido el ${new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}
                        </div>
                    </div>

                    <div class="grid">
                        <div><div class="field-label">Colaborador</div><div class="field-val">${TripDB.escapeHtml(trip.workerName)}</div></div>
                        <div><div class="field-label">ID de Empleado</div><div class="field-val">${TripDB.escapeHtml(trip.workerId)}</div></div>
                        <div><div class="field-label">Fecha del Viaje</div><div class="field-val">${TripDB.formatDate(trip.date)}</div></div>
                        <div><div class="field-label">Subido al Sistema</div><div class="field-val">${TripDB.formatUploadDateTime(trip.createdAt)}</div></div>
                        <div><div class="field-label">Servicio de Transporte</div><div class="field-val">${TripDB.formatServiceLabel(trip.service)}</div></div>
                        <div><div class="field-label">Tipo / Origen</div><div class="field-val">${TripDB.escapeHtml(TripDB.formatTripTypePlain(trip.origin))}</div></div>
                        <div><div class="field-label">Ubicación / Destino</div><div class="field-val">${TripDB.escapeHtml(trip.destination || 'N/A')}</div></div>
                        ${trip.trustScore !== null && trip.trustScore !== undefined ? `<div><div class="field-label">Trust Score / Carril</div><div class="field-val">${Number(trip.trustScore)}/100 (${TripDB.escapeHtml(trip.trustLane || 'N/A')})</div></div>` : ''}
                        ${trip.cfdiUuid ? `<div style="grid-column: 1 / -1;"><div class="field-label">Folio Fiscal CFDI 4.0 (UUID)</div><div class="field-val">${TripDB.escapeHtml(trip.cfdiUuid)}${trip.cfdiRfcEmisor ? ` · RFC ${TripDB.escapeHtml(trip.cfdiRfcEmisor)}` : ''}</div></div>` : ''}
                        ${trip.notes ? `<div style="grid-column: 1 / -1;"><div class="field-label">Notas</div><div class="field-val">${TripDB.escapeHtml(trip.notes)}</div></div>` : ''}
                    </div>

                    <div class="summary-box">
                        <div class="summary-row"><span>Monto reportado del viaje</span><span>${TripDB.formatCurrency(trip.price)}</span></div>
                        <div class="summary-row"><span>Tope corporativo vigente por viaje</span><span>${TripDB.formatCurrency(cap)}</span></div>
                        ${saved > 0 ? `<div class="summary-row"><span>Excedente no reembolsable</span><span>-${TripDB.formatCurrency(saved)}</span></div>` : ''}
                        ${trip.paidAt ? `<div class="summary-row"><span>Estado de Pago</span><span>PAGADO · ${TripDB.escapeHtml(trip.paymentReference || 'SPEI')} (${TripDB.formatUploadDateTime(trip.paidAt)})</span></div>` : ''}
                        <div class="summary-row"><span>Reembolso Autorizado</span><span>${TripDB.formatCurrency(reimb)}</span></div>
                    </div>

                    ${trip.screenshot ? `
                        <div class="evidence">
                            <h3>Evidencia Adjunta</h3>
                            <img class="screenshot" src="${trip.screenshot}" alt="Evidencia">
                        </div>
                    ` : '<p style="font-size: 13px; color: #64748b;"><em>Sin evidencia fotográfica adjunta en este registro.</em></p>'}

                    <div class="signatures">
                        <div class="sig-line">Firma del Colaborador<br><strong>${TripDB.escapeHtml(trip.workerName)}</strong></div>
                        <div class="sig-line">Autorización Administrativa<br><strong>EGS Administración</strong></div>
                    </div>

                    <div class="footer">
                        Documento generado automáticamente por EGS Control de Viajes · Registro interno de auditoría
                    </div>
                </body>
            </html>
        `);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => { printWindow.print(); }, 400);
    },

    async quickRejectDuplicate(id, originalId) {
        try {
            await TripDB.updateStatus(id, 'rejected', `Comprobante duplicado del Viaje #${originalId}`);
            App.closeModal();
            App.showToast(`Viaje #${id} rechazado por duplicado (#${originalId})`, 'info');
            if (App.currentPage === 'dashboard') await Dashboard.render();
            if (App.currentPage === 'trips') await this.loadTrips();
        } catch (err) {
            App.showToast(err.message || 'No se pudo rechazar el viaje', 'error');
        }
    },

    async editTrip(id) {
        TripForm.editingId = id;
        App.navigateTo('add-trip', id);
    },

    async deleteTrip(id) {
        App.confirmModal({
            title: 'Eliminar viaje',
            message: '¿Estás seguro de eliminar este viaje? Esta acción no se puede deshacer.',
            confirmText: 'Eliminar viaje',
            danger: true,
            onConfirm: async () => {
                await TripDB.deleteTrip(id);
                App.showToast('Viaje eliminado', 'info');
                if (App.currentPage === 'trips') await this.loadTrips();
                if (App.currentPage === 'dashboard' && typeof Dashboard !== 'undefined') await Dashboard.render();
            }
        });
    }
};
