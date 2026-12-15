// npm run pousser (tools/pousser.mjs, US-007) : seules les branches chantier/* se poussent, sans argument, sans
// force, jamais main. Dépôt jetable (dossier système temporaire, effacé) avec un « origin » nu.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { refusPousser, argumentsPush, pousser } from '../tools/pousser.mjs';

const ENV = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...ENV }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quiet = { stdio: 'ignore', log: () => {} };

function depot() {
    const root = mkdtempSync(join(tmpdir(), 'esme-pousser-'));
    const origin = join(root, 'origin.git'), copie = join(root, 'copie');
    execFileSync('git', [ 'init', '-q', '--bare', '-b', 'main', origin ]);
    execFileSync('git', [ 'clone', '-q', origin, copie ], { stdio: 'ignore' });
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
        assert.deepEqual(argumentsPush('chantier/x'), [ 'push', 'origin', 'HEAD:refs/heads/chantier/x' ]);
        assert.ok(!argumentsPush('chantier/x').some((a) => a.startsWith('-') || a.includes('+')));
    });

    test('US-007 : pousse la branche chantier courante vers origin, main d\'origin inchangée', () => {
        const d = depot();
        try {
            const mainAvant = d.surOrigin('main');
            run(d.copie, 'checkout', '-q', '-b', 'chantier/essai');
            const c = d.commit('2\n');
            assert.deepEqual(pousser({ cwd: d.copie, ...quiet }), { ok: true, branche: 'chantier/essai' });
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

    test('US-007 : npm run pousser dans package.json lance tools/pousser.mjs sans argument', () => {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        assert.equal(pkg.scripts.pousser, 'node tools/pousser.mjs');
    });
});
