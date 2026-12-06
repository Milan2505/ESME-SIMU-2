// Mesures du chantier outillage-rapide (06/12/2026), sous le verrou GPU commun (tools/verrou-gpu.mjs : aucun autre banc
// ni check:full sur la carte graphique pendant la série) :
// 1. Cache des shaders : un même test (vol.spec.js, Campagne · F-15) joué REPETITIONS fois de suite dans un seul
//    navigateur (--repeat-each, 1 worker). Le 1er passage part d'un navigateur neuf (programmes compilés à froid), les
//    suivants trouvent les caches du navigateur chauds. L'écart froid - chaud borne ce qu'un cache des shaders conservé
//    entre les lancements ferait gagner au 1er test de chaque worker (un navigateur par worker, gardé pour tous ses tests).
//    Gain possible sur test:e2e entier <= workers x (froid - chaud) / durée de test:e2e.
// 2. Nombre de simulateurs : npm run test:e2e entier avec ESME_E2E_WORKERS = 3, 5, 6 (--workers=3,5,6) : durée, réussis,
//    échecs.
// Résultat : test-results/mesure-essais-rapides.json (et une ligne par mesure dans la sortie).
//   node tools/mesure-essais-rapides.mjs [--workers=3,5,6] [--repetitions=3] [--sans-cache] [--sans-workers]
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prendreVerrouGpu } from './verrou-gpu.mjs';

const opt = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? def;
const WORKERS = opt('workers', '3,5,6').split(',').map(Number);
const REPETITIONS = Number(opt('repetitions', 3));
const OUT = join('test-results', 'mesure-essais-rapides');
mkdirSync(OUT, { recursive: true });
const result = { date: new Date().toISOString(), cache: null, workers: [] };
const save = () => writeFileSync(join('test-results', 'mesure-essais-rapides.json'), JSON.stringify(result, null, 2));

// Lance Playwright avec le rapport JSON dans un fichier ; rend { seconds, report }
function playwright(args, env = {}, name = 'essai') {
    const file = join(OUT, `${name}.json`);
    const started = Date.now();
    spawnSync('npx', ['playwright', 'test', '--reporter=json', ...args], { shell: true, stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: file, ...env } });
    const seconds = (Date.now() - started) / 1000;
    let report = null;
    try { report = JSON.parse(readFileSync(file, 'utf8')); } catch { /* rapport absent : lancement raté */ }
    return { seconds, report };
}
// Résultats de chaque test (toutes répétitions) : { title, repeat, status, duration (s) }
function results(report) {
    const out = [];
    const walk = (suite, path) => {
        for (const spec of suite.specs ?? []) for (const t of spec.tests) for (const r of t.results) {
            out.push({ title: [...path, spec.title].join(' › '), project: t.projectName, repeat: t.repeatEachIndex ?? 0, status: r.status, duration: r.duration / 1000 });
        }
        for (const s of suite.suites ?? []) walk(s, [...path, s.title]);
    };
    for (const s of report?.suites ?? []) walk(s, []);
    return out;
}

const release = await prendreVerrouGpu({ nom: 'mesure-essais-rapides', attenteMax: Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 240) * 60_000 });
try {
    if (!process.argv.includes('--sans-cache')) {
        const run = playwright(['tests/e2e/vol.spec.js', '-g', '"campagne · f15 :"', '--project=chromium', '--workers=1', `--repeat-each=${REPETITIONS}`], {}, 'cache');
        const runs = results(run.report).sort((a, b) => a.repeat - b.repeat);
        const cold = runs[0]?.duration ?? null;
        const warm = runs.slice(1).map((r) => r.duration);
        const warmMean = warm.length ? warm.reduce((a, b) => a + b, 0) / warm.length : null;
        result.cache = { test: runs[0]?.title, passages: runs.map((r) => ({ repeat: r.repeat, status: r.status, seconds: +r.duration.toFixed(1) })),
            froid: cold && +cold.toFixed(1), chaud: warmMean && +warmMean.toFixed(1), ecart: cold && warmMean && +(cold - warmMean).toFixed(1) };
        console.log(`[mesure] cache des shaders : froid ${result.cache.froid} s, chaud ${result.cache.chaud} s, écart ${result.cache.ecart} s (${runs.map((r) => r.status).join(', ')})`);
        save();
    }
    if (!process.argv.includes('--sans-workers')) {
        for (const n of WORKERS) {
            const run = playwright([], { ESME_E2E_WORKERS: String(n) }, `workers-${n}`);
            const all = results(run.report);
            const failed = all.filter((r) => r.status !== 'passed' && r.status !== 'skipped');
            const entry = { workers: n, seconds: Math.round(run.seconds), minutes: +(run.seconds / 60).toFixed(1), tests: all.length,
                passed: all.filter((r) => r.status === 'passed').length, failed: failed.map((r) => `${r.project} › ${r.title} (${r.status})`) };
            result.workers.push(entry);
            console.log(`[mesure] ${n} simulateurs : ${entry.minutes} min, ${entry.passed}/${entry.tests} réussis${failed.length ? `, échecs : ${entry.failed.join(' ; ')}` : ''}`);
            save();
        }
        // Gain possible d'un cache des shaders conservé : borne supérieure sur test:e2e (3 simulateurs)
        const base = result.workers.find((w) => w.workers === 3);
        if (result.cache?.ecart != null && base) {
            result.cache.gainMax = +(3 * Math.max(0, result.cache.ecart) / base.seconds * 100).toFixed(1);
            console.log(`[mesure] cache des shaders : gain possible au plus ${result.cache.gainMax} % de test:e2e (3 simulateurs)`);
            save();
        }
    }
} finally {
    release();
}
