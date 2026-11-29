// ========== THEME MANAGER ==========
const ThemeManager = {
    getTheme() {
        return localStorage.getItem('tt_theme') || 'dark';
    },

    apply(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('tt_theme', theme);

        // Update meta theme-color
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
            metaTheme.setAttribute('content', theme === 'dark' ? '#090d16' : '#f8fafc');
        }

        const sunIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
        const moonIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

        document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
            const iconEl = btn.querySelector('.theme-icon');
            const labelEl = btn.querySelector('.theme-label');
            if (iconEl) iconEl.innerHTML = theme === 'dark' ? sunIcon : moonIcon;
            if (labelEl) labelEl.textContent = theme === 'dark' ? 'Modo Claro' : 'Modo Oscuro';
        });

        // Re-render charts if dashboard is currently active so colors match theme
        if (App.currentPage === 'dashboard' && typeof Dashboard !== 'undefined') {
            TripDB.getAllTrips().then(trips => {
                const active = trips.filter(t => t.status !== 'rejected');
                Dashboard.renderChart(active);
                Dashboard.renderWeekdayChart(Dashboard.computeWeekdayStats(active));
            });
        }
        // Sync settings theme cards if settings page is active
        if (App.currentPage === 'settings' && typeof SettingsView !== 'undefined') {
            SettingsView.render();
        }
    },

    toggle() {
        const next = this.getTheme() === 'dark' ? 'light' : 'dark';
        this.apply(next);
    }
};

// ========== APP — ROUTING & NAVIGATION ==========
const App = {
    currentPage: null,
    _notifTimer: null,
    _notifStream: null,
    _notifReconnectTimer: null,
    _adminStream: null,
    _adminReconnectTimer: null,
    _lastUnreadCount: 0,
    _syncInterval: null,
    _errorCount: 0,

    async init() {
        ThemeManager.apply(ThemeManager.getTheme());
        this.setupModal();
        this.initErrorTelemetry();

        // Detect live EGS Node.js backend first
        const backendOnline = await ApiClient.detect();

        if (!backendOnline) {
            // Load offline demo data only when running without backend
            await DemoData.load();
        }

        this.updateBackendIndicator();

        // Auto-sync offline queue when connectivity returns
        window.addEventListener('online', () => this.triggerOfflineSync(true));
        if (this._syncInterval) clearInterval(this._syncInterval);
        this._syncInterval = setInterval(() => this.triggerOfflineSync(false), 5 * 60 * 1000);

        if (Session.isLoggedIn()) {
            await SettingsDB.syncFromServer();
            this.onLogin();
        } else {
            this.showLogin();
        }
    },

    initErrorTelemetry() {
        if (this._telemetryReady) return;
        this._telemetryReady = true;
        const report = (message, stack, source) => {
            if (this._errorCount >= 5) return;
            if (!ApiClient.isEnabled() || !ApiClient.getToken()) return;
            this._errorCount++;
            ApiClient.reportClientError({
                message: String(message || 'Error desconocido').slice(0, 400),
                stack: String(stack || '').slice(0, 1500),
                source: String(source || '').slice(0, 180),
                page: this.currentPage || ''
            }).catch(() => {});
        };
        window.addEventListener('error', (ev) => {
            report(ev.message, ev.error?.stack || `${ev.filename || ''}:${ev.lineno || 0}`, 'window.onerror');
        });
        window.addEventListener('unhandledrejection', (ev) => {
            const reason = ev.reason;
            report(reason?.message || String(reason || 'Unhandled rejection'), reason?.stack || '', 'unhandledrejection');
        });
    },

    async triggerOfflineSync(showBannerToast = false) {
        if (!Session.isLoggedIn() || !ApiClient.isEnabled()) return;
        const res = await TripDB.syncOfflineQueue();
        if (res.synced > 0) {
            this.showToast(`Se sincronizaron ${res.synced} viaje(s) guardados sin conexión.`, 'success');
            if (this.currentPage === 'worker-trips' && typeof WorkerView !== 'undefined') WorkerView.renderMyTrips();
            if (this.currentPage === 'worker-dashboard' && typeof WorkerView !== 'undefined') WorkerView.renderDashboard();
            if (this.currentPage === 'trips' && typeof TripList !== 'undefined') TripList.render();
            if (this.currentPage === 'dashboard' && typeof Dashboard !== 'undefined') Dashboard.render();
        } else if (showBannerToast && res.remaining > 0) {
            this.showToast(`Quedan ${res.remaining} viaje(s) pendientes de sincronizar.`, 'info');
        }
    },

    updateBackendIndicator() {
        if (ApiClient.isEnabled()) {
            document.querySelectorAll('.sync-indicator').forEach(el => {
                el.innerHTML = '<span class="sync-dot online"></span> API Corporativa activa';
            });
        } else {
            SheetsAPI.updateIndicator();
        }
    },

    showLogin() {
        document.getElementById('login-screen').classList.remove('hidden');
        document.getElementById('login-screen').style.display = '';
        document.getElementById('main-content').style.display = 'none';
        document.getElementById('mobile-header').style.display = 'none';
        document.getElementById('sidebar-admin').style.display = 'none';
        document.getElementById('sidebar-worker').style.display = 'none';
        Login.render();
        ThemeManager.apply(ThemeManager.getTheme());
    },

    onLogin(showEntrance = false) {
        if (showEntrance) {
            this.showWelcomeSplash();
        }
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('main-content').style.display = '';
        document.getElementById('mobile-header').style.display = '';

        if (Session.isAdmin()) {
            document.getElementById('sidebar-admin').style.display = '';
            document.getElementById('sidebar-worker').style.display = 'none';
            this.setupNavigation('sidebar-admin');
            this.setupMobileMenu('sidebar-admin');
            this.startAdminStream();
            this.renderBottomDock();
            this.navigateTo('dashboard');
        } else if (Session.isWorker()) {
            const worker = Session.getWorker();
            document.getElementById('sidebar-admin').style.display = 'none';
            document.getElementById('sidebar-worker').style.display = '';
            document.getElementById('worker-sidebar-name').textContent = worker.name;
            const idEl = document.getElementById('worker-sidebar-id');
            if (idEl) idEl.textContent = `ID: ${worker.workerId}`;
            this.setupNavigation('sidebar-worker');
            this.setupMobileMenu('sidebar-worker');
            this.startNotifications();
            this.renderBottomDock();
            // Open directly on Express Trip Upload (10-15 sec flow)
            this.navigateTo('worker-add-trip');
        }

        // Auto-sync settings & offline queue from backend or Google Sheets
        if (ApiClient.isEnabled()) {
            SettingsDB.syncFromServer();
            this.updateBackendIndicator();
            this.triggerOfflineSync(false);
        } else {
            if (SheetsAPI.isConfigured()) {
                SheetsAPI.fullSync().then(() => SheetsAPI.updateIndicator());
            }
            SheetsAPI.updateIndicator();
        }
        ThemeManager.apply(ThemeManager.getTheme());
    },

    _splashTimer: null,

    showWelcomeSplash() {
        const el = document.getElementById('welcome-splash');
        if (!el) return;

        const rolePill = document.getElementById('welcome-role-pill');
        const titleEl = document.getElementById('welcome-title');
        const subEl = document.getElementById('welcome-subtitle');
        const progressEl = document.getElementById('welcome-progress-fill');

        const isAdmin = Session.isAdmin();
        const worker = Session.getWorker();

        el.classList.remove('leaving', 'role-admin', 'role-worker', 'active');
        el.classList.add(isAdmin ? 'role-admin' : 'role-worker');

        if (isAdmin) {
            rolePill.textContent = 'Panel Administrativo · EGS';
            titleEl.textContent = 'Bienvenido, Administrador';
            subEl.textContent = 'Control de viajes y reembolsos';
        } else {
            rolePill.textContent = 'Portal del Agente · EGS';
            titleEl.textContent = `Bienvenido, ${worker?.name || 'Agente'}`;
            subEl.textContent = 'Control de viajes y reembolsos';
        }

        // Restart progress bar animation cleanly
        if (progressEl) {
            progressEl.style.animation = 'none';
            progressEl.offsetHeight;
            progressEl.style.animation = '';
        }

        el.classList.add('active');
        if (this._splashTimer) clearTimeout(this._splashTimer);
        this._splashTimer = setTimeout(() => this.hideWelcomeSplash(), 1150);
    },

    hideWelcomeSplash() {
        const el = document.getElementById('welcome-splash');
        if (!el || !el.classList.contains('active')) return;
        if (this._splashTimer) {
            clearTimeout(this._splashTimer);
            this._splashTimer = null;
        }
        el.classList.add('leaving');
        setTimeout(() => {
            el.classList.remove('active', 'leaving');
        }, 350);
    },

    logout() {
        this.stopNotifications();
        this.stopAdminStream();
        this.closeCommandPalette();
        Session.clear();
        document.getElementById('sidebar-admin').style.display = 'none';
        document.getElementById('sidebar-worker').style.display = 'none';
        document.getElementById('main-content').style.display = 'none';
        document.getElementById('mobile-header').style.display = 'none';
        const dock = document.getElementById('mobile-bottom-dock');
        if (dock) { dock.innerHTML = ''; dock.style.display = 'none'; }
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        this.currentPage = null;
        this.showLogin();
        this.showToast('Sesión cerrada correctamente', 'info');
    },

    // ===== LIVE SSE NOTIFICATIONS (WORKER) =====
    startNotifications() {
        this.stopNotifications();
        if (!Session.isWorker() || !ApiClient.isEnabled()) return;
        this.checkNotifications();
        this.connectNotificationStream();
        // Low-frequency fallback sync every 3 minutes
        this._notifTimer = setInterval(() => this.checkNotifications(), 180000);
    },

    connectNotificationStream() {
        if (typeof EventSource === 'undefined' || !Session.isWorker() || !ApiClient.isEnabled()) return;
        if (this._notifStream) {
            try { this._notifStream.close(); } catch {}
            this._notifStream = null;
        }
        try {
            const es = new EventSource(ApiClient.getNotificationsStreamUrl());
            this._notifStream = es;
            es.addEventListener('notification', (ev) => {
                try {
                    const notif = JSON.parse(ev.data);
                    this.handleLiveNotification(notif);
                } catch {}
            });
            es.onerror = () => {
                try { es.close(); } catch {}
                this._notifStream = null;
                if (this._notifReconnectTimer) clearTimeout(this._notifReconnectTimer);
                if (Session.isWorker() && ApiClient.isEnabled()) {
                    this._notifReconnectTimer = setTimeout(() => this.connectNotificationStream(), 8000);
                }
            };
        } catch {}
    },

    stopNotifications() {
        if (this._notifTimer) { clearInterval(this._notifTimer); this._notifTimer = null; }
        if (this._notifReconnectTimer) { clearTimeout(this._notifReconnectTimer); this._notifReconnectTimer = null; }
        if (this._notifStream) { try { this._notifStream.close(); } catch {} this._notifStream = null; }
    },

    handleLiveNotification(raw) {
        const notif = raw?.notification || raw || {};
        this._lastUnreadCount = Number.isFinite(raw?.unread) ? raw.unread : ((this._lastUnreadCount || 0) + 1);
        this.updateNotificationBadge(this._lastUnreadCount);
        const toastType = notif.type === 'error' ? 'error' : (notif.type === 'success' ? 'success' : 'info');
        const msg = notif.title ? `${notif.title}: ${notif.message || ''}` : (notif.message || 'Nuevo aviso');
        this.showToast(msg, toastType, () => this.navigateTo('worker-notifications'));

        if (this.currentPage === 'worker-notifications' && typeof WorkerView !== 'undefined') {
            WorkerView.renderNotifications();
        } else if (this.currentPage === 'worker-trips' && typeof WorkerView !== 'undefined') {
            WorkerView.renderMyTrips();
        } else if (this.currentPage === 'worker-dashboard' && typeof WorkerView !== 'undefined') {
            WorkerView.renderDashboard();
        }
    },

    updateNotificationBadge(count) {
        const val = count > 99 ? '99+' : String(count);
        ['notif-badge', 'dock-notif-badge'].forEach(id => {
            const badge = document.getElementById(id);
            if (!badge) return;
            if (count > 0) {
                badge.textContent = val;
                badge.style.display = 'inline-flex';
                badge.classList.remove('notif-pulse');
                badge.offsetHeight;
                badge.classList.add('notif-pulse');
            } else {
                badge.style.display = 'none';
            }
        });
    },

    async checkNotifications() {
        if (!Session.isWorker() || !ApiClient.isEnabled()) return;
        try {
            const data = await ApiClient.getNotifications();
            const unread = Number(data?.unread ?? data?.unreadCount ?? 0);
            this._lastUnreadCount = unread;
            this.updateNotificationBadge(unread);
        } catch {}
    },

    // ===== LIVE SSE EVENTS (ADMIN) =====
    startAdminStream() {
        this.stopAdminStream();
        if (typeof EventSource === 'undefined' || !Session.isAdmin() || !ApiClient.isEnabled()) return;
        try {
            const es = new EventSource(ApiClient.getNotificationsStreamUrl());
            this._adminStream = es;
            es.addEventListener('office_event', (ev) => {
                try {
                    const data = JSON.parse(ev.data);
                    this.handleOfficeLiveEvent(data);
                } catch {}
            });
            es.onerror = () => {
                try { es.close(); } catch {}
                this._adminStream = null;
                if (this._adminReconnectTimer) clearTimeout(this._adminReconnectTimer);
                if (Session.isAdmin() && ApiClient.isEnabled()) {
                    this._adminReconnectTimer = setTimeout(() => this.startAdminStream(), 10000);
                }
            };
        } catch {}
    },

    stopAdminStream() {
        if (this._adminReconnectTimer) { clearTimeout(this._adminReconnectTimer); this._adminReconnectTimer = null; }
        if (this._adminStream) { try { this._adminStream.close(); } catch {} this._adminStream = null; }
    },

    handleOfficeLiveEvent(ev) {
        if (!ev) return;
        if (ev.kind === 'trip_created') {
            const workerName = ev.trip?.workerName || ev.workerName || 'colaborador';
            const price = ev.trip?.price ?? ev.price ?? 0;
            const amount = TripDB.formatCurrency(price);
            const dupTag = ev.trip?.duplicateOfId ? ` · ⚠ POSIBLE DUPLICADO (#${ev.trip.duplicateOfId})` : '';
            this.showToast(`Nuevo viaje de ${workerName} (${amount})${dupTag}`, ev.trip?.duplicateOfId ? 'error' : 'info', () => {
                if (ev.trip?.id) TripList.showDetail(ev.trip.id);
                else this.navigateTo('trips');
            });
            if (this.currentPage === 'dashboard' && typeof Dashboard !== 'undefined') Dashboard.render();
            if (this.currentPage === 'trips' && typeof TripList !== 'undefined') TripList.render();
        } else if (ev.kind === 'feedback' || ev.kind === 'feedback_created') {
            this.showToast(`Nuevo reporte de soporte: ${ev.userName || ev.actorName || 'Usuario'}`, 'info', () => {
                this.navigateTo('settings');
            });
            if (this.currentPage === 'settings' && typeof SettingsView !== 'undefined') SettingsView.render();
        } else if (ev.kind === 'budget_alert') {
            const lvl = ev.level === 'critical' ? 'error' : 'info';
            this.showToast(`Presupuesto ${ev.location} (${ev.month}): alcanzó ${ev.pct}%`, lvl, () => {
                this.navigateTo('dashboard');
            });
            if (this.currentPage === 'dashboard' && typeof Dashboard !== 'undefined') Dashboard.loadBudgets(ev.month);
        }
    },

    setupNavigation(sidebarId) {
        const sidebar = document.getElementById(sidebarId);
        sidebar.querySelectorAll('.nav-link').forEach(link => {
            const newLink = link.cloneNode(true);
            link.parentNode.replaceChild(newLink, link);
            newLink.addEventListener('click', async (e) => {
                e.preventDefault();
                await this.navigateTo(newLink.dataset.page);
            });
        });
    },

    setupModal() {
        document.getElementById('modal-close').addEventListener('click', () => this.closeModal());
        document.getElementById('modal-overlay').addEventListener('click', (e) => {
            if (e.target === e.currentTarget) this.closeModal();
        });
        document.getElementById('image-viewer-overlay').addEventListener('click', () => this.closeImageViewer());
        document.getElementById('image-viewer-close').addEventListener('click', () => this.closeImageViewer());
        document.getElementById('cmdk-overlay')?.addEventListener('click', (e) => {
            if (e.target === e.currentTarget) this.closeCommandPalette();
        });
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                if (Session.isLoggedIn()) {
                    e.preventDefault();
                    this.openCommandPalette();
                }
                return;
            }
            if (e.key === 'Escape') {
                this.closeCommandPalette();
                this.closeImageViewer();
                this.closeModal();
                return;
            }
            if (typeof TripList !== 'undefined' && TripList._activeDetailId && document.getElementById('modal-overlay')?.classList.contains('active')) {
                TripList.handleDetailKeydown(e);
            }
        });
    },

    setupMobileMenu(sidebarId) {
        const toggle = document.getElementById('menu-toggle');
        const sidebar = document.getElementById(sidebarId);
        const overlay = document.getElementById('sidebar-overlay');

        const newToggle = toggle.cloneNode(true);
        toggle.parentNode.replaceChild(newToggle, toggle);

        newToggle.addEventListener('click', () => {
            sidebar.classList.toggle('open');
            overlay.classList.toggle('active');
        });
        overlay.addEventListener('click', () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('active');
        });
    },

    async navigateTo(page, editId) {
        // Close mobile menu
        document.querySelectorAll('.sidebar').forEach(s => s.classList.remove('open'));
        document.getElementById('sidebar-overlay').classList.remove('active');

        const adminPages = ['dashboard', 'profiles', 'create-account', 'add-trip', 'trips', 'reports', 'settings'];
        const workerPages = ['worker-add-trip', 'worker-dashboard', 'worker-trips', 'worker-notifications'];
        const validPages = Session.isAdmin() ? adminPages : workerPages;

        if (!validPages.includes(page)) page = validPages[0];

        this.currentPage = page;
        window.location.hash = page;

        // Update nav active state
        const sidebarId = Session.isAdmin() ? 'sidebar-admin' : 'sidebar-worker';
        document.getElementById(sidebarId).querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
        const activeLink = document.querySelector(`#${sidebarId} .nav-link[data-page="${page}"]`);
        if (activeLink) activeLink.classList.add('active');
        document.querySelectorAll('#mobile-bottom-dock .dock-item').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.page === page);
        });

        // Show correct page
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        const pageEl = document.getElementById(`page-${page}`);
        if (pageEl) {
            pageEl.classList.add('active');
            pageEl.style.animation = 'none';
            pageEl.offsetHeight;
            pageEl.style.animation = '';
        }

        // Scroll to top cleanly
        window.scrollTo({ top: 0, behavior: 'instant' });

        // Render page content
        switch (page) {
            case 'dashboard': await Dashboard.render(); break;
            case 'profiles': await Profiles.render(); break;
            case 'create-account': await Profiles.renderCreateAccount(); break;
            case 'add-trip': await TripForm.render(editId); break;
            case 'trips': await TripList.render(); break;
            case 'reports': await Reports.render(); break;
            case 'settings': await SettingsView.render(); break;
            case 'worker-dashboard': await WorkerView.renderDashboard(); break;
            case 'worker-add-trip': await WorkerView.renderAddTrip(); break;
            case 'worker-trips': await WorkerView.renderMyTrips(); break;
            case 'worker-notifications': await WorkerView.renderNotifications(); break;
        }
    },

    openModal(title, bodyHtml, footerHtml = '') {
        const body = document.getElementById('modal-body');
        if (body) {
            body.innerHTML = `
                ${title ? `<h2 style="margin:0 0 14px 0;padding-right:32px;">${TripDB.escapeHtml(title)}</h2>` : ''}
                <div>${bodyHtml || ''}</div>
                ${footerHtml ? `<div class="btn-group" style="margin-top:20px;justify-content:flex-end;">${footerHtml}</div>` : ''}
            `;
        }
        document.getElementById('modal-overlay').classList.add('active');
    },

    closeModal() {
        document.getElementById('modal-overlay').classList.remove('active');
        if (typeof TripList !== 'undefined') TripList._activeDetailId = null;
    },

    renderSkeleton(containerId, variant = 'dashboard') {
        const el = document.getElementById(containerId);
        if (!el) return;
        if (variant === 'table') {
            el.innerHTML = `
                <div class="skeleton-block" style="height:28px;width:220px;margin-bottom:14px;"></div>
                <div class="card">${Array.from({ length: 5 }, () => '<div class="skeleton-row"></div>').join('')}</div>
            `;
            return;
        }
        el.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
                <div>
                    <div class="skeleton-block" style="height:26px;width:250px;margin-bottom:8px;"></div>
                    <div class="skeleton-block" style="height:14px;width:320px;"></div>
                </div>
            </div>
            <div class="stats-grid" style="margin-bottom:20px;">
                ${Array.from({ length: 4 }, () => '<div class="skeleton-card"><div class="skeleton-block" style="height:12px;width:45%;"></div><div class="skeleton-block" style="height:28px;width:65%;margin:12px 0;"></div><div class="skeleton-block" style="height:12px;width:80%;"></div></div>').join('')}
            </div>
            <div class="card">${Array.from({ length: 4 }, () => '<div class="skeleton-row"></div>').join('')}</div>
        `;
    },

    renderBottomDock() {
        const dock = document.getElementById('mobile-bottom-dock');
        if (!dock) return;
        if (!Session.isLoggedIn()) { dock.style.display = 'none'; dock.innerHTML = ''; return; }
        const items = Session.isAdmin() ? [
            { page: 'dashboard', label: 'Resumen', icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>' },
            { page: 'add-trip', label: 'Registrar', icon: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>' },
            { page: 'trips', label: 'Historial', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>' },
            { page: 'reports', label: 'Reportes', icon: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>' },
            { action: 'cmdk', label: 'Buscar', icon: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>' }
        ] : [
            { page: 'worker-add-trip', label: 'Registrar', icon: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>' },
            { page: 'worker-dashboard', label: 'Resumen', icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>' },
            { page: 'worker-trips', label: 'Mis Viajes', icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>' },
            { page: 'worker-notifications', label: 'Avisos', badge: 'dock-notif-badge', icon: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>' }
        ];
        dock.innerHTML = items.map(it => it.action === 'cmdk'
            ? `<button type="button" class="dock-item" onclick="App.openCommandPalette()"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${it.icon}</svg><span>${it.label}</span></button>`
            : `<button type="button" class="dock-item ${this.currentPage === it.page ? 'active' : ''}" data-page="${it.page}" onclick="App.navigateTo('${it.page}')"><span class="dock-icon-wrap"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${it.icon}</svg>${it.badge ? `<span class="dock-badge" id="${it.badge}" style="display:none;">0</span>` : ''}</span><span>${it.label}</span></button>`
        ).join('');
        dock.style.display = '';
        if (Session.isWorker() && this._lastUnreadCount > 0) {
            this.updateNotificationBadge(this._lastUnreadCount);
        }
    },

    // ===== GLOBAL COMMAND PALETTE (Ctrl+K / Cmd+K) =====
    _cmdkItems: [],
    _cmdkFiltered: [],
    _cmdkSelected: 0,

    async openCommandPalette() {
        const overlay = document.getElementById('cmdk-overlay');
        if (!overlay) return;
        overlay.classList.add('active');
        const input = document.getElementById('cmdk-input');
        if (input) { input.value = ''; input.focus(); }

        const isAdmin = Session.isAdmin();
        const items = isAdmin ? [
            { group: 'Navegación', label: 'Dashboard Ejecutivo', hint: 'Resumen semanal, anomalías y presupuestos', run: () => this.navigateTo('dashboard') },
            { group: 'Navegación', label: 'Historial de Viajes', hint: 'Aprobar, rechazar, filtrar duplicados', run: () => this.navigateTo('trips') },
            { group: 'Navegación', label: 'Reportes y Nómina', hint: 'Layout SPEI, Excel, cierre de mes, expediente', run: () => this.navigateTo('reports') },
            { group: 'Navegación', label: 'Directorio de Trabajadores', hint: 'Perfiles y CLABE SPEI', run: () => this.navigateTo('profiles') },
            { group: 'Navegación', label: 'Ajustes y Gobernanza', hint: '2FA TOTP, presupuestos, reglas, métricas HEART', run: () => this.navigateTo('settings') },
            { group: 'Acción rápida', label: 'Registrar Nuevo Viaje', hint: 'Abrir formulario de captura', run: () => this.navigateTo('add-trip') },
            { group: 'Acción rápida', label: 'Abrir Layout Bancario SPEI', hint: 'Dispersión semanal consolidada', run: async () => { await this.navigateTo('reports'); Reports.exportSpeiLayout(); } },
            { group: 'Acción rápida', label: 'Generar Expediente de Auditoría (PDF)', hint: 'Resumen mensual contable', run: async () => { await this.navigateTo('reports'); Reports.openAuditDossier(); } },
            { group: 'Acción rápida', label: 'Alternar Tema (Oscuro / Claro)', hint: 'Midnight Sapphire / Alabaster', run: () => ThemeManager.toggle() },
            { group: 'Acción rápida', label: 'Reportar problema o sugerencia', hint: 'Enviar al buzón de soporte', run: () => this.openFeedbackModal() }
        ] : [
            { group: 'Navegación', label: 'Registrar Viaje (Express)', hint: 'Subir captura Uber, DiDi o inDrive', run: () => this.navigateTo('worker-add-trip') },
            { group: 'Navegación', label: 'Mi Resumen, CLABE y Contraseña', hint: 'Reembolso semanal y seguridad', run: () => this.navigateTo('worker-dashboard') },
            { group: 'Navegación', label: 'Mis Viajes', hint: 'Historial y estado de pagos', run: () => this.navigateTo('worker-trips') },
            { group: 'Navegación', label: 'Avisos y Notificaciones', hint: 'Actualizaciones en tiempo real', run: () => this.navigateTo('worker-notifications') },
            { group: 'Acción rápida', label: 'Alternar Tema (Oscuro / Claro)', hint: 'Cambiar apariencia', run: () => ThemeManager.toggle() },
            { group: 'Acción rápida', label: 'Reportar problema', hint: 'Contactar soporte EGS', run: () => this.openFeedbackModal() }
        ];

        this._cmdkItems = items;
        this.filterCommandPalette('');

        // Hydrate live workers & trips asynchronously so Ctrl+K opens in 0ms
        try {
            if (isAdmin) {
                const [workers, trips] = await Promise.all([WorkerDB.getAllWorkers(), TripDB.getAllTrips()]);
                workers.forEach(w => items.push({
                    group: 'Colaboradores',
                    label: `${w.name} (${w.workerId})`,
                    hint: w.clabeBank ? `CLABE ${w.clabeBank}` : 'Sin CLABE',
                    run: async () => { await this.navigateTo('profiles'); Profiles.showWorkerDetail(w.workerId); }
                }));
                trips.slice(0, 30).forEach(t => items.push({
                    group: 'Viajes recientes',
                    label: `Viaje #${t.id} · ${t.workerName} · ${TripDB.formatCurrency(t.price)}`,
                    hint: `${TripDB.formatServiceLabel(t.service)} · ${TripDB.formatDateShort(t.date)} · ${TripDB.formatStatusLabel(t.status)}`,
                    run: () => TripList.showDetail(t.id)
                }));
            } else {
                const w = Session.getWorker();
                const trips = w ? await TripDB.getTripsByWorker(w.workerId) : [];
                trips.slice(0, 20).forEach(t => items.push({
                    group: 'Mis viajes',
                    label: `Viaje #${t.id} · ${TripDB.formatServiceLabel(t.service)} · ${TripDB.formatCurrency(t.price)}`,
                    hint: `${TripDB.formatDateShort(t.date)} · ${TripDB.formatStatusLabel(t.status)}`,
                    run: () => TripList.showDetail(t.id)
                }));
            }
            if (overlay.classList.contains('active')) {
                this.filterCommandPalette(document.getElementById('cmdk-input')?.value || '');
            }
        } catch {}
    },

    closeCommandPalette() {
        document.getElementById('cmdk-overlay')?.classList.remove('active');
    },

    filterCommandPalette(query) {
        const q = String(query || '').trim().toLowerCase();
        this._cmdkFiltered = (q
            ? this._cmdkItems.filter(it => it.label.toLowerCase().includes(q) || (it.hint || '').toLowerCase().includes(q) || it.group.toLowerCase().includes(q))
            : this._cmdkItems
        ).slice(0, 14);
        this._cmdkSelected = 0;
        this.renderCommandPaletteList();
    },

    renderCommandPaletteList() {
        const list = document.getElementById('cmdk-list');
        if (!list) return;
        if (!this._cmdkFiltered.length) {
            list.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:0.86rem;">Sin resultados para tu búsqueda</div>';
            return;
        }
        list.innerHTML = this._cmdkFiltered.map((it, i) => `
            <button type="button" class="cmdk-item ${i === this._cmdkSelected ? 'active' : ''}" onclick="App.execCommandItem(${i})">
                <div style="text-align:left;min-width:0;">
                    <div class="cmdk-item-title">${TripDB.escapeHtml(it.label)}</div>
                    <div class="cmdk-item-hint">${TripDB.escapeHtml(it.hint || '')}</div>
                </div>
                <span class="cmdk-group-tag">${TripDB.escapeHtml(it.group)}</span>
            </button>
        `).join('');
    },

    onCmdkKeydown(e) {
        if (!this._cmdkFiltered.length) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            this._cmdkSelected = (this._cmdkSelected + 1) % this._cmdkFiltered.length;
            this.renderCommandPaletteList();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            this._cmdkSelected = (this._cmdkSelected - 1 + this._cmdkFiltered.length) % this._cmdkFiltered.length;
            this.renderCommandPaletteList();
        } else if (e.key === 'Enter') {
            e.preventDefault();
            this.execCommandItem(this._cmdkSelected);
        }
    },

    execCommandItem(idx) {
        const item = this._cmdkFiltered[idx];
        this.closeCommandPalette();
        if (item && typeof item.run === 'function') item.run();
    },

    confirmModal({ title = 'Confirmar acción', message = '', confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false, onConfirm }) {
        const body = `<p style="color:var(--text-secondary);font-size:0.92rem;line-height:1.55;">${message}</p>`;
        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">${TripDB.escapeHtml(cancelText)}</button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-modal-ok">${TripDB.escapeHtml(confirmText)}</button>
        `;
        this.openModal(title, body, footer);
        const okBtn = document.getElementById('confirm-modal-ok');
        if (okBtn) {
            okBtn.addEventListener('click', async () => {
                okBtn.disabled = true;
                try {
                    if (typeof onConfirm === 'function') await onConfirm();
                    this.closeModal();
                } catch (err) {
                    okBtn.disabled = false;
                    this.showToast(err.message || 'No se pudo completar la acción', 'error');
                }
            });
        }
    },

    openPaymentModal({ title = 'Registrar reembolso pagado', summaryHtml = '', onConfirm }) {
        const presets = ['Transferencia SPEI', 'Nómina', 'Efectivo'];
        const body = `
            ${summaryHtml ? `<div class="pay-modal-summary">${summaryHtml}</div>` : ''}
            <div class="form-group" style="margin-top:14px;">
                <label class="form-label">Método o referencia de pago</label>
                <div class="pay-preset-row">
                    ${presets.map(p => `<button type="button" class="btn btn-secondary btn-sm pay-preset-btn" data-val="${p}">${p}</button>`).join('')}
                </div>
                <input type="text" id="pay-ref-input" class="form-control" value="Transferencia SPEI" placeholder="Ej. SPEI #48291, Nómina Q2..." maxlength="120" style="margin-top:8px;">
                <small style="color:var(--text-muted);font-size:0.75rem;">Se generará un comprobante con fecha y hora, y se notificará en vivo al colaborador.</small>
            </div>
        `;
        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
            <button type="button" class="btn btn-primary" id="pay-modal-submit">Confirmar Pago</button>
        `;
        this.openModal(title, body, footer);

        const input = document.getElementById('pay-ref-input');
        document.querySelectorAll('.pay-preset-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (input) input.value = btn.dataset.val;
            });
        });

        const submitBtn = document.getElementById('pay-modal-submit');
        if (submitBtn) {
            submitBtn.addEventListener('click', async () => {
                submitBtn.disabled = true;
                const ref = (input?.value || '').trim() || 'Transferencia SPEI';
                try {
                    if (typeof onConfirm === 'function') await onConfirm(ref);
                    this.closeModal();
                } catch (err) {
                    submitBtn.disabled = false;
                    this.showToast(err.message || 'Error al registrar el pago', 'error');
                }
            });
        }
    },

    openFeedbackModal() {
        const body = `
            <form id="feedback-modal-form" onsubmit="App.submitFeedbackModal(event)">
                <div class="form-group">
                    <label class="form-label">Tipo de reporte</label>
                    <select id="fb-category" class="form-control">
                        <option value="bug">Error o falla técnica</option>
                        <option value="idea">Sugerencia de mejora</option>
                        <option value="ayuda">Duda / Soporte</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">¿Qué ocurrió o cómo podemos mejorar?</label>
                    <textarea id="fb-message" class="form-control" rows="4" required minlength="6" maxlength="1200" placeholder="Describe brevemente el problema o sugerencia..."></textarea>
                </div>
            </form>
        `;
        const footer = `
            <button type="button" class="btn btn-secondary" onclick="App.closeModal()">Cancelar</button>
            <button type="submit" form="feedback-modal-form" class="btn btn-primary" id="fb-submit-btn">Enviar reporte</button>
        `;
        this.openModal('Reportar problema o sugerencia', body, footer);
    },

    async submitFeedbackModal(e) {
        e.preventDefault();
        const category = document.getElementById('fb-category')?.value || 'bug';
        const message = (document.getElementById('fb-message')?.value || '').trim();
        if (message.length < 6) {
            this.showToast('Escribe al menos 6 caracteres.', 'error');
            return;
        }
        const btn = document.getElementById('fb-submit-btn');
        if (btn) btn.disabled = true;
        try {
            if (ApiClient.isEnabled()) {
                await ApiClient.submitFeedback({
                    category,
                    message,
                    page: this.currentPage || ''
                });
            }
            this.closeModal();
            this.showToast('Reporte enviado al equipo administrador. ¡Gracias!', 'success');
        } catch (err) {
            if (btn) btn.disabled = false;
            this.showToast(err.message || 'No se pudo enviar el reporte', 'error');
        }
    },

    showImageViewer(src) {
        document.getElementById('image-viewer-img').src = src;
        document.getElementById('image-viewer-overlay').classList.add('active');
    },

    closeImageViewer() {
        document.getElementById('image-viewer-overlay').classList.remove('active');
    },

    showToast(message, type = 'info', onClick = null) {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}${typeof onClick === 'function' ? ' toast-clickable' : ''}`;
        toast.innerHTML = `
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                ${type === 'success' ? '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>' :
                  type === 'error' ? '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>' :
                  '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>'}
            </svg>
            <span>${TripDB.escapeHtml(message)}</span>
        `;
        if (typeof onClick === 'function') {
            toast.title = 'Clic para abrir';
            toast.addEventListener('click', () => {
                try { onClick(); } catch {}
                toast.remove();
            });
        }
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(8px)';
            toast.style.transition = '0.25s ease';
            setTimeout(() => toast.remove(), 260);
        }, typeof onClick === 'function' ? 5200 : 3200);
    }
};

document.addEventListener('DOMContentLoaded', () => App.init());
