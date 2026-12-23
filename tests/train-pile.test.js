// Train de fusion sur un dépôt jetable (tests/helpers/depot-train.js), US-188 : numéro et empreintes refaits avant
// npm run check, fusions groupées (vrai git, vrai verrou de fusion). Sans navigateur. Cas sans git : tests/train.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { lancerTrain } from '../tools/train.mjs';
import { numeroARefaire, titreVersion } from '../tools/train-decisions.mjs';
import { regenerate } from '../tools/asset-hashes.mjs';
import { readRecord } from '../tools/verrou.mjs';
import { runFusion } from '../tools/fusion.mjs';
import { actionsTest, avecSh, depotTrain, ecrire, git, lire, releverCheckFull } from './helpers/depot-train.js';

const ligne = (n, reste = '') => `branche ${n} copie=${n}${reste}`;
const aJour = (dir) => { const c = regenerate(dir, { write: false }); return !c.assets && !c.index; };

test('US-188 : rebase sans conflit, empreintes d\'index.html périmées : refaites et commitées avant npm run check, un seul commit de version', () => avecSh(() => depotTrain('numero', async (d) => {
    // (branche commitée sans numéro : aucun conflit au rebase, mais la carte d'import de main ignore son js/B.js ; vrais
    // npm run check et tools/version.sh)
    const dir = d.chantier('US-300-b', { 'js/B.js': 'export const B = 2;\n' });
    d.avancerMain({ 'js/A.js': 'export const A = 2;\n' }, 2);
    const checks = [];
    const reelles = actionsTest(d.dossier);
    const actions = { ...reelles, statutCi: async () => ({ etat: 'inconnu' }), deps: () => true,
        check: (copie, sortie) => { checks.push(basename(copie)); return reelles.check(copie, sortie); },
        checkFull: (copie, sortie) => { releverCheckFull(copie); writeFileSync(sortie, ''); },
        fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }) };
    d.file(ligne('US-300-b'));
    const res = await lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {} });
    assert.deepEqual(res.map((r) => [r.statut, r.raison]), [['fusionné', undefined]], d.log());
    assert.deepEqual(checks, ['US-300-b']);
    const sujets = git(dir, 'log', '--reverse', '--format=%s').split('\n');
    assert.equal(sujets.length, 4, 'départ, main avance, branche, un seul commit de version');
    assert.match(sujets[3], /numéro de version/);
    assert.match(lire(dir, 'js/Version.js'), /VERSION = 4;/);
    assert.equal(d.teteOrigin(), d.shas('chantier/US-300-b')[0]);
})));

test('US-188 : pile fusionnée au commit vérifié (copie laissée en plan reprise, conflit réel retiré, chantier changé entre-temps gardé), train arrêté après le push repris, fichier inconnu gardé', () => depotTrain('pile', async (d) => {
    const reelles = actionsTest(d.dossier);
    const checkFulls = [];
    let pendantCheck = () => {};
    const actions = {
        ...reelles, statutCi: async () => ({ etat: 'inconnu' }), deps: () => true, check: aJour,
        // (même règle que l'action réelle, sans sh : l'action réelle est exercée par le test précédent)
        version: (dir, { rebase, titre }) => {
            const numero = Number(/VERSION = (\d+)/.exec(lire(dir, 'js/Version.js'))[1]);
            const commits = Number(git(dir, 'rev-list', '--count', 'HEAD'));
            if (!numeroARefaire({ rebase, tete: 'x', dernierNumero: 'x', numero, commits })) return { ok: true, numero };
            d.versionner(dir, commits + 1);
            d.commit(dir, titreVersion(titre));
            return { ok: true, numero: commits + 1 };
        },
        checkFull: (copie, sortie) => { checkFulls.push(basename(copie)); pendantCheck(); releverCheckFull(copie, { ok: aJour(copie) }); writeFileSync(sortie, ''); },
        fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }),
    };
    const train = (...lignes) => { d.file(...lignes); return lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {}, pausesFusion: [] }); };

    // (cartes d'import voisines : conflits d'index.html et de js/Version.js résolus seuls dans la pile)
    d.chantier('US-300-a', { 'js/A.js': 'export const A = 2;\n', 'notes.txt': 'a\n' }, 2);
    d.chantier('US-202-conflit', { 'notes.txt': 'conflit\n' });
    const b = d.chantier('US-301-b', { 'js/B.js': 'export const B = 2;\n' }, 2);
    // Copie de la pile arrêtée au milieu d'un rebase
    const pile = join(d.chantiers, 'pile-train');
    git(d.fusion, 'worktree', 'add', '-q', '-b', 'train/pile', pile, 'main');
    ecrire(pile, { 'js/C.js': 'pile\n' });
    d.commit(pile, 'reste');
    d.avancerMain({ 'js/C.js': 'main\n' }, 2);
    assert.throws(() => git(pile, 'rebase', 'main'));
    const refs = ['main', 'chantier/US-300-a', 'chantier/US-301-b'];
    const [avant, teteA, teteB] = d.shas(...refs);
    let pendant, ajoute;
    pendantCheck = () => {
        if (ajoute) return;
        pendant = d.shas(...refs);
        ecrire(b, { 'tard.txt': 'tard\n' });
        d.commit(b, 'ajouté pendant la pile');
        [ajoute] = d.shas('chantier/US-301-b');
    };
    const res = await train(ligne('US-300-a'), ligne('US-202-conflit'), ligne('US-301-b'));
    assert.deepEqual(res.map((r) => [r.nom, r.statut, r.pile]), [['US-300-a', 'fusionné', 2], ['US-301-b', 'fusionné', 2], ['US-202-conflit', 'sorti', undefined]], d.log());
    assert.deepEqual(checkFulls, ['pile-train'], 'un seul check:full');
    assert.deepEqual(pendant, [avant, teteA, teteB], 'rien fusionné, branches des chantiers intactes pendant la pile');
    const [main, a, bApres, sauvegardeA] = d.shas(...refs, `sauvegarde/pile/US-300-a-${teteA.slice(0, 7)}`);
    assert.equal(main, res[1].sha);
    assert.equal(d.teteOrigin(), main, 'poussée');
    const releve = readRecord(d.fusion, main);
    assert.deepEqual([releve.ok, releve.commit], [true, main], 'relevé vert sur le commit exact fusionné');
    assert.deepEqual(git(d.fusion, 'log', '--first-parent', '--reverse', '--format=%s', `${avant}..HEAD`).split('\n'),
        ['US-300-a', 'chore(tooling): numéro de version de US-300-a', 'US-301-b', 'chore(tooling): numéro de version de US-301-b'], 'histoire linéaire');
    for (const [f, t] of [['A', 'A = 2'], ['B', 'B = 2'], ['C', 'main']]) assert.match(lire(d.fusion, `js/${f}.js`), new RegExp(t));
    assert.ok(aJour(d.fusion), 'empreintes de main justes');
    assert.deepEqual(res.slice(0, 2).map((r) => r.numero), [4, 6]);
    // Branches des chantiers : avancées après la fusion (ancienne tête sauvegardée), sauf celle qui a changé
    assert.deepEqual([a, sauvegardeA, bApres], [res[0].sha, teteA, ajoute]);
    assert.deepEqual(JSON.parse(lire(d.dossier, 'recalages.json')), { 'chantier/US-301-b': { ancienne: teteB, fusionnee: main } });
    assert.equal(existsSync(join(d.fusion, 'tard.txt')), false);
    const log = d.log();
    assert.doesNotMatch(log, /conflit prévu .*index\.html/, 'rebase à blanc : lignes générées résolues d\'une branche à l\'autre');
    assert.match(log, /US-301-b : chantier\/US-301-b laissée où elle est/);
    assert.match(log, /US-202-conflit : retiré de la pile \(rebase sur la pile impossible \(conflit sur notes\.txt\)\)/);
    assert.match(log, /FUSIONNÉ US-300-a : version 0\.4, .*\n(?:.*\n)*.*FUSIONNÉ US-301-b : version 0\.6, /);
    const sprints = readdirSync(join(d.dossier, 'sprints')).map((f) => readFileSync(join(d.dossier, 'sprints', f), 'utf8')).join('');
    assert.equal(sprints.match(/commun à 2 récits \|/g).length, 2);

    // Fichier régénéré laissé modifié dans la copie de la pile : remis. Train arrêté juste après le push : repris, la
    // fusion est écrite une fois par récit, sans nouveau check:full
    ecrire(pile, { 'js/Version.js': 'export const VERSION = 0;\n' });
    d.chantier('US-302-c', { 'c.txt': 'c\n' });
    d.chantier('US-303-d', { 'd.txt': 'd\n' });
    const lignes = [ligne('US-302-c'), ligne('US-303-d')];
    d.file(...lignes);
    await assert.rejects(lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {}, pausesFusion: [],
        maintenant: () => { throw new Error('train tué'); } }));
    const [pousse] = d.shas('main');
    assert.notEqual(pousse, main, 'pile fusionnée avant l\'arrêt');
    checkFulls.length = 0;
    const repris = await train(...lignes);
    assert.deepEqual(repris.map((r) => [r.nom, r.statut, r.pile]), [['US-302-c', 'fusionné', 2], ['US-303-d', 'fusionné', 2]], d.log());
    assert.deepEqual([checkFulls, d.shas('main')[0], repris[1].sha], [[], pousse, pousse]);
    assert.equal(d.log().match(/FUSIONNÉ US-302-c/g).length, 1);
    assert.equal(lire(d.dossier, 'fait.txt').split('\n').filter((l) => lignes.includes(l)).length, 2);
    assert.equal(existsSync(join(d.dossier, 'pile-fusion.json')), false);

    // Fichier inconnu dans la copie de la pile : refusée, fichier gardé
    ecrire(pile, { 'inconnu.txt': 'à garder\n' });
    const p = reelles.preparerPile(pile, b, join(d.dossier, 'essai.log'));
    assert.equal(p.ok, false);
    assert.match(p.raison, /copie de la pile modifiée .*inconnu\.txt/);
    assert.equal(lire(pile, 'inconnu.txt'), 'à garder\n');
}));
