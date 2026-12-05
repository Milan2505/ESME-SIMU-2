// Verrou commun de mesure de la carte graphique (tools/verrou-gpu.mjs) : exclusion entre deux processus, verrou d'un
// processus mort repris (processus tué sans préavis, pid réutilisé, machine redémarrée), rendu sur erreur non
// rattrapée, verrou hérité par un processus enfant, fichier du verrou dans le dossier .git commun. Fichier du verrou
// dans un dossier système temporaire jetable (ESME_VERROU_GPU_FICHIER), jamais le vrai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fichierVerrouGpu, prendreVerrouGpu, tenantMort } from '../tools/verrou-gpu.mjs';

const MODULE = pathToFileURL(join(import.meta.dirname, '..', 'tools', 'verrou-gpu.mjs')).href;
const quiet = () => {};

function dossier() {
    const dir = mkdtempSync(join(tmpdir(), 'esme-verrou-gpu-'));
    return { fichier: join(dir, 'verrou.json'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// Processus Node qui exécute `code` (module) avec le verrou dans `fichier` ; rend { child, lines: promesse de ligne }
function enfant(fichier, code, env = {}) {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `const { prendreVerrouGpu } = await import(${JSON.stringify(MODULE)});\n${code}`],
        { env: { ...process.env, ESME_VERROU_GPU: '', ...env, ESME_VERROU_GPU_FICHIER: fichier }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const waiters = [];
    child.stdout.on('data', (d) => {
        out += d;
        for (const w of [...waiters]) if (out.includes(w.text)) { waiters.splice(waiters.indexOf(w), 1); w.done(); }
    });
    child.stderr.on('data', (d) => { out += d; });
    const exited = new Promise((done) => child.on('exit', (code) => done(code)));
    return {
        child, exited, output: () => out,
        wait: (text) => (out.includes(text) ? Promise.resolve() : new Promise((done) => waiters.push({ text, done }))),
    };
}

test('fichier du verrou : dossier .git commun, le même pour toutes les copies', () => {
    const saved = process.env.ESME_VERROU_GPU_FICHIER;
    delete process.env.ESME_VERROU_GPU_FICHIER;
    try {
        const f = fichierVerrouGpu(import.meta.dirname);
        assert.match(f.replace(/\\/g, '/'), /\.git\/esme-verrou-gpu\.json$/);
        assert.equal(f.replace(/\\/g, '/').includes('/worktrees/'), false);   // (dossier commun, pas celui de la copie)
    } finally {
        if (saved !== undefined) process.env.ESME_VERROU_GPU_FICHIER = saved;
    }
});

test('exclusion entre deux processus, puis verrou du processus tué sans préavis repris', async () => {
    const { fichier, cleanup } = dossier();
    const a = enfant(fichier, "await prendreVerrouGpu({ nom: 'banc A' }); console.log('TENU'); setInterval(() => {}, 1000);");
    try {
        await a.wait('TENU');
        const info = JSON.parse(readFileSync(fichier, 'utf8'));
        assert.equal(info.pid, a.child.pid);
        assert.equal(info.nom, 'banc A');
        assert.ok(info.copie && info.commande && info.heure);
        // (tenu par A : B attend puis renonce, avec un message qui nomme A)
        const messages = [];
        await assert.rejects(prendreVerrouGpu({ nom: 'banc B', fichier, attenteMax: 600, essaiMs: 100, log: (t) => messages.push(t) }),
            (e) => e.message.includes(`pid ${a.child.pid}`) && e.message.includes('banc A'));
        assert.ok(messages.some((m) => m.includes('banc B attend') && m.includes(`pid ${a.child.pid}`)));
        assert.ok(existsSync(fichier));
        // (A tué sans préavis : le fichier reste, B le reprend)
        a.child.kill('SIGKILL');
        await a.exited;
        assert.ok(existsSync(fichier));
        const repris = [];
        const rendre = await prendreVerrouGpu({ nom: 'banc B', fichier, attenteMax: 10_000, essaiMs: 100, log: (t) => repris.push(t) });
        assert.equal(JSON.parse(readFileSync(fichier, 'utf8')).pid, process.pid);
        assert.ok(repris.some((m) => m.includes('verrou mort repris')));
        rendre();
        assert.equal(existsSync(fichier), false);
        rendre();   // (idempotent)
    } finally {
        a.child.kill('SIGKILL');
        cleanup();
    }
});

test('le second processus prend le verrou dès que le premier le rend', async () => {
    const { fichier, cleanup } = dossier();
    const a = enfant(fichier, "const rendre = await prendreVerrouGpu({ nom: 'A' }); console.log('TENU'); process.stdin.once('data', () => { rendre(); console.log('RENDU'); setInterval(() => {}, 1000); });");
    try {
        await a.wait('TENU');
        let pris = false;
        const b = prendreVerrouGpu({ nom: 'B', fichier, attenteMax: 20_000, essaiMs: 50, log: quiet }).then((r) => { pris = true; return r; });
        await new Promise((r) => setTimeout(r, 400));
        assert.equal(pris, false);
        a.child.stdin.write('x\n');
        await a.wait('RENDU');
        const rendre = await b;
        assert.equal(JSON.parse(readFileSync(fichier, 'utf8')).pid, process.pid);
        rendre();
    } finally {
        a.child.kill('SIGKILL');
        cleanup();
    }
});

test('rendu sur erreur non rattrapée et sur process.exit', async () => {
    const { fichier, cleanup } = dossier();
    try {
        const a = enfant(fichier, "await prendreVerrouGpu({ nom: 'A' }); console.log('TENU'); setTimeout(() => { throw new Error('banc en panne'); }, 50);");
        assert.notEqual(await a.exited, 0);
        assert.match(a.output(), /TENU/);
        assert.match(a.output(), /banc en panne/);
        assert.equal(existsSync(fichier), false);
        const b = enfant(fichier, "await prendreVerrouGpu({ nom: 'B' }); console.log('TENU'); process.exit(3);");
        assert.equal(await b.exited, 3);
        assert.equal(existsSync(fichier), false);
        const c = enfant(fichier, "await prendreVerrouGpu({ nom: 'C' }); console.log('TENU'); await Promise.reject(new Error('rejet'));");
        assert.notEqual(await c.exited, 0);
        assert.match(c.output(), /TENU/);
        assert.equal(existsSync(fichier), false);
    } finally {
        cleanup();
    }
});

test('verrou mort repris : pid réutilisé par un autre processus, machine redémarrée, fichier illisible ancien', async () => {
    const { fichier, cleanup } = dossier();
    const vivant = enfant(fichier, 'setInterval(() => {}, 1000); console.log("LA");');
    try {
        await vivant.wait('LA');
        const base = { nom: 'ancien', copie: 'x', commande: 'y', heure: 'z', machine: undefined, jeton: 'j1' };
        // (pid d'un processus vivant, mais démarré une heure plus tard que l'ancien tenant : pid réutilisé)
        const reutilise = { ...base, pid: vivant.child.pid, demarrage: Date.now() - 3_600_000 };
        assert.match(tenantMort(reutilise) ?? '', /repris par un autre processus/);
        // (pid vivant et bonne heure de démarrage : vivant)
        assert.equal(tenantMort({ ...base, pid: vivant.child.pid }), null);
        // (machine démarrée à une autre heure : redémarrée depuis)
        const redemarre = { ...base, pid: vivant.child.pid, demarrageMachine: Date.now() - uptime() * 1000 - 86_400_000 };
        assert.match(tenantMort(redemarre) ?? '', /machine redémarrée/);
        for (const mort of [reutilise, redemarre]) {
            writeFileSync(fichier, JSON.stringify(mort));
            const rendre = await prendreVerrouGpu({ nom: 'nouveau', fichier, attenteMax: 10_000, essaiMs: 50, log: quiet });
            assert.equal(JSON.parse(readFileSync(fichier, 'utf8')).pid, process.pid);
            rendre();
        }
        // (fichier illisible récent : en cours d'écriture, attendu ; ancien : repris)
        writeFileSync(fichier, '{');
        await assert.rejects(prendreVerrouGpu({ nom: 'nouveau', fichier, attenteMax: 300, essaiMs: 50, log: quiet }));
        const { utimesSync } = await import('node:fs');
        const vieux = new Date(Date.now() - 60_000);
        utimesSync(fichier, vieux, vieux);
        const rendre = await prendreVerrouGpu({ nom: 'nouveau', fichier, attenteMax: 10_000, essaiMs: 50, log: quiet });
        rendre();
        assert.equal(existsSync(fichier), false);
    } finally {
        vivant.child.kill('SIGKILL');
        cleanup();
    }
});

test('processus enfant du tenant : verrou hérité, sans attente ; autre processus : attente', async () => {
    const { fichier, cleanup } = dossier();
    const rendre = await prendreVerrouGpu({ nom: 'lanceur', fichier, log: quiet });
    try {
        const jeton = JSON.parse(readFileSync(fichier, 'utf8')).jeton;
        assert.equal(process.env.ESME_VERROU_GPU, jeton);
        const fils = enfant(fichier, "const r = await prendreVerrouGpu({ nom: 'worker', attenteMax: 2000 }); r(); console.log('HERITE');", { ESME_VERROU_GPU: jeton });
        assert.equal(await fils.exited, 0, fils.output());
        assert.match(fils.output(), /HERITE/);
        assert.ok(existsSync(fichier));   // (le rendu de l'enfant ne rend pas le verrou du parent)
        const autre = enfant(fichier, "try { await prendreVerrouGpu({ nom: 'autre', attenteMax: 300, essaiMs: 50, log: () => {} }); console.log('PRIS'); } catch { console.log('REFUSE'); }");
        await autre.exited;
        assert.match(autre.output(), /REFUSE/);
        // (dans le même processus : compté, rendu au dernier rendre())
        const encore = await prendreVerrouGpu({ nom: 'lanceur', fichier, log: quiet });
        encore();
        assert.ok(existsSync(fichier));
    } finally {
        rendre();
        cleanup();
    }
    assert.equal(existsSync(fichier), false);
    assert.equal(process.env.ESME_VERROU_GPU, undefined);
});
