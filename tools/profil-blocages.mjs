// Blocages du fil principal dans un profil du processeur (.cpuprofile de Chromium, CDP Profiler ; ex. celui que
// tests/e2e/entree-carte.spec.js enregistre avec ESME_PROFIL=1) : chaque suite d'échantillons sans « (idle) » de plus de
// N ms (défaut 30), avec les fonctions du jeu (js/, simulator.js) qui y prennent le plus de temps compris, et le temps
// propre des appels du navigateur (WebGL, décodage...).
// Usage : node tools/profil-blocages.mjs <fichier.cpuprofile> [seuil ms] [lignes par blocage]
import { readFileSync } from 'node:fs';

const [file, minArg, linesArg] = process.argv.slice(2);
if (!file) {
    console.error('Usage : node tools/profil-blocages.mjs <fichier.cpuprofile> [seuil ms] [lignes]');
    process.exit(1);
}
const MIN_MS = Number(minArg ?? 30), LINES = Number(linesArg ?? 12);
const profile = JSON.parse(readFileSync(file, 'utf8'));
const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const name = (n) => `${n.callFrame.functionName || '(anonyme)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const isGame = (n) => /\/(js\/|simulator\.js)/.test(n.callFrame.url);
const isIdle = (id) => nodes.get(id).callFrame.functionName === '(idle)';

const times = [];
let t = profile.startTime;
for (const dt of profile.timeDeltas) times.push(t += dt);
const runs = [];
let start = -1;
for (let i = 0; i <= profile.samples.length; i++) {
    const idle = i === profile.samples.length || isIdle(profile.samples[i]);
    if (!idle && start < 0) start = i;
    if (idle && start >= 0) {
        const ms = ((times[i] ?? times[i - 1]) - times[start]) / 1000;
        if (ms >= MIN_MS) runs.push({ start, end: i, ms });
        start = -1;
    }
}
console.log(`${file} : ${runs.length} blocage(s) de ${MIN_MS} ms ou plus`);
for (const run of runs) {
    const game = new Map(), native = new Map();
    for (let i = run.start; i < run.end; i++) {
        const dt = ((times[i + 1] ?? times[i]) - times[i]) / 1000;
        let id = profile.samples[i];
        const leaf = nodes.get(id);
        if (!leaf.callFrame.url) native.set(name(leaf), (native.get(name(leaf)) ?? 0) + dt);
        const seen = new Set();
        for (; id !== undefined; id = parent.get(id)) {
            const n = nodes.get(id);
            if (!isGame(n)) continue;
            const f = name(n);
            if (seen.has(f)) continue;
            seen.add(f);
            game.set(f, (game.get(f) ?? 0) + dt);
        }
    }
    const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, LINES).map(([f, ms]) => `    ${ms.toFixed(1).padStart(7)} ms  ${f}`);
    console.log(`\n+${((times[run.start] - profile.startTime) / 1000).toFixed(0)} ms : blocage de ${run.ms.toFixed(0)} ms`);
    console.log('  jeu (temps compris) :');
    console.log(top(game).join('\n'));
    console.log('  navigateur (temps propre) :');
    console.log(top(native).join('\n'));
}
