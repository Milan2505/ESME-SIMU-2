// npm run check:full : lint + tests Node, puis tests de bout en bout, et résultat enregistré pour le commit vérifié (verrou
// de fusion, tools/verrou.mjs). Le relevé n'est vert que si : copie de travail propre au départ et à l'arrivée (le
// contenu vérifié est celui du commit), même commit à l'arrivée, chaque étape réussie, aucun argument (pas de sous-ensemble
// des tests). Les arguments (npm run check:full -- --grep …) passent à Playwright, mais le relevé ne permet pas de fusionner.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { OFFICIAL_STEPS, dirtyFiles, git, writeRecord } from './verrou.mjs';

// steps : commandes (chaînes, lancées dans un shell) ; les tests du verrou en donnent d'autres (relevé alors refusé)
export function runCheckFull({ cwd = process.cwd(), steps = OFFICIAL_STEPS, args = [], log = console.log, stdio = 'inherit' } = {}) {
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
        const run = spawnSync(command, { cwd, shell: true, stdio });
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
    const record = runCheckFull({ args: process.argv.slice(2) });
    process.exitCode = record.ok ? 0 : 1;
}
