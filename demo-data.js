// ========== DEMO DATA LOADER ==========
const DemoData = {
    workers: [
        { name: 'Carlos López', workerId: 'EMP-001', password: 'pass123' },
        { name: 'María García', workerId: 'EMP-002', password: 'pass123' },
        { name: 'Roberto Hernández', workerId: 'EMP-003', password: 'pass123' },
        { name: 'Ana Martínez', workerId: 'EMP-004', password: 'pass123' },
        { name: 'Jorge Ramírez', workerId: 'EMP-005', password: 'pass123' },
        { name: 'Laura Sánchez', workerId: 'EMP-006', password: 'pass123' },
    ],

    origins: [
        'Oficina Central', 'Sucursal Norte', 'Bodega Sur', 'Planta Querétaro',
        'Oficina Polanco', 'Centro de Distribución', 'Sucursal Reforma'
    ],

    destinations: [
        'Aeropuerto AICM', 'Cliente Corporativo', 'Oficina Central',
        'Hotel Fiesta Americana', 'Centro de Convenciones', 'Planta Industrial',
        'Sucursal Monterrey', 'Oficinas Gobierno', 'Proveedor Materiales'
    ],

    notes: [
        'Reunión con cliente importante', 'Entrega de documentos urgentes',
        'Visita técnica programada', 'Junta de seguimiento proyecto',
        'Capacitación de personal', 'Auditoría trimestral',
        'Viaje de emergencia - falla en equipo', 'Presentación de propuesta comercial',
        '', '', ''
    ],

    async load() {
        // Check if workers already exist
        const existingWorkers = await WorkerDB.getAllWorkers();
        if (existingWorkers.length > 0) {
            console.log('Demo: Ya hay datos cargados');
            return false;
        }

        // Create workers
        for (const w of this.workers) {
            await WorkerDB.addWorker({ name: w.name, workerId: w.workerId, password: w.password });
        }

        // Generate trips
        const trips = [];
        const now = new Date();

        for (let weekOffset = 0; weekOffset < 3; weekOffset++) {
            const activeWorkers = this.shuffle([...this.workers]).slice(0, 3 + Math.floor(Math.random() * 3));

            for (const worker of activeWorkers) {
                const tripCount = 2 + Math.floor(Math.random() * 3);

                for (let i = 0; i < tripCount; i++) {
                    const dayOffset = Math.floor(Math.random() * 5);
                    const date = new Date(now);
                    date.setDate(date.getDate() - (weekOffset * 7) - dayOffset);

                    const service = this.randomFrom(['uber', 'uber', 'uber', 'didi', 'didi', 'otro']);
                    trips.push({
                        workerName: worker.name,
                        workerId: worker.workerId,
                        date: date.toISOString().split('T')[0],
                        service: service,
                        price: this.randomPrice(service),
                        origin: this.randomFrom(this.origins),
                        destination: this.randomFrom(this.destinations),
                        notes: this.randomFrom(this.notes),
                        screenshot: null,
                        createdAt: date.toISOString()
                    });
                }
            }
        }

        for (const trip of trips) {
            await db.trips.add(trip);
        }

        console.log(`Demo: ${this.workers.length} trabajadores y ${trips.length} viajes cargados`);
        return true;
    },

    randomFrom(arr) { return arr[Math.floor(Math.random() * arr.length)]; },

    randomPrice(service) {
        const ranges = { uber: { min: 65, max: 380 }, didi: { min: 55, max: 320 }, otro: { min: 80, max: 250 } };
        const r = ranges[service];
        return Math.round((r.min + Math.random() * (r.max - r.min)) * 100) / 100;
    },

    shuffle(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    },

    async clear() {
        await db.trips.clear();
        await db.workers.clear();
        console.log('Demo: Todos los datos eliminados');
    }
};
