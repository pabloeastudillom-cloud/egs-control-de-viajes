// ============================================================================
// VALIDADOR FISCAL SAT MÉXICO (CFDI 4.0 XML — SIN DEPENDENCIAS)
// ============================================================================

const UUID_RE = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

function extractTagAttrs(xml, tagName) {
    const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}\\b([^>]*)>`, 'i');
    const match = xml.match(re);
    if (!match) return {};
    const attrs = {};
    const attrRe = /([A-Za-z0-9_:-]+)\s*=\s*["']([^"']*)["']/g;
    let m;
    while ((m = attrRe.exec(match[1])) !== null) {
        attrs[m[1].toLowerCase()] = m[2].trim();
    }
    return attrs;
}

/**
 * Parsea un XML CFDI 3.3 / 4.0 sin dependencias externas.
 * Extrae UUID fiscal, RFC emisor/receptor, subtotal, IVA, total y fecha.
 */
function parseCfdiXml(xmlString) {
    const xml = String(xmlString || '').trim();
    if (!xml) {
        return { valid: false, error: 'El archivo XML está vacío.' };
    }
    if (xml.length > 512 * 1024) {
        return { valid: false, error: 'El archivo XML excede el tamaño máximo permitido (512 KB).' };
    }
    if (!/<(?:[a-zA-Z0-9_-]+:)?Comprobante\b/i.test(xml)) {
        return { valid: false, error: 'El archivo no corresponde a un Comprobante CFDI válido.' };
    }

    const comp = extractTagAttrs(xml, 'Comprobante');
    const timbre = extractTagAttrs(xml, 'TimbreFiscalDigital');
    const emisor = extractTagAttrs(xml, 'Emisor');
    const receptor = extractTagAttrs(xml, 'Receptor');
    const impuestos = extractTagAttrs(xml, 'Impuestos');

    const rawUuid = (timbre.uuid || '').trim();
    if (!UUID_RE.test(rawUuid)) {
        return { valid: false, error: 'El XML no contiene un UUID de TimbreFiscalDigital válido.' };
    }

    const total = Number(comp.total);
    if (!Number.isFinite(total) || total <= 0) {
        return { valid: false, error: 'El XML no contiene un monto Total válido mayor a 0.' };
    }

    const subtotal = Number.isFinite(Number(comp.subtotal)) ? Math.round(Number(comp.subtotal) * 100) / 100 : null;
    const iva = Number.isFinite(Number(impuestos.totalimpuestostrasladados))
        ? Math.round(Number(impuestos.totalimpuestostrasladados) * 100) / 100
        : null;

    return {
        valid: true,
        uuid: rawUuid.toUpperCase(),
        rfcEmisor: (emisor.rfc || '').toUpperCase(),
        nombreEmisor: emisor.nombre || '',
        rfcReceptor: (receptor.rfc || '').toUpperCase(),
        nombreReceptor: receptor.nombre || '',
        total: Math.round(total * 100) / 100,
        subtotal,
        iva,
        fecha: (comp.fecha || '').slice(0, 10),
        moneda: (comp.moneda || 'MXN').toUpperCase(),
        folio: comp.folio || ''
    };
}

/**
 * Verifica si el UUID fiscal ya fue registrado en otro viaje activo (no rechazado).
 */
function findDuplicateCfdi(db, uuid, excludeId = null) {
    if (!uuid || !UUID_RE.test(String(uuid).trim())) return null;
    const ex = excludeId ? 'AND id != ?' : '';
    const params = excludeId ? [String(uuid).trim(), Number(excludeId)] : [String(uuid).trim()];
    return db.prepare(`
        SELECT id, worker_id, worker_name, date, service, price, status, cfdi_uuid
        FROM trips
        WHERE status != 'rejected'
          AND UPPER(cfdi_uuid) = UPPER(?)
          ${ex}
        ORDER BY id ASC LIMIT 1
    `).get(...params) || null;
}

module.exports = { parseCfdiXml, findDuplicateCfdi };
