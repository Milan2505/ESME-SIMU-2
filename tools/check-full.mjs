// npm run check:full : lint + tests Node, puis tests de bout en bout, et résultat enregistré pour le commit vérifié (verrou
// de fusion, tools/verrou.mjs). Le relevé n'est vert que si : copie de travail propre au départ et à l'arrivée (le
// contenu vérifié est celui du commit), même commit à l'arrivée, chaque étape réussie, aucun argument (pas de sous-ensemble
// des tests). Les arguments (npm run check:full -- --grep …) passent à Playwright, mais le relevé ne permet pas de fusionner.
// Verrou commun de la carte graphique (06/12/2026, tools/verrou-gpu.mjs) tenu pendant les tests de bout en bout seulement :
// plusieurs check:full et le banc des nuages tournaient en même temps sur la même carte graphique, et les détecteurs de
// performance des tests e2e relevaient des images perdues qui ne venaient pas du code (échecs intermittents). Attente
// longue (ESME_VERROU_GPU_ATTENTE minutes, 240 par défaut : un banc des nuages peut le tenir des heures) ; rendu à la fin
// de l'étape, même en échec. Les workers et navigateurs de Playwright en héritent (ESME_VERROU_GPU), ne l'attendent pas.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { OFFICIAL_STEPS, dirtyFiles, git, writeRecord } from './verrou.mjs';
import { prendreVerrouGpu } from './verrou-gpu.mjs';

// Étape qui lance les tests de bout en bout (navigateurs sur la carte graphique) : tenue sous le verrou GPU
export const needsGpu = (step) => /\btest:e2e\b/.test(step);
const ATTENTE_MIN = 240;
const defaultGpuLock = (log) => prendreVerrouGpu({ nom: 'check:full', log,
    attenteMax: Number(process.env.ESME_VERROU_GPU_ATTENTE ?? ATTENTE_MIN) * 60_000 });

// steps : commandes (chaînes, lancées dans un shell) ; les tests du verrou en donnent d'autres (relevé alors refusé)
// gpuLock(log) : prend le verrou de la carte graphique, rend la fonction qui le rend (tests : verrou factice) ; env :
// environnement des étapes (tests : sans toucher à celui du processus)
export async function runCheckFull({ cwd = process.cwd(), steps = OFFICIAL_STEPS, args = [], log = console.log, stdio = 'inherit', gpuLock = defaultGpuLock, env = process.env } = {}) {
    const started = Date.now();
    const commit = git(cwd, 'rev-parse', 'HEAD');
    const dirty = dirtyFiles(cwd);
    const record = { commit, branch: git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD'), steps: [...steps], args: [...args],
        clean: dirty.length === 0, ok: false, reason: null, date: new Date().toISOString(), seconds: 0, results: [] };
    if (dirty.length) log(`[check:full] copie de travail modifiée (${dirty.length} fichier(s)) : le relevé ne permettra pas de fusionner\n  ${dirty.slice(0, 10).join('\n  ')}`);
    let ok = true;
    for (const [i, step] of steps.entries()) {
        const command = i === steps.length - 1 && args.length ? `${step} -- ${args.map((a) => JSON.stringify(a)).join(' ')}` : step;
        log(`[check:full] ${command}`);
        let release = null;
        if (needsGpu(step)) {
            try {
                release = await gpuLock(log);
                log('[check:full] verrou GPU pris (tests de bout en bout)');
            } catch (e) {
                ok = false;
                record.results.push({ step, status: null });
                record.reason = `${step} : verrou GPU non obtenu (${e.message})`;
                break;
            }
        }
        let run;
        try {
            run = spawnSync(command, { cwd, shell: true, stdio, env });
        } finally {
            if (release) { release(); log('[check:full] verrou GPU rendu'); }
        }
        record.results.push({ step, status: run.status });
        if (run.status !== 0) { ok = false; record.reason = `${step} : code ${run.status}`; break; }
    }
    // (commit changé ou fichiers modifiés pendant la vérification : ce qui a été vérifié n'est plus sûr)
    if (ok && git(cwd, 'rev-parse', 'HEAD') !== commit) { ok = false; record.reason = 'commit changé pendant la vérification'; }
    if (ok && record.clean && dirtyFiles(cwd).length) { ok = false; record.reason = 'fichiers modifiés pendant la vérification'; }
    record.ok = ok;
    record.seconds = Math.round((Date.now() - started) / 1000);
    writeRecord(cwd, record);
    log(`[check:full] ${ok ? 'VERT' : 'ROUGE'} sur ${commit.slice(0, 7)}${record.reason ? ` (${record.reason})` : ''}, relevé enregistré`);
    return record;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const record = await runCheckFull({ args: process.argv.slice(2) });
    process.exitCode = record.ok ? 0 : 1;
}
