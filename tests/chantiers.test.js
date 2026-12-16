// npm run chantiers (tools/chantiers.mjs, US-008) : tableau des chantiers ouverts, calculé depuis git (git worktree list,
// branches chantier/*). Dépôt jetable (dossier système temporaire, effacé) : main, quatre chantiers ouverts dont deux sur
// le même fichier, un chantier fusionné, un chantier repris par cherry-pick ; relevés check:full écrits par
// tools/verrou.mjs (esme-verifications) ; statut de l'intégration continue par un faux fetch (aucun réseau).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { recitDe, etatCi, statutCi, lireChantiers, analyser, formater, tableauChantiers, PLAFOND } from '../tools/chantiers.mjs';
import { writeRecord, OFFICIAL_STEPS } from '../tools/verrou.mjs';

const ENV = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
// (dates fixées : l'ordre d'ouverture des chantiers décide lequel dépasse le plafond)
const run = (cwd, date, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...ENV, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) } }).trim();
const ecrire = (dir, fichier, texte) => { mkdirSync(join(dir, fichier, '..'), { recursive: true }); writeFileSync(join(dir, fichier), texte); };

function depot() {
    const root = mkdtempSync(join(tmpdir(), 'esme-chantiers-'));
    const main = join(root, 'depot');
    mkdirSync(main);
    run(main, null, 'init', '-q', '-b', 'main');
    run(main, null, 'config', 'core.hooksPath', '.no-hooks');
    ecrire(main, 'js/Version.js', 'export const VERSION = 1;\n');
    ecrire(main, 'js/Commun.js', 'commun\n');
    ecrire(main, 'a.txt', '1\n');
    run(main, null, 'add', '.');
    run(main, '2026-12-01T10:00:00Z', 'commit', '-q', '-m', 'départ');
    // Chantier fusionné : sa tête est dans main
    run(main, null, 'branch', 'chantier/vieux');
    const chantier = (nom, date, fichiers) => {
        const dir = join(root, 'chantiers', nom);
        run(main, null, 'worktree', 'add', '-q', '-b', `chantier/${nom}`, dir, 'main');
        for (const f of fichiers) ecrire(dir, f, `${nom}\n`);
        run(dir, null, 'add', '.');
        run(dir, date, 'commit', '-q', '-m', `feat(tooling): ${nom}`);
        return { dir, sha: run(dir, null, 'rev-parse', 'HEAD') };
    };
    const c = {
        a: chantier('US-101-alpha', '2026-12-02T10:00:00Z', ['js/Commun.js', 'js/Alpha.js', 'js/Version.js']),
        b: chantier('US-102-beta', '2026-12-03T10:00:00Z', ['js/Commun.js', 'js/Version.js']),
        c: chantier('US-103-gamma', '2026-12-04T10:00:00Z', ['docs/gamma.md', 'js/Version.js']),
        d: chantier('sans-recit', '2026-12-05T10:00:00Z', ['js/Delta.js']),
    };
    // Chantier repris dans main par cherry-pick : plus rien à fusionner, pas ouvert
    const repris = chantier('US-099-repris', '2026-12-01T12:00:00Z', ['repris.txt']);
    run(main, '2026-12-06T10:00:00Z', 'cherry-pick', repris.sha);
    // main avance : chaque chantier a deux commits de retard (cherry-pick ci-dessus et celui-ci)
    ecrire(main, 'a.txt', '2\n');
    run(main, '2026-12-06T11:00:00Z', 'commit', '-q', '-am', 'main avance');
    return { root, main, c, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe('npm run chantiers (US-008)', () => {
    test('US-008 : récit tiré du nom de la branche', () => {
        assert.equal(recitDe('chantier/US-008-chantiers'), 'US-008');
        assert.equal(recitDe('chantier/us-005.10-lot8'), 'US-005.10');
        assert.equal(recitDe('chantier/nuages-vs2'), null);
        assert.equal(PLAFOND, 3);
    });

    test('US-008 : statut de l\'intégration continue (tâche « check » de check.yml), « inconnu » sans réponse', async () => {
        const run = (status, conclusion, name = 'check') => ({ name, status, conclusion, html_url: 'https://exemple/run' });
        assert.equal(etatCi({ check_runs: [run('completed', 'success')] }), 'vert');
        assert.equal(etatCi({ check_runs: [run('completed', 'failure')] }), 'rouge');
        assert.equal(etatCi({ check_runs: [run('in_progress', null)] }), 'en cours');
        assert.equal(etatCi({ check_runs: [run('completed', 'success', 'deploy')] }), 'absent', 'publication seule : pas la vérification');
        assert.equal(etatCi({ check_runs: [] }), 'absent');
        const sha = 'a'.repeat(40);
        const ok = await statutCi(sha, { fetch: async (url) => {
            assert.match(String(url), new RegExp(`/commits/${sha}/check-runs`));
            return { ok: true, json: async () => ({ check_runs: [run('completed', 'failure')] }) };
        } });
        assert.equal(ok.etat, 'rouge');
        assert.equal((await statutCi(sha, { fetch: async () => { throw new Error('hors ligne'); } })).etat, 'inconnu');
        assert.equal((await statutCi(sha, { fetch: async () => ({ ok: false, status: 403, json: async () => ({}) }) })).etat, 'inconnu');
        assert.equal((await statutCi(sha, { fetch: async () => ({ ok: false, status: 422, json: async () => ({}) }) })).etat, 'non poussé',
            'commit absent de GitHub (branche jamais poussée)');
    });

    test('US-008 : dépôt jetable, chevauchement signalé, 4e chantier ouvert signalé, relevé rouge et retard affichés', async () => {
        const d = depot();
        try {
            const chantiers = lireChantiers({ cwd: d.main });
            assert.deepEqual(chantiers.map((c) => c.branche),
                ['chantier/US-101-alpha', 'chantier/US-102-beta', 'chantier/US-103-gamma', 'chantier/sans-recit'],
                'ouverts seulement (ni le fusionné, ni le repris par cherry-pick), dans l\'ordre d\'ouverture');
            const a = chantiers[0];
            assert.equal(a.recit, 'US-101');
            assert.equal(a.sha, d.c.a.sha);
            assert.equal(a.avance, 1);
            assert.equal(a.retard, 2, "cherry-pick du chantier repris et commit de main");
            assert.equal(a.copie.replace(/\\/g, '/'), d.c.a.dir.replace(/\\/g, '/'));
            assert.deepEqual(a.fichiers, ['js/Alpha.js', 'js/Commun.js', 'js/Version.js']);
            assert.equal(a.releve, null);
            assert.equal(chantiers[3].recit, null);

            // Relevé check:full rouge sur la tête d'alpha, vert sur celle de beta
            const releve = (commit, ok) => writeRecord(d.main, { commit, branch: 'x', steps: [...OFFICIAL_STEPS], args: [], clean: true,
                ok, reason: ok ? null : 'npm run test:e2e : code 1', date: '2026-12-07T10:00:00.000Z', seconds: 1800, results: [] });
            releve(d.c.a.sha, false);
            releve(d.c.b.sha, true);

            const analyse = analyser(lireChantiers({ cwd: d.main }));
            assert.deepEqual(analyse.chevauchements, [{ fichier: 'js/Commun.js', branches: ['chantier/US-101-alpha', 'chantier/US-102-beta'] }],
                'js/Version.js (régénéré à chaque fusion) ne compte pas');
            assert.deepEqual(analyse.auDela, ['chantier/sans-recit'], 'le 4e chantier ouvert dépasse le plafond de 3');
            assert.ok(analyse.alertes.some((t) => /js\/Commun\.js/.test(t) && /US-101-alpha/.test(t) && /US-102-beta/.test(t)));
            assert.ok(analyse.alertes.some((t) => /4 chantiers ouverts/.test(t) && /plafond 3/.test(t) && /sans-recit/.test(t)));

            const { texte } = await tableauChantiers({ cwd: d.main, statut: async () => ({ etat: 'inconnu' }) });
            const ligne = (b) => texte.split('\n').find((l) => l.startsWith(b + ' '));
            assert.match(ligne('chantier/US-101-alpha'), /US-101/);
            assert.match(ligne('chantier/US-101-alpha'), /ROUGE/);
            assert.match(ligne('chantier/US-101-alpha'), /inconnu/);
            assert.match(ligne('chantier/US-102-beta'), /VERT/);
            assert.match(ligne('chantier/US-103-gamma'), /aucun/);
            assert.match(texte, /Même fichier/);
            assert.match(texte, /au-delà du plafond/);
            assert.ok(!/chantier\/vieux|US-099/.test(texte), 'fusionnés absents');
            // Tableau en texte : une ligne par chantier, alertes, fichiers touchés
            assert.equal(formater(lireChantiers({ cwd: d.main }), analyse).split('\n').filter((l) => /^chantier\//.test(l)).length, 4);
        } finally { d.cleanup(); }
    });

    test('US-008 : trois chantiers sur des fichiers distincts, aucune alerte', () => {
        const chantier = (branche, fichiers, debut) => ({ branche, recit: recitDe(branche), fichiers, debut });
        const analyse = analyser([chantier('chantier/US-1-a', ['a.js', 'js/Version.js'], 1), chantier('chantier/US-2-b', ['b.js', 'js/Version.js', 'js/AssetHashes.js'], 2),
            chantier('chantier/US-3-c', ['c.js', 'js/AssetHashes.js'], 3)]);
        assert.deepEqual(analyse.chevauchements, []);
        assert.deepEqual(analyse.auDela, []);
        assert.deepEqual(analyse.alertes, []);
    });
});
