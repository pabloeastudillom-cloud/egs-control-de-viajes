const { db, getReimbursementCap, getGeminiApiKey, decryptClabe } = require('../db');
const { budgetStatus, simulateWhatIf, getPolicy } = require('./governance');

// ============================================================================
// COPILOTO FINANCIERO "ASK EGS" (HÍBRIDO SQLITE EN VIVO + GEMINI OPCIONAL)
// ============================================================================

function money(n) {
    return `$${Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildSnapshot() {
    const cap = getReimbursementCap();
    const policy = getPolicy();
    const month = new Date().toISOString().slice(0, 7);
    const trips = db.prepare('SELECT * FROM trips ORDER BY date DESC, id DESC').all();
    const active = trips.filter(t => t.status !== 'rejected');
    const pending = trips.filter(t => t.status === 'pending');
    const approved = trips.filter(t => t.status === 'approved');
    const unpaid = approved.filter(t => !t.paid_at);

    const sum = (arr, fn) => Math.round(arr.reduce((s, x) => s + Number(fn(x) || 0), 0) * 100) / 100;

    const byWorker = new Map();
    const byService = new Map();
    for (const t of active) {
        const wk = t.worker_id || 'N/A';
        const w = byWorker.get(wk) || { workerId: wk, name: t.worker_name, trips: 0, reimbursed: 0, overCap: 0 };
        w.trips += 1;
        w.reimbursed += Number(t.reimbursed_amount || 0);
        if (cap > 0 && Number(t.price) > cap) w.overCap += 1;
        byWorker.set(wk, w);

        const sv = t.service || 'otro';
        const s = byService.get(sv) || { service: sv, trips: 0, reported: 0, reimbursed: 0 };
        s.trips += 1;
        s.reported += Number(t.price || 0);
        s.reimbursed += Number(t.reimbursed_amount || 0);
        byService.set(sv, s);
    }

    const topWorkers = [...byWorker.values()]
        .map(w => ({ ...w, reimbursed: Math.round(w.reimbursed * 100) / 100 }))
        .sort((a, b) => b.reimbursed - a.reimbursed)
        .slice(0, 5);

    const services = [...byService.values()]
        .map(s => ({
            service: s.service,
            trips: s.trips,
            avgPrice: s.trips > 0 ? Math.round((s.reported / s.trips) * 100) / 100 : 0,
            reimbursed: Math.round(s.reimbursed * 100) / 100
        }))
        .sort((a, b) => a.avgPrice - b.avgPrice);

    const riskyTrips = active
        .filter(t => t.duplicate_of_id || t.trust_lane === 'red' || t.policy_flags)
        .slice(0, 5)
        .map(t => ({
            id: t.id,
            workerName: t.worker_name,
            date: t.date,
            service: t.service,
            price: Number(t.price),
            trustScore: t.trust_score !== null && t.trust_score !== undefined ? Number(t.trust_score) : null,
            reason: t.duplicate_reason || (t.policy_flags ? 'Excede política' : 'Carril rojo')
        }));

    const workersMissingClabe = db.prepare("SELECT clabe FROM users WHERE role = 'worker' AND active = 1")
        .all()
        .filter(u => !/^\d{18}$/.test(String(decryptClabe(u.clabe) || '').trim())).length;

    const autoApprovedCount = trips.filter(t => t.auto_approved).length;
    const cfdiVerifiedCount = active.filter(t => t.cfdi_verified).length;

    return {
        month,
        cap,
        policy,
        budget: budgetStatus(month),
        counts: {
            total: trips.length,
            active: active.length,
            pending: pending.length,
            approved: approved.length,
            rejected: trips.filter(t => t.status === 'rejected').length,
            unpaidApproved: unpaid.length,
            autoApprovedCount,
            cfdiVerifiedCount
        },
        totals: {
            reimbursed: sum(active, t => t.reimbursed_amount),
            reported: sum(active, t => t.price),
            pendingMxn: sum(pending, t => t.reimbursed_amount),
            unpaidMxn: sum(unpaid, t => t.reimbursed_amount)
        },
        topWorkers,
        services,
        riskyTrips,
        workersMissingClabe
    };
}

function deterministicAnswer(question, snap) {
    const q = String(question || '').toLowerCase();
    let answer = '';
    let highlights = [];
    let citedTrips = [];

    const capMatch = q.match(/(?:tope|limite|límite|a)\s*\$?\s*(\d{2,3})/);
    const simAsked = /what.?if|simula|tope|ahorr|baj|sub/i.test(q);

    if (simAsked) {
        const targetCap = capMatch ? Number(capMatch[1]) : Math.max(60, snap.cap - 20);
        const sim = simulateWhatIf({ cap: targetCap });
        answer = `Simulando un tope de ${money(sim.simulatedCap)} por viaje (actual: ${money(sim.currentCap)}), el desembolso pasaría de ${money(sim.currentTotal)} a ${money(sim.simulatedTotal)}, generando un ahorro de ${money(sim.savings)} (${sim.savingsPct}% menos) sobre ${sim.impactedTrips} viajes y un ahorro anual estimado de ${money(sim.annualizedSavings)}.`;
        highlights = [
            { label: 'Tope simulado', value: money(sim.simulatedCap) },
            { label: 'Ahorro en periodo', value: `${money(sim.savings)} (${sim.savingsPct}%)` },
            { label: 'Proyección anual', value: money(sim.annualizedSavings) },
            { label: 'Viajes impactados', value: String(sim.impactedTrips) }
        ];
    } else if (/riesg|anomal|duplicad|fraude|sospech|rojo|politica|política/i.test(q)) {
        citedTrips = snap.riskyTrips;
        answer = citedTrips.length > 0
            ? `Detecté ${citedTrips.length} viaje(s) prioritarios con alertas de política, carril rojo o posible duplicado. Te recomiendo revisarlos antes de autorizar el lote SPEI.`
            : `Tu operación está limpia: no hay viajes activos marcados con duplicados, carril rojo o infracciones de política.`;
        highlights = [
            { label: 'Viajes con alertas', value: String(citedTrips.length) },
            { label: 'Pendientes totales', value: String(snap.counts.pending) },
            { label: 'Colaboradores sin CLABE', value: String(snap.workersMissingClabe) }
        ];
    } else if (/sede|presup|hermosillo|chihuahua|mexicali|burn/i.test(q)) {
        const sedes = snap.budget.sedes || [];
        const lines = sedes.map(s => `${s.location}: ${money(s.spent)} / ${money(s.budget)} (${s.pct}%)`).join(' · ');
        answer = `Presupuesto de ${snap.budget.month}: consumo global del ${snap.budget.totalPct}% (${money(snap.budget.totalSpent)} de ${money(snap.budget.totalBudget)}). Desglose: ${lines}.`;
        highlights = sedes.map(s => ({ label: s.location, value: `${s.pct}% · Proy. ${money(s.projected)}` }));
    } else if (/spei|pagar|pendient|clabe|nomina|nómina|liquid/i.test(q)) {
        answer = `Tienes ${snap.counts.pending} viaje(s) por autorizar (${money(snap.totals.pendingMxn)}) y ${snap.counts.unpaidApproved} aprobado(s) listos para dispersión SPEI por ${money(snap.totals.unpaidMxn)}. Hay ${snap.workersMissingClabe} colaborador(es) activos sin CLABE capturada.`;
        highlights = [
            { label: 'Listo para SPEI', value: money(snap.totals.unpaidMxn) },
            { label: 'Por aprobar', value: `${snap.counts.pending} (${money(snap.totals.pendingMxn)})` },
            { label: 'Faltan CLABE', value: String(snap.workersMissingClabe) }
        ];
    } else if (/uber|didi|indrive|barato|caro|servicio|promedio/i.test(q)) {
        const best = snap.services[0];
        const summary = snap.services.map(s => `${s.service.toUpperCase()}: prom. ${money(s.avgPrice)} (${s.trips} viajes)`).join(' · ');
        answer = best
            ? `El servicio con tarifa promedio más económica es ${best.service.toUpperCase()} con ${money(best.avgPrice)} por viaje. Comparativa: ${summary}.`
            : 'Aún no hay suficientes viajes para comparar plataformas.';
        highlights = snap.services.map(s => ({ label: s.service.toUpperCase(), value: `${money(s.avgPrice)} · ${s.trips} viajes` }));
    } else if (/cfdi|xml|sat|deduc|factura|carril|green|touchless/i.test(q)) {
        const dedPct = snap.counts.active > 0 ? Math.round((snap.counts.cfdiVerifiedCount / snap.counts.active) * 1000) / 10 : 0;
        const touchPct = snap.counts.total > 0 ? Math.round((snap.counts.autoApprovedCount / snap.counts.total) * 1000) / 10 : 0;
        answer = `Índice de deducibilidad SAT (CFDI 4.0 verificado): ${dedPct}% (${snap.counts.cfdiVerifiedCount} de ${snap.counts.active} viajes activos). El Carril Verde está ${snap.policy.autoApproveEnabled ? 'ACTIVO' : 'en modo manual'} con ${touchPct}% de auto-aprobación histórica.`;
        highlights = [
            { label: 'Deducibilidad SAT', value: `${dedPct}%` },
            { label: 'Auto-aprobados', value: `${snap.counts.autoApprovedCount} (${touchPct}%)` },
            { label: 'Carril Verde', value: snap.policy.autoApproveEnabled ? `Activo ≥${snap.policy.autoApproveMinScore}` : 'Desactivado' }
        ];
    } else if (/quien|colaborador|trabajador|top|ranking|gast/i.test(q)) {
        const top = snap.topWorkers[0];
        const list = snap.topWorkers.map((w, i) => `${i + 1}. ${w.name} (${money(w.reimbursed)}, ${w.trips} viajes)`).join(' · ');
        answer = top
            ? `El colaborador con mayor reembolso acumulado es ${top.name} con ${money(top.reimbursed)} en ${top.trips} viajes. Ranking: ${list}.`
            : 'Aún no hay viajes activos para generar el ranking.';
        highlights = snap.topWorkers.slice(0, 4).map(w => ({ label: w.name, value: `${money(w.reimbursed)} (${w.trips})` }));
    } else {
        citedTrips = snap.riskyTrips.slice(0, 3);
        answer = `Resumen ejecutivo (${snap.budget.month}): ${snap.counts.active} viajes activos por ${money(snap.totals.reimbursed)} reembolsados (${snap.budget.totalPct}% del presupuesto mensual). Hay ${snap.counts.pending} por aprobar (${money(snap.totals.pendingMxn)}), ${snap.counts.unpaidApproved} listos para SPEI (${money(snap.totals.unpaidMxn)}) y ${snap.riskyTrips.length} con alertas de control.`;
        highlights = [
            { label: 'Reembolsado total', value: money(snap.totals.reimbursed) },
            { label: 'Presupuesto mes', value: `${snap.budget.totalPct}%` },
            { label: 'Listo para SPEI', value: money(snap.totals.unpaidMxn) },
            { label: 'Alertas activas', value: String(snap.riskyTrips.length) }
        ];
    }

    return { answer, highlights, citedTrips, engine: 'egs-analytics' };
}

async function synthesizeWithGemini(question, snap, fallback) {
    const apiKey = getGeminiApiKey();
    if (!apiKey) return fallback;

    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const prompt = [
            'Eres Ask EGS, copiloto CFO de EGS Control de Viajes (México).',
            'Responde en español ejecutivo en máximo 3 oraciones claras usando SOLO las cifras verificadas del JSON.',
            `Pregunta: ${question}`,
            `Datos reales: ${JSON.stringify(snap)}`
        ].join('\n');

        const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.2, maxOutputTokens: 240 }
                })
            }
        );
        if (!resp.ok) return fallback;
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text || text.length < 15) return fallback;
        return { ...fallback, answer: text, engine: `gemini (${model})` };
    } catch {
        return fallback;
    } finally {
        clearTimeout(timer);
    }
}

async function answerExecutiveQuestion(question) {
    const snap = buildSnapshot();
    const base = deterministicAnswer(question, snap);
    return await synthesizeWithGemini(question, snap, base);
}

module.exports = { answerExecutiveQuestion };
