// ========== SETTINGS PAGE (Admin) ==========
const SettingsView = {
    async render() {
        const container = document.getElementById('page-settings');
        const currentCap = SettingsDB.getReimbursementCap();
        const currentTheme = ThemeManager.getTheme();
        const workersCount = (await WorkerDB.getAllWorkers()).length;
        const tripsCount = (await TripDB.getAllTrips()).length;
        let serverSettings = { geminiConfigured: false, geminiSource: 'none' };
        let twofaStatus = { enabled: false };
        let gov = { budgets: { Hermosillo: 15000, Chihuahua: 10000, Mexicali: 10000 }, policy: { maxTripsPerDay: 4, maxTripsPerWeek: 15, highAmountMultiplier: 1.5 } };
        if (ApiClient.isEnabled()) {
            try {
                const [sRes, tfaRes, govRes] = await Promise.all([
                    ApiClient.getSettings().catch(() => serverSettings),
                    ApiClient.get2FAStatus().catch(() => twofaStatus),
                    ApiClient.getGovernance().catch(() => gov)
                ]);
                serverSettings = sRes || serverSettings;
                twofaStatus = tfaRes || twofaStatus;
                gov = govRes || gov;
            } catch {}
        }

        const sampleTrip = 200;
        const sampleReimb = Math.min(sampleTrip, currentCap);
        const sampleSaved = Math.max(0, sampleTrip - sampleReimb);

        container.innerHTML = `
            <div class="page-header animate-in">
                <div class="page-header-left">
                    <h1>Ajustes Corporativos</h1>
                    <p>Políticas de reembolso, sincronización en la nube y preferencias visuales</p>
                </div>
                <div class="page-header-actions">
                    <span class="meta-pill">${workersCount} trabajadores · ${tripsCount} viajes locales</span>
                </div>
            </div>

            <div class="two-col-grid animate-in-delay-1">
                <!-- Reimbursement Cap Card -->
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Política de Tope de Reembolso</h2>
                            <div class="card-subtitle">Monto máximo autorizado por viaje individual</div>
                        </div>
                    </div>
                    <p style="margin-bottom: 18px; color: var(--text-secondary); font-size: 0.87rem;">
                        Si un colaborador registra un viaje cuyo costo supera este límite, el sistema ajustará automáticamente el monto autorizado al reembolso máximo configurado.
                    </p>

                    <div class="form-group" style="max-width: 280px;">
                        <label class="form-label" for="settings-cap">Reembolso máximo por viaje (MXN)</label>
                        <div style="display: flex; gap: 10px; align-items: center;">
                            <span style="font-size: 1.15rem; font-weight: 700; color: var(--text-secondary);">$</span>
                            <input class="form-input tabular-nums" type="number" id="settings-cap" step="1" min="0" value="${currentCap}" style="font-size: 1.1rem; font-weight: 700;" oninput="SettingsView.updatePreview()">
                        </div>
                    </div>

                    <div id="cap-preview-box" style="margin-top: 16px; padding: 12px 14px; border-radius: var(--radius-sm); background: var(--bg-primary); border: 1px solid var(--border); font-size: 0.82rem; color: var(--text-secondary);">
                        Ejemplo con viaje de <strong>${TripDB.formatCurrency(sampleTrip)}</strong>: reembolso autorizado de <strong style="color: var(--accent-text);">${TripDB.formatCurrency(sampleReimb)}</strong> (excedente no reembolsado: <strong>${TripDB.formatCurrency(sampleSaved)}</strong>).
                    </div>

                    <div class="btn-group" style="margin-top: 20px;">
                        <button class="btn btn-primary" onclick="SettingsView.saveCap()">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                            Guardar Política
                        </button>
                    </div>
                </div>

                <!-- Theme & Appearance Card -->
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2>Apariencia de la Plataforma</h2>
                            <div class="card-subtitle">Selecciona el modo de visualización preferido</div>
                        </div>
                    </div>
                    <p style="margin-bottom: 18px; color: var(--text-secondary); font-size: 0.87rem;">
                        Puedes alternar en cualquier momento entre el modo oscuro ejecutivo y el modo claro corporativo desde aquí o desde la barra lateral.
                    </p>
                    <div class="theme-choice-grid">
                        <button class="theme-choice ${currentTheme === 'dark' ? 'active' : ''}" onclick="ThemeManager.apply('dark')">
                            <span class="theme-swatch dark"></span>
                            <div>
                                <div style="font-weight: 700; font-size: 0.9rem;">Oscuro Ejecutivo</div>
                                <div style="font-size: 0.76rem; color: var(--text-muted);">Slate sobrio de alto contraste</div>
                            </div>
                        </button>
                        <button class="theme-choice ${currentTheme === 'light' ? 'active' : ''}" onclick="ThemeManager.apply('light')">
                            <span class="theme-swatch light"></span>
                            <div>
                                <div style="font-weight: 700; font-size: 0.9rem;">Claro Corporativo</div>
                                <div style="font-size: 0.76rem; color: var(--text-muted);">Limpio e ideal para oficina</div>
                            </div>
                        </button>
                    </div>
                </div>
            </div>

            ${ApiClient.isEnabled() ? `
                <!-- 2FA TOTP & CFO Governance Grid -->
                <div class="two-col-grid animate-in-delay-2" style="margin-top: 20px;">
                    <!-- 2FA Card -->
                    <div class="card">
                        <div class="card-header">
                            <div>
                                <h2>Seguridad 2FA (TOTP) — Administrador</h2>
                                <div class="card-subtitle">Segundo factor con Google / Microsoft Authenticator</div>
                            </div>
                            <span class="meta-pill" style="${twofaStatus.enabled ? 'border-color:var(--success);color:var(--success);' : ''}">
                                ${twofaStatus.enabled ? '✓ 2FA Activo' : 'Desactivado'}
                            </span>
                        </div>
                        <p style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:16px;">
                            ${twofaStatus.enabled
                                ? 'Tu cuenta de administrador está protegida con códigos TOTP de 6 dígitos en cada inicio de sesión.'
                                : 'Activa un código temporal de 6 dígitos para blindar el acceso administrativo y financiero.'}
                        </p>
                        <div id="totp-setup-area">
                            ${twofaStatus.enabled
                                ? `<button class="btn btn-ghost-danger btn-sm" onclick="SettingsView.promptDisable2FA()">Desactivar 2FA</button>`
                                : `<button class="btn btn-primary btn-sm" onclick="SettingsView.start2FASetup()">Configurar 2FA (TOTP)</button>`}
                        </div>
                    </div>

                    <!-- CFO Governance Card -->
                    <div class="card">
                        <div class="card-header">
                            <div>
                                <h2>Gobernanza Financiera (Presupuestos y Políticas)</h2>
                                <div class="card-subtitle">Topes mensuales por sede y detección automática de anomalías</div>
                            </div>
                        </div>
                        <form onsubmit="SettingsView.saveGovernance(event)">
                            <div class="form-grid" style="grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px;">
                                ${Object.entries(gov.budgets || {}).map(([loc, amt]) => `
                                    <div class="form-group">
                                        <label class="form-label" style="font-size:0.74rem;">Presupuesto ${TripDB.escapeHtml(loc)}</label>
                                        <input type="number" min="0" step="100" class="form-input tabular-nums gov-budget-input" data-loc="${TripDB.escapeHtml(loc)}" value="${Number(amt || 0)}">
                                    </div>
                                `).join('')}
                            </div>
                            <div class="form-grid" style="grid-template-columns: repeat(3, 1fr); gap: 10px;">
                                <div class="form-group">
                                    <label class="form-label" style="font-size:0.74rem;">Máx. viajes / día</label>
                                    <input type="number" min="1" max="50" id="gov-max-day" class="form-input tabular-nums" value="${Number(gov.policy?.maxTripsPerDay || 4)}">
                                </div>
                                <div class="form-group">
                                    <label class="form-label" style="font-size:0.74rem;">Máx. viajes / sem.</label>
                                    <input type="number" min="1" max="200" id="gov-max-week" class="form-input tabular-nums" value="${Number(gov.policy?.maxTripsPerWeek || 15)}">
                                </div>
                                <div class="form-group">
                                    <label class="form-label" style="font-size:0.74rem;">Alerta monto (× tope)</label>
                                    <input type="number" min="1" max="20" step="0.1" id="gov-high-mult" class="form-input tabular-nums" value="${Number(gov.policy?.highAmountMultiplier || 1.5)}">
                                </div>
                            </div>
                            <div class="greenlane-config-row">
                                <label style="display:flex;align-items:center;gap:8px;font-size:0.84rem;font-weight:600;cursor:pointer;">
                                    <input type="checkbox" id="gov-auto-approve" ${gov.policy?.autoApproveEnabled ? 'checked' : ''}>
                                    <span>⚡ Auto-aprobar Carril Verde (Green Lane)</span>
                                </label>
                                <div style="display:flex;align-items:center;gap:8px;">
                                    <label for="gov-min-score" style="font-size:0.76rem;color:var(--text-muted);">Score mínimo:</label>
                                    <input type="number" min="70" max="100" id="gov-min-score" class="form-input tabular-nums" style="width:76px;" value="${Number(gov.policy?.autoApproveMinScore || 90)}">
                                </div>
                            </div>
                            <div class="btn-group" style="margin-top:14px;">
                                <button type="submit" class="btn btn-primary btn-sm">Guardar Gobernanza</button>
                            </div>
                        </form>
                    </div>
                </div>

                <!-- Receipt AI Scanner & 3-Layer Anti-Duplicate Card -->
                <div class="card animate-in-delay-2" style="margin-top: 20px;">
                    <div class="card-header">
                        <div>
                            <h2>Escáner Inteligente de Tickets (Uber / DiDi / inDrive) y Anti-Duplicados</h2>
                            <div class="card-subtitle">Autocompletado automático de recibos y detección anti-fraude de 3 capas</div>
                        </div>
                        <span class="meta-pill" style="${serverSettings.geminiConfigured ? 'border-color:var(--success);color:var(--success);' : ''}">
                            ${serverSettings.geminiConfigured ? '✨ IA Gemini Vision Activa' : '⚙ Modo OCR Local (Sin API)'}
                        </span>
                    </div>
                    <div class="health-friction-strip" style="margin-bottom:14px;">
                        <span><strong>Capa 1:</strong> Hash exacto SHA-256 (archivo/PDF)</span>
                        <span><strong>Capa 2:</strong> Huella visual perceptual dHash 64-bit (atrapa recortes y reenvíos)</span>
                        <span><strong>Capa 3:</strong> Folio de recibo + monto/fecha/servicio</span>
                    </div>
                    <div class="form-group">
                        <label class="form-label" for="gemini-api-key-input">Clave API de Google Gemini (Opcional · aumenta precisión de lectura al ~98%)</label>
                        <div class="config-row">
                            <input class="form-input" type="password" id="gemini-api-key-input" autocomplete="off"
                                placeholder="${serverSettings.geminiConfigured ? '•••••••••••••••••••••••• (clave cifrada guardada)' : 'AIzaSy... (obtén una gratis en aistudio.google.com)'}">
                            <button class="btn btn-primary btn-sm" onclick="SettingsView.saveGeminiKey()">Guardar clave</button>
                            ${serverSettings.geminiConfigured && serverSettings.geminiSource === 'db' ? `<button class="btn btn-ghost-danger btn-sm" onclick="SettingsView.clearGeminiKey()">Quitar</button>` : ''}
                        </div>
                        <small style="color:var(--text-muted);font-size:0.75rem;display:block;margin-top:6px;">
                            La clave se almacena cifrada con AES-256-GCM en el servidor. Sin clave, la plataforma usa automáticamente lectura de texto en PDFs y OCR local en navegador.
                        </small>
                    </div>
                </div>
            ` : ''}

            <!-- Google Sheets Sync Card (Moved from Dashboard) -->
            <div class="card animate-in-delay-2" style="margin-top: 20px;">
                <div class="card-header">
                    <div>
                        <h2>Sincronización con Google Sheets</h2>
                        <div class="card-subtitle">Respaldo y sincronización multi-dispositivo mediante Google Apps Script</div>
                    </div>
                    <span class="meta-pill">
                        <span class="sync-dot ${SheetsAPI.isConfigured() ? (SheetsAPI.isConnected() ? 'online' : 'offline') : 'offline'}"></span>
                        ${SheetsAPI.isConfigured() ? (SheetsAPI.isConnected() ? 'Conectado' : 'Configurado') : 'Solo Local'}
                    </span>
                </div>

                <div class="form-group">
                    <label class="form-label" for="sheets-url-input">URL de Web App (Google Apps Script)</label>
                    <div class="config-row">
                        <input class="form-input" type="url" id="sheets-url-input" placeholder="https://script.google.com/macros/s/.../exec" value="${TripDB.escapeHtml(SheetsAPI.url)}">
                        <button class="btn btn-primary btn-sm" onclick="SettingsView.connectSheets()">Probar y Conectar</button>
                        <button class="btn btn-secondary btn-sm" onclick="SettingsView.syncNow()">Sincronizar Ahora</button>
                        ${SheetsAPI.isConfigured() ? `<button class="btn btn-ghost-danger btn-sm" onclick="SettingsView.disconnectSheets()">Desconectar</button>` : ''}
                    </div>
                </div>

                <div class="config-status" id="sheets-config-status">
                    ${SheetsAPI.isConfigured()
                        ? (SheetsAPI.isConnected() ? 'Conectado a Google Sheets y listo para sincronizar.' : 'URL guardada. Pulsa "Sincronizar Ahora" para actualizar datos.')
                        : 'Sin URL configurada. Todos los registros se guardan de forma segura en este navegador.'}
                </div>
            </div>

            ${ApiClient.isEnabled() ? `
                <!-- HEART Platform Health Panel -->
                <div class="card animate-in-delay-2" style="margin-top: 20px;" id="heart-health-card">
                    <div class="card-header">
                        <div>
                            <h2>Salud de la Plataforma (Métricas HEART)</h2>
                            <div class="card-subtitle">Velocidad operativa, calidad de comprobantes, adopción y reportes de usuarios</div>
                        </div>
                        <button class="btn btn-secondary btn-sm" onclick="SettingsView.loadHealthAndAudit()">Actualizar</button>
                    </div>
                    <div id="heart-health-body" style="color:var(--text-muted);font-size:0.86rem;">Cargando métricas...</div>
                </div>

                <!-- Audit Log & Backup Card -->
                <div class="card animate-in-delay-2" style="margin-top: 20px;">
                    <div class="card-header">
                        <div>
                            <h2>Bitácora de Auditoría y Respaldo</h2>
                            <div class="card-subtitle">Historial de acciones críticas y descarga de respaldo completo</div>
                        </div>
                        <button class="btn btn-primary btn-sm" onclick="SettingsView.downloadBackup()">Descargar Respaldo (.json)</button>
                    </div>
                    <div id="audit-log-body" style="color:var(--text-muted);font-size:0.86rem;">Cargando bitácora...</div>
                </div>
            ` : ''}
        `;

        if (ApiClient.isEnabled()) {
            this.loadHealthAndAudit();
        }
    },

    async loadHealthAndAudit() {
        const healthEl = document.getElementById('heart-health-body');
        const auditEl = document.getElementById('audit-log-body');
        try {
            const [m, fbRes, errRes, auditRes] = await Promise.all([
                ApiClient.getHealthMetrics(),
                ApiClient.getFeedbackReports().catch(() => ({ reports: [] })),
                ApiClient.getClientErrors().catch(() => ({ errors: [] })),
                ApiClient.getAuditLog({ limit: 25 }).catch(() => ({ logs: [] }))
            ]);

            if (healthEl && m) {
                const reports = fbRes.reports || [];
                const clientErrors = errRes.errors || [];
                const ns = m.northStar || {};
                const sp = m.speeds || {};
                const ql = m.quality || {};
                const ad = m.adoption || {};
                const fr = m.friction || {};
                const topReasons = (ql.topRejectionReasons || [])
                    .map(r => `${TripDB.escapeHtml(r.reason)} (${r.count})`)
                    .join(' · ') || 'Sin rechazos registrados';

                healthEl.innerHTML = `
                    <div class="stats-grid" style="margin-bottom:14px;">
                        <div class="stat-card accent">
                            <div class="stat-label">North Star (Gasto → Pago)</div>
                            <div class="stat-value">${ns.avgDaysExpenseToPaid !== null && ns.avgDaysExpenseToPaid !== undefined ? `${ns.avgDaysExpenseToPaid}d` : '—'}</div>
                            <div class="stat-sub"><span>${ns.paidSampleSize || 0} viajes pagados</span></div>
                        </div>
                        <div class="stat-card">
                            <div class="stat-label">Velocidad Revisión</div>
                            <div class="stat-value">${sp.avgHoursToReview !== null && sp.avgHoursToReview !== undefined ? `${sp.avgHoursToReview}h` : '—'}</div>
                            <div class="stat-sub"><span>Promedio aprobación/rechazo</span></div>
                        </div>
                        <div class="stat-card ${(ql.rejectionRatePct || 0) > 15 ? 'warning' : 'success'}">
                            <div class="stat-label">Tasa de Rechazo</div>
                            <div class="stat-value">${ql.rejectionRatePct ?? 0}%</div>
                            <div class="stat-sub"><span>${ql.rejectedCount || 0} de ${ql.totalTrips || 0} viajes</span></div>
                        </div>
                        <div class="stat-card">
                            <div class="stat-label">Adopción / CLABE</div>
                            <div class="stat-value">${ad.submitting30d || 0}/${ad.activeWorkers || 0}</div>
                            <div class="stat-sub"><span>CLABE lista: ${ad.withClabe || 0}/${ad.activeWorkers || 0}</span></div>
                        </div>
                    </div>

                    <div class="health-friction-strip">
                        <span><strong>Touchless (Carril Verde):</strong> ${m.touchless?.touchlessRatePct ?? 0}% (${m.touchless?.autoApprovedCount || 0} auto)</span>
                        <span><strong>Deducibilidad SAT (CFDI):</strong> ${m.touchless?.deductibilityPct ?? 0}% (${m.touchless?.cfdiVerifiedCount || 0})</span>
                        <span><strong>Web Vitals:</strong> LCP ${App._vitals?.lcp ? `${App._vitals.lcp}ms` : '—'} · CLS ${App._vitals?.cls ?? 0} · INP ${App._vitals?.inp ? `${App._vitals.inp}ms` : '—'}</span>
                        <span><strong>Motivos de rechazo:</strong> ${topReasons}</span>
                        <span><strong>Reportes abiertos:</strong> ${fr.openFeedbackCount || 0}</span>
                        <span><strong>Errores JS (7d):</strong> ${fr.clientErrors7d || 0}</span>
                        <span><strong>Logins fallidos (30d):</strong> ${fr.loginFailed30d || 0}</span>
                    </div>

                    <div style="margin-top:16px;">
                        <h3 style="font-size:0.9rem;font-weight:700;margin-bottom:8px;">Buzón de Reportes de Usuarios (${reports.length})</h3>
                        ${reports.length === 0 ? '<p style="font-size:0.82rem;color:var(--text-muted);">No hay reportes ni sugerencias enviadas aún.</p>' : `
                            <div class="feedback-list">
                                ${reports.slice(0, 12).map(r => `
                                    <div class="feedback-item ${r.status === 'resolved' ? 'resolved' : ''}">
                                        <div style="flex:1;min-width:0;">
                                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                                                <span class="feedback-cat-badge cat-${TripDB.escapeHtml(r.category || 'bug')}">${TripDB.escapeHtml(r.category || 'bug')}</span>
                                                <strong style="font-size:0.85rem;">${TripDB.escapeHtml(r.userName || r.actorName || 'Usuario')}</strong>
                                                <span style="font-size:0.74rem;color:var(--text-muted);">${TripDB.formatUploadDateTime(r.createdAt)}</span>
                                            </div>
                                            <div style="font-size:0.84rem;color:var(--text-secondary);">${TripDB.escapeHtml(r.message)}</div>
                                        </div>
                                        ${r.status !== 'resolved'
                                            ? `<button class="btn btn-secondary btn-sm" onclick="SettingsView.resolveFeedback(${r.id})">Marcar resuelto</button>`
                                            : `<span class="status-badge approved">Resuelto</span>`}
                                    </div>
                                `).join('')}
                            </div>
                        `}
                    </div>

                    ${clientErrors.length > 0 ? `
                        <details style="margin-top:14px;">
                            <summary style="cursor:pointer;font-size:0.82rem;color:var(--text-secondary);font-weight:600;">
                                Ver últimos errores JS del navegador (${clientErrors.length})
                            </summary>
                            <div style="margin-top:8px;max-height:200px;overflow:auto;font-size:0.76rem;font-family:monospace;background:var(--bg-primary);padding:10px;border-radius:var(--radius-sm);border:1px solid var(--border);">
                                ${clientErrors.slice(0, 15).map(e => `
                                    <div style="padding:4px 0;border-bottom:1px solid var(--border);">
                                        <strong>[${TripDB.formatUploadDateTime(e.createdAt)}]</strong> ${TripDB.escapeHtml(e.message)} <span style="color:var(--text-muted);">(${TripDB.escapeHtml(e.page || e.source || '')})</span>
                                    </div>
                                `).join('')}
                            </div>
                        </details>
                    ` : ''}
                `;
            }

            if (auditEl) {
                const logs = auditRes.entries || auditRes.logs || [];
                if (logs.length === 0) {
                    auditEl.innerHTML = '<p style="font-size:0.82rem;color:var(--text-muted);">Sin eventos registrados en la bitácora.</p>';
                } else {
                    auditEl.innerHTML = `
                        <div class="table-wrapper" style="max-height:260px;overflow:auto;">
                            <table class="data-table">
                                <thead><tr><th>Fecha</th><th>Actor</th><th>Acción</th><th>Detalle</th></tr></thead>
                                <tbody>
                                    ${logs.map(l => `
                                        <tr>
                                            <td style="white-space:nowrap;font-size:0.76rem;">${TripDB.formatUploadDateTime(l.at || l.createdAt)}</td>
                                            <td style="font-size:0.8rem;"><strong>${TripDB.escapeHtml(l.actor || l.actorName || l.role || '')}</strong></td>
                                            <td><code style="font-size:0.74rem;">${TripDB.escapeHtml(l.action)}</code></td>
                                            <td style="font-size:0.78rem;color:var(--text-secondary);">${TripDB.escapeHtml(l.detail || l.details || '')}</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    `;
                }
            }
        } catch (err) {
            if (healthEl) healthEl.textContent = `Error al cargar métricas: ${err.message}`;
        }
    },

    async resolveFeedback(id) {
        try {
            await ApiClient.updateFeedbackStatus(id, 'resolved');
            App.showToast('Reporte marcado como resuelto', 'success');
            await this.loadHealthAndAudit();
        } catch (err) {
            App.showToast(err.message || 'Error al actualizar reporte', 'error');
        }
    },

    async downloadBackup() {
        try {
            const blob = await ApiClient.downloadBackup();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `EGS_Respaldo_${TripDB.localDateStr()}.json`;
            a.click();
            URL.revokeObjectURL(url);
            App.showToast('Respaldo descargado correctamente', 'success');
        } catch (err) {
            App.showToast(err.message || 'No se pudo descargar el respaldo', 'error');
        }
    },

    updatePreview() {
        const val = Number(document.getElementById('settings-cap').value);
        const box = document.getElementById('cap-preview-box');
        if (!box || isNaN(val) || val < 0) return;
        const sample = 200;
        const reimb = Math.min(sample, val);
        const saved = Math.max(0, sample - reimb);
        box.innerHTML = `Ejemplo con viaje de <strong>${TripDB.formatCurrency(sample)}</strong>: reembolso autorizado de <strong style="color: var(--accent-text);">${TripDB.formatCurrency(reimb)}</strong> (excedente no reembolsado: <strong>${TripDB.formatCurrency(saved)}</strong>).`;
    },

    async saveCap() {
        const input = document.getElementById('settings-cap');
        const newCap = Number(input.value);
        if (isNaN(newCap) || newCap < 0) {
            App.showToast('Ingresa un monto válido', 'error');
            return;
        }
        try {
            await SettingsDB.saveReimbursementCap(newCap);
            App.showToast(`Tope de reembolso actualizado a ${TripDB.formatCurrency(newCap)}`, 'success');
            this.render();
        } catch (err) {
            App.showToast(err.message || 'Error al guardar política', 'error');
        }
    },

    async start2FASetup() {
        const host = document.getElementById('totp-setup-area');
        if (!host) return;
        try {
            const data = await ApiClient.setup2FA();
            const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=176x176&data=${encodeURIComponent(data.otpauthUri)}`;
            host.innerHTML = `
                <div class="totp-qr-wrap">
                    <img src="${qrUrl}" alt="Código QR 2FA" width="160" height="160" style="border-radius:10px;background:#fff;padding:6px;">
                    <div style="flex:1;min-width:200px;">
                        <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:6px;">
                            1. Escanea este QR en Google/Microsoft Authenticator o ingresa la clave manual:
                        </div>
                        <code style="display:inline-block;padding:5px 9px;border-radius:6px;background:var(--bg-primary);border:1px solid var(--border);font-size:0.78rem;word-break:break-all;">${TripDB.escapeHtml(data.secret)}</code>
                        <div style="display:flex;gap:8px;margin-top:10px;align-items:center;">
                            <input type="text" id="totp-confirm-code" class="form-input tabular-nums" maxlength="6" inputmode="numeric" placeholder="Código 6 dígitos" style="max-width:160px;text-align:center;font-weight:700;">
                            <button type="button" class="btn btn-primary btn-sm" onclick="SettingsView.confirmEnable2FA()">Activar 2FA</button>
                            <button type="button" class="btn btn-secondary btn-sm" onclick="SettingsView.render()">Cancelar</button>
                        </div>
                    </div>
                </div>
            `;
            document.getElementById('totp-confirm-code')?.focus();
        } catch (err) {
            App.showToast(err.message || 'No se pudo iniciar la configuración 2FA', 'error');
        }
    },

    async confirmEnable2FA() {
        const code = (document.getElementById('totp-confirm-code')?.value || '').trim();
        if (!code) { App.showToast('Ingresa el código de 6 dígitos', 'error'); return; }
        try {
            await ApiClient.enable2FA(code);
            App.showToast('Autenticación 2FA activada correctamente', 'success');
            await this.render();
        } catch (err) {
            App.showToast(err.message || 'Código incorrecto', 'error');
        }
    },

    promptDisable2FA() {
        const body = `
            <div class="form-group">
                <label class="form-label">Código TOTP actual (6 dígitos)</label>
                <input type="text" id="totp-disable-code" class="form-input tabular-nums" maxlength="6" inputmode="numeric" placeholder="000000" style="text-align:center;font-size:1.2rem;font-weight:700;">
                <small style="color:var(--text-muted);font-size:0.76rem;">Ingresa tu código actual de la app autenticadora para desactivar el 2FA.</small>
            </div>
        `;
        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
            <button type="button" class="btn btn-danger" id="totp-disable-confirm">Desactivar 2FA</button>
        `;
        App.openModal('Desactivar 2FA TOTP', body, footer);
        document.getElementById('totp-disable-code')?.focus();
        document.getElementById('totp-disable-confirm')?.addEventListener('click', async () => {
            const code = (document.getElementById('totp-disable-code')?.value || '').trim();
            try {
                await ApiClient.disable2FA(code);
                App.closeModal();
                App.showToast('2FA desactivado', 'info');
                await this.render();
            } catch (err) {
                App.showToast(err.message || 'Código incorrecto', 'error');
            }
        });
    },

    async saveGovernance(e) {
        e.preventDefault();
        const budgets = {};
        document.querySelectorAll('.gov-budget-input').forEach(inp => {
            const loc = inp.dataset.loc;
            if (loc) budgets[loc] = Number(inp.value || 0);
        });
        const policy = {
            maxTripsPerDay: Number(document.getElementById('gov-max-day')?.value || 4),
            maxTripsPerWeek: Number(document.getElementById('gov-max-week')?.value || 15),
            highAmountMultiplier: Number(document.getElementById('gov-high-mult')?.value || 1.5),
            autoApproveEnabled: !!document.getElementById('gov-auto-approve')?.checked,
            autoApproveMinScore: Number(document.getElementById('gov-min-score')?.value || 90)
        };
        try {
            await ApiClient.updateGovernance({ budgets, policy });
            App.showToast('Presupuestos y políticas actualizados', 'success');
            await this.render();
        } catch (err) {
            App.showToast(err.message || 'No se pudo guardar la gobernanza', 'error');
        }
    },

    async saveGeminiKey() {
        const input = document.getElementById('gemini-api-key-input');
        const key = (input?.value || '').trim();
        if (!key) {
            App.showToast('Pega tu clave API de Gemini primero', 'error');
            return;
        }
        try {
            await ApiClient.updateSettings({ geminiApiKey: key });
            App.showToast('Clave Gemini Vision guardada y cifrada (AES-256)', 'success');
            await this.render();
        } catch (err) {
            App.showToast(err.message || 'No se pudo guardar la clave', 'error');
        }
    },

    async clearGeminiKey() {
        App.confirmModal({
            title: 'Quitar clave de Gemini Vision',
            message: 'La plataforma volverá al modo OCR local automático (gratuito, sin API externa). ¿Continuar?',
            confirmText: 'Quitar clave',
            danger: true,
            onConfirm: async () => {
                await ApiClient.updateSettings({ geminiApiKey: '' });
                App.showToast('Clave eliminada · modo OCR local activo', 'info');
                await this.render();
            }
        });
    },

    async connectSheets() {
        const url = document.getElementById('sheets-url-input').value.trim();
        const statusEl = document.getElementById('sheets-config-status');
        if (!url) {
            statusEl.textContent = 'Ingresa una URL válida de Apps Script.';
            App.showToast('Ingresa una URL válida', 'error');
            return;
        }
        SheetsAPI.url = url;
        statusEl.textContent = 'Probando conexión con Google Sheets...';
        const ok = await SheetsAPI.testConnection();
        if (ok) {
            statusEl.textContent = 'Conectado exitosamente a Google Sheets.';
            SheetsAPI.updateIndicator();
            App.showToast('Conectado a Google Sheets', 'success');
            this.render();
        } else {
            statusEl.textContent = 'No se pudo conectar. Verifica la URL y permisos de acceso del Web App.';
            App.showToast('Error al conectar con Google Sheets', 'error');
        }
    },

    async syncNow() {
        const statusEl = document.getElementById('sheets-config-status');
        if (!SheetsAPI.isConfigured()) {
            statusEl.textContent = 'Primero guarda una URL de Apps Script.';
            App.showToast('Configura primero la URL', 'error');
            return;
        }
        statusEl.textContent = 'Sincronizando trabajadores y viajes...';
        const ok = await SheetsAPI.fullSync();
        if (ok) {
            statusEl.textContent = 'Sincronización completada correctamente.';
            App.showToast('Datos sincronizados', 'success');
            this.render();
        } else {
            statusEl.textContent = 'Error durante la sincronización.';
            App.showToast('Error al sincronizar', 'error');
        }
    },

    disconnectSheets() {
        SheetsAPI.url = '';
        SheetsAPI._connected = false;
        SheetsAPI.updateIndicator();
        App.showToast('Desconectado de Google Sheets (modo local)', 'info');
        this.render();
    }
};
