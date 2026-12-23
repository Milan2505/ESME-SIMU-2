// Train de fusion sur un dépôt jetable (tests/helpers/depot-train.js), vrai git, vrai check:full enregistré
// (tools/check-full.mjs) et vrai verrou de fusion (tools/fusion.mjs) : une branche à la fois (US-008), note de sprint
// (US-109). Sans navigateur. Décisions pures et actions factices : tests/train.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { enteteFusionsSprint, MARQUE_FUSIONS_DEBUT, MARQUE_FUSIONS_FIN } from '../tools/train-decisions.mjs';
import { lancerTrain, reporterSprint } from '../tools/train.mjs';
import { runCheckFull } from '../tools/check-full.mjs';
import { runFusion } from '../tools/fusion.mjs';
import { LONG, SORTIE_ROUGE, actionsTest, depotTrain, ecrire, git, lire, releverCheckFull } from './helpers/depot-train.js';

test('US-008 : branche rouge refusée (sort du train, main et origin inchangées) ; branche verte rebasée (conflits résolus), fusionnée, poussée', () => depotTrain('depot', async (d) => {
    // (notes.md : la branche verte y insère une ligne juste avant celle que main change : conflit de rebase résolu par
    // insertion pure ; js/Version.js changé des deux côtés : régénéré, repris de la branche)
    const rouge = d.chantier('US-202-rouge', { 'rouge.txt': 'rouge\n' });
    d.chantier('US-201-vert', { 'vert.txt': 'vert\n', 'js/Version.js': 'export const VERSION = 3;\n', 'notes.md': `${LONG}ligne 1\nligne 1 bis\nligne 2\n` });
    const [rougeAvant, vertAvant] = d.shas('chantier/US-202-rouge', 'chantier/US-201-vert');
    // main avance après l'ouverture des chantiers (autre fusion, poussée)
    d.avancerMain({ 'js/Version.js': 'export const VERSION = 2;\n', 'notes.md': `${LONG}ligne 1\nligne deux\n` });
    const avant = d.teteOrigin();
    const actions = {
        ...actionsTest(d.dossier),
        statutCi: async () => ({ etat: 'inconnu' }), deps: () => true, check: () => true,
        version: () => ({ ok: true, numero: 2 }), testsTouches: () => new Set(),
        // vrai check:full (étapes officielles du package.json jetable, relevé esme-verifications), rouge pour la branche rouge ;
        // npm run check du dépôt jetable vérifie les empreintes : refaites pour la branche verte
        checkFull: async (copie, sortie) => {
            const estRouge = copie === rouge;
            await runCheckFull({ cwd: copie, log: () => {}, stdio: 'ignore', gpuLock: () => () => {}, env: { ...process.env, ROUGE: estRouge ? 'e2e' : '' } });
            writeFileSync(sortie, estRouge ? SORTIE_ROUGE : '  12 passed');
        },
        rejouer: (copie, echecs) => Object.fromEntries(echecs.map((e) => [e.cle, false])),
        rejouerSurMain: () => ({}),
        fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }),
    };
    const train = () => lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {} });

    // 1. La branche rouge seule : refusée, sort du train avec ses échecs ; main et origin inchangées
    d.file('branche US-202-rouge copie=US-202-rouge');
    const [r] = await train();
    assert.equal(r.statut, 'sorti');
    assert.match(r.raison, /check:full rouge/);
    assert.deepEqual(r.echecs, ['chromium tests/e2e/vol.spec.js:12', 'webkit-iphone tests/e2e/iphone.spec.js:30']);
    assert.equal(d.teteOrigin(), avant, 'origin/main inchangée');
    const [main1, rouge1] = d.shas('main', 'chantier/US-202-rouge');
    assert.equal(main1, avant, 'main locale inchangée');
    assert.notEqual(rouge1, rougeAvant, 'rebasée sur origin/main avant check:full');
    assert.match(runFusion({ cwd: rouge, target: 'chantier/US-202-rouge', push: false, log: () => {} }).message, /ROUGE/, 'le verrou de fusion la refuse aussi');

    // 2. Branche verte ajoutée à la file (relue) : rebase avec conflits résolus, check:full vert, fusionnée, poussée
    actions.version = (copie) => { d.versionner(copie, 4); d.commit(copie, 'numéro'); return { ok: true, numero: 4 }; };
    d.file('branche US-202-rouge copie=US-202-rouge', 'branche US-201-vert copie=US-201-vert');
    const res = await train();
    assert.deepEqual(res.map((x) => [x.nom, x.statut]), [['US-201-vert', 'fusionné']], 'étape faite pas rejouée');
    const [tete, main2] = d.shas('chantier/US-201-vert', 'main');
    assert.notEqual(tete, vertAvant, 'rebasée');
    assert.equal(d.teteOrigin(), tete, 'branche verte poussée sur origin/main');
    assert.equal(main2, tete);
    assert.equal(lire(d.fusion, 'notes.md'), `${LONG}ligne 1\nligne 1 bis\nligne deux\n`, 'insertion reportée dans le texte de main');
    assert.equal(existsSync(join(d.fusion, 'rouge.txt')), false, 'rien de la branche rouge dans main');
    assert.match(d.log(), /SORTI US-202-rouge.*vol\.spec\.js:12/);
    assert.match(d.log(), /FUSIONNÉ US-201-vert/);
    assert.equal(lire(d.dossier, 'saute.txt').trim(), 'US-202-rouge');
}));

test('US-109 : fusions du dépôt jetable notées dans le fichier de leur sprint (20/12 23:59 : sprint 1 ; 21/12 00:00 : sprint 2), dépôt propre', () => depotTrain('sprint', async (d) => {
    const premier = d.chantier('US-201-vert', { 'US-201-vert.txt': 'x\n' }), second = d.chantier('US-300-x', { 'US-300-x.txt': 'x\n' });
    const numeros = { [premier]: 950, [second]: 951 };
    const actions = {
        ...actionsTest(d.dossier),
        statutCi: async () => ({ etat: 'inconnu' }), deps: () => true, check: () => true, testsTouches: () => new Set(),
        version: (copie) => ({ ok: true, numero: numeros[copie] }),
        // (relevé écrit par tools/verrou.mjs, relu par le train et par le vrai verrou de fusion)
        checkFull: (copie, sortie) => { releverCheckFull(copie, { secondes: copie === premier ? 1980 : 65 }); writeFileSync(sortie, '  12 passed'); },
        fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }),
    };
    // (horloge du train : la première fusion le dimanche 20/12 à 23:59, la seconde le lundi 21/12 à 00:00 ; une à la fois)
    const heures = [new Date(2026, 11, 20, 23, 59, 30), new Date(2026, 11, 21, 0, 0, 0)];
    d.file('groupes non', 'branche US-201-vert copie=US-201-vert', 'branche US-300-x copie=US-300-x');
    const res = await lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {}, maintenant: () => heures.shift() });
    assert.deepEqual(res.map((r) => r.statut), ['fusionné', 'fusionné']);
    const s1 = lire(d.dossier, 'sprints', 'sprint-1-fusions.md'), s2 = lire(d.dossier, 'sprints', 'sprint-2-fusions.md');
    assert.ok(s1.startsWith(enteteFusionsSprint(1)), 'en-tête du sprint 1');
    assert.equal(s1.slice(enteteFusionsSprint(1).length), '| 20/12/2026 23:59 | chantier/US-201-vert | US-201 | 0.950 | 33 min (1980 s) |\n');
    assert.equal(s2.slice(enteteFusionsSprint(2).length), '| 21/12/2026 00:00 | chantier/US-300-x | US-300 | 0.951 | 1 min (65 s) |\n');
    assert.match(d.log(), /US-300-x : fusion notée pour le sprint 2 \(sprints\/sprint-2-fusions\.md\)/);
    assert.equal(git(d.fusion, 'status', '--porcelain'), '', 'main propre : rien écrit dans le dépôt');
    assert.equal(d.teteOrigin(), d.shas('chantier/US-300-x')[0], 'aucun commit du train après la fusion');

    // Clôture : refusée sur main ; sur une branche, la ligne du sprint 1 recopiée dans docs/sprints/sprint-1.md
    assert.match(reporterSprint(d.dossier, d.fusion, 1).message, /sur main/);
    ecrire(premier, { 'docs/sprints/sprint-1.md': `# Sprint 1\n\n${MARQUE_FUSIONS_DEBUT}\n${MARQUE_FUSIONS_FIN}\n` });
    const r = reporterSprint(d.dossier, premier, 1);
    assert.equal(r.ok, true, r.message);
    assert.match(readFileSync(join(premier, 'docs', 'sprints', 'sprint-1.md'), 'utf8'), /\| 20\/12\/2026 23:59 \| chantier\/US-201-vert \| US-201 \| 0\.950 \|/);
    assert.equal(reporterSprint(d.dossier, premier, 3).ok, false, 'aucune fusion notée au sprint 3');
}));
