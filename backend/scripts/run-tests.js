// Runner de `npm test`: levanta un servidor aislado (datos temporales), corre todas las suites y lo apaga.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ROOT_WEB = path.join(ROOT, '..');
const PORT = process.env.TEST_PORT || '4017';
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'egs-test-'));

function walk(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', 'data', 'uploads', 'mobile', '.git'].includes(e.name)) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, out);
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}

function staticChecks() {
    console.log('\n[1/4] Calidad estática');
    const files = [...walk(ROOT_WEB), ...walk(path.join(ROOT, 'scripts'))];
    for (const f of new Set(files)) {
        const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`node --check falló en ${path.relative(ROOT_WEB, f)}\n${r.stderr}`);
    }
    console.log(`  ✓ node --check OK en ${new Set(files).size} archivos .js`);

    const css = fs.readFileSync(path.join(ROOT_WEB, 'index.css'), 'utf8');
    const o = (css.match(/\{/g) || []).length, c = (css.match(/\}/g) || []).length;
    if (o !== c) throw new Error(`CSS desbalanceado: { ${o} / } ${c}`);
    console.log(`  ✓ index.css balanceado (${o}/${c})`);

    const dialogRe = /\b(?<![.\w])(alert|confirm|prompt)\s*\(/;
    const offenders = [];
    for (const f of fs.readdirSync(ROOT_WEB).filter(n => n.endsWith('.js'))) {
        fs.readFileSync(path.join(ROOT_WEB, f), 'utf8').split('\n').forEach((l, i) => {
            if (dialogRe.test(l) && !l.trim().startsWith('//')) offenders.push(`${f}:${i + 1}`);
        });
    }
    if (offenders.length) throw new Error(`Diálogos nativos encontrados: ${offenders.join(', ')}`);
    console.log('  ✓ 0 diálogos nativos (alert/confirm/prompt)');

    const idx = fs.readFileSync(path.join(ROOT_WEB, 'index.html'), 'utf8');
    const alt = fs.readFileSync(path.join(ROOT_WEB, '200.html'), 'utf8');
    if (idx !== alt) throw new Error('200.html no está sincronizado con index.html');
    const sw = fs.readFileSync(path.join(ROOT_WEB, 'sw.js'), 'utf8');
    const ver = (sw.match(/trip-tracker-v(\d+)/) || [])[1];
    const stale = (idx.match(/\?v=(\d+)/g) || []).filter(v => v !== `?v=${ver}`);
    if (stale.length) throw new Error(`Versiones de caché inconsistentes con sw.js v${ver}: ${[...new Set(stale)].join(', ')}`);
    console.log(`  ✓ 200.html sincronizado · caché consistente (v${ver})`);
}

async function waitHealth(ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch { /* retry */ }
        await new Promise(r => setTimeout(r, 250));
    }
    throw new Error('El servidor de pruebas no respondió a tiempo');
}

function run(script) {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', script)], { env: { ...process.env, API_URL: BASE }, encoding: 'utf8' });
    process.stdout.write(r.stdout || '');
    if (r.status !== 0) { process.stderr.write(r.stderr || ''); throw new Error(`${script} falló`); }
}

(async () => {
    staticChecks();
    const server = spawn(process.execPath, [path.join(ROOT, 'src', 'server.js')], {
        cwd: ROOT,
        env: { ...process.env, PORT, DATA_DIR: tmp, UPLOADS_DIR: path.join(tmp, 'uploads'), NODE_ENV: 'test' },
        stdio: ['ignore', 'ignore', 'inherit']
    });
    try {
        await waitHealth();
        console.log('\n[2/4] Suite funcional (smoke-test)');
        run('smoke-test.js');
        console.log('\n[3/4] Seguridad, gobernanza y rendimiento (security-audit)');
        run('security-audit.js');
        console.log('\n[4/4] Resultado');
        console.log('  ALL_SUITES_PASSED ✔');
    } finally {
        server.kill();
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
    }
})().catch((e) => { console.error('\nNPM TEST FALLÓ:', e.message); process.exitCode = 1; });
