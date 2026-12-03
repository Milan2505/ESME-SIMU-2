// npm run fusion [-- <branche ou commit>] : fusionne dans main et pousse, seulement si le dernier check:full enregistré
// est vert et porte exactement sur ce commit (tools/verrou.mjs). Sans argument : la branche de la copie de travail.
// Fusion en avance rapide seulement (main ne reçoit que le commit vérifié, rien d'autre), dans la copie de travail où main
// est extraite (git worktree, ex. ../ESME-SIMU-2-chantiers/fusion), propre ; origin/main doit déjà être dans le commit.
// Seule voie de fusion et de push de main (.claude/settings.json : git merge, git push interdits).
import { pathToFileURL } from 'node:url';
import { dirtyFiles, git, logFusion, readRecord, refusal } from './verrou.mjs';

// Copie de travail où la branche main est extraite
export function mainWorktree(cwd) {
    let path = null;
    for (const line of git(cwd, 'worktree', 'list', '--porcelain').split('\n')) {
        if (line.startsWith('worktree ')) path = line.slice(9);
        if (line === 'branch refs/heads/main') return path;
    }
    return null;
}

// Rend { ok, message } ; push : false pour ne pas pousser (tests)
export function runFusion({ cwd = process.cwd(), target = null, push = true, log = console.log } = {}) {
    const fail = (message) => {
        logFusion(cwd, `fusion REFUSÉE ${target ?? ''} : ${message}`);
        log(`[fusion] REFUSÉE : ${message}`);
        return { ok: false, message };
    };
    target ??= git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
    if (target === 'main' || target === 'HEAD') return fail('donner la branche du chantier (npm run fusion -- chantier/…)');
    let commit;
    try { commit = git(cwd, 'rev-parse', '--verify', `${target}^{commit}`); } catch { return fail(`${target} introuvable`); }
    const why = refusal(readRecord(cwd, commit), commit);
    if (why) return fail(why);
    const wt = mainWorktree(cwd);
    if (!wt) return fail('aucune copie de travail sur main (git worktree add ../ESME-SIMU-2-chantiers/fusion main)');
    if (dirtyFiles(wt).length) return fail(`copie de travail de main modifiée (${wt})`);
    const remote = git(wt, 'remote').split('\n').includes('origin');
    if (remote) {
        git(wt, 'fetch', 'origin', 'main');
        try { git(wt, 'merge-base', '--is-ancestor', 'origin/main', commit); } catch {
            return fail('origin/main a avancé et n\'est pas dans ce commit : rebaser le chantier sur origin/main, puis refaire check:full');
        }
    }
    try { git(wt, 'merge-base', '--is-ancestor', 'HEAD', commit); } catch {
        return fail('main locale n\'est pas dans ce commit : rebaser le chantier sur main, puis refaire check:full');
    }
    git(wt, 'merge', '--ff-only', commit);
    if (git(wt, 'rev-parse', 'HEAD') !== commit) return fail('main n\'est pas arrivée sur le commit vérifié');
    if (push && remote) git(wt, 'push', 'origin', 'main');
    logFusion(cwd, `fusion ${target} ${commit}${push && remote ? ' poussée' : ''}`);
    log(`[fusion] main = ${commit.slice(0, 7)} (${target})${push && remote ? ', poussée sur origin' : ''}`);
    return { ok: true, message: commit };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const result = runFusion({ target: process.argv[2] ?? null });
    process.exitCode = result.ok ? 0 : 1;
}
