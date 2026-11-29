// ========== EGS BACKEND API CLIENT ==========
const ApiClient = {
    _enabled: false,
    _baseUrl: '',

    getToken() {
        return sessionStorage.getItem('egs_jwt') || localStorage.getItem('egs_jwt') || '';
    },

    setToken(token, persist = true) {
        if (token) {
            if (persist) {
                localStorage.setItem('egs_jwt', token);
                sessionStorage.removeItem('egs_jwt');
            } else {
                sessionStorage.setItem('egs_jwt', token);
                localStorage.removeItem('egs_jwt');
            }
        } else {
            sessionStorage.removeItem('egs_jwt');
            localStorage.removeItem('egs_jwt');
        }
    },

    isEnabled() {
        return this._enabled;
    },

    getBaseUrl() {
        return this._baseUrl;
    },

    async detect() {
        const candidates = [];
        const customUrl = localStorage.getItem('egs_api_url');
        if (customUrl) candidates.push(customUrl.replace(/\/$/, ''));
        // Same-origin first (when served by Express backend)
        candidates.push('');
        // Local dev backend fallback
        if (window.location.port !== '4000') {
            candidates.push('http://localhost:4000');
        }

        for (const base of candidates) {
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 1500);
                const res = await fetch(`${base}/api/health`, { signal: controller.signal });
                clearTimeout(timer);
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.status === 'ok') {
                        this._enabled = true;
                        this._baseUrl = base;
                        console.log('[API] Conectado a EGS Backend:', base || window.location.origin);
                        return true;
                    }
                }
            } catch {
                // try next candidate
            }
        }

        this._enabled = false;
        return false;
    },

    resolveUrl(path) {
        if (!path) return null;
        if (path.startsWith('data:') || path.startsWith('http://') || path.startsWith('https://')) {
            return path;
        }
        return `${this._baseUrl}${path}`;
    },

    async request(path, options = {}) {
        const headers = { ...(options.headers || {}) };
        const token = this.getToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const isFormData = options.body instanceof FormData;
        if (!isFormData && options.body && typeof options.body === 'object') {
            headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(options.body);
        }

        const res = await fetch(`${this._baseUrl}${path}`, {
            ...options,
            headers
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            if (res.status === 401 && path !== '/api/auth/login') {
                this.setToken('');
            }
            const err = new Error(data.error || `Error HTTP ${res.status}`);
            err.status = res.status;
            err.data = data;
            throw err;
        }
        return data;
    },

    // Auth (Unified intelligent login + 2FA + legacy helpers)
    async login(identifier, password, persist = true) {
        const res = await this.request('/api/auth/login', {
            method: 'POST',
            body: { identifier, password }
        });
        if (res.token) this.setToken(res.token, persist);
        return res;
    },

    async verifyLogin2FA(challenge, code, persist = true) {
        const res = await this.request('/api/auth/login/2fa', {
            method: 'POST',
            body: { challenge, code }
        });
        if (res.token) this.setToken(res.token, persist);
        return res;
    },

    async get2FAStatus() {
        return await this.request('/api/auth/2fa/status');
    },
    async setup2FA() {
        return await this.request('/api/auth/2fa/setup', { method: 'POST' });
    },
    async enable2FA(code) {
        return await this.request('/api/auth/2fa/enable', { method: 'POST', body: { code } });
    },
    async disable2FA(code) {
        return await this.request('/api/auth/2fa/disable', { method: 'POST', body: { code } });
    },

    async loginAdmin(pin) {
        const res = await this.request('/api/auth/login', {
            method: 'POST',
            body: { role: 'admin', pin }
        });
        this.setToken(res.token);
        return res;
    },

    async loginWorker(workerId, password) {
        const res = await this.request('/api/auth/login', {
            method: 'POST',
            body: { role: 'worker', workerId, password }
        });
        this.setToken(res.token);
        return res;
    },

    async getMe() {
        return await this.request('/api/auth/me');
    },
    async updateMyProfile(payload) {
        return await this.request('/api/auth/profile', { method: 'PUT', body: payload });
    },

    // Recovery & Security
    async requestRecovery(identifier, note = '') {
        return await this.request('/api/auth/recovery/request', {
            method: 'POST',
            body: { identifier, note }
        });
    },
    async verifyRecovery(code, newPassword) {
        const res = await this.request('/api/auth/recovery/verify', {
            method: 'POST',
            body: { code, newPassword }
        });
        if (res.token) this.setToken(res.token);
        return res;
    },
    async getRecoveryRequests() {
        const res = await this.request('/api/auth/recovery/requests');
        return res.requests || [];
    },
    async issueRecoveryCode(requestId, workerId = '') {
        return await this.request(`/api/auth/recovery/requests/${requestId}/issue-code`, {
            method: 'POST',
            body: workerId ? { workerId } : {}
        });
    },
    async issueDirectRecoveryCode(workerId) {
        return await this.request(`/api/auth/recovery/issue-direct/${encodeURIComponent(workerId)}`, {
            method: 'POST'
        });
    },
    async dismissRecoveryRequest(requestId) {
        return await this.request(`/api/auth/recovery/requests/${requestId}`, {
            method: 'DELETE'
        });
    },
    async changePassword(currentPassword, newPassword) {
        return await this.request('/api/auth/change-password', {
            method: 'PUT',
            body: { currentPassword, newPassword }
        });
    },

    // Workers
    async getNextWorkerId() {
        return await this.request('/api/workers/next-id');
    },
    async getWorkers() {
        const res = await this.request('/api/workers');
        return res.workers || [];
    },
    async addWorker(worker) {
        const res = await this.request('/api/workers', { method: 'POST', body: worker });
        return res.worker;
    },
    async updateWorker(id, changes) {
        const res = await this.request(`/api/workers/${id}`, { method: 'PUT', body: changes });
        return res.worker;
    },
    async deleteWorker(id) {
        return await this.request(`/api/workers/${id}`, { method: 'DELETE' });
    },

    // Trips
    async getTrips(params = {}) {
        const qs = new URLSearchParams(
            Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
        ).toString();
        const res = await this.request(`/api/trips${qs ? '?' + qs : ''}`);
        return (res.trips || []).map(t => ({
            ...t,
            screenshot: this.resolveUrl(t.screenshotUrl || t.screenshot)
        }));
    },
    async getTrip(id) {
        const res = await this.request(`/api/trips/${id}`);
        const t = res.trip;
        if (!t) return null;
        return {
            ...t,
            screenshot: this.resolveUrl(t.screenshotUrl || t.screenshot),
            duplicateOriginal: t.duplicateOriginal ? {
                ...t.duplicateOriginal,
                screenshot: this.resolveUrl(t.duplicateOriginal.screenshotUrl)
            } : null
        };
    },
    async analyzeReceipt(payload) {
        const res = await this.request('/api/trips/analyze-receipt', {
            method: 'POST',
            body: payload
        });
        if (res?.duplicate?.match?.screenshotUrl) {
            res.duplicate.match.screenshot = this.resolveUrl(res.duplicate.match.screenshotUrl);
        }
        return res;
    },
    async addTrip(trip) {
        const res = await this.request('/api/trips', { method: 'POST', body: trip });
        return res.trip;
    },
    async updateTrip(id, changes) {
        const res = await this.request(`/api/trips/${id}`, { method: 'PUT', body: changes });
        return res.trip;
    },
    async updateTripStatus(id, status, rejectionReason = '') {
        const res = await this.request(`/api/trips/${id}/status`, {
            method: 'PATCH',
            body: { status, rejectionReason }
        });
        return res.trip;
    },
    async deleteTrip(id) {
        return await this.request(`/api/trips/${id}`, { method: 'DELETE' });
    },
    async markTripsPaid(ids, reference = '') {
        return await this.request('/api/trips/mark-paid', {
            method: 'POST',
            body: { ids, reference }
        });
    },
    async bulkApproveTrips(ids) {
        return await this.request('/api/trips/bulk-approve', {
            method: 'POST',
            body: { ids }
        });
    },

    // Reports, Budgets, Audit Dossier, What-If, Copilot & Executive Anomalies
    async parseCfdi(xml) {
        return await this.request('/api/trips/parse-cfdi', { method: 'POST', body: { xml } });
    },
    async getWhatIf(params = {}) {
        const qs = new URLSearchParams(
            Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
        ).toString();
        return await this.request(`/api/reports/what-if${qs ? '?' + qs : ''}`);
    },
    async askCopilot(question) {
        return await this.request('/api/reports/copilot', { method: 'POST', body: { question } });
    },
    async getAnomalies() {
        return await this.request('/api/reports/anomalies');
    },
    async getBudgetStatus(month = '') {
        const qs = month ? `?month=${encodeURIComponent(month)}` : '';
        return await this.request(`/api/reports/budget${qs}`);
    },
    async getAuditDossier(month = '') {
        const qs = month ? `?month=${encodeURIComponent(month)}` : '';
        return await this.request(`/api/reports/audit-dossier${qs}`);
    },
    async getGovernance() {
        return await this.request('/api/settings/governance');
    },
    async updateGovernance(payload) {
        return await this.request('/api/settings/governance', { method: 'PUT', body: payload });
    },

    // Notifications & Live SSE
    async getNotifications() {
        return await this.request('/api/notifications');
    },
    async markNotificationsRead() {
        return await this.request('/api/notifications/read-all', { method: 'POST' });
    },
    getNotificationsStreamUrl() {
        const token = this.getToken();
        const qs = token ? `?t=${encodeURIComponent(token)}` : '';
        return `${this._baseUrl}/api/notifications/stream${qs}`;
    },

    // Settings, Audit, HEART Health, Feedback, Telemetry & Closed Periods
    async getSettings() {
        return await this.request('/api/settings');
    },
    async updateSettings(payload) {
        return await this.request('/api/settings', { method: 'PUT', body: payload });
    },
    async getAuditLog(params = {}) {
        const qs = new URLSearchParams(
            Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
        ).toString();
        return await this.request(`/api/settings/audit${qs ? '?' + qs : ''}`);
    },
    async downloadBackup() {
        const headers = {};
        const token = this.getToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(`${this._baseUrl}/api/settings/backup`, { headers });
        if (!res.ok) throw new Error(`Error HTTP ${res.status}`);
        return await res.blob();
    },
    async getHealthMetrics() {
        return await this.request('/api/settings/health-metrics');
    },
    async submitFeedback(payload) {
        return await this.request('/api/settings/feedback', { method: 'POST', body: payload });
    },
    async getFeedbackReports() {
        return await this.request('/api/settings/feedback');
    },
    async updateFeedbackStatus(id, status) {
        return await this.request(`/api/settings/feedback/${id}`, { method: 'PATCH', body: { status } });
    },
    async deleteFeedbackReport(id) {
        return await this.request(`/api/settings/feedback/${id}`, { method: 'DELETE' });
    },
    async reportClientError(payload) {
        return await this.request('/api/settings/client-errors', { method: 'POST', body: payload });
    },
    async getClientErrors() {
        return await this.request('/api/settings/client-errors');
    },
    async clearClientErrors() {
        return await this.request('/api/settings/client-errors', { method: 'DELETE' });
    },
    async getClosedPeriods() {
        return await this.request('/api/settings/closed-periods');
    },
    async closePeriod(monthKey, note = '') {
        return await this.request('/api/settings/closed-periods', {
            method: 'POST',
            body: { monthKey, note }
        });
    },
    async reopenPeriod(monthKey) {
        return await this.request(`/api/settings/closed-periods/${encodeURIComponent(monthKey)}`, {
            method: 'DELETE'
        });
    }
};
