// Mesure de la charge du poste pendant une vérification (chantier « PC utilisable pendant les tests », 01/12/2026) :
// durée de la commande et charge processeur moyenne du poste entier, relevée par le compteur de performances de Windows
// (Get-Counter, toutes les 2 s, pendant tout le lancement). Objectif : charge moyenne sous 60 %, check:full sous 10 min.
//
//   node tools/mesure-charge-tests.mjs [--dossier=chemin] [--nom=avant] [--] [commande…]
// Commande par défaut : npm run check:full, lancée dans --dossier (par défaut : ce dépôt). Résultat affiché et écrit dans
// test-results/mesure-charge/<nom>.json (durée, charge moyenne, médiane, 95e centile, maximum, code de sortie, ligne de
// synthèse de Playwright). La charge comprend tout le poste : ne rien lancer d'autre de lourd pendant la mesure.
// Windows seulement (compteur « \Processor(_Total)\% Processor Time », nommé « \Processeur(_Total)\% temps processeur »
// sur un Windows en français).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import keepAwake from '../tests/e2e/keep-awake.js';
import { constants, setPriority } from 'node:os';
import { verrouGpu } from './mesure-commun.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const DIR = resolve(option('dossier') ?? ROOT);
const NAME = option('nom') ?? 'mesure';
const rest = args.filter((a) => !a.startsWith('--'));
const COMMAND = rest.length ? rest.join(' ') : 'npm run check:full';

// Compteur du processeur, nom anglais puis français ; une valeur par ligne (pourcentage, point décimal)
const COUNTER = [
    "$paths = '\\Processor(_Total)\\% Processor Time', '\\Processeur(_Total)\\% temps processeur'",
    '$path = $null',
    'foreach ($p in $paths) { try { Get-Counter $p -MaxSamples 1 -ErrorAction Stop | Out-Null; $path = $p; break } catch {} }',
    "if (-not $path) { Write-Output 'ERREUR compteur introuvable'; exit 1 }",
    'Get-Counter $path -SampleInterval 2 -Continuous | ForEach-Object { [Console]::Out.WriteLine($_.CounterSamples[0].CookedValue.ToString([Globalization.CultureInfo]::InvariantCulture)); [Console]::Out.Flush() }',
].join('; ');

// (pas de veille pendant toute la commande, tests Node compris : le 01/12/2026, une mesure lancée le soir a vu ses tests Node
// durer 6,8 h, poste en veille ; keep-awake.js ne protège que la partie Playwright ; priorité de l'outil remise à la
// normale : keepAwake la baisse, la commande mesurée en hériterait et la comparaison avec « avant » serait faussée)
// (verrou commun de la carte graphique : aucun banc de mesure sur la carte graphique pendant la mesure de la charge)
await verrouGpu();
const stopKeepAwake = keepAwake();
setPriority(constants.priority.PRIORITY_NORMAL);
const samples = [];
let counterError = null;
const counter = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', COUNTER], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
let buffer = '';
counter.stdout.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    for (const line of lines) {
        if (line.startsWith('ERREUR')) counterError = line;
        const v = Number(line);
        if (Number.isFinite(v)) samples.push(v);
    }
});

console.log(`Mesure « ${NAME} » : ${COMMAND} (dans ${DIR})`);
const start = Date.now();
let tail = '';
const run = spawn(COMMAND, { cwd: DIR, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [run.stdout, run.stderr]) {
    stream.on('data', (chunk) => {
        process.stdout.write(chunk);
        tail = (tail + chunk).slice(-20000);
    });
}
const code = await new Promise((done) => run.on('close', done));
const minutes = (Date.now() - start) / 60000;
counter.kill();
stopKeepAwake?.();

const sorted = [...samples].sort((a, b) => a - b);
const at = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN);
const mean = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : NaN;
// (synthèse de Playwright : « N passed (…) », « N failed », « N flaky »)
const summary = [...tail.matchAll(/^\s*(\d+ (?:passed|failed|flaky|skipped|did not run)[^\n]*)$/gm)].map((m) => m[1].trim());
const result = {
    nom: NAME, commande: COMMAND, dossier: DIR, code,
    dureeMin: +minutes.toFixed(1), chargeMoyenne: +mean.toFixed(1), chargeMediane: +at(0.5).toFixed(1),
    charge95: +at(0.95).toFixed(1), chargeMax: +at(1).toFixed(1), releves: samples.length, playwright: summary,
    ...(counterError ? { erreur: counterError } : {}),
};
const file = resolve(ROOT, 'test-results', 'mesure-charge', `${NAME}.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(result, null, 2));
console.log(`\n=== ${NAME} : ${result.dureeMin} min, charge moyenne ${result.chargeMoyenne} % (médiane ${result.chargeMediane}, 95e centile ${result.charge95}, max ${result.chargeMax} ; ${samples.length} relevés), code ${code}`);
console.log(`    ${summary.join(' · ')}`);
console.log(`    -> ${file}`);
process.exit(0);
