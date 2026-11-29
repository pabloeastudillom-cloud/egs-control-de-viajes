// ========== REPORTS PAGE (Payroll-Ready Weekly Reports) ==========
const Reports = {
    _currentPayrollRows: [],
    _currentApprovedTrips: [],
    _currentRange: { start: '', end: '' },

    async render() {
        const container = document.getElementById('page-reports');
        const allTrips = await TripDB.getAllTrips();

        const weeksSet = new Map();
        allTrips.forEach(t => {
            const range = TripDB.getWeekRange(t.date);
            if (!weeksSet.has(range.start)) {
                weeksSet.set(range.start, range);
            }
        });
        const weeks = Array.from(weeksSet.entries()).sort((a, b) => b[0].localeCompare(a[0]));
        const currentWeek = TripDB.getCurrentWeekRange();

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Reportes Semanales</h1>
                    <p>Corte de nómina por colaborador, sede y exportación directa a Excel</p>
                </div>
                <div class="page-header-actions">
                    <button class="btn btn-secondary btn-sm" onclick="Reports.printWeeklyReport()">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                        Imprimir
                    </button>
                    ${ApiClient.isEnabled() ? `<button class="btn btn-secondary btn-sm" onclick="Reports.openAuditDossier()" id="audit-dossier-btn">Expediente Auditoría</button>` : ''}
                    <button class="btn btn-secondary btn-sm" onclick="Reports.exportSpeiLayout()" id="export-spei-btn">
                        Layout Bancario (SPEI)
                    </button>
                    <button class="btn btn-secondary btn-sm" onclick="Reports.copyForPayroll()" id="copy-payroll-btn">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        Copiar para Nómina
                    </button>
                    <button class="btn btn-primary btn-sm" onclick="Reports.exportExcel()" id="export-excel-btn">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        Descargar Excel (.xlsx)
                    </button>
                </div>
            </div>

            <div class="card animate-in-delay-1">
                <div class="card-header">
                    <div>
                        <h2>Periodo de Corte</h2>
                        <div class="card-subtitle">El corte de nómina incluye únicamente viajes con estado Aprobado</div>
                    </div>
                    <select class="form-select" id="report-week" onchange="Reports.loadReport()" style="max-width: 300px;">
                        <option value="${currentWeek.start}|${currentWeek.end}">
                            Semana actual (${TripDB.formatDateShort(currentWeek.start)} — ${TripDB.formatDateShort(currentWeek.end)})
                        </option>
                        ${weeks.map(([key, range]) => {
                            if (key === currentWeek.start) return '';
                            return `<option value="${range.start}|${range.end}">
                                ${TripDB.formatDateShort(range.start)} — ${TripDB.formatDateShort(range.end)}
                            </option>`;
                        }).join('')}
                    </select>
                </div>
                <div id="report-content"></div>
            </div>

            <div id="whatif-simulator-card" style="margin-top: 20px;"></div>
        `;

        await this.loadReport();
        this.renderWhatIfCard(allTrips);
    },

    buildPayrollRows(approvedTrips) {
        const workerMap = new Map();
        approvedTrips.forEach(t => {
            if (!workerMap.has(t.workerId)) {
                workerMap.set(t.workerId, {
                    workerId: t.workerId,
                    name: t.workerName,
                    locationCounts: new Map(),
                    trips: [],
                    total: 0,
                    reportado: 0
                });
            }
            const w = workerMap.get(t.workerId);
            w.trips.push(t);
            w.total += TripDB.getReimbursement(t.price);
            w.reportado += Number(t.price);
            if (t.destination) {
                w.locationCounts.set(t.destination, (w.locationCounts.get(t.destination) || 0) + 1);
            }
        });

        return Array.from(workerMap.values())
            .map(w => {
                // Determine primary city for this worker in the week
                let primaryLoc = '—';
                let maxLocCount = 0;
                w.locationCounts.forEach((cnt, loc) => {
                    if (cnt > maxLocCount) { maxLocCount = cnt; primaryLoc = loc; }
                });
                return {
                    workerId: w.workerId,
                    name: w.name,
                    location: primaryLoc,
                    approvedCount: w.trips.length,
                    total: Math.round(w.total * 100) / 100,
                    reportado: Math.round(w.reportado * 100) / 100,
                    trips: w.trips
                };
            })
            .sort((a, b) => a.workerId.localeCompare(b.workerId, 'es', { numeric: true }));
    },

    async loadReport() {
        const select = document.getElementById('report-week');
        const [start, end] = select.value.split('|');
        this._currentRange = { start, end };

        const allTrips = await TripDB.getAllTrips();
        const trips = allTrips.filter(t => t.date >= start && t.date <= end);

        let closedPeriods = [];
        if (ApiClient.isEnabled()) {
            try {
                const cpRes = await ApiClient.getClosedPeriods();
                closedPeriods = cpRes.periods || [];
            } catch {}
        }
        const monthKey = (end || start || '').slice(0, 7);
        const closedInfo = closedPeriods.find(p => p.monthKey === monthKey) || null;

        const content = document.getElementById('report-content');
        const approvedTrips = trips.filter(t => (t.status || 'approved') === 'approved');
        const unpaidApprovedTrips = approvedTrips.filter(t => !t.paidAt);
        const pendingTrips = trips.filter(t => t.status === 'pending');
        const rejectedTrips = trips.filter(t => t.status === 'rejected');

        const payrollRows = this.buildPayrollRows(approvedTrips);
        this._currentPayrollRows = payrollRows;
        this._currentApprovedTrips = approvedTrips;

        const totalApproved = payrollRows.reduce((s, r) => s + r.total, 0);
        const totalPending = pendingTrips.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        const avgPerWorker = payrollRows.length > 0 ? totalApproved / payrollRows.length : 0;

        // Peak reporting day (non-rejected)
        const activeTrips = trips.filter(t => t.status !== 'rejected');
        const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
        const dayCounts = new Map();
        activeTrips.forEach(t => {
            const d = new Date(t.date + 'T12:00:00');
            if (!isNaN(d.getTime())) {
                const name = dayNames[d.getDay()];
                dayCounts.set(name, (dayCounts.get(name) || 0) + 1);
            }
        });
        let peakDay = '—';
        let peakDayCount = 0;
        dayCounts.forEach((cnt, name) => {
            if (cnt > peakDayCount) { peakDayCount = cnt; peakDay = name; }
        });

        // Location breakdown (approved)
        const locations = ['Hermosillo', 'Chihuahua', 'Mexicali'];
        const locSummary = locations.map(loc => {
            const lt = approvedTrips.filter(t => t.destination === loc);
            return {
                name: loc,
                count: lt.length,
                total: lt.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0)
            };
        });

        if (trips.length === 0) {
            content.innerHTML = `
                <div class="empty-state">
                    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>
                    </svg>
                    <p>No hay viajes registrados en esta semana</p>
                </div>
            `;
            return;
        }

        content.innerHTML = `
            ${ApiClient.isEnabled() && monthKey ? `
                <div class="clabe-warning-box" style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;${closedInfo ? 'border-color:var(--warning);' : ''}">
                    <div>
                        <strong>${closedInfo ? `🔒 Periodo ${monthKey} cerrado` : `🔓 Periodo ${monthKey} abierto`}</strong>
                        <div style="font-size:0.78rem;color:var(--text-secondary);">
                            ${closedInfo
                                ? `Cerrado el ${TripDB.formatUploadDateTime(closedInfo.closedAt)}. Ningún viaje de este mes puede crearse ni modificarse.`
                                : 'Al cerrar el mes se bloquean altas y ediciones retroactivas para proteger el cierre contable.'}
                        </div>
                    </div>
                    <button class="btn ${closedInfo ? 'btn-secondary' : 'btn-primary'} btn-sm"
                        onclick="Reports.toggleMonthLock('${monthKey}', ${closedInfo ? 'true' : 'false'})">
                        ${closedInfo ? 'Reabrir mes' : `🔒 Cerrar ${monthKey}`}
                    </button>
                </div>
            ` : ''}

            <div class="stats-grid" style="margin-bottom: 20px;">
                <div class="stat-card accent">
                    <div class="stat-label">Autorizado para Pago</div>
                    <div class="stat-value">${TripDB.formatCurrency(totalApproved)}</div>
                    <div class="stat-sub"><span>${approvedTrips.length} viaje${approvedTrips.length !== 1 ? 's' : ''} aprobados</span></div>
                </div>
                <div class="stat-card ${pendingTrips.length > 0 ? 'warning' : 'success'}">
                    <div class="stat-label">Pendientes / Rechazados</div>
                    <div class="stat-value">${pendingTrips.length} / ${rejectedTrips.length}</div>
                    <div class="stat-sub"><span>${pendingTrips.length > 0 ? `Sin aprobar: ${TripDB.formatCurrency(totalPending)}` : 'Corte completo'}</span></div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Agentes en Nómina</div>
                    <div class="stat-value">${payrollRows.length}</div>
                    <div class="stat-sub"><span>Promedio: ${TripDB.formatCurrency(avgPerWorker)} / agente</span></div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Día con Más Viajes</div>
                    <div class="stat-value" style="font-size: 1.35rem;">${peakDay}</div>
                    <div class="stat-sub"><span>${peakDayCount} viaje${peakDayCount !== 1 ? 's' : ''} reportados</span></div>
                </div>
            </div>

            ${pendingTrips.length > 0 ? `
                <div class="form-checklist-hint" style="margin-bottom: 18px; justify-content: space-between; flex-wrap: wrap;">
                    <span>Hay <strong>${pendingTrips.length} viaje${pendingTrips.length !== 1 ? 's' : ''} pendiente${pendingTrips.length !== 1 ? 's' : ''}</strong> (${TripDB.formatCurrency(totalPending)}) en esta semana que aún no se incluyen en el corte de nómina.</span>
                    <button class="btn btn-secondary btn-sm" onclick="TripList.filters.status='pending'; App.navigateTo('trips');">Revisar pendientes</button>
                </div>
            ` : ''}

            <div class="summary-strip" style="margin-bottom: 22px;">
                <span style="font-weight: 700; color: var(--text-primary);">Aprobado por sede:</span>
                ${locSummary.map(l => `
                    <span>${l.name}: <strong>${TripDB.formatCurrency(l.total)}</strong> (${l.count})</span>
                `).join('')}
            </div>

            <!-- Payroll Ready Table (1 row per employee) -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px;">
                <div>
                    <h3 style="font-size: 1rem; font-weight: 700; color: var(--text-primary);">Tabla de Nómina (Solo Aprobados)</h3>
                    <div style="font-size: 0.78rem; color: var(--text-muted);">1 fila por agente · montos numéricos listos para pegar directo en Excel (Ctrl+V)</div>
                </div>
                <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
                    <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; color: var(--text-secondary); cursor: pointer;">
                        <input type="checkbox" id="payroll-include-headers" checked>
                        Incluir encabezados al copiar
                    </label>
                    <button class="btn btn-secondary btn-sm" onclick="Reports.copyForPayroll()">Copiar tabla</button>
                    <button class="btn btn-secondary btn-sm" onclick="Reports.exportCSV()">CSV</button>
                    ${unpaidApprovedTrips.length > 0 ? `<button class="btn btn-primary btn-sm" onclick="Reports.markWeekBatchPaid()">Marcar Lote Pagado (${unpaidApprovedTrips.length})</button>` : ''}
                </div>
            </div>

            ${payrollRows.length === 0 ? `
                <div class="empty-state" style="padding: 28px 16px; border: 1px solid var(--border); border-radius: var(--radius-md); margin-bottom: 24px;">
                    <p style="margin: 0;">No hay viajes aprobados en esta semana para generar corte de nómina.</p>
                </div>
            ` : `
                <div class="table-wrapper" style="margin-bottom: 28px;">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>ID Empleado</th>
                                <th>Nombre</th>
                                <th>Sede</th>
                                <th style="text-align: right;">Viajes Aprobados</th>
                                <th style="text-align: right;">Total a Pagar (MXN)</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${payrollRows.map(r => `
                                <tr>
                                    <td style="font-weight: 600; color: var(--accent-text);">${TripDB.escapeHtml(r.workerId)}</td>
                                    <td style="font-weight: 600;">${TripDB.escapeHtml(r.name)}</td>
                                    <td style="color: var(--text-secondary);">${TripDB.escapeHtml(r.location)}</td>
                                    <td style="text-align: right;">${r.approvedCount}</td>
                                    <td style="text-align: right; font-weight: 700;">${r.total.toFixed(2)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                        <tfoot>
                            <tr style="font-weight: 700; background: var(--bg-table-head);">
                                <td colspan="3" style="text-align: right; color: var(--text-secondary);">Total Nómina Aprobada:</td>
                                <td style="text-align: right;">${approvedTrips.length}</td>
                                <td style="text-align: right; color: var(--accent-text); font-size: 0.98rem;">${TripDB.formatCurrency(totalApproved)}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            `}

            <!-- Full Detail Audit Table -->
            <h3 style="font-size: 0.96rem; font-weight: 700; margin: 22px 0 14px; color: var(--text-primary);">Detalle de Viajes de la Semana (${trips.length})</h3>
            <div class="table-wrapper">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Fecha</th>
                            <th>Trabajador</th>
                            <th>ID</th>
                            <th>Servicio</th>
                            <th>Estado</th>
                            <th>Tipo / Origen</th>
                            <th>Ubicación</th>
                            <th>Monto / Reembolso</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${trips.sort((a, b) => a.date.localeCompare(b.date)).map(t => `
                            <tr style="cursor: pointer;" onclick="TripList.showDetail(${t.id})">
                                <td style="white-space: nowrap;">
                                    <div>${TripDB.formatDate(t.date)}</div>
                                    <div style="font-size: 0.72rem; color: var(--text-muted);">Subido: ${TripDB.formatUploadDateTime(t.createdAt)}</div>
                                </td>
                                <td style="font-weight: 600;">${TripDB.escapeHtml(t.workerName)}</td>
                                <td style="color: var(--text-muted);">${TripDB.escapeHtml(t.workerId)}</td>
                                <td><span class="badge badge-${t.service}">${TripDB.formatServiceLabel(t.service)}</span></td>
                                <td>${TripDB.formatStatusBadge(t.status, t)}</td>
                                <td>${TripDB.formatTripType(t.origin)}</td>
                                <td style="color: var(--text-secondary);">${TripDB.escapeHtml(t.destination || '—')}</td>
                                <td>${TripDB.formatPriceWithReimbursement(t.price)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    },

    async copyForPayroll() {
        const rows = this._currentPayrollRows || [];
        if (rows.length === 0) {
            App.showToast('No hay viajes aprobados en esta semana para copiar', 'error');
            return;
        }

        const includeHeaders = document.getElementById('payroll-include-headers')?.checked !== false;
        const lines = [];
        if (includeHeaders) {
            lines.push(['ID Empleado', 'Nombre', 'Sede', 'Viajes Aprobados', 'Total a Pagar'].join('\t'));
        }
        rows.forEach(r => {
            lines.push([
                r.workerId,
                r.name,
                r.location,
                r.approvedCount,
                r.total.toFixed(2)
            ].join('\t'));
        });

        const tsv = lines.join('\n');
        try {
            await navigator.clipboard.writeText(tsv);
            App.showToast(`Copiado (${rows.length} agente${rows.length !== 1 ? 's' : ''}) — pega directo en Excel con Ctrl+V`, 'success');
        } catch {
            // Fallback for non-HTTPS local LAN URLs where clipboard API is restricted
            const ta = document.createElement('textarea');
            ta.value = tsv;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            App.showToast(`Copiado (${rows.length} agente${rows.length !== 1 ? 's' : ''}) — pega directo en Excel con Ctrl+V`, 'success');
        }
    },

    async exportExcel() {
        const rows = this._currentPayrollRows || [];
        const approvedTrips = this._currentApprovedTrips || [];
        const { start, end } = this._currentRange;

        if (rows.length === 0) {
            App.showToast('No hay viajes aprobados en esta semana para exportar', 'error');
            return;
        }

        // If SheetJS didn't load (offline), fall back cleanly to Payroll CSV
        if (typeof XLSX === 'undefined') {
            App.showToast('Generando CSV de nómina (sin conexión a librería Excel)', 'info');
            this.exportCSV();
            return;
        }

        const wb = XLSX.utils.book_new();

        // Sheet 1: Nomina (1 row per employee, pure numbers ready to paste/sum)
        const nominaAOA = [
            ['ID Empleado', 'Nombre', 'Sede', 'Viajes Aprobados', 'Total a Pagar']
        ];
        rows.forEach(r => {
            nominaAOA.push([r.workerId, r.name, r.location, r.approvedCount, Number(r.total.toFixed(2))]);
        });
        const wsNomina = XLSX.utils.aoa_to_sheet(nominaAOA);
        wsNomina['!cols'] = [
            { wch: 15 },
            { wch: 28 },
            { wch: 16 },
            { wch: 18 },
            { wch: 16 }
        ];
        // Format Total a Pagar column as numeric 0.00 (no currency symbol so it pastes cleanly)
        for (let i = 2; i <= nominaAOA.length; i++) {
            const cell = wsNomina[`E${i}`];
            if (cell) cell.z = '0.00';
        }
        XLSX.utils.book_append_sheet(wb, wsNomina, 'Nomina');

        // Sheet 2: Detalle_Viajes (Approved trips audit trail)
        const detailAOA = [
            ['Fecha Viaje', 'Fecha/Hora Subida', 'ID Empleado', 'Nombre', 'Sede', 'Servicio', 'Tipo', 'Costo Reportado', 'Reembolso Autorizado', 'Notas']
        ];
        approvedTrips
            .slice()
            .sort((a, b) => a.workerId.localeCompare(b.workerId) || a.date.localeCompare(b.date))
            .forEach(t => {
                detailAOA.push([
                    t.date,
                    TripDB.formatUploadDateTime(t.createdAt),
                    t.workerId,
                    t.workerName,
                    t.destination || '',
                    TripDB.formatServiceLabel(t.service),
                    TripDB.formatTripTypePlain(t.origin),
                    Number(Number(t.price).toFixed(2)),
                    Number(TripDB.getReimbursement(t.price).toFixed(2)),
                    t.notes || ''
                ]);
            });
        const wsDetail = XLSX.utils.aoa_to_sheet(detailAOA);
        wsDetail['!cols'] = [
            { wch: 13 }, { wch: 20 }, { wch: 14 }, { wch: 26 },
            { wch: 14 }, { wch: 11 }, { wch: 12 }, { wch: 16 },
            { wch: 20 }, { wch: 30 }
        ];
        for (let i = 2; i <= detailAOA.length; i++) {
            if (wsDetail[`H${i}`]) wsDetail[`H${i}`].z = '0.00';
            if (wsDetail[`I${i}`]) wsDetail[`I${i}`].z = '0.00';
        }
        XLSX.utils.book_append_sheet(wb, wsDetail, 'Detalle_Viajes');

        XLSX.writeFile(wb, `EGS_Nomina_Viajes_${start}_a_${end}.xlsx`);
        App.showToast('Excel de nómina (.xlsx) descargado', 'success');
    },

    async exportCSV() {
        const rows = this._currentPayrollRows || [];
        const { start, end } = this._currentRange;

        if (rows.length === 0) {
            App.showToast('No hay viajes aprobados para exportar', 'error');
            return;
        }

        const headers = ['ID Empleado', 'Nombre', 'Sede', 'Viajes Aprobados', 'Total a Pagar'];
        const csvRows = rows.map(r => [
            r.workerId,
            `"${(r.name || '').replace(/"/g, '""')}"`,
            `"${(r.location || '').replace(/"/g, '""')}"`,
            r.approvedCount,
            r.total.toFixed(2)
        ]);

        const csvContent = 'sep=,\n' + [headers.join(','), ...csvRows.map(r => r.join(','))].join('\n');
        const BOM = '\uFEFF';
        const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `EGS_Nomina_Viajes_${start}_a_${end}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        App.showToast('CSV de nómina exportado', 'success');
    },

    async printWeeklyReport() {
        const rows = this._currentPayrollRows || [];
        const { start, end } = this._currentRange;

        if (rows.length === 0) {
            App.showToast('No hay viajes aprobados en esta semana para imprimir', 'error');
            return;
        }

        const totalReimb = rows.reduce((s, r) => s + r.total, 0);
        const totalTrips = rows.reduce((s, r) => s + r.approvedCount, 0);

        const win = window.open('', '_blank');
        win.document.write(`
            <!DOCTYPE html>
            <html lang="es">
                <head>
                    <meta charset="UTF-8">
                    <title>Corte de Nómina ${start} a ${end}</title>
                    <style>
                        body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; padding: 36px; max-width: 860px; margin: 0 auto; }
                        .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 22px; }
                        h1 { margin: 0; font-size: 20px; }
                        .sub { color: #64748b; font-size: 12px; margin-top: 4px; }
                        table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
                        th, td { padding: 9px 12px; border-bottom: 1px solid #e2e8f0; text-align: left; }
                        th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #475569; }
                        .num { text-align: right; font-variant-numeric: tabular-nums; }
                        .total-row td { font-weight: 700; background: #eff6ff; color: #1d4ed8; border-top: 2px solid #bfdbfe; }
                    </style>
                </head>
                <body>
                    <div class="header">
                        <div>
                            <h1>EGS — Corte de Nómina (Reembolso de Transporte)</h1>
                            <div class="sub">Periodo: ${TripDB.formatDate(start)} al ${TripDB.formatDate(end)} · Solo viajes aprobados</div>
                        </div>
                        <div class="sub" style="text-align:right;">Generado el ${new Date().toLocaleDateString('es-MX')}</div>
                    </div>
                    <table>
                        <thead>
                            <tr><th>ID Empleado</th><th>Nombre</th><th>Sede</th><th class="num">Viajes Aprobados</th><th class="num">Total a Pagar (MXN)</th></tr>
                        </thead>
                        <tbody>
                            ${rows.map(r => `
                                <tr>
                                    <td><strong>${TripDB.escapeHtml(r.workerId)}</strong></td>
                                    <td>${TripDB.escapeHtml(r.name)}</td>
                                    <td>${TripDB.escapeHtml(r.location)}</td>
                                    <td class="num">${r.approvedCount}</td>
                                    <td class="num"><strong>${r.total.toFixed(2)}</strong></td>
                                </tr>
                            `).join('')}
                            <tr class="total-row">
                                <td colspan="3">TOTAL NÓMINA AUTORIZADA</td>
                                <td class="num">${totalTrips}</td>
                                <td class="num">${TripDB.formatCurrency(totalReimb)}</td>
                            </tr>
                        </tbody>
                    </table>
                </body>
            </html>
        `);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 300);
    },

    async toggleMonthLock(monthKey, isClosed) {
        if (!ApiClient.isEnabled()) return;
        App.confirmModal({
            title: isClosed ? `Reabrir periodo ${monthKey}` : `Cerrar periodo ${monthKey}`,
            message: isClosed
                ? `¿Reabrir <strong>${monthKey}</strong>? Se volverán a permitir altas y cambios en viajes de ese mes.`
                : `¿Cerrar contablemente <strong>${monthKey}</strong>? Nadie podrá crear, editar ni eliminar viajes con fecha de ese mes hasta que lo reabras.`,
            confirmText: isClosed ? 'Reabrir mes' : 'Cerrar mes',
            danger: !isClosed,
            onConfirm: async () => {
                if (isClosed) await ApiClient.reopenPeriod(monthKey);
                else await ApiClient.closePeriod(monthKey);
                App.showToast(isClosed ? `Periodo ${monthKey} reabierto` : `Periodo ${monthKey} cerrado y protegido`, 'success');
                await this.loadReport();
            }
        });
    },

    async markWeekBatchPaid() {
        const unpaid = (this._currentApprovedTrips || []).filter(t => !t.paidAt);
        if (unpaid.length === 0) {
            App.showToast('Todos los viajes aprobados de esta semana ya están pagados.', 'info');
            return;
        }
        const total = unpaid.reduce((s, t) => s + TripDB.getReimbursement(t.price), 0);
        App.openPaymentModal({
            title: `Marcar ${unpaid.length} viaje(s) como Pagados`,
            summaryHtml: `
                <div>Lote semanal <strong>${TripDB.formatDateShort(this._currentRange.start)} — ${TripDB.formatDateShort(this._currentRange.end)}</strong></div>
                <div style="font-size:0.84rem;color:var(--text-secondary);margin-top:3px;">
                    ${unpaid.length} viaje(s) aprobados · Total a reembolsar: <strong>${TripDB.formatCurrency(total)}</strong>
                </div>
            `,
            onConfirm: async (ref) => {
                await TripDB.markTripsPaid(unpaid.map(t => t.id), ref);
                App.showToast(`Se marcaron ${unpaid.length} viajes como pagados y se notificó a los colaboradores.`, 'success');
                await this.loadReport();
            }
        });
    },

    csvSafe(val) {
        const s = String(val ?? '');
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
    },

    async exportSpeiLayout() {
        const rows = this._currentPayrollRows || [];
        if (rows.length === 0) {
            App.showToast('No hay viajes aprobados en esta semana para generar el layout SPEI.', 'error');
            return;
        }

        const workers = await WorkerDB.getAllWorkers();
        const workerById = new Map(workers.map(w => [w.workerId, w]));
        const { start, end } = this._currentRange;

        const speiRows = rows.map(r => {
            const w = workerById.get(r.workerId) || {};
            const clabe = (w.clabe || '').replace(/\D/g, '');
            const bank = w.clabeBank || (clabe.length === 18 ? TripDB.validateClabe(clabe).bank : '');
            return {
                workerDbId: w.id || null,
                workerId: r.workerId,
                name: r.name,
                clabe,
                bank,
                trips: r.approvedCount,
                amount: r.total,
                concept: `Reembolso EGS ${start} a ${end}`.slice(0, 40)
            };
        });

        this._lastSpeiRows = speiRows;
        const missingCount = speiRows.filter(r => r.clabe.length !== 18).length;
        const totalAmount = speiRows.reduce((s, r) => s + r.amount, 0);

        const body = `
            <p style="font-size:0.84rem;color:var(--text-secondary);margin:0 0 12px;">
                Consolidado listo para dispersar reembolsos por banca en línea (BBVA, Banorte, Santander, STP) — 1 transferencia por colaborador.
            </p>
            ${missingCount > 0 ? `
                <div class="clabe-warning-box" style="margin-bottom:12px;">
                    <strong>⚠ ${missingCount} colaborador(es) aún no tienen CLABE de 18 dígitos.</strong>
                    <span style="font-size:0.78rem;color:var(--text-secondary);">Puedes agregarla desde "+ Agregar CLABE" o pedirles que la capturen en su portal.</span>
                </div>
            ` : ''}
            <div class="table-wrapper" style="max-height:340px;overflow:auto;">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Colaborador</th>
                            <th>Banco</th>
                            <th>CLABE (18 dígitos)</th>
                            <th style="text-align:right;">Viajes</th>
                            <th style="text-align:right;">Monto MXN</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${speiRows.map(r => `
                            <tr>
                                <td>
                                    <div style="font-weight:600;">${TripDB.escapeHtml(r.name)}</div>
                                    <div style="font-size:0.72rem;color:var(--text-muted);">${TripDB.escapeHtml(r.workerId)}</div>
                                </td>
                                <td>${r.bank ? `<span class="meta-pill" style="padding:2px 8px;font-size:0.72rem;">${TripDB.escapeHtml(r.bank)}</span>` : '<span style="color:var(--text-muted);">—</span>'}</td>
                                <td class="tabular-nums" style="white-space:nowrap;">
                                    ${r.clabe.length === 18 ? `
                                        <code style="font-size:0.82rem;">${r.clabe}</code>
                                        <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px;font-size:0.7rem;margin-left:4px;"
                                            onclick="Reports.copySpeiText('${r.clabe}', 'CLABE de ${TripDB.escapeJsAttr(r.name)} copiada')">Copiar</button>
                                    ` : `
                                        <span style="color:var(--warning);font-size:0.78rem;">Falta CLABE</span>
                                        ${r.workerDbId ? `<button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px;font-size:0.7rem;margin-left:4px;" onclick="Profiles.showEditWorker(${r.workerDbId}, '${TripDB.escapeJsAttr(r.workerId)}')">+ Agregar</button>` : ''}
                                    `}
                                </td>
                                <td style="text-align:right;">${r.trips}</td>
                                <td style="text-align:right;white-space:nowrap;" class="tabular-nums">
                                    <strong>${TripDB.formatCurrency(r.amount)}</strong>
                                    <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 7px;font-size:0.7rem;margin-left:4px;"
                                        onclick="Reports.copySpeiText('${r.amount.toFixed(2)}', 'Monto ${r.amount.toFixed(2)} copiado')">$</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                    <tfoot>
                        <tr style="font-weight:700;background:var(--bg-table-head);">
                            <td colspan="3" style="text-align:right;">Total a Dispersar (${speiRows.length} beneficiarios):</td>
                            <td style="text-align:right;">${speiRows.reduce((s, r) => s + r.trips, 0)}</td>
                            <td style="text-align:right;color:var(--accent-text);">${TripDB.formatCurrency(totalAmount)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        `;

        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cerrar</button>
            <button type="button" class="btn btn-secondary" onclick="Reports.copySpeiTable()">Copiar tabla (Excel)</button>
            <button type="button" class="btn btn-primary" onclick="Reports.downloadSpeiCsv()">Descargar CSV SPEI</button>
        `;
        App.openModal(`Layout Bancario SPEI (${TripDB.formatDateShort(start)} — ${TripDB.formatDateShort(end)})`, body, footer);
    },

    async copySpeiText(text, toastMsg) {
        try {
            await navigator.clipboard.writeText(text);
            App.showToast(toastMsg || 'Copiado al portapapeles', 'success');
        } catch {
            App.showToast(text, 'info');
        }
    },

    async copySpeiTable() {
        const rows = this._lastSpeiRows || [];
        if (!rows.length) return;
        const lines = [
            ['Beneficiario', 'ID', 'Banco', 'CLABE', 'Viajes', 'Importe MXN', 'Concepto'].join('\t'),
            ...rows.map(r => [r.name, r.workerId, r.bank || '', r.clabe || 'SIN CLABE', r.trips, r.amount.toFixed(2), r.concept].join('\t'))
        ];
        await this.copySpeiText(lines.join('\n'), `Tabla SPEI copiada (${rows.length} beneficiarios) — pega en Excel con Ctrl+V`);
    },

    downloadSpeiCsv() {
        const rows = this._lastSpeiRows || [];
        if (!rows.length) return;
        const { start, end } = this._currentRange;
        const headers = ['Beneficiario', 'ID_Empleado', 'Banco', 'CLABE_18', 'Viajes', 'Importe_MXN', 'Concepto'];
        const csvLines = [
            headers.join(','),
            ...rows.map(r => [
                this.csvSafe(r.name),
                this.csvSafe(r.workerId),
                this.csvSafe(r.bank || ''),
                this.csvSafe(r.clabe || ''),
                r.trips,
                r.amount.toFixed(2),
                this.csvSafe(r.concept)
            ].join(','))
        ];
        const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `EGS_Layout_SPEI_${start}_a_${end}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        App.showToast('Layout SPEI (.csv) descargado', 'success');
    },

    async openAuditDossier() {
        if (!ApiClient.isEnabled()) return;
        const monthKey = (this._currentRange?.end || this._currentRange?.start || new Date().toISOString()).slice(0, 7);
        try {
            const d = await ApiClient.getAuditDossier(monthKey);
            const t = d.totals || {};
            const win = window.open('', '_blank');
            if (!win) { App.showToast('Permite ventanas emergentes para ver el expediente PDF', 'error'); return; }
            win.document.write(`
                <!DOCTYPE html>
                <html lang="es">
                    <head>
                        <meta charset="UTF-8">
                        <title>Expediente Mensual de Auditoría ${TripDB.escapeHtml(d.month)} — EGS</title>
                        <style>
                            * { box-sizing: border-box; }
                            body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; padding: 34px; max-width: 960px; margin: 0 auto; line-height: 1.45; }
                            .header { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0f172a; padding-bottom:14px; margin-bottom:20px; }
                            .kicker { font-size:11px; text-transform:uppercase; letter-spacing:0.08em; color:#b4822c; font-weight:700; }
                            h1 { margin:2px 0; font-size:21px; }
                            .pill { display:inline-block; padding:3px 10px; border-radius:99px; font-size:11px; font-weight:700; background:${d.period?.closed ? '#fef3c7' : '#dbeafe'}; color:${d.period?.closed ? '#92400e' : '#1e40af'}; }
                            .kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:20px; }
                            .kpi { border:1px solid #cbd5e1; border-radius:8px; padding:10px 12px; background:#f8fafc; }
                            .kpi-l { font-size:10px; text-transform:uppercase; color:#64748b; font-weight:700; }
                            .kpi-v { font-size:17px; font-weight:800; color:#0f172a; margin-top:2px; }
                            h2 { font-size:14px; text-transform:uppercase; letter-spacing:0.05em; color:#1e293b; margin:20px 0 8px; border-bottom:1px solid #e2e8f0; padding-bottom:4px; }
                            table { width:100%; border-collapse:collapse; font-size:12.5px; margin-bottom:14px; }
                            th, td { padding:7px 9px; border-bottom:1px solid #e2e8f0; text-align:left; }
                            th { background:#f1f5f9; font-size:11px; text-transform:uppercase; color:#475569; }
                            .num { text-align:right; font-variant-numeric:tabular-nums; }
                            .sigs { display:grid; grid-template-columns:1fr 1fr; gap:40px; margin-top:42px; }
                            .sig { border-top:1px solid #64748b; padding-top:6px; text-align:center; font-size:12px; color:#475569; }
                            @media print { body { padding: 16px; } }
                        </style>
                    </head>
                    <body>
                        <div class="header">
                            <div>
                                <div class="kicker">EGS · Gobernanza Financiera y Contabilidad</div>
                                <h1>Expediente Mensual de Auditoría — ${TripDB.escapeHtml(d.month)}</h1>
                                <div style="font-size:12px;color:#475569;">Emitido el ${TripDB.formatUploadDateTime(d.generatedAt)}</div>
                            </div>
                            <div style="text-align:right;">
                                <span class="pill">${d.period?.closed ? `Periodo Cerrado (${TripDB.escapeHtml(d.period.closedBy)})` : 'Periodo Abierto'}</span>
                            </div>
                        </div>

                        <div class="kpis">
                            <div class="kpi"><div class="kpi-l">Total Viajes</div><div class="kpi-v">${t.trips || 0} (${t.approved || 0} aprob.)</div></div>
                            <div class="kpi"><div class="kpi-l">Reportado Bruto</div><div class="kpi-v">${TripDB.formatCurrency(t.reported)}</div></div>
                            <div class="kpi"><div class="kpi-l">Reembolso Autorizado</div><div class="kpi-v">${TripDB.formatCurrency(t.approvedReimbursed)}</div></div>
                            <div class="kpi"><div class="kpi-l">Ahorro por Tope</div><div class="kpi-v">${TripDB.formatCurrency(t.exceedingCapSaved)}</div></div>
                        </div>

                        <h2>Consumo de Presupuesto por Sede</h2>
                        <table>
                            <thead><tr><th>Sede</th><th class="num">Presupuesto</th><th class="num">Ejercido</th><th class="num">Uso</th><th class="num">Proyección Mes</th><th>Estado</th></tr></thead>
                            <tbody>
                                ${(d.budget?.sedes || []).map(s => `
                                    <tr>
                                        <td><strong>${TripDB.escapeHtml(s.location)}</strong></td>
                                        <td class="num">${TripDB.formatCurrency(s.budget)}</td>
                                        <td class="num">${TripDB.formatCurrency(s.spent)}</td>
                                        <td class="num">${s.pct}%</td>
                                        <td class="num">${TripDB.formatCurrency(s.projected)}</td>
                                        <td>${s.level === 'critical' ? 'CRÍTICO (≥100%)' : s.level === 'warning' ? 'ALERTA (≥80%)' : 'Saludable'}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>

                        <h2>Desglose por Colaborador (${(d.workers || []).length})</h2>
                        <table>
                            <thead><tr><th>ID</th><th>Colaborador</th><th class="num">Viajes</th><th class="num">Reportado</th><th class="num">Reembolso</th></tr></thead>
                            <tbody>
                                ${(d.workers || []).map(w => `
                                    <tr>
                                        <td>${TripDB.escapeHtml(w.workerId)}</td>
                                        <td><strong>${TripDB.escapeHtml(w.name)}</strong></td>
                                        <td class="num">${w.trips}</td>
                                        <td class="num">${TripDB.formatCurrency(w.reported)}</td>
                                        <td class="num"><strong>${TripDB.formatCurrency(w.reimbursed)}</strong></td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>

                        <h2>Alertas de Política y Duplicados (${(d.flagged || []).length})</h2>
                        ${(d.flagged || []).length === 0 ? '<p style="font-size:12.5px;color:#475569;">Sin incidencias registradas en el mes.</p>' : `
                            <table>
                                <thead><tr><th>Viaje</th><th>Fecha</th><th>Colaborador</th><th class="num">Monto</th><th>Estado</th><th>Motivo / Regla</th></tr></thead>
                                <tbody>
                                    ${d.flagged.map(f => `
                                        <tr>
                                            <td>#${f.id}</td>
                                            <td>${TripDB.formatDateShort(f.date)}</td>
                                            <td>${TripDB.escapeHtml(f.workerName)}</td>
                                            <td class="num">${TripDB.formatCurrency(f.price)}</td>
                                            <td>${TripDB.escapeHtml(f.status)}</td>
                                            <td>${f.duplicateOfId ? `Duplicado #${f.duplicateOfId}. ` : ''}${(f.policyFlags || []).map(x => TripDB.escapeHtml(x.message)).join('; ')}</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        `}

                        <div class="sigs">
                            <div class="sig">Elaboró · Administración EGS</div>
                            <div class="sig">Vo.Bo. · Dirección Financiera / Contabilidad</div>
                        </div>
                    </body>
                </html>
            `);
            win.document.close();
            win.focus();
            setTimeout(() => win.print(), 350);
        } catch (err) {
            App.showToast(err.message || 'No se pudo generar el expediente', 'error');
        }
    },

    _whatIfTrips: [],

    renderWhatIfCard(allTrips) {
        const host = document.getElementById('whatif-simulator-card');
        if (!host) return;
        const active = (allTrips || []).filter(t => t.status !== 'rejected');
        this._whatIfTrips = active;
        const cap = SettingsDB.getReimbursementCap();
        const initCap = Math.min(200, Math.max(60, Math.round(cap || 120)));

        host.innerHTML = `
            <div class="card animate-in-delay-2">
                <div class="card-header">
                    <div>
                        <h2>Simulador CFO "¿Qué pasa si...?"</h2>
                        <div class="card-subtitle">Ajusta políticas en tiempo real sobre el histórico real para proyectar ahorro anual</div>
                    </div>
                    <button type="button" class="btn btn-primary btn-sm" id="whatif-apply-btn" onclick="Reports.applyWhatIfCap()">Aplicar este tope</button>
                </div>
                <div class="whatif-grid">
                    <div class="whatif-controls">
                        <div class="form-group">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <label class="form-label" for="whatif-cap">Tope máximo por viaje</label>
                                <strong class="tabular-nums" id="whatif-cap-val">${TripDB.formatCurrency(initCap)}</strong>
                            </div>
                            <input type="range" min="60" max="200" step="5" value="${initCap}" id="whatif-cap" class="whatif-slider" oninput="Reports.updateWhatIf()">
                        </div>
                        <div class="form-group" style="margin-top:12px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <label class="form-label" for="whatif-week">Máx. viajes / semana (0 = sin límite)</label>
                                <strong class="tabular-nums" id="whatif-week-val">Sin límite</strong>
                            </div>
                            <input type="range" min="0" max="15" step="1" value="0" id="whatif-week" class="whatif-slider" oninput="Reports.updateWhatIf()">
                        </div>
                        <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.84rem;margin-top:12px;cursor:pointer;">
                            <input type="checkbox" id="whatif-weekends" onchange="Reports.updateWhatIf()">
                            <span>Excluir viajes de fin de semana (sáb/dom)</span>
                        </label>
                    </div>
                    <div class="whatif-results" id="whatif-results-area"></div>
                </div>
            </div>
        `;
        this.updateWhatIf();
    },

    updateWhatIf() {
        const capSlider = document.getElementById('whatif-cap');
        const weekSlider = document.getElementById('whatif-week');
        const weekendCb = document.getElementById('whatif-weekends');
        const capValEl = document.getElementById('whatif-cap-val');
        const weekValEl = document.getElementById('whatif-week-val');
        const outEl = document.getElementById('whatif-results-area');
        if (!capSlider || !outEl) return;

        const simCap = Number(capSlider.value || 120);
        const maxWeek = Number(weekSlider?.value || 0);
        const dropWeekends = !!weekendCb?.checked;
        if (capValEl) capValEl.textContent = TripDB.formatCurrency(simCap);
        if (weekValEl) weekValEl.textContent = maxWeek > 0 ? `${maxWeek} viajes` : 'Sin límite';

        const rows = [...(this._whatIfTrips || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
        const currentCap = SettingsDB.getReimbursementCap();
        let currentTotal = 0;
        let simulatedTotal = 0;
        let impacted = 0;
        const wkCount = new Map();

        for (const r of rows) {
            const cur = currentCap > 0 ? Math.min(Number(r.price || 0), currentCap) : Number(r.price || 0);
            currentTotal += cur;
            let sim = simCap > 0 ? Math.min(Number(r.price || 0), simCap) : Number(r.price || 0);
            if (dropWeekends && r.date) {
                const dow = new Date(`${r.date}T12:00:00Z`).getUTCDay();
                if (dow === 0 || dow === 6) sim = 0;
            }
            if (maxWeek > 0 && sim > 0 && r.date) {
                const wk = TripDB.getWeekRange(r.date).start;
                const k = `${r.workerId}|${wk}`;
                const c = (wkCount.get(k) || 0) + 1;
                wkCount.set(k, c);
                if (c > maxWeek) sim = 0;
            }
            if (Math.abs(sim - cur) >= 0.01) impacted += 1;
            simulatedTotal += sim;
        }

        const diff = currentTotal - simulatedTotal;
        const pct = currentTotal > 0 ? (diff / currentTotal) * 100 : 0;
        let spanDays = 30;
        if (rows.length >= 2) {
            const t0 = Date.parse(`${rows[0].date}T12:00:00Z`);
            const t1 = Date.parse(`${rows[rows.length - 1].date}T12:00:00Z`);
            if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0) spanDays = Math.max(30, Math.round((t1 - t0) / 86400000) + 1);
        }
        const annualized = (diff / spanDays) * 365;

        outEl.innerHTML = `
            <div class="stats-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;">
                <div class="stat-card">
                    <div class="stat-label">Desembolso Simulado</div>
                    <div class="stat-value" style="font-size:1.35rem;">${TripDB.formatCurrency(simulatedTotal)}</div>
                    <div class="stat-sub"><span>Actual: ${TripDB.formatCurrency(currentTotal)}</span></div>
                </div>
                <div class="stat-card ${diff >= 0 ? 'success' : 'warning'}">
                    <div class="stat-label">${diff >= 0 ? 'Ahorro Proyectado' : 'Costo Adicional'}</div>
                    <div class="stat-value" style="font-size:1.35rem;">${TripDB.formatCurrency(Math.abs(diff))}</div>
                    <div class="stat-sub"><span>${pct >= 0 ? '-' : '+'}${Math.abs(pct).toFixed(1)}% · ${impacted} viajes</span></div>
                </div>
                <div class="stat-card accent" style="grid-column:1/-1;">
                    <div class="stat-label">Impacto Anualizado Estimado</div>
                    <div class="stat-value" style="font-size:1.35rem;">${diff >= 0 ? '+' : '-'}${TripDB.formatCurrency(Math.abs(annualized))} / año</div>
                    <div class="stat-sub"><span>Calculado sobre ${rows.length} viajes reales (${spanDays} días)</span></div>
                </div>
            </div>
        `;
    },

    applyWhatIfCap() {
        const simCap = Number(document.getElementById('whatif-cap')?.value || 120);
        App.confirmModal({
            title: 'Aplicar nuevo tope de reembolso',
            message: `¿Actualizar el tope corporativo vigente por viaje a <strong>${TripDB.formatCurrency(simCap)}</strong>? Aplicará a los nuevos viajes registrados.`,
            confirmText: 'Aplicar tope',
            onConfirm: async () => {
                await SettingsDB.setReimbursementCap(simCap);
                App.showToast(`Tope corporativo actualizado a ${TripDB.formatCurrency(simCap)}`, 'success');
                await this.render();
            }
        });
    }
};
