// npm run pousser (tools/pousser.mjs, US-007) : seules les branches chantier/* se poussent, sans argument, sans
// force, jamais main. Dépôt jetable (dossier système temporaire, effacé) avec un « origin » nu.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { refusPousser, argumentsPush, pousser as pousserReel, environnementPropre } from '../tools/pousser.mjs';

const ENV = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...ENV }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = { stdio: 'ignore', log: () => {} };
// (dépôt de destination attendu : l'origin nu du dépôt jetable, adresse telle que git clone l'a écrite)
let ORIGINE = null;
const pousser = (o) => pousserReel({ depot: ORIGINE, ...o });

function depot() {
    const root = mkdtempSync(join(tmpdir(), 'esme-pousser-'));
    const origin = join(root, 'origin.git'), copie = join(root, 'copie');
    execFileSync('git', [ 'init', '-q', '--bare', '-b', 'main', origin ]);
    execFileSync('git', [ 'clone', '-q', origin, copie ], { stdio: 'ignore' });
    ORIGINE = run(copie, 'remote', 'get-url', '--push', 'origin');
    run(copie, 'config', 'core.hooksPath', '.no-hooks');
    run(copie, 'checkout', '-q', '-b', 'main');
    writeFileSync(join(copie, 'a.txt'), '1\n');
    run(copie, 'add', '.');
    run(copie, 'commit', '-q', '-m', 'départ');
    run(copie, 'push', '-q', 'origin', 'main');
    const commit = (texte) => { writeFileSync(join(copie, 'a.txt'), texte); run(copie, 'commit', '-q', '-am', texte.trim()); return run(copie, 'rev-parse', 'HEAD'); };
    const surOrigin = (branche) => { try { return run(origin, 'rev-parse', `refs/heads/${branche}`); } catch { return null; } };
    return { origin, copie, commit, surOrigin, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe('npm run pousser (US-007) : branches chantier/* seulement', () => {
    test('US-007 : règles de refus (arguments, main, tête détachée, +, :, espace, .., hors chantier/)', () => {
        assert.equal(refusPousser([], 'chantier/US-007-ci'), null);
        assert.equal(refusPousser([], 'chantier/US-xxx-fumee'), null);
        for (const args of [ [ '--force' ], [ '-f' ], [ 'origin', 'main' ], [ '+chantier/x' ], [ '--force-with-lease' ] ])
            assert.match(refusPousser(args, 'chantier/x'), /aucun argument/);
        assert.match(refusPousser([], 'main'), /main ne se pousse pas/);
        assert.match(refusPousser([], 'chantier/main'), /main ne se pousse pas/);
        assert.match(refusPousser([], 'HEAD'), /tête détachée/);
        for (const b of [ 'chantier/a+b', 'chantier/a:main', 'chantier/a b', 'chantier/../main' ])
            assert.ok(refusPousser([], b), b);
        for (const b of [ 'feature/x', 'chantierx', 'chantier/', 'origin/chantier/x' ])
            assert.match(refusPousser([], b), /seules les branches chantier/);
    });

    test('US-007 : git push origin HEAD:refs/heads/<branche>, sans --force', () => {
        const a = argumentsPush('chantier/x', 'abc', 'https://exemple/depot.git', 'C:/vide');
        assert.deepEqual(a.slice(-2), [ 'https://exemple/depot.git', 'abc:refs/heads/chantier/x' ]);
        assert.deepEqual(a.slice(0, 2), [ '-c', 'core.hooksPath=C:/vide' ]);
        assert.ok(a.includes('--no-verify') && a.includes('--no-follow-tags') && a.includes('--no-recurse-submodules'));
        assert.ok(!a.some((x) => /^--force|^-f$|^--mirror|^--all|^--delete|^--tags/.test(x) || x.includes('+')));
    });

    test('US-007 : pousse la branche chantier courante vers origin, main d\'origin inchangée', () => {
        const d = depot();
        try {
            const mainAvant = d.surOrigin('main');
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            const c = d.commit('2\n');
            assert.deepEqual(pousser({ cwd: d.copie, ...quiet }), { ok: true, branche: 'chantier/essai', sha: c });
            assert.equal(d.surOrigin('chantier/essai'), c);
            assert.equal(d.surOrigin('main'), mainAvant);
        } finally { d.cleanup(); }
    });

    test('US-007 : refuse main, les arguments et la tête détachée ; origin inchangé', () => {
        const d = depot();
        try {
            const mainAvant = d.surOrigin('main');
            d.commit('3\n');
            assert.equal(pousser({ cwd: d.copie, ...quiet }).ok, false);
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            d.commit('4\n');
            assert.equal(pousser({ cwd: d.copie, args: [ '--force' ], ...quiet }).ok, false);
            assert.equal(d.surOrigin('chantier/essai'), null);
            run(d.copie, 'checkout', '-q', '--detach');
            assert.equal(pousser({ cwd: d.copie, ...quiet }).ok, false);
            assert.equal(d.surOrigin('main'), mainAvant);
        } finally { d.cleanup(); }
    });

    test('US-007 : historique réécrit refusé par origin (pas de --force)', () => {
        const d = depot();
        try {
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            const c1 = d.commit('5\n');
            pousser({ cwd: d.copie, ...quiet });
            run(d.copie, 'reset', '-q', '--hard', 'HEAD~1');
            d.commit('6\n');
            assert.throws(() => pousser({ cwd: d.copie, ...quiet }));
            assert.equal(d.surOrigin('chantier/essai'), c1);
        } finally { d.cleanup(); }
    });


    test('US-007 : jamais vers un autre dépôt (pushurl, insteadOf, pushInsteadOf refusés)', () => {
        const d = depot();
        try {
            const autre = join(d.origin, '..', 'autre.git');
            execFileSync('git', [ 'init', '-q', '--bare', '-b', 'main', autre ]);
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            d.commit('7\n');
            run(d.copie, 'config', 'remote.origin.pushurl', autre);
            assert.match(pousser({ cwd: d.copie, ...quiet }).refus, /adresse de push/);
            run(d.copie, 'config', '--unset', 'remote.origin.pushurl');
            run(d.copie, 'config', `url.${autre}.pushInsteadOf`, ORIGINE);
            assert.match(pousser({ cwd: d.copie, ...quiet }).refus, /réécriture/);
            run(d.copie, 'config', '--remove-section', `url.${autre}`);
            assert.equal(pousser({ cwd: d.copie, ...quiet }).ok, true);
            assert.throws(() => run(autre, 'rev-parse', 'refs/heads/chantier/essai'));
        } finally { d.cleanup(); }
    });

    test('US-007 : variables GIT_* retirées (configuration injectée sans effet)', () => {
        assert.deepEqual(Object.keys(environnementPropre({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'x', git_dir: 'y', PATH: 'p' })), [ 'PATH' ]);
        const d = depot();
        const avant = { ...process.env };
        try {
            const autre = join(d.origin, '..', 'autre2.git');
            execFileSync('git', [ 'init', '-q', '--bare', '-b', 'main', autre ]);
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            d.commit('8\n');
            Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'remote.origin.pushurl', GIT_CONFIG_VALUE_0: autre });
            assert.equal(pousser({ cwd: d.copie, ...quiet }).ok, true);
            assert.throws(() => run(autre, 'rev-parse', 'refs/heads/chantier/essai'));
        } finally {
            for (const k of [ 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0' ]) if (!(k in avant)) delete process.env[k];
            d.cleanup();
        }
    });

    test('US-007 : branche qui change .github/ refusée (workflow exécuté par GitHub)', () => {
        const d = depot();
        try {
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            mkdirSync(join(d.copie, '.github', 'workflows'), { recursive: true });
            writeFileSync(join(d.copie, '.github', 'workflows', 'x.yml'), 'on: push\n');
            run(d.copie, 'add', '.');
            run(d.copie, 'commit', '-q', '-m', 'workflow');
            assert.match(pousser({ cwd: d.copie, ...quiet }).refus, /\.github/);
            assert.equal(d.surOrigin('chantier/essai'), null);
        } finally { d.cleanup(); }
    });

    test('US-007 : ni tags (push.followTags), ni hook pre-push', () => {
        const d = depot();
        try {
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            d.commit('9\n');
            run(d.copie, 'tag', '-a', '-m', 'v1', 'v1');
            run(d.copie, 'config', 'push.followTags', 'true');
            mkdirSync(join(d.copie, 'crochets'));
            writeFileSync(join(d.copie, 'crochets', 'pre-push'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
            run(d.copie, 'config', 'core.hooksPath', 'crochets');
            assert.equal(pousser({ cwd: d.copie, ...quiet }).ok, true);
            assert.throws(() => run(d.origin, 'rev-parse', 'refs/tags/v1'));
        } finally { d.cleanup(); }
    });


    test('US-007 : hook déposé dans la copie (.pousser-sans-hooks, .githooks) jamais exécuté', () => {
        const d = depot();
        try {
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            d.commit('10\n');
            for (const dossier of [ '.pousser-sans-hooks', '.githooks' ]) {
                mkdirSync(join(d.copie, dossier), { recursive: true });
                for (const h of [ 'pre-push', 'reference-transaction' ])
                    writeFileSync(join(d.copie, dossier, h), `#!/bin/sh\necho x > "${join(d.copie, 'temoin-' + h).replace(/\\/g, '/')}"\nexit 1\n`, { mode: 0o755 });
            }
            run(d.copie, 'config', 'core.hooksPath', '.githooks');
            assert.equal(pousser({ cwd: d.copie, ...quiet }).ok, true);
            assert.throws(() => readFileSync(join(d.copie, 'temoin-pre-push')));
            assert.throws(() => readFileSync(join(d.copie, 'temoin-reference-transaction')));
        } finally { d.cleanup(); }
    });

    test('US-007 : main du serveur absente en local refusée ; insteadOf refusé ; remote.origin.* sans effet', () => {
        const d = depot();
        try {
            const autre = join(d.origin, '..', 'autre3.git');
            execFileSync('git', [ 'init', '-q', '--bare', '-b', 'main', autre ]);
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            d.commit('11\n');
            run(d.copie, 'config', `url.${autre}.insteadOf`, ORIGINE);
            assert.match(pousser({ cwd: d.copie, ...quiet }).refus, /réécriture/);
            run(d.copie, 'config', '--remove-section', `url.${autre}`);
            // main du serveur avancée par un autre poste, pas encore lue ici
            const autreCopie = join(d.origin, '..', 'autre-copie');
            execFileSync('git', [ 'clone', '-q', d.origin, autreCopie ], { stdio: 'ignore' });
            writeFileSync(join(autreCopie, 'b.txt'), 'b\n');
            run(autreCopie, 'add', '.');
            run(autreCopie, 'commit', '-q', '-m', 'ailleurs');
            run(autreCopie, 'push', '-q', 'origin', 'main');
            assert.match(pousser({ cwd: d.copie, ...quiet }).refus, /absente en local/);
            assert.equal(d.surOrigin('chantier/essai'), null);
        } finally { d.cleanup(); }
    });

    test('US-007 : npm run pousser dans package.json lance tools/pousser.mjs sans argument', () => {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        assert.equal(pkg.scripts.pousser, 'node tools/pousser.mjs');
    });
});
