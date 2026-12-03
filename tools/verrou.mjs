// Verrou de fusion (03/12/2026) : main ne reçoit qu'un commit dont le dernier check:full enregistré est vert et porte
// exactement sur ce commit. npm run check:full (tools/check-full.mjs) enregistre son résultat ; npm run fusion
// (tools/fusion.mjs) le relit avant de fusionner dans main et de pousser. Fusion et push de main par toute autre voie :
// interdits dans .claude/settings.json.
// Relevés : <dossier git commun>/esme-verifications/<commit>.json (hors du dépôt, communs à toutes les copies de travail
// git worktree ; un relevé par commit, le dernier lancement l'écrase : un check rouge après un vert rend le commit rouge).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

// Étapes officielles de check:full : un relevé fait avec d'autres étapes (ou des arguments, sous-ensemble des tests e2e)
// ne permet pas de fusionner
export const OFFICIAL_STEPS = ['npm run check', 'npm run test:e2e'];

export function git(cwd, ...args) {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function recordsDir(cwd) {
    const common = git(cwd, 'rev-parse', '--git-common-dir');
    return join(isAbsolute(common) ? common : resolve(cwd, common), 'esme-verifications');
}

export function recordPath(cwd, commit) {
    return join(recordsDir(cwd), `${commit}.json`);
}

export function writeRecord(cwd, record) {
    const dir = recordsDir(cwd);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${record.commit}.json`), JSON.stringify(record, null, 2));
    appendFileSync(join(dir, 'journal.log'), `${record.date} check:full ${record.ok ? 'VERT' : 'ROUGE'} ${record.commit}${record.reason ? ` (${record.reason})` : ''}\n`);
}

export function readRecord(cwd, commit) {
    const path = recordPath(cwd, commit);
    if (!existsSync(path)) return null;
    try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

export function logFusion(cwd, line) {
    const dir = recordsDir(cwd);
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'journal.log'), `${new Date().toISOString()} ${line}\n`);
}

// Fichiers modifiés ou non suivis (hors .gitignore) : le contenu vérifié ne serait pas celui du commit
export function dirtyFiles(cwd) {
    return git(cwd, 'status', '--porcelain').split('\n').filter(Boolean);
}

// Verdict pur : null si le relevé permet de fusionner commit, sinon la raison du refus
export function refusal(record, commit) {
    if (!record) return `aucun check:full enregistré pour ${commit.slice(0, 7)} : lancer npm run check:full sur ce commit`;
    if (record.commit !== commit) return `le relevé porte sur ${String(record.commit).slice(0, 7)}, pas sur ${commit.slice(0, 7)}`;
    if (JSON.stringify(record.steps) !== JSON.stringify(OFFICIAL_STEPS)) return `relevé fait avec d'autres étapes que check:full (${JSON.stringify(record.steps)})`;
    if (record.args?.length) return `relevé d'un check:full partiel (arguments : ${record.args.join(' ')})`;
    if (!record.clean) return 'check:full lancé sur une copie de travail modifiée';
    if (!record.ok) return `dernier check:full ROUGE sur ${commit.slice(0, 7)}${record.reason ? ` : ${record.reason}` : ''}`;
    return null;
}
