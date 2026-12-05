// Verrou de fusion (tools/verrou.mjs, check-full.mjs, fusion.mjs) : main ne reçoit que le commit dont le dernier
// check:full enregistré est vert et porte exactement sur lui. Dépôt jetable (dossier système temporaire, effacé) avec un
// « origin » nu, main extraite dans une copie, le chantier dans une autre (git worktree, comme le vrai dépôt). check:full
// officiel (npm run check puis npm run test:e2e) sur des scripts du dépôt jetable, rouges ou verts selon ROUGE.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { runCheckFull } from '../tools/check-full.mjs';
import { runFusion } from '../tools/fusion.mjs';
import { refusal, OFFICIAL_STEPS, readRecord } from '../tools/verrou.mjs';

const ENV = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...ENV }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = { log: () => {}, stdio: 'ignore' };
const PACKAGE = JSON.stringify({ private: true, scripts: {
    check: 'node -e "process.exit(process.env.ROUGE === \'check\' ? 1 : 0)"',
    'test:e2e': 'node -e "process.exit(process.env.ROUGE === \'e2e\' ? 1 : 0)"',
} });

function repository() {
    const root = mkdtempSync(join(tmpdir(), 'esme-verrou-'));
    const origin = join(root, 'origin.git'), main = join(root, 'fusion'), work = join(root, 'chantier');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    execFileSync('git', ['clone', '-q', origin, main], { stdio: 'ignore' });
    run(main, 'config', 'core.hooksPath', '.no-hooks');
    run(main, 'checkout', '-q', '-b', 'main');
    writeFileSync(join(main, 'package.json'), PACKAGE);
    writeFileSync(join(main, 'a.txt'), '1\n');
    run(main, 'add', '.');
    run(main, 'commit', '-q', '-m', 'départ');
    run(main, 'push', '-q', 'origin', 'main');
    run(main, 'worktree', 'add', '-q', '-b', 'chantier/essai', work);
    const commit = (text) => { writeFileSync(join(work, 'a.txt'), text); run(work, 'commit', '-q', '-am', text.trim()); return run(work, 'rev-parse', 'HEAD'); };
    return { root, origin, main, work, commit, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function checkFull(cwd, rouge = null, options = {}) {
    const before = process.env.ROUGE;
    if (rouge) process.env.ROUGE = rouge; else delete process.env.ROUGE;
    try { return runCheckFull({ cwd, ...quiet, ...options }); } finally { if (before === undefined) delete process.env.ROUGE; else process.env.ROUGE = before; }
}

const RECORD = { commit: 'a'.repeat(40), steps: [...OFFICIAL_STEPS], args: [], clean: true, ok: true, reason: null };

test('verdict : vert sur ce commit seulement, check complet, copie propre', () => {
    const sha = RECORD.commit;
    assert.equal(refusal(RECORD, sha), null);
    assert.match(refusal(null, sha), /aucun check:full enregistré/);
    assert.match(refusal({ ...RECORD, ok: false, reason: 'npm run test:e2e : code 1' }, sha), /ROUGE.*test:e2e/);
    assert.match(refusal(RECORD, 'b'.repeat(40)), /porte sur/);
    assert.match(refusal({ ...RECORD, args: ['--grep', 'mer'] }, sha), /partiel/);
    assert.match(refusal({ ...RECORD, steps: ['node -e 0'] }, sha), /autres étapes/);
    assert.match(refusal({ ...RECORD, steps: ['npm run check'] }, sha), /autres étapes/);
    assert.match(refusal({ ...RECORD, clean: false }, sha), /copie de travail modifiée/);
});

describe('dépôt jetable', { concurrency: true }, () => {
    test('check rouge : fusion refusée, main et origin inchangées ; repassé au vert : fusionné, poussé ; commit suivant refusé', () => {
        const r = repository();
        try {
            const start = run(r.origin, 'rev-parse', 'main');
            const sha = r.commit('2\n');
            const red = checkFull(r.work, 'e2e');
            assert.equal(red.ok, false);
            assert.equal(red.reason, 'npm run test:e2e : code 1');
            const refused = runFusion({ cwd: r.work, log: () => {} });
            assert.equal(refused.ok, false);
            assert.match(refused.message, /ROUGE/);
            assert.equal(run(r.main, 'rev-parse', 'HEAD'), start, 'main locale inchangée');
            assert.equal(run(r.origin, 'rev-parse', 'main'), start, 'origin inchangé');
            assert.equal(checkFull(r.work).ok, true);
            const merged = runFusion({ cwd: r.work, log: () => {} });
            assert.equal(merged.ok, true, merged.message);
            assert.equal(run(r.main, 'rev-parse', 'HEAD'), sha);
            assert.equal(run(r.origin, 'rev-parse', 'main'), sha);
            // commit suivant, pas encore vérifié
            r.commit('3\n');
            assert.match(runFusion({ cwd: r.work, log: () => {} }).message, /aucun check:full enregistré/);
            assert.equal(run(r.origin, 'rev-parse', 'main'), sha);
        } finally { r.cleanup(); }
    });

    test('dernier relevé gagnant (vert puis rouge) ; copie modifiée relevée ; origin/main avancée : refusée', () => {
        const r = repository();
        try {
            const sha = r.commit('2\n');
            // (étapes rapides : seuls le relevé écrasé et la propreté sont regardés ici)
            const fast = { steps: ['node -e 0'] };
            assert.equal(checkFull(r.work, null, fast).ok, true);
            assert.equal(checkFull(r.work, null, { steps: ['node -e "process.exit(1)"'] }).ok, false);
            assert.equal(readRecord(r.work, sha).ok, false, 'relevé écrasé par le dernier lancement');
            writeFileSync(join(r.work, 'a.txt'), 'modifié\n');
            assert.equal(checkFull(r.work, null, fast).clean, false);
            run(r.work, 'checkout', '-q', '--', 'a.txt');
            assert.equal(checkFull(r.work).ok, true);
            // un autre poste pousse sur main entre le check et la fusion
            const other = join(r.root, 'autre');
            execFileSync('git', ['clone', '-q', r.origin, other], { stdio: 'ignore' });
            writeFileSync(join(other, 'b.txt'), 'x\n');
            run(other, 'add', '.');
            run(other, 'commit', '-q', '-m', 'ailleurs');
            run(other, 'push', '-q', 'origin', 'main');
            const refused = runFusion({ cwd: r.work, log: () => {} });
            assert.equal(refused.ok, false);
            assert.match(refused.message, /origin.main a avancé/);
            assert.equal(readFileSync(join(r.main, 'a.txt'), 'utf8'), '1\n', 'main locale inchangée');
        } finally { r.cleanup(); }
    });
});

test('.claude/settings.json : fusion et push de main seulement par npm run fusion', () => {
    const { permissions } = JSON.parse(readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
    for (const shell of ['Bash', 'PowerShell']) {
        for (const command of ['git merge', 'git -C * merge', 'git push', 'git -C * push', 'git -C * pull', 'git update-ref']) {
            const rule = command.includes('*') ? `${shell}(${command} *)` : `${shell}(${command}:*)`;
            assert.ok(permissions.deny.includes(rule), `${rule} interdit`);
        }
    }
    assert.ok(permissions.deny.includes('Bash(gh pr merge:*)'));
    assert.ok(!permissions.allow.some((rule) => /git .*(merge|push)/.test(rule)), 'aucune autorisation de fusion ou de push');
    assert.ok(permissions.allow.includes('Bash(npm run:*)'), 'npm run fusion autorisé');
});

// Règles de Claude Code (code.claude.com/docs/en/permissions) : deny d'abord, puis allow ; `*` : tout texte, espaces
// compris ; `:*` final = ` *` ; « X *» couvre aussi X nu ; sans `*` : commande exacte
// Une règle qui mêle un `*` et le `:*` final est un préfixe littéral : le `*` n'y est pas développé (avertissement de
// Claude Code du 05/12/2026 : « git -C * push:* » ne refusait pas « git -C ../fusion push »).
function ruleMatches(rule, command) {
    if (/:\*$/.test(rule) && rule.slice(0, -2).includes('*')) return command.startsWith(rule.slice(0, -2));
    const body = rule.replace(/:\*$/, ' *');
    let re = body.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    if (body.endsWith(' *')) re = `${re.slice(0, -3)}( .*)?`;
    return new RegExp(`^${re}$`).test(command);
}
function decision(permissions, shell, command) {
    const of = (list) => list.filter((r) => r.startsWith(`${shell}(`)).map((r) => r.slice(shell.length + 1, -1));
    if (of(permissions.deny).some((r) => ruleMatches(r, command))) return 'refusé';
    return of(permissions.allow).some((r) => ruleMatches(r, command)) ? 'autorisé' : 'demandé';
}

test('.claude/settings.json : git pull --ff-only autorisé (deux postes), tout pull qui fusionne ou rebase refusé', () => {
    const { permissions } = JSON.parse(readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
    for (const shell of ['Bash', 'PowerShell']) {
        for (const command of ['git pull --ff-only', 'git pull --ff-only origin', 'git pull --ff-only origin main']) {
            assert.equal(decision(permissions, shell, command), 'autorisé', `${shell} : ${command}`);
        }
        for (const command of ['git pull', 'git pull --rebase', 'git pull --ff-only --rebase', 'git pull --ff-only origin main --no-ff',
            'git pull -r', 'git pull --ff', 'git pull --ff-only origin main --ff', 'git pull --squash origin main', 'git pull --no-ff',
            'git -C ../fusion pull --ff-only', 'git merge origin/main', 'git push origin main',
            'git -C ../fusion push', 'git -C ../fusion push origin main', 'git -C ../fusion merge chantier/x',
            'git -C ../fusion update-ref refs/heads/main HEAD', 'git -C ../fusion branch -f main HEAD']) {
            assert.equal(decision(permissions, shell, command), 'refusé', `${shell} : ${command}`);
        }
        // (pull vers une autre forme, sans option de fusion : demandé, et pull.ff=only le garde en avance rapide)
        assert.equal(decision(permissions, shell, 'git pull origin main'), 'demandé');
    }
    // npm install règle pull.ff = only (.githooks/install.js)
    assert.match(readFileSync(new URL('../.githooks/install.js', import.meta.url), 'utf8'), /\['config', 'pull\.ff', 'only'\]/);
});
