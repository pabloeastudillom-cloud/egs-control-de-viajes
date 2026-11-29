// ========== DASHBOARD PAGE (Admin Executive Overview) ==========
const Dashboard = {
    chartDays: 7,

    async render() {
        const container = document.getElementById('page-dashboard');
        if (typeof App !== 'undefined' && typeof App.renderSkeleton === 'function' && !container.dataset.loadedOnce) {
            App.renderSkeleton('page-dashboard', 'dashboard');
        }
        const allTrips = await TripDB.getAllTrips();
        const weekRange = TripDB.getCurrentWeekRange();
        const currentDate = new Date();
        const currentMonthPrefix = currentDate.toISOString().slice(0, 7);
        const cap = SettingsDB.getReimbursementCap();

        const activeTrips = allTrips.filter(t => t.status !== 'rejected');
        const pendingTrips = allTrips.filter(t => t.status === 'pending');

        let recoveryRequests = [];
        if (typeof ApiClient !== 'undefined' && ApiClient.isEnabled()) {
            try {
                recoveryRequests = (await ApiClient.getRecoveryRequests()).filter(r => r.status === 'pending');
            } catch { /* ignore */ }
        }

        const weekTrips = activeTrips.filter(t => t.date >= weekRange.start && t.date <= weekRange.end);
        const monthTrips = activeTrips.filter(t => t.date.startsWith(currentMonthPrefix));

        // Previous week comparison
        const prevStartDate = new Date(weekRange.start + 'T12:00:00');
        prevStartDate.setDate(prevStartDate.getDate() - 7);
        const prevEndDate = new Date(weekRange.end + 'T12:00:00');
        prevEndDate.setDate(prevEndDate.getDate() - 7);
        const prevStart = prevStartDate.toISOString().split('T')[0];
        const prevEnd = prevEndDate.toISOString().split('T')[0];
        const prevWeekTrips = activeTrips.filter(t => t.date >= prevStart && t.date <= prevEnd);

        const reembolsoWeek = weekTrips.reduce((sum, t) => sum + TripDB.getReimbursement(t.price), 0);
        const reembolsoPrevWeek = prevWeekTrips.reduce((sum, t) => sum + TripDB.getReimbursement(t.price), 0);
        const weekDeltaText = reembolsoPrevWeek > 0
            ? `${reembolsoWeek >= reembolsoPrevWeek ? '+' : ''}${(((reembolsoWeek - reembolsoPrevWeek) / reembolsoPrevWeek) * 100).toFixed(0)}% vs sem. anterior`
            : `${weekTrips.length} viaje${weekTrips.length !== 1 ? 's' : ''} en curso`;

        const pendingAmount = pendingTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const reembolsoMonth = monthTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const workersThisMonth = new Set(monthTrips.map(t => t.workerId)).size;

        const avgReimb = activeTrips.length > 0
            ? activeTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0) / activeTrips.length
            : 0;
        const cappedCount = activeTrips.filter(t => Number(t.price) >= cap).length;
        const cappedPct = activeTrips.length > 0 ? Math.round((cappedCount / activeTrips.length) * 100) : 0;

        // Weekday analysis (most reported days)
        const weekdayStats = this.computeWeekdayStats(activeTrips);

        // Location breakdown (current week)
        const locationNames = ['Hermosillo', 'Chihuahua', 'Mexicali'];
        const otherLocTrips = weekTrips.filter(t => !locationNames.includes(t.destination));

        const uberTrips = weekTrips.filter(t => t.service === 'uber');
        const didiTrips = weekTrips.filter(t => t.service === 'didi');
        const indriveTrips = weekTrips.filter(t => t.service === 'indrive');
        const otherTrips = weekTrips.filter(t => t.service === 'otro');

        const hour = currentDate.getHours();
        const greeting = hour < 12 ? 'Buenos días' : hour < 18 ? 'Buenas tardes' : 'Buenas noches';
        const formattedToday = currentDate.toLocaleDateString('es-MX', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        });

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>${greeting}, Administrador</h1>
                    <p style="text-transform: capitalize;">${formattedToday} · Semana del ${TripDB.formatDateShort(weekRange.start)} al ${TripDB.formatDateShort(weekRange.end)}</p>
                </div>
                <div class="page-header-actions">
                    <span class="meta-pill" title="Reembolso máximo por viaje">
                        Reembolso máximo por viaje: <strong>${TripDB.formatCurrency(cap)}</strong>
                    </span>
                    <button class="btn btn-secondary btn-sm" onclick="App.toggleKeynoteMode()" title="Ocultar nombres y CLABEs al presentar en pantalla">
                        ${App.isKeynoteMode() ? '👁 Salir Presentación' : '🎥 Modo Presentación'}
                    </button>
                    <button class="btn btn-secondary btn-sm" onclick="App.navigateTo('reports')">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        Reportes
                    </button>
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('add-trip')">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        Registrar viaje
                    </button>
                </div>
            </div>

            <!-- Executive KPI Grid -->
            <div class="stats-grid animate-in-delay-1">
                <div class="stat-card accent">
                    <div class="stat-card-top">
                        <span class="stat-label">A reembolsar (Semana)</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
                        </span>
                    </div>
                    <div class="stat-value" data-count="${reembolsoWeek}" data-currency="true">$0.00</div>
                    <div class="stat-sub">
                        <span>${weekDeltaText}</span>
                        <span class="stat-badge accent">${weekTrips.length} viajes</span>
                    </div>
                </div>

                <div class="stat-card ${pendingTrips.length > 0 ? 'warning' : 'success'}" style="cursor: pointer;" onclick="TripList.filters.status='pending'; App.navigateTo('trips');">
                    <div class="stat-card-top">
                        <span class="stat-label">Pendientes de revisión</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                        </span>
                    </div>
                    <div class="stat-value" data-count="${pendingTrips.length}">0</div>
                    <div class="stat-sub">
                        <span>${pendingTrips.length > 0 ? `Por autorizar: ${TripDB.formatCurrency(pendingAmount)}` : 'Sin solicitudes pendientes'}</span>
                    </div>
                </div>

                <div class="stat-card accent">
                    <div class="stat-card-top">
                        <span class="stat-label">Acumulado del mes</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                        </span>
                    </div>
                    <div class="stat-value" data-count="${reembolsoMonth}" data-currency="true">$0.00</div>
                    <div class="stat-sub">
                        <span>${monthTrips.length} viajes</span>
                        <span class="stat-badge">${workersThisMonth} agentes</span>
                    </div>
                </div>

                <div class="stat-card">
                    <div class="stat-card-top">
                        <span class="stat-label">Costo promedio por viaje</span>
                        <span class="stat-icon">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                        </span>
                    </div>
                    <div class="stat-value" data-count="${avgReimb}" data-currency="true">$0.00</div>
                    <div class="stat-sub">
                        <span>${cappedPct}% alcanzan el límite de ${TripDB.formatCurrency(cap)}</span>
                    </div>
                </div>
            </div>

            <!-- Executive Anomaly Intelligence Center -->
            <div id="dashboard-anomalies-card"></div>

            <!-- Ask EGS — Financial Copilot -->
            <div id="dashboard-copilot-card"></div>

            <!-- CFO Monthly Budget Burn-Rate by Sede -->
            <div id="dashboard-budget-card"></div>

            <!-- Security: Account Recovery Requests -->
            ${recoveryRequests.length > 0 ? `
                <div class="card security-alert-card animate-in-delay-1">
                    <div class="card-header">
                        <div>
                            <h2>Solicitudes de Recuperación de Acceso (${recoveryRequests.length})</h2>
                            <div class="card-subtitle">Valida la identidad del agente antes de entregar el código temporal de 15 min</div>
                        </div>
                    </div>
                    ${recoveryRequests.map(r => `
                        <div class="pending-item-row">
                            <div style="min-width: 220px;">
                                <div style="font-weight: 700; font-size: 0.92rem; color: var(--text-primary);">
                                    Solicitó: "${TripDB.escapeHtml(r.requestedIdentifier)}"
                                    ${r.workerName
                                        ? `<span class="status-badge approved" style="margin-left: 6px;">Coincide: ${TripDB.escapeHtml(r.workerName)} (${TripDB.escapeHtml(r.workerId)})</span>`
                                        : `<span class="status-badge pending" style="margin-left: 6px;">Sin coincidencia exacta</span>`}
                                </div>
                                <div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 3px;">
                                    ${r.note ? `Nota: "${TripDB.escapeHtml(r.note)}" · ` : ''}${new Date(r.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}
                                </div>
                            </div>
                            <div class="btn-group">
                                <button class="btn btn-primary btn-sm" onclick="Dashboard.issueRecoveryCode(${r.id}, '${TripDB.escapeHtml(r.workerId || '')}')">
                                    Generar Código (15 min)
                                </button>
                                <button class="btn btn-ghost-danger btn-sm" onclick="Dashboard.dismissRecovery(${r.id})">Descartar</button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            ` : ''}

            <!-- Pending Approvals Queue -->
            ${pendingTrips.length > 0 ? `
                <div class="card pending-queue-card animate-in-delay-1">
                    <div class="card-header">
                        <div>
                            <h2>Solicitudes Pendientes de Aprobación (${pendingTrips.length})</h2>
                            <div class="card-subtitle">Revisa y autoriza o rechaza los viajes enviados por colaboradores</div>
                        </div>
                        <button class="btn btn-secondary btn-sm" onclick="TripList.filters.status='pending'; App.navigateTo('trips');">Ver todas</button>
                    </div>
                    ${pendingTrips.slice(0, 4).map(t => `
                        <div class="pending-item-row">
                            <div style="display: flex; align-items: center; gap: 12px; min-width: 220px;">
                                <div class="worker-mini-avatar">${TripDB.getInitials(t.workerName)}</div>
                                <div>
                                    <div style="font-weight: 600; font-size: 0.92rem;">
                                        <span class="pii-mask">${TripDB.escapeHtml(t.workerName)}</span>
                                        <span class="pii-mask" style="color: var(--text-muted); font-weight: 500; font-size: 0.8rem;">(${TripDB.escapeHtml(t.workerId)})</span>
                                        ${TripDB.formatTrustBadge(t)}
                                        ${TripDB.formatCfdiBadge(t)}
                                    </div>
                                    <div style="font-size: 0.78rem; color: var(--text-secondary);">
                                        ${TripDB.formatDateShort(t.date)} · ${TripDB.formatServiceLabel(t.service)} · ${TripDB.escapeHtml(TripDB.formatTripTypePlain(t.origin))} · ${TripDB.escapeHtml(t.destination || '—')}
                                    </div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 2px;">
                                        Subido: ${TripDB.formatUploadDateTime(t.createdAt)}
                                    </div>
                                </div>
                            </div>
                            <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
                                <div style="text-align: right;">${TripDB.formatPriceWithReimbursement(t.price)}</div>
                                <div class="btn-group">
                                    <button class="btn btn-secondary btn-sm" onclick="TripList.showDetail(${t.id})">Revisar</button>
                                    <button class="btn btn-ghost-success btn-sm" onclick="TripList.approveTrip(${t.id})">Aprobar</button>
                                    <button class="btn btn-ghost-danger btn-sm" onclick="TripList.rejectTrip(${t.id})">Rechazar</button>
                                </div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            ` : ''}

            <!-- Financial Trend Chart -->
            <div class="card animate-in-delay-2">
                <div class="card-header">
                    <div>
                        <h2>Tendencia de Reembolsos</h2>
                        <div class="card-subtitle">Evolución diaria de reembolsos autorizados vs gasto reportado</div>
                    </div>
                    <div class="segmented-control">
                        <button class="segmented-btn ${this.chartDays === 7 ? 'active' : ''}" onclick="Dashboard.setChartDays(7)">7 días</button>
                        <button class="segmented-btn ${this.chartDays === 14 ? 'active' : ''}" onclick="Dashboard.setChartDays(14)">14 días</button>
                        <button class="segmented-btn ${this.chartDays === 30 ? 'active' : ''}" onclick="Dashboard.setChartDays(30)">30 días</button>
                    </div>
                </div>
                <div style="position: relative; height: 270px; width: 100%;">
                    <canvas id="dashboard-chart"></canvas>
                </div>
            </div>

            <!-- Most Reported Days + Location Breakdown -->
            <div class="two-col-grid animate-in-delay-2">
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Días con Mayor Reporte</h2>
                            <div class="card-subtitle">Frecuencia de viajes reportados por día de la semana</div>
                        </div>
                        ${weekdayStats.peakLabel ? `<span class="meta-pill">Mayor actividad: <strong>${weekdayStats.peakLabel}</strong></span>` : ''}
                    </div>
                    <div style="position: relative; height: 220px; width: 100%;">
                        <canvas id="weekday-chart"></canvas>
                    </div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Reembolso por Sede (Semana)</h2>
                            <div class="card-subtitle">Distribución del presupuesto semanal por ciudad</div>
                        </div>
                    </div>
                    <div class="service-breakdown">
                        ${locationNames.map((loc, idx) => {
                            const locTrips = weekTrips.filter(t => t.destination === loc);
                            const barClass = idx === 0 ? 'uber' : idx === 1 ? 'didi' : 'otro';
                            return this.renderLocationBar(loc, locTrips, reembolsoWeek, barClass);
                        }).join('')}
                        ${otherLocTrips.length > 0 ? this.renderLocationBar('Otra sede', otherLocTrips, reembolsoWeek, 'uber') : ''}
                    </div>
                </div>
            </div>

            <!-- Service + Top Workers Grid -->
            <div class="two-col-grid animate-in-delay-2">
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Por Servicio (Semana)</h2>
                            <div class="card-subtitle">Reembolso autorizado según plataforma</div>
                        </div>
                    </div>
                    <div class="service-breakdown">
                        ${this.renderServiceBar('Uber', uberTrips, reembolsoWeek, 'uber')}
                        ${this.renderServiceBar('DiDi', didiTrips, reembolsoWeek, 'didi')}
                        ${this.renderServiceBar('inDrive', indriveTrips, reembolsoWeek, 'indrive')}
                        ${this.renderServiceBar('Otro', otherTrips, reembolsoWeek, 'otro')}
                    </div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Agentes de la Semana</h2>
                            <div class="card-subtitle">Ordenado por monto reembolsado</div>
                        </div>
                        <button class="btn btn-secondary btn-sm" onclick="App.navigateTo('profiles')">Ver perfiles</button>
                    </div>
                    ${this.renderWorkersList(weekTrips)}
                </div>
            </div>

            <!-- Recent Trips Table -->
            <div class="card animate-in-delay-3">
                <div class="card-header">
                    <div>
                        <h2>Viajes Recientes</h2>
                        <div class="card-subtitle">Últimos 6 registros ingresados al sistema</div>
                    </div>
                    <button class="btn btn-secondary btn-sm" onclick="App.navigateTo('trips')">Ver historial completo</button>
                </div>
                ${this.renderRecentTrips(allTrips.slice(0, 6))}
            </div>
        `;

        container.dataset.loadedOnce = '1';
        this.animateCounters();
        this.renderChart(activeTrips);
        this.renderWeekdayChart(weekdayStats);
        App.updateBackendIndicator();
        this.renderCopilotCard();
        this.loadAnomalies();
        this.loadBudgets(currentMonthPrefix);
    },

    renderCopilotCard() {
        const host = document.getElementById('dashboard-copilot-card');
        if (!host) return;
        if (typeof ApiClient === 'undefined' || !ApiClient.isEnabled()) {
            host.innerHTML = '';
            return;
        }
        const prompts = [
            'Resumen ejecutivo del mes',
            '¿Qué viajes tienen mayor riesgo?',
            '¿Cuánto ahorramos bajando el tope a $100?',
            '¿Qué plataforma sale más barata?'
        ];
        host.innerHTML = `
            <div class="card copilot-card animate-in-delay-1" style="margin-bottom:20px;">
                <div class="card-header" style="margin-bottom:12px;">
                    <div>
                        <h2>Ask EGS · Copiloto Financiero</h2>
                        <div class="card-subtitle">Consulta en español real sobre presupuestos, riesgos, topes y dispersión SPEI</div>
                    </div>
                    <span class="meta-pill" id="copilot-engine-pill">✨ Motor Analítico EGS</span>
                </div>
                <form onsubmit="Dashboard.handleCopilotSubmit(event)" class="config-row" style="gap:8px;">
                    <input type="text" id="copilot-question-input" class="form-input" placeholder="Ej. ¿Cuánto ahorramos si bajamos el tope a $100? o ¿Qué viajes tienen riesgo?" maxlength="350">
                    <button type="submit" class="btn btn-primary btn-sm" id="copilot-ask-btn">Preguntar</button>
                </form>
                <div class="copilot-chips">
                    ${prompts.map(p => `<button type="button" class="quick-chip" onclick="Dashboard.askCopilot('${TripDB.escapeJsAttr(p)}')">${TripDB.escapeHtml(p)}</button>`).join('')}
                </div>
                <div id="copilot-answer-area"></div>
            </div>
        `;
    },

    handleCopilotSubmit(e) {
        e.preventDefault();
        const q = (document.getElementById('copilot-question-input')?.value || '').trim();
        if (q.length < 3) {
            App.showToast('Escribe una pregunta breve para el copiloto.', 'info');
            return;
        }
        this.askCopilot(q);
    },

    async askCopilot(question) {
        const input = document.getElementById('copilot-question-input');
        const area = document.getElementById('copilot-answer-area');
        const btn = document.getElementById('copilot-ask-btn');
        const pill = document.getElementById('copilot-engine-pill');
        if (input) input.value = question;
        if (btn) btn.disabled = true;
        if (area) area.innerHTML = '<div class="copilot-answer">Analizando datos financieros en vivo...</div>';
        try {
            const res = await ApiClient.askCopilot(question);
            if (pill && res.engine) {
                pill.textContent = res.engine.startsWith('gemini') ? `✨ ${res.engine}` : '⚡ Analítica EGS en vivo';
            }
            const hlHtml = Array.isArray(res.highlights) && res.highlights.length
                ? `<div class="copilot-highlights">${res.highlights.map(h => `<div class="copilot-hl"><span>${TripDB.escapeHtml(h.label)}</span><strong>${TripDB.escapeHtml(h.value)}</strong></div>`).join('')}</div>`
                : '';
            const citesHtml = Array.isArray(res.citedTrips) && res.citedTrips.length
                ? `<div class="copilot-cites"><span>Viajes citados:</span>${res.citedTrips.map(t => `<button type="button" class="btn btn-secondary btn-sm" onclick="TripList.showDetail(${Number(t.id)})">#${Number(t.id)} · <span class="pii-mask">${TripDB.escapeHtml(t.workerName)}</span> (${TripDB.formatCurrency(t.price)})</button>`).join('')}</div>`
                : '';
            if (area) {
                area.innerHTML = `
                    <div class="copilot-answer">
                        <p>${TripDB.escapeHtml(res.answer || '')}</p>
                        ${hlHtml}
                        ${citesHtml}
                    </div>
                `;
            }
        } catch (err) {
            if (area) area.innerHTML = `<div class="copilot-answer">${TripDB.escapeHtml(err.message || 'No se pudo consultar el copiloto')}</div>`;
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async loadAnomalies() {
        const host = document.getElementById('dashboard-anomalies-card');
        if (!host) return;
        if (typeof ApiClient === 'undefined' || !ApiClient.isEnabled()) {
            host.innerHTML = '';
            return;
        }

        try {
            const data = await ApiClient.getAnomalies();
            const currentHost = document.getElementById('dashboard-anomalies-card');
            if (!currentHost || !data) return;

            const dups = data.flaggedDuplicates || { count: 0, items: [] };
            const stale = data.stalePending || { count: 0, totalMxn: 0, oldestHours: 0 };
            const outliers = data.highCostOutliers || { count: 0, items: [], threshold: null };
            const noClabe = Number(data.workersWithoutClabe || 0);
            const riskScore = data.riskScore || 'low';

            const riskLabels = {
                high: 'Riesgo Alto',
                medium: 'Atención Requerida',
                low: 'Operación Saludable'
            };

            const tiles = [];

            if (dups.count > 0) {
                const top = dups.items?.[0];
                const detail = top
                    ? `Último: ${TripDB.escapeHtml(top.workerName)} · ${TripDB.formatCurrency(top.price)} (#${Number(top.id)} ≈ #${Number(top.duplicateOfId)})`
                    : 'Comprobantes con coincidencia visual o lógica';
                tiles.push(`
                    <button type="button" class="anomaly-tile danger" onclick="Dashboard.openDuplicatesTriage()">
                        <div class="anomaly-tile-top">
                            <span class="anomaly-tile-title">⚠ Duplicados detectados</span>
                            <span class="anomaly-tile-count">${dups.count}</span>
                        </div>
                        <div class="anomaly-tile-meta">${detail}</div>
                        <div class="anomaly-tile-cta">Auditar duplicados →</div>
                    </button>
                `);
            }

            if (stale.count > 0) {
                tiles.push(`
                    <button type="button" class="anomaly-tile warn" onclick="Dashboard.openStalePending()">
                        <div class="anomaly-tile-top">
                            <span class="anomaly-tile-title">⏱ Pendientes &gt;24h</span>
                            <span class="anomaly-tile-count">${stale.count}</span>
                        </div>
                        <div class="anomaly-tile-meta">${TripDB.formatCurrency(stale.totalMxn)} por revisar · Máx. ${Number(stale.oldestHours || 24)}h en espera</div>
                        <div class="anomaly-tile-cta">Revisar pendientes →</div>
                    </button>
                `);
            }

            if (outliers.count > 0) {
                const top = outliers.items?.[0];
                const topId = top ? Number(top.id) : 0;
                const detail = top
                    ? `Máx: ${TripDB.escapeHtml(top.workerName)} · ${TripDB.formatCurrency(top.price)} (${TripDB.formatDateShort(top.date)})`
                    : 'Viajes de los últimos 30 días sobre 1.5× el tope';
                const actionAttr = topId > 0
                    ? `TripList.showDetail(${topId})`
                    : `Dashboard.openOutliersTrips()`;
                tiles.push(`
                    <button type="button" class="anomaly-tile warn" onclick="${actionAttr}">
                        <div class="anomaly-tile-top">
                            <span class="anomaly-tile-title">📈 Viajes atípicos (&gt;1.5× tope)</span>
                            <span class="anomaly-tile-count">${outliers.count}</span>
                        </div>
                        <div class="anomaly-tile-meta">${detail}</div>
                        <div class="anomaly-tile-cta">${topId > 0 ? `Ver viaje #${topId} →` : 'Explorar viajes →'}</div>
                    </button>
                `);
            }

            if (noClabe > 0) {
                tiles.push(`
                    <button type="button" class="anomaly-tile info" onclick="App.navigateTo('profiles')">
                        <div class="anomaly-tile-top">
                            <span class="anomaly-tile-title">🏦 Colaboradores sin CLABE</span>
                            <span class="anomaly-tile-count">${noClabe}</span>
                        </div>
                        <div class="anomaly-tile-meta">${noClabe === 1 ? '1 agente activo sin' : `${noClabe} agentes activos sin`} cuenta CLABE válida de 18 dígitos</div>
                        <div class="anomaly-tile-cta">Completar perfiles →</div>
                    </button>
                `);
            }

            const bodyHtml = tiles.length > 0
                ? `<div class="anomaly-grid">${tiles.join('')}</div>`
                : `
                    <div class="anomaly-tile ok">
                        <div class="anomaly-tile-top">
                            <span class="anomaly-tile-title">✓ Operación saludable — sin anomalías críticas</span>
                        </div>
                        <div class="anomaly-tile-meta">Sin duplicados activos, sin pendientes atrasados (&gt;24h), sin montos atípicos y cuentas CLABE completas.</div>
                    </div>
                `;

            currentHost.innerHTML = `
                <div class="card anomaly-center-card animate-in-delay-1">
                    <div class="card-header anomaly-card-head">
                        <div>
                            <h2>Centro de Alertas y Anomalías</h2>
                            <div class="card-subtitle">Señales ejecutivas en tiempo real de control interno y cumplimiento</div>
                        </div>
                        <span class="risk-pill ${riskScore}">${riskLabels[riskScore] || 'Operación Saludable'}</span>
                    </div>
                    ${bodyHtml}
                </div>
            `;
        } catch {
            // Silently skip if endpoint unavailable
        }
    },

    openDuplicatesTriage() {
        TripList.filters = { search: '', worker: '', service: '', status: '', dateFrom: '', dateTo: '' };
        TripList.quickFilter = 'duplicates';
        App.navigateTo('trips');
    },

    openStalePending() {
        TripList.filters = { search: '', worker: '', service: '', status: 'pending', dateFrom: '', dateTo: '' };
        TripList.quickFilter = '';
        App.navigateTo('trips');
    },

    openOutliersTrips() {
        TripList.filters = { search: '', worker: '', service: '', status: '', dateFrom: '', dateTo: '' };
        TripList.quickFilter = '';
        TripList.currentSort = { field: 'price', asc: false };
        App.navigateTo('trips');
    },

    computeWeekdayStats(trips) {
        // Order: Mon(1), Tue(2), Wed(3), Thu(4), Fri(5), Sat(6), Sun(0)
        const labels = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
        const fullNames = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
        const counts = [0, 0, 0, 0, 0, 0, 0];
        const totals = [0, 0, 0, 0, 0, 0, 0];

        trips.forEach(t => {
            if (!t.date) return;
            const d = new Date(t.date + 'T12:00:00');
            if (isNaN(d.getTime())) return;
            const jsDay = d.getDay(); // 0=Sun..6=Sat
            const idx = jsDay === 0 ? 6 : jsDay - 1;
            counts[idx] += 1;
            totals[idx] += TripDB.getReimbursement(t.price);
        });

        const maxCount = Math.max(...counts, 0);
        const peakIndices = [];
        if (maxCount > 0) {
            counts.forEach((c, idx) => {
                if (c === maxCount) peakIndices.push(idx);
            });
        }
        const peakLabel = peakIndices.length > 0
            ? peakIndices.slice(0, 2).map(i => fullNames[i]).join(' y ')
            : '';

        return { labels, fullNames, counts, totals, maxCount, peakIndices, peakLabel };
    },

    renderWeekdayChart(stats) {
        const canvas = document.getElementById('weekday-chart');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        const gridColor = isLight ? 'rgba(15, 23, 42, 0.07)' : 'rgba(148, 163, 184, 0.1)';
        const tickColor = isLight ? '#64748b' : '#94a3b8';
        const tooltipBg = isLight ? '#0f172a' : '#1e293b';

        const peakColor = isLight ? '#2563eb' : '#3b82f6';
        const normalColor = isLight ? 'rgba(148, 163, 184, 0.45)' : 'rgba(148, 163, 184, 0.28)';

        const bgColors = stats.counts.map((c, idx) =>
            stats.peakIndices.includes(idx) && c > 0 ? peakColor : normalColor
        );

        if (window.weekdayChartInst) {
            window.weekdayChartInst.destroy();
        }

        window.weekdayChartInst = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: stats.labels,
                datasets: [{
                    label: 'Viajes reportados',
                    data: stats.counts,
                    backgroundColor: bgColors,
                    borderRadius: 6,
                    maxBarThickness: 34
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: tooltipBg,
                        titleColor: '#f8fafc',
                        bodyColor: '#e2e8f0',
                        padding: 10,
                        cornerRadius: 8,
                        callbacks: {
                            title: (items) => stats.fullNames[items[0].dataIndex],
                            label: (item) => {
                                const idx = item.dataIndex;
                                return ` ${item.parsed.y} viaje${item.parsed.y !== 1 ? 's' : ''} (${TripDB.formatCurrency(stats.totals[idx])})`;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        border: { display: false },
                        grid: { color: gridColor },
                        ticks: {
                            stepSize: 1,
                            precision: 0,
                            color: tickColor,
                            font: { family: 'Inter', size: 11 }
                        }
                    },
                    x: {
                        border: { display: false },
                        grid: { display: false },
                        ticks: {
                            color: tickColor,
                            font: { family: 'Inter', size: 12, weight: '600' }
                        }
                    }
                }
            }
        });
    },

    renderLocationBar(name, trips, total, barClass) {
        const amount = trips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const pct = total > 0 ? Math.round((amount / total) * 100) : 0;
        return `
            <div class="service-bar-item">
                <div class="service-bar-head">
                    <span style="font-weight: 600; font-size: 0.88rem; color: var(--text-primary);">${TripDB.escapeHtml(name)}</span>
                    <span class="service-bar-meta">${trips.length} viaje${trips.length !== 1 ? 's' : ''} · <strong>${TripDB.formatCurrency(amount)}</strong> (${pct}%)</span>
                </div>
                <div class="service-bar-track">
                    <div class="service-bar-fill ${barClass}" style="width: ${pct}%;"></div>
                </div>
            </div>
        `;
    },

    async setChartDays(days) {
        this.chartDays = days;
        const allTrips = (await TripDB.getAllTrips()).filter(t => t.status !== 'rejected');
        document.querySelectorAll('.segmented-btn').forEach(btn => {
            btn.classList.toggle('active', btn.textContent.startsWith(days + ' '));
        });
        this.renderChart(allTrips);
    },

    async issueRecoveryCode(requestId, matchedWorkerId) {
        if (!matchedWorkerId) {
            const body = `
                <div class="form-group">
                    <label class="form-label">ID del trabajador</label>
                    <input type="text" id="rec-manual-worker-id" class="form-input" placeholder="Ej. EMP-001" autocomplete="off">
                    <small style="color:var(--text-muted);font-size:0.76rem;">No hubo coincidencia automática. Ingresa el ID para emitir el código temporal.</small>
                </div>
            `;
            const footer = `
                <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
                <button type="button" class="btn btn-primary" id="rec-manual-ok">Emitir código</button>
            `;
            App.openModal('Asignar trabajador', body, footer);
            document.getElementById('rec-manual-ok')?.addEventListener('click', async () => {
                const val = (document.getElementById('rec-manual-worker-id')?.value || '').trim();
                if (!val) return;
                App.closeModal();
                await this.issueRecoveryCode(requestId, val);
            });
            return;
        }
        try {
            const data = await ApiClient.issueRecoveryCode(requestId, matchedWorkerId.trim());
            this.showIssuedCodeModal(data);
            await this.render();
        } catch (err) {
            App.showToast(err.message || 'No se pudo generar el código', 'error');
        }
    },

    async dismissRecovery(requestId) {
        try {
            await ApiClient.dismissRecoveryRequest(requestId);
            App.showToast('Solicitud descartada', 'info');
            await this.render();
        } catch (err) {
            App.showToast(err.message || 'Error al descartar', 'error');
        }
    },

    showIssuedCodeModal(data) {
        const body = document.getElementById('modal-body');
        const expTime = new Date(data.expiresAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
        body.innerHTML = `
            <h2>Código Temporal de Recuperación</h2>
            <p style="font-size: 0.88rem; color: var(--text-secondary);">
                Entrega este código de un solo uso a <strong>${TripDB.escapeHtml(data.workerName)}</strong> (ID: <strong>${TripDB.escapeHtml(data.workerId)}</strong>) para que recupere su perfil y cree una nueva contraseña.
            </p>
            <div class="otp-display-box">
                <div style="font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-muted); margin-bottom: 6px;">Código válido hasta las ${expTime} (15 min)</div>
                <div class="otp-code-value" id="issued-otp-val">${TripDB.escapeHtml(data.code)}</div>
            </div>
            <div class="btn-group" style="justify-content: center;">
                <button class="btn btn-primary" onclick="Dashboard.copyOtp('${TripDB.escapeHtml(data.code)}', '${TripDB.escapeHtml(data.workerId)}')">
                    Copiar código e instrucciones
                </button>
                <button class="btn btn-secondary" onclick="App.closeModal()">Cerrar</button>
            </div>
        `;
        document.getElementById('modal-overlay').classList.add('active');
    },

    copyOtp(code, workerId) {
        const text = `Tu código temporal EGS es: ${code} (válido 15 min). Tu ID de trabajador es: ${workerId}. Entra en "¿Olvidaste tu ID o contraseña?" -> "Tengo un código".`;
        navigator.clipboard?.writeText(text)
            .then(() => App.showToast('Código copiado al portapapeles', 'success'))
            .catch(() => App.showToast(`Código: ${code}`, 'info'));
    },

    renderChart(allTrips) {
        const canvas = document.getElementById('dashboard-chart');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        const gridColor = isLight ? 'rgba(15, 23, 42, 0.07)' : 'rgba(148, 163, 184, 0.1)';
        const tickColor = isLight ? '#64748b' : '#94a3b8';
        const tooltipBg = isLight ? '#0f172a' : '#1e293b';

        const days = [];
        const reportedData = [];
        const reimbursedData = [];

        for (let i = this.chartDays - 1; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const dateStr = d.toISOString().split('T')[0];
            days.push(TripDB.formatDateShort(dateStr));

            const tripsOnDay = allTrips.filter(t => t.date === dateStr);
            reportedData.push(tripsOnDay.reduce((s, t) => s + Number(t.price), 0));
            reimbursedData.push(tripsOnDay.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0));
        }

        if (window.dashboardChartInst) {
            window.dashboardChartInst.destroy();
        }

        const gradient = ctx.createLinearGradient(0, 0, 0, 260);
        gradient.addColorStop(0, isLight ? 'rgba(37, 99, 235, 0.22)' : 'rgba(59, 130, 246, 0.28)');
        gradient.addColorStop(1, 'rgba(59, 130, 246, 0.0)');

        window.dashboardChartInst = new Chart(ctx, {
            type: 'line',
            data: {
                labels: days,
                datasets: [
                    {
                        label: 'Reembolso Autorizado',
                        data: reimbursedData,
                        borderColor: isLight ? '#2563eb' : '#3b82f6',
                        backgroundColor: gradient,
                        borderWidth: 2.5,
                        pointRadius: this.chartDays > 14 ? 2.5 : 4,
                        pointHoverRadius: 6,
                        pointBackgroundColor: isLight ? '#2563eb' : '#60a5fa',
                        fill: true,
                        tension: 0.35
                    },
                    {
                        label: 'Gasto Reportado',
                        data: reportedData,
                        borderColor: isLight ? '#94a3b8' : '#64748b',
                        backgroundColor: 'transparent',
                        borderWidth: 2,
                        borderDash: [5, 5],
                        pointRadius: this.chartDays > 14 ? 2 : 3.5,
                        pointHoverRadius: 5,
                        fill: false,
                        tension: 0.35
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        align: 'end',
                        labels: {
                            color: tickColor,
                            usePointStyle: true,
                            boxWidth: 8,
                            padding: 16,
                            font: { family: 'Inter', size: 12, weight: '500' }
                        }
                    },
                    tooltip: {
                        backgroundColor: tooltipBg,
                        titleColor: '#f8fafc',
                        bodyColor: '#e2e8f0',
                        borderColor: 'rgba(148,163,184,0.2)',
                        borderWidth: 1,
                        padding: 12,
                        cornerRadius: 8,
                        callbacks: {
                            label: (item) => ` ${item.dataset.label}: ${TripDB.formatCurrency(item.parsed.y)}`
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        border: { display: false },
                        grid: { color: gridColor },
                        ticks: {
                            color: tickColor,
                            font: { family: 'Inter', size: 11 },
                            callback: (val) => '$' + val.toLocaleString('es-MX')
                        }
                    },
                    x: {
                        border: { display: false },
                        grid: { display: false },
                        ticks: {
                            color: tickColor,
                            font: { family: 'Inter', size: 11 },
                            maxTicksLimit: 10
                        }
                    }
                }
            }
        });
    },

    animateCounters() {
        document.querySelectorAll('.stat-value[data-count]').forEach(el => {
            const target = parseFloat(el.dataset.count) || 0;
            const isCurrency = el.dataset.currency === 'true';
            const duration = 650;
            const start = performance.now();

            const animate = (now) => {
                const elapsed = now - start;
                const progress = Math.min(elapsed / duration, 1);
                const eased = 1 - Math.pow(1 - progress, 3);
                const current = target * eased;

                el.textContent = isCurrency
                    ? TripDB.formatCurrency(current)
                    : Math.round(current).toString();

                if (progress < 1) requestAnimationFrame(animate);
            };
            requestAnimationFrame(animate);
        });
    },

    renderServiceBar(name, trips, total, type) {
        const amount = trips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const pct = total > 0 ? Math.round((amount / total) * 100) : 0;
        return `
            <div class="service-bar-item">
                <div class="service-bar-head">
                    <span class="badge badge-${type}">${name}</span>
                    <span class="service-bar-meta">${trips.length} viaje${trips.length !== 1 ? 's' : ''} · <strong>${TripDB.formatCurrency(amount)}</strong> (${pct}%)</span>
                </div>
                <div class="service-bar-track">
                    <div class="service-bar-fill ${type}" style="width: ${pct}%;"></div>
                </div>
            </div>
        `;
    },

    renderWorkersList(trips) {
        const workerMap = new Map();
        trips.forEach(t => {
            if (!workerMap.has(t.workerId)) {
                workerMap.set(t.workerId, { name: t.workerName, id: t.workerId, total: 0, count: 0 });
            }
            const w = workerMap.get(t.workerId);
            w.total += TripDB.getReimbursement(t.price);
            w.count++;
        });
        const workers = Array.from(workerMap.values()).sort((a, b) => b.total - a.total);

        if (workers.length === 0) {
            return '<div class="empty-state" style="padding: 28px 10px;"><p style="margin:0;">Sin viajes registrados esta semana</p></div>';
        }

        return workers.slice(0, 6).map(w => `
            <div class="worker-rank-row">
                <div class="worker-rank-left">
                    <div class="worker-mini-avatar">${TripDB.getInitials(w.name)}</div>
                    <div style="min-width: 0;">
                        <div class="pii-mask" style="font-weight: 600; font-size: 0.9rem; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${TripDB.escapeHtml(w.name)}</div>
                        <div class="pii-mask" style="font-size: 0.76rem; color: var(--text-muted);">${TripDB.escapeHtml(w.id)} · ${w.count} viaje${w.count !== 1 ? 's' : ''}</div>
                    </div>
                </div>
                <div class="tabular-nums" style="font-weight: 700; color: var(--text-primary); font-size: 0.92rem;">${TripDB.formatCurrency(w.total)}</div>
            </div>
        `).join('');
    },

    renderRecentTrips(trips) {
        if (trips.length === 0) {
            return `
                <div class="empty-state">
                    <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>
                    </svg>
                    <p>No hay viajes registrados todavía</p>
                    <button class="btn btn-primary btn-sm" onclick="App.navigateTo('add-trip')">Registrar Primer Viaje</button>
                </div>
            `;
        }

        return `
            <div class="table-wrapper">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Fecha</th>
                            <th>Trabajador</th>
                            <th>Servicio</th>
                            <th>Estado</th>
                            <th>Monto / Reembolso</th>
                            <th>Tipo / Origen</th>
                            <th>Ubicación</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${trips.map(t => `
                            <tr style="cursor: pointer;" onclick="TripList.showDetail(${t.id})">
                                <td>
                                    <div>${TripDB.formatDate(t.date)}</div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted);">Subido: ${TripDB.formatUploadDateTime(t.createdAt)}</div>
                                </td>
                                <td>
                                    <div class="pii-mask" style="font-weight: 600; color: var(--text-primary);">${TripDB.escapeHtml(t.workerName)}</div>
                                    <div class="pii-mask" style="font-size: 0.74rem; color: var(--text-muted);">${TripDB.escapeHtml(t.workerId)}</div>
                                </td>
                                <td><span class="badge badge-${t.service}">${TripDB.formatServiceLabel(t.service)}</span></td>
                                <td>
                                    ${TripDB.formatStatusBadge(t.status, t)}
                                    ${TripDB.formatTrustBadge(t)}
                                    ${TripDB.formatCfdiBadge(t)}
                                </td>
                                <td>${TripDB.formatPriceWithReimbursement(t.price)}</td>
                                <td>${TripDB.formatTripType(t.origin)}</td>
                                <td style="color: var(--text-secondary);">${TripDB.escapeHtml(t.destination || '—')}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    },

    async loadBudgets(month) {
        const host = document.getElementById('dashboard-budget-card');
        if (!host) return;
        if (typeof ApiClient === 'undefined' || !ApiClient.isEnabled()) {
            host.innerHTML = '';
            return;
        }
        try {
            const data = await ApiClient.getBudgetStatus(month);
            const target = document.getElementById('dashboard-budget-card');
            if (!target || !data || !Array.isArray(data.sedes)) return;

            target.innerHTML = `
                <div class="card animate-in-delay-1" style="margin-bottom:20px;">
                    <div class="card-header">
                        <div>
                            <h2>Presupuesto Mensual por Sede (${TripDB.escapeHtml(data.month)})</h2>
                            <div class="card-subtitle">Consumo acumulado, burn-rate diario y proyección de cierre de mes</div>
                        </div>
                        <span class="meta-pill">
                            Total mes: <strong>${TripDB.formatCurrency(data.totalSpent)}</strong> / ${TripDB.formatCurrency(data.totalBudget)} (${data.totalPct}%)
                        </span>
                    </div>
                    <div class="budget-grid">
                        ${data.sedes.map(s => `
                            <div class="budget-row">
                                <div class="budget-row-top">
                                    <strong>${TripDB.escapeHtml(s.location)}</strong>
                                    <span class="budget-pct ${s.level}">${s.pct}% · ${s.level === 'critical' ? 'Excedido' : s.level === 'warning' ? 'Alerta ≥80%' : 'En rango'}</span>
                                </div>
                                <div class="budget-bar-track">
                                    <div class="budget-bar-fill ${s.level}" style="width:${Math.min(100, s.pct)}%;"></div>
                                </div>
                                <div class="budget-row-meta tabular-nums">
                                    <span>Ejercido: <strong>${TripDB.formatCurrency(s.spent)}</strong> / ${TripDB.formatCurrency(s.budget)}</span>
                                    <span>Ritmo: ${TripDB.formatCurrency(s.burnRatePerDay)}/día · Proy: ${TripDB.formatCurrency(s.projected)}</span>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        } catch {
            // silent
        }
    }
};
