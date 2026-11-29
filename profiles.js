// ========== WORKER PROFILES PAGE (Admin) ==========
const Profiles = {
    searchTerm: '',

    async render() {
        const container = document.getElementById('page-profiles');
        const workers = await WorkerDB.getAllWorkers();
        const allTrips = await TripDB.getAllTrips();
        const weekRange = TripDB.getCurrentWeekRange();

        const workerStats = workers.map(w => {
            const trips = allTrips.filter(t => t.workerId === w.workerId);
            const weekTrips = trips.filter(t => t.date >= weekRange.start && t.date <= weekRange.end);
            const total = trips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
            const weekTotal = weekTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
            return {
                ...w,
                totalTrips: trips.length,
                weekTrips: weekTrips.length,
                totalSpent: total,
                weekSpent: weekTotal,
                activeThisWeek: weekTrips.length > 0
            };
        });

        this._cachedStats = workerStats;
        const activeCount = workerStats.filter(w => w.activeThisWeek).length;

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Directorio de Trabajadores</h1>
                    <p>${workers.length} colaborador${workers.length !== 1 ? 'es' : ''} registrado${workers.length !== 1 ? 's' : ''} · ${activeCount} activo${activeCount !== 1 ? 's' : ''} esta semana</p>
                </div>
                <div class="page-header-actions">
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('create-account')" id="btn-add-worker">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                            <circle cx="8.5" cy="7" r="4"/>
                            <line x1="20" y1="8" x2="20" y2="14"/>
                            <line x1="23" y1="11" x2="17" y2="11"/>
                        </svg>
                        Crear Cuenta
                    </button>
                </div>
            </div>

            ${workers.length > 0 ? `
                <div class="filters-bar animate-in-delay-1">
                    <div class="search-wrap" style="max-width: 360px;">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                        <input class="form-input" type="search" id="profile-search" placeholder="Buscar por nombre o ID..." value="${TripDB.escapeHtml(this.searchTerm)}" oninput="Profiles.filterCards()">
                    </div>
                </div>
            ` : ''}

            <div id="profiles-grid-container" class="animate-in-delay-1"></div>
        `;

        this.renderGrid(workerStats);
    },

    filterCards() {
        this.searchTerm = document.getElementById('profile-search')?.value?.trim() || '';
        const q = this.searchTerm.toLowerCase();
        const filtered = (this._cachedStats || []).filter(w =>
            w.name.toLowerCase().includes(q) || w.workerId.toLowerCase().includes(q)
        );
        this.renderGrid(filtered);
    },

    renderGrid(list) {
        const host = document.getElementById('profiles-grid-container');
        if (!host) return;

        if (!this._cachedStats || this._cachedStats.length === 0) {
            host.innerHTML = `
                <div class="card">
                    <div class="empty-state">
                        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                            <circle cx="9" cy="7" r="4"/>
                            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                        </svg>
                        <p>No hay trabajadores registrados aún</p>
                        <button class="btn btn-primary btn-sm" onclick="Profiles.showAddWorkerModal()">Agregar Primer Trabajador</button>
                    </div>
                </div>
            `;
            return;
        }

        if (list.length === 0) {
            host.innerHTML = `<div class="card"><div class="empty-state"><p>No se encontraron trabajadores para "${TripDB.escapeHtml(this.searchTerm)}"</p></div></div>`;
            return;
        }

        host.innerHTML = `
            <div class="profiles-grid">
                ${list.map(w => `
                    <div class="profile-card" onclick="Profiles.showWorkerDetail('${TripDB.escapeHtml(w.workerId)}')">
                        <div class="profile-header">
                            <div class="profile-avatar">${TripDB.getInitials(w.name)}</div>
                            <div class="profile-info">
                                <div class="profile-name">${TripDB.escapeHtml(w.name)}</div>
                                <div class="profile-id">${TripDB.escapeHtml(w.workerId)}</div>
                            </div>
                            ${w.activeThisWeek ? '<span class="profile-badge-active">Activo</span>' : '<span class="profile-badge-inactive">Sin viajes sem.</span>'}
                        </div>
                        <div class="profile-stats">
                            <div class="profile-stat">
                                <div class="profile-stat-value" style="color: var(--accent-text);">${TripDB.formatCurrency(w.weekSpent)}</div>
                                <div class="profile-stat-label">Reemb. semana (${w.weekTrips})</div>
                            </div>
                            <div class="profile-stat">
                                <div class="profile-stat-value">${TripDB.formatCurrency(w.totalSpent)}</div>
                                <div class="profile-stat-label">Acumulado (${w.totalTrips})</div>
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
    },

    _recentlyCreated: [],

    async renderCreateAccount() {
        const container = document.getElementById('page-create-account');
        const nextInfo = await WorkerDB.getNextWorkerId();
        const allWorkers = await WorkerDB.getAllWorkers();

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Crear Cuentas de Agentes</h1>
                    <p>Alta de nuevos perfiles con asignación automática de número de empleado</p>
                </div>
                <div class="page-header-actions">
                    <span class="meta-pill">Agentes registrados: <strong>${nextInfo.totalWorkers}</strong></span>
                    <button class="btn btn-secondary btn-sm" onclick="App.navigateTo('profiles')">Ver directorio</button>
                </div>
            </div>

            <div class="two-col-grid animate-in-delay-1">
                <!-- Account Creation Form -->
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Nuevo Agente</h2>
                            <div class="card-subtitle">El número de empleado se genera automáticamente en secuencia</div>
                        </div>
                        <span class="meta-pill" style="border-color: var(--accent); color: var(--accent-text);">
                            ID asignado: <strong id="auto-next-id">${TripDB.escapeHtml(nextInfo.nextWorkerId)}</strong>
                        </span>
                    </div>

                    <form id="create-account-form" onsubmit="Profiles.handleCreateAccount(event)">
                        <div class="form-grid" style="grid-template-columns: 1fr 1fr; gap: 16px;">
                            <div class="form-group">
                                <label class="form-label" for="acc-first-name">Nombre(s) <span class="required">*</span></label>
                                <input class="form-input" type="text" id="acc-first-name" required placeholder="Ej: Sofía" autocomplete="off">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="acc-last-name">Apellido(s) <span class="required">*</span></label>
                                <input class="form-input" type="text" id="acc-last-name" required placeholder="Ej: Mendoza Ruiz" autocomplete="off">
                            </div>
                        </div>

                        <div class="form-group" style="margin-top: 16px;">
                            <label class="form-label" for="acc-worker-id">Número de Empleado (Automático)</label>
                            <input class="form-input tabular-nums" type="text" id="acc-worker-id" value="${TripDB.escapeHtml(nextInfo.nextWorkerId)}" disabled style="font-weight: 700; color: var(--accent-text);">
                        </div>

                        <div class="form-group" style="margin-top: 16px;">
                            <label class="form-label" for="acc-password">Contraseña Inicial <span class="required">*</span></label>
                            <div style="display: flex; gap: 8px;">
                                <input class="form-input" type="text" id="acc-password" required minlength="4" placeholder="Mínimo 4 caracteres">
                                <button type="button" class="btn btn-secondary btn-sm" onclick="Profiles.generateAccountPassword()" style="flex-shrink: 0;">Generar</button>
                            </div>
                        </div>

                        <div id="create-account-error" class="login-error" style="display: none;"></div>

                        <div class="btn-group" style="margin-top: 22px;">
                            <button type="submit" class="btn btn-primary" id="btn-submit-account">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
                                Crear cuenta
                            </button>
                            <button type="button" class="btn btn-secondary" onclick="document.getElementById('create-account-form').reset();">Limpiar</button>
                        </div>
                    </form>
                </div>

                <!-- Recently Created / Latest Accounts -->
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Cuentas Recientes</h2>
                            <div class="card-subtitle">Copia las credenciales para entregarlas al agente</div>
                        </div>
                    </div>
                    <div id="recently-created-list">
                        ${this.renderRecentAccountsList(allWorkers)}
                    </div>
                </div>
            </div>
        `;

        document.getElementById('acc-first-name')?.focus();
    },

    renderRecentAccountsList(allWorkers) {
        const list = this._recentlyCreated.length > 0
            ? this._recentlyCreated
            : allWorkers.slice().sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 6);

        if (list.length === 0) {
            return '<div class="empty-state" style="padding: 32px 12px;"><p style="margin:0;">Aún no hay cuentas creadas</p></div>';
        }

        return list.map(w => `
            <div class="worker-rank-row">
                <div class="worker-rank-left">
                    <div class="worker-mini-avatar">${TripDB.getInitials(w.name)}</div>
                    <div style="min-width: 0;">
                        <div style="font-weight: 600; font-size: 0.9rem; color: var(--text-primary);">${TripDB.escapeHtml(w.name)}</div>
                        <div style="font-size: 0.77rem; color: var(--text-muted);" class="tabular-nums">
                            ID: <strong style="color: var(--accent-text);">${TripDB.escapeHtml(w.workerId)}</strong>
                            ${w.password ? ` · Clave: <code style="color: var(--text-secondary);">${TripDB.escapeHtml(w.password)}</code>` : ''}
                        </div>
                    </div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" onclick="Profiles.copyAccountAccess('${TripDB.escapeHtml(w.name)}', '${TripDB.escapeHtml(w.workerId)}', '${TripDB.escapeHtml(w.password || '')}')">
                    Copiar acceso
                </button>
            </div>
        `).join('');
    },

    generateAccountPassword() {
        const num = Math.floor(1000 + Math.random() * 9000);
        const input = document.getElementById('acc-password');
        if (input) input.value = `EGS-${num}`;
    },

    copyAccountAccess(name, workerId, password) {
        const text = `Acceso EGS Control de Viajes — ${name}\nID de empleado: ${workerId}${password ? `\nContraseña: ${password}` : ''}`;
        navigator.clipboard?.writeText(text)
            .then(() => App.showToast(`Acceso de ${workerId} copiado`, 'success'))
            .catch(() => App.showToast(`ID: ${workerId}${password ? ` · Clave: ${password}` : ''}`, 'info'));
    },

    async handleCreateAccount(e) {
        e.preventDefault();
        const firstName = document.getElementById('acc-first-name').value.trim();
        const lastName = document.getElementById('acc-last-name').value.trim();
        const password = document.getElementById('acc-password').value.trim();
        const autoId = document.getElementById('acc-worker-id').value.trim();
        const errorEl = document.getElementById('create-account-error');
        errorEl.style.display = 'none';

        if (!firstName || !lastName) {
            errorEl.textContent = 'Ingresa nombre y apellido del agente.';
            errorEl.style.display = '';
            return;
        }

        const fullName = `${firstName} ${lastName}`;
        const btn = document.getElementById('btn-submit-account');
        if (btn) { btn.disabled = true; btn.textContent = 'Creando...'; }

        try {
            let created;
            if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
                created = await WorkerDB.addWorker({ firstName, lastName, password });
            } else {
                await WorkerDB.addWorker({ name: fullName, workerId: autoId, password });
                created = { name: fullName, workerId: autoId, password };
            }

            this._recentlyCreated.unshift(created);
            this._recentlyCreated = this._recentlyCreated.slice(0, 8);
            App.showToast(`Cuenta creada: ${created.name} (${created.workerId})`, 'success');
            await this.renderCreateAccount();
        } catch (err) {
            errorEl.textContent = err.message || 'No se pudo crear la cuenta.';
            errorEl.style.display = '';
            if (btn) { btn.disabled = false; btn.textContent = 'Crear cuenta'; }
        }
    },

    showAddWorkerModal() {
        App.navigateTo('create-account');
    },

    async handleAddWorker(e) {
        e.preventDefault();
        const name = document.getElementById('new-worker-name').value.trim();
        const workerId = document.getElementById('new-worker-id').value.trim();
        const password = document.getElementById('new-worker-pass').value;
        const errorEl = document.getElementById('add-worker-error');

        if (await WorkerDB.workerExists(workerId)) {
            errorEl.textContent = 'Ya existe un trabajador registrado con este ID.';
            errorEl.style.display = '';
            return;
        }

        try {
            await WorkerDB.addWorker({ name, workerId, password });
            App.closeModal();
            App.showToast(`Trabajador ${name} agregado correctamente`, 'success');
            await this.render();
        } catch (err) {
            errorEl.textContent = 'Error al agregar trabajador.';
            errorEl.style.display = '';
        }
    },

    async showWorkerDetail(workerId) {
        const worker = await WorkerDB.getWorkerById(workerId);
        if (!worker) return;

        const trips = await TripDB.getTripsByWorker(workerId);
        const total = trips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const weekRange = TripDB.getCurrentWeekRange();
        const weekTrips = trips.filter(t => t.date >= weekRange.start && t.date <= weekRange.end);
        const weekTotal = weekTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);

        const body = document.getElementById('modal-body');
        body.innerHTML = `
            <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 20px; padding-right: 32px;">
                <div class="profile-avatar" style="width: 52px; height: 52px; font-size: 1.15rem;">${TripDB.getInitials(worker.name)}</div>
                <div style="min-width: 0;">
                    <h2 style="margin: 0; padding: 0;">${TripDB.escapeHtml(worker.name)}</h2>
                    <div style="color: var(--text-muted); font-size: 0.82rem; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 3px;">
                        <span>ID: <strong style="color: var(--text-secondary);">${TripDB.escapeHtml(worker.workerId)}</strong></span>
                        <span>·</span>
                        <span>Clave: <code id="worker-secret-pass" data-visible="false" style="background: var(--bg-primary); padding: 2px 6px; border-radius: 4px; border: 1px solid var(--border);">••••••••</code></span>
                        <button type="button" id="worker-secret-toggle" class="btn btn-secondary btn-sm" style="padding: 2px 8px; font-size: 0.72rem;" onclick="Profiles.toggleSecretPass('${TripDB.escapeJsAttr(worker.password || '')}')">Mostrar</button>
                    </div>
                    <div style="color: var(--text-muted); font-size: 0.78rem; margin-top: 5px;" class="tabular-nums">
                        ${worker.clabe
                            ? `CLABE SPEI: <strong style="color: var(--text-primary);">${TripDB.escapeHtml(worker.clabe)}</strong> <span class="meta-pill" style="padding:1px 7px;font-size:0.7rem;margin-left:4px;">${TripDB.escapeHtml(worker.clabeBank || 'Banco')}</span>`
                            : `<span style="color: var(--warning);">⚠ Sin CLABE bancaria registrada</span>`}
                    </div>
                </div>
            </div>

            <div class="stats-grid" style="grid-template-columns: repeat(3, 1fr); margin-bottom: 18px;">
                <div class="stat-card accent" style="padding: 14px;">
                    <div class="stat-label" style="font-size: 0.68rem;">Reemb. Semanal</div>
                    <div class="stat-value" style="font-size: 1.18rem;">${TripDB.formatCurrency(weekTotal)}</div>
                </div>
                <div class="stat-card" style="padding: 14px;">
                    <div class="stat-label" style="font-size: 0.68rem;">Reemb. Total</div>
                    <div class="stat-value" style="font-size: 1.18rem;">${TripDB.formatCurrency(total)}</div>
                </div>
                <div class="stat-card" style="padding: 14px;">
                    <div class="stat-label" style="font-size: 0.68rem;">Viajes Totales</div>
                    <div class="stat-value" style="font-size: 1.18rem;">${trips.length}</div>
                </div>
            </div>

            <h3 style="font-size: 0.9rem; font-weight: 700; margin-bottom: 10px;">Últimos Viajes</h3>
            ${trips.length === 0 ? '<p style="color: var(--text-muted); font-size: 0.88rem;">Sin viajes registrados todavía.</p>' : `
                <div class="table-wrapper" style="max-height: 260px; overflow-y: auto;">
                    <table class="data-table">
                        <thead><tr><th>Fecha</th><th>Servicio</th><th>Monto</th><th>Ubicación</th></tr></thead>
                        <tbody>
                            ${trips.slice(0, 10).map(t => `
                                <tr>
                                    <td style="white-space: nowrap;">${TripDB.formatDateShort(t.date)}</td>
                                    <td><span class="badge badge-${t.service}">${TripDB.formatServiceLabel(t.service)}</span></td>
                                    <td>${TripDB.formatPriceWithReimbursement(t.price)}</td>
                                    <td style="color: var(--text-secondary);">${TripDB.escapeHtml(t.destination || '—')}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `}

            <div class="btn-group" style="margin-top: 20px;">
                ${typeof ApiClient !== 'undefined' && ApiClient.isEnabled() ? `
                    <button class="btn btn-primary btn-sm" onclick="Profiles.issueDirectOtp('${TripDB.escapeHtml(worker.workerId)}')">Generar código (15 min)</button>
                ` : ''}
                <button class="btn btn-secondary btn-sm" onclick="Profiles.showEditWorker(${worker.id}, '${TripDB.escapeHtml(worker.workerId)}')">Editar Perfil</button>
                <button class="btn btn-ghost-danger btn-sm" onclick="Profiles.deleteWorker(${worker.id}, '${TripDB.escapeHtml(worker.name)}')">Eliminar</button>
            </div>
        `;
        document.getElementById('modal-overlay').classList.add('active');
    },

    async issueDirectOtp(workerId) {
        try {
            const data = await ApiClient.issueDirectRecoveryCode(workerId);
            Dashboard.showIssuedCodeModal(data);
        } catch (err) {
            App.showToast(err.message || 'No se pudo generar el código', 'error');
        }
    },

    toggleSecretPass(plainPass) {
        const el = document.getElementById('worker-secret-pass');
        const btn = document.getElementById('worker-secret-toggle');
        if (!el) return;
        const isVisible = el.dataset.visible === 'true';
        el.textContent = isVisible ? '••••••••' : (plainPass || 'No registrada — edita para asignar');
        el.dataset.visible = isVisible ? 'false' : 'true';
        if (btn) btn.textContent = isVisible ? 'Mostrar' : 'Ocultar';
    },

    async showEditWorker(id, workerId) {
        const worker = await WorkerDB.getWorkerById(workerId);
        const body = document.getElementById('modal-body');
        body.innerHTML = `
            <h2>Editar Trabajador</h2>
            <form onsubmit="Profiles.handleEditWorker(event, ${id})">
                <div class="form-group" style="margin-bottom: 14px;">
                    <label class="form-label">Nombre Completo</label>
                    <input class="form-input" type="text" id="edit-worker-name" value="${TripDB.escapeHtml(worker.name)}" required>
                </div>
                <div class="form-group" style="margin-bottom: 14px;">
                    <label class="form-label">ID de Trabajador (no editable)</label>
                    <input class="form-input" type="text" value="${TripDB.escapeHtml(worker.workerId)}" disabled>
                </div>
                <div class="form-group" style="margin-bottom: 14px;">
                    <label class="form-label">Contraseña</label>
                    <input class="form-input" type="text" id="edit-worker-pass" value="${TripDB.escapeHtml(worker.password)}" required>
                </div>
                <div class="form-group" style="margin-bottom: 14px;">
                    <label class="form-label">CLABE Interbancaria SPEI (18 dígitos · opcional)</label>
                    <input class="form-input tabular-nums" type="text" id="edit-worker-clabe" inputmode="numeric" maxlength="22"
                        placeholder="Ej: 012180001234567899"
                        value="${TripDB.escapeHtml(worker.clabe || '')}"
                        oninput="Profiles.updateEditClabeHint()">
                    <div id="edit-clabe-hint" style="font-size:0.74rem;margin-top:4px;color:var(--text-muted);">
                        ${worker.clabe ? `✓ ${TripDB.escapeHtml(worker.clabeBank || 'CLABE registrada')}` : 'Validación automática con dígito verificador Banxico y cifrado AES-256.'}
                    </div>
                </div>
                <div class="btn-group" style="margin-top: 20px;">
                    <button type="submit" class="btn btn-primary">Guardar Cambios</button>
                    <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
                </div>
            </form>
        `;
        this.updateEditClabeHint();
    },

    updateEditClabeHint() {
        const input = document.getElementById('edit-worker-clabe');
        const hint = document.getElementById('edit-clabe-hint');
        if (!input || !hint) return;
        const val = input.value.trim();
        if (!val) {
            hint.style.color = 'var(--text-muted)';
            hint.textContent = 'Opcional. Validación automática Banxico + cifrado AES-256.';
            return;
        }
        const check = TripDB.validateClabe(val);
        hint.style.color = check.ok ? 'var(--success)' : 'var(--danger)';
        hint.textContent = check.ok ? `✓ ${check.message}` : `⚠ ${check.message}`;
    },

    async handleEditWorker(e, id) {
        e.preventDefault();
        const name = document.getElementById('edit-worker-name').value.trim();
        const password = document.getElementById('edit-worker-pass').value;
        const rawClabe = (document.getElementById('edit-worker-clabe')?.value || '').trim();
        const check = TripDB.validateClabe(rawClabe);
        if (!check.ok) {
            App.showToast(check.message, 'error');
            return;
        }
        try {
            await WorkerDB.updateWorker(id, { name, password, clabe: check.clean });
            App.closeModal();
            App.showToast('Trabajador actualizado', 'success');
            await this.render();
        } catch (err) {
            App.showToast(err.message || 'No se pudo actualizar', 'error');
        }
    },

    async deleteWorker(id, name) {
        App.confirmModal({
            title: 'Eliminar trabajador',
            message: `¿Eliminar a <strong>${TripDB.escapeHtml(name)}</strong>? Esto NO eliminará su historial de viajes.`,
            confirmText: 'Eliminar',
            danger: true,
            onConfirm: async () => {
                await WorkerDB.deleteWorker(id);
                App.showToast('Trabajador eliminado', 'info');
                await this.render();
            }
        });
    }
};
