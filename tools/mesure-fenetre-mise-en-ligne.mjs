// US-173 : fenêtre d'une mise en ligne GitHub Pages pendant laquelle une page neuve peut demander un module pas encore
// servi dans sa nouvelle version (index.html neuf, module ancien) : durée de la tâche « deploy » des dernières
// publications (pages-build-deployment), lue sur l'API publique de GitHub, sans jeton (60 requêtes par heure).
// Les fichiers d'une mise en ligne portent tous le même Last-Modified, au milieu de cette tâche (19:05:47 pour un déploiement
// de 19:05:39 à 19:05:57, v1095) : la fenêtre est bornée par sa durée. Couverte si les nouveaux essais du service worker
// (MODULE_MISMATCH_DELAYS) et les relances du démarrage raté (index.html, 3 au plus) durent plus longtemps.
//   node tools/mesure-fenetre-mise-en-ligne.mjs [--runs=20]   relevé : test-results/fenetre-mise-en-ligne.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEPOT = 'Milan2505/ESME-SIMU-2';
const RUNS = Number(process.argv.find((a) => a.startsWith('--runs='))?.split('=')[1] ?? 20);
const api = async (path) => {
    const response = await fetch(`https://api.github.com/repos/${DEPOT}${path}`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'esme-mesure' } });
    if (!response.ok) throw new Error(`${path} : HTTP ${response.status}`);
    return response.json();
};
const { workflow_runs: runs } = await api(`/actions/runs?event=dynamic&status=success&per_page=100`);
const pages = runs.filter((r) => r.name === 'pages build and deployment').slice(0, RUNS);
const releves = [];
for (const run of pages) {
    const { jobs } = await api(`/actions/runs/${run.id}/jobs`);
    const job = (name) => jobs.find((j) => j.name === name);
    const s = (j) => (j?.started_at && j?.completed_at ? (Date.parse(j.completed_at) - Date.parse(j.started_at)) / 1000 : null);
    releves.push({ run: run.id, commit: run.head_sha.slice(0, 7), debut: run.run_started_at, construction: s(job('build')), deploiement: s(job('deploy')),
        total: (Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 1000 });
}
const d = releves.map((r) => r.deploiement).filter((x) => x !== null).sort((a, b) => a - b);
const resume = { publications: releves.length, deploiementMin: d[0], deploiementMedian: d[Math.floor(d.length / 2)], deploiementMax: d.at(-1) };
console.log(releves.map((r) => `${r.debut} ${r.commit} : construction ${r.construction} s, déploiement ${r.deploiement} s`).join('\n'));
console.log(resume);
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
writeFileSync(join(ROOT, 'test-results', 'fenetre-mise-en-ligne.json'), JSON.stringify({ resume, releves }, null, 1));
