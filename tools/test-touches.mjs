// npm run test:touches (06/12/2026, chantier outillage-rapide) : pendant le travail, seulement les tests de bout en bout
// touchés depuis origin/main (modifications non commitées comprises). check:full reste obligatoire avant le commit final.
//
// Sélection :
// - seuls des fichiers de tests/ ou de la configuration ont changé : playwright test --only-changed=origin/main (specs
//   modifiées, et celles qui importent un fichier modifié, d'après le graphe des imports de Playwright) ;
// - un fichier du jeu a changé (js/, css/, simulator.js, index.html…) : --only-changed n'y voit rien (les tests chargent le
//   jeu dans le navigateur, sans l'importer : un module de js/ modifié seul ne sélectionnait aucun test, mesuré le
//   06/12/2026). Specs choisies par le nom : celles dont le texte nomme le module (nom du fichier, ou son premier mot :
//   F15Model -> « F15Model » ou « F15 », mot entier, casse ignorée) ; aucune : test de fumée (SMOKE). Plus les specs
//   modifiées et celles qui importent (de proche en proche) un fichier modifié de tests/e2e/.
// La sélection et sa raison sont écrites avant le lancement.
// Sous le verrou GPU commun (tools/verrou-gpu.mjs), comme check:full : pris avant Playwright, hérité par ses workers
// (ESME_VERROU_GPU), rendu à la fin, même en échec.
// Arguments : passés à Playwright (ex. npm run test:touches -- --project=chromium) ; ESME_TOUCHES_BASE : autre base.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prendreVerrouGpu } from './verrou-gpu.mjs';

export const SMOKE = ['tests/e2e/vol.spec.js'];
const E2E = 'tests/e2e/';
// (hors du jeu : n'en sélectionne aucun test par le nom)
const isGameFile = (f) => !f.startsWith('tests/') && !f.startsWith('docs/') && !f.startsWith('tools/') && !f.startsWith('.')
    && !/^(package(-lock)?\.json|playwright\..*\.js|eslint\.config\.js|CLAUDE\.md|README.*)$/.test(f)
    && /\.(m?js|css|html|json|glsl)$/.test(f);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Mots qui désignent un fichier du jeu : son nom, et le premier mot de son nom (F15Model -> F15)
export function namesOf(file) {
    const name = basename(file).replace(/\.[^.]+$/, '');
    const first = name.match(/^[A-Z0-9]+(?=[A-Z][a-z]|$)|^[A-Z0-9]?[a-z0-9]+/)?.[0];
    return [...new Set([name, first].filter((n) => n && n.length >= 3))];
}
const importsOf = (text) => [...text.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map((m) => E2E + m[1]);

// changed : fichiers modifiés (chemins du dépôt) ; specs : { chemin: texte } des specs de npm run test:e2e ;
// helpers : { chemin: texte } des autres fichiers de tests/e2e/ (importés par les specs)
export function selectTests({ changed, specs, helpers = {}, base = 'origin/main' }) {
    const game = changed.filter(isGameFile);
    if (!game.length) return { argv: ['--only-changed=' + base], reason: 'seuls des fichiers de test ou d\'outillage ont changé : --only-changed' };
    const picked = new Set();
    const why = [];
    for (const file of game) {
        const names = namesOf(file);
        const re = new RegExp(`\\b(${names.map(escape).join('|')})\\b`, 'i');
        const hits = Object.keys(specs).filter((s) => re.test(specs[s]));
        hits.forEach((s) => picked.add(s));
        why.push(`${file} (${names.join(', ')}) : ${hits.length} spec(s)`);
    }
    // Fichiers de tests/e2e/ modifiés : specs modifiées, et celles qui les importent de proche en proche
    const all = { ...helpers, ...specs };
    const touched = new Set(changed.filter((f) => f.startsWith(E2E)));
    for (let grew = true; grew;) {
        grew = false;
        for (const [f, text] of Object.entries(all)) if (!touched.has(f) && importsOf(text).some((i) => touched.has(i))) { touched.add(f); grew = true; }
    }
    for (const f of touched) if (f in specs) picked.add(f);
    if (!picked.size) { SMOKE.forEach((s) => picked.add(s)); why.push('aucune spec ne les nomme : test de fumée'); }
    return { argv: [...picked].sort(), reason: why.join(' ; ') };
}

// Specs touchées par des fichiers modifiés, mêmes règles que selectTests sans repli sur le test de fumée (train de
// fusion, US-008 : un test en échec « touche un fichier du récit » s'il est dans cet ensemble) : spec modifiée, spec qui
// importe de proche en proche un fichier modifié de tests/e2e/, spec dont le texte nomme un module du jeu modifié
export function specsTouchees({ changed, specs, helpers = {} }) {
    const picked = new Set();
    for (const file of changed.filter(isGameFile)) {
        const names = namesOf(file);
        if (!names.length) continue;
        const re = new RegExp(`\\b(${names.map(escape).join('|')})\\b`, 'i');
        for (const s of Object.keys(specs)) if (re.test(specs[s])) picked.add(s);
    }
    const all = { ...helpers, ...specs };
    const touched = new Set(changed.filter((f) => f.startsWith(E2E)));
    for (let grew = true; grew;) {
        grew = false;
        for (const [f, text] of Object.entries(all)) if (!touched.has(f) && importsOf(text).some((i) => touched.has(i))) { touched.add(f); grew = true; }
    }
    for (const f of touched) if (f in specs) picked.add(f);
    return picked;
}

// Fichiers modifiés depuis la base (commits, copie de travail, fichiers nouveaux non ignorés)
export function changedFiles(base, cwd = process.cwd()) {
    const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).split('\n').map((l) => l.trim()).filter(Boolean);
    return [...new Set([...git('diff', '--name-only', base), ...git('ls-files', '--others', '--exclude-standard')])];
}
// Specs de npm run test:e2e (mêmes exclusions que playwright.config.js : testIgnore) et autres fichiers de tests/e2e/
// (liste lue dans le texte de la configuration : l'importer lancerait la détection de la carte graphique)
export function ignoredSpecs(configText) {
    const list = configText.match(/\btestIgnore:\s*\[([^\]]*)\]/)?.[1] ?? '';
    return [...list.matchAll(/'\*\*\/([^']+)'/g)].map((m) => m[1]);
}
export function e2eFiles(cwd) {
    const ignored = ignoredSpecs(readFileSync(join(cwd, 'playwright.config.js'), 'utf8'));
    const specs = {}, helpers = {};
    for (const f of readdirSync(join(cwd, E2E))) {
        if (!f.endsWith('.js')) continue;
        const text = readFileSync(join(cwd, E2E, f), 'utf8');
        if (f.endsWith('.spec.js')) { if (!ignored.includes(f)) specs[E2E + f] = text; } else helpers[E2E + f] = text;
    }
    return { specs, helpers };
}

const defaultGpuLock = (log) => prendreVerrouGpu({ nom: 'test:touches', log,
    attenteMax: Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 240) * 60_000 });
const defaultRun = (argv, env) => spawnSync('npx', argv.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)), { stdio: 'inherit', shell: true, env }).status;

// select() : { argv, reason } ; gpuLock(log) : prend le verrou, rend la fonction qui le rend ; run(argv, env) : lance
// Playwright, rend le code de sortie
export async function runTestTouches({ args = [], select, log = console.log, gpuLock = defaultGpuLock, run = defaultRun, env = process.env } = {}) {
    const selection = await select();
    const argv = ['playwright', 'test', ...selection.argv, ...args];
    log(`[test:touches] ${selection.reason}`);
    log(`[test:touches] npx ${argv.join(' ')}`);
    // (--list : aucun navigateur lancé, pas de verrou)
    if (args.includes('--list')) return run(argv, env);
    const release = await gpuLock(log);
    log('[test:touches] verrou GPU pris');
    try {
        return run(argv, env);
    } finally {
        release();
        log('[test:touches] verrou GPU rendu');
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const base = process.env.ESME_TOUCHES_BASE || 'origin/main';
    const cwd = process.cwd();
    const select = async () => selectTests({ changed: changedFiles(base, cwd), ...e2eFiles(cwd), base });
    process.exitCode = (await runTestTouches({ args: process.argv.slice(2), select })) ?? 1;
}
