// ========== GOOGLE SHEETS API LAYER ==========
// Communicates with Google Apps Script deployed as Web App

const SheetsAPI = {
    // Set this to your deployed Apps Script Web App URL
    _url: localStorage.getItem('sheets_api_url') || '',
    _connected: false,
    _syncing: false,

    get url() { return this._url; },
    set url(val) {
        this._url = val;
        localStorage.setItem('sheets_api_url', val);
    },

    isConfigured() { return !!this._url; },
    isConnected() { return this._connected; },
    isSyncing() { return this._syncing; },

    // ---- Generic request ----
    async request(action, data = {}) {
        if (!this._url) return null;
        this._syncing = true;
        SheetsAPI.updateIndicator();
        try {
            const payload = { action, ...data };
            const res = await fetch(this._url, {
                method: 'POST',
                mode: 'no-cors',
                headers: { 'Content-Type': 'text/plain' },
                body: JSON.stringify(payload)
            });
            // no-cors returns opaque response, use GET for reads
            this._connected = true;
            return true;
        } catch (err) {
            console.warn('Sheets API error:', err);
            this._connected = false;
            return null;
        } finally {
            this._syncing = false;
            SheetsAPI.updateIndicator();
        }
    },

    async get(action, params = {}) {
        if (!this._url) return null;
        this._syncing = true;
        SheetsAPI.updateIndicator();
        try {
            const query = new URLSearchParams({ action, ...params }).toString();
            const res = await fetch(`${this._url}?${query}`, { method: 'GET' });
            const json = await res.json();
            this._connected = true;
            return json;
        } catch (err) {
            console.warn('Sheets API GET error:', err);
            this._connected = false;
            return null;
        } finally {
            this._syncing = false;
            SheetsAPI.updateIndicator();
        }
    },

    // ---- Workers ----
    async syncWorkers() {
        const result = await this.get('getWorkers');
        if (!result || !result.data) return false;
        // Merge cloud workers into local DB
        for (const w of result.data) {
            const exists = await WorkerDB.getWorkerById(w.workerId);
            if (!exists) {
                await WorkerDB.addWorker({
                    workerId: w.workerId,
                    name: w.name,
                    password: w.password
                });
            }
        }
        return true;
    },

    async pushWorker(worker) {
        return await this.request('addWorker', {
            workerId: worker.workerId,
            name: worker.name,
            password: worker.password
        });
    },

    async deleteCloudWorker(workerId) {
        return await this.request('deleteWorker', { workerId });
    },

    // ---- Trips ----
    async syncTrips() {
        const result = await this.get('getTrips');
        if (!result || !result.data) return false;
        for (const t of result.data) {
            // Check if trip exists by matching date+worker+price
            const existing = await db.trips
                .where('date').equals(t.date)
                .and(trip => trip.workerId === t.workerId && Number(trip.price) === Number(t.price))
                .first();
            if (!existing) {
                await TripDB.addTrip({
                    workerName: t.workerName,
                    workerId: t.workerId,
                    date: t.date,
                    service: t.service,
                    price: Number(t.price),
                    origin: t.origin || '',
                    destination: t.destination || '',
                    notes: t.notes || '',
                    screenshot: null
                });
            }
        }
        return true;
    },

    async pushTrip(trip) {
        return await this.request('addTrip', {
            workerId: trip.workerId,
            workerName: trip.workerName,
            date: trip.date,
            service: trip.service,
            price: trip.price,
            origin: trip.origin || '',
            destination: trip.destination || '',
            notes: trip.notes || ''
        });
    },

    async deleteCloudTrip(tripData) {
        return await this.request('deleteTrip', {
            workerId: tripData.workerId,
            date: tripData.date,
            price: tripData.price
        });
    },

    // ---- Full Sync ----
    async fullSync() {
        if (!this.isConfigured()) return false;
        this._syncing = true;
        SheetsAPI.updateIndicator();
        try {
            // Push all local data to cloud
            const workers = await WorkerDB.getAllWorkers();
            for (const w of workers) await this.pushWorker(w);
            const trips = await TripDB.getAllTrips();
            for (const t of trips) await this.pushTrip(t);
            // Pull cloud data
            await this.syncWorkers();
            await this.syncTrips();
            this._connected = true;
            return true;
        } catch (err) {
            console.warn('Full sync error:', err);
            return false;
        } finally {
            this._syncing = false;
            SheetsAPI.updateIndicator();
        }
    },

    // ---- Connection test ----
    async testConnection() {
        try {
            const result = await this.get('ping');
            this._connected = !!(result && result.status === 'ok');
            return this._connected;
        } catch {
            this._connected = false;
            return false;
        }
    },

    // ---- UI Indicator ----
    updateIndicator() {
        const indicators = document.querySelectorAll('.sync-indicator');
        indicators.forEach(el => {
            if (!this.isConfigured()) {
                el.innerHTML = '<span class="sync-dot offline"></span> Almacenamiento local';
                return;
            }
            if (this._syncing) {
                el.innerHTML = '<span class="sync-dot syncing"></span> Sincronizando...';
                return;
            }
            if (this._connected) {
                el.innerHTML = '<span class="sync-dot online"></span> Google Sheets activo';
            } else {
                el.innerHTML = '<span class="sync-dot offline"></span> Sin conexión a Sheets';
            }
        });
    }
};
