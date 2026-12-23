// Train de fusion (tools/train.mjs, décisions pures dans tools/train-decisions.mjs, US-008) : une branche à la fois dans
// l'ordre de la file, rebase sur origin/main, npm run check, numéro de version, check:full, tests longs, npm run fusion.
// Une branche rouge sort du train avec la liste de ses échecs ; plafond de 3 check:full rouges par récit, puis arrêt et
// rapport ; un test instable (rejoué seul vert, rouge aussi sur main, hors des fichiers du récit) ne compte pas et devient
// un récit du backlog. Ici, sans git : décisions pures, train sur actions factices. Avec un dépôt jetable (origin nu, main
// extraite dans une copie, chantiers en git worktree), dans trois autres fichiers que node --test lance en parallèle :
// tests/train-depot.test.js, tests/train-rebase.test.js, tests/train-pile.test.js.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';
import { lireLigne, prochaineEtape, recitDe, echecsPlaywright, echecsNode, titresEchecs, jugerRouge, rougesComptes,
    plafondAtteint, insertionPure, titreVersion, PLAFOND, numeroSprint, ligneFusionSprint, reporterFusions, enteteFusionsSprint,
    MARQUE_FUSIONS_DEBUT, MARQUE_FUSIONS_FIN, numeroARefaire, CODE_RELANCE, changementsCode, decisionImages, MOTIFS_IMAGES, groupesFile,
    composerPile, etapesEnAttente, reglageGroupes, jugerImages } from '../tools/train-decisions.mjs';
import { lancerTrain, motifTitre, dossiersParDefaut, chaineShEnMarche, empreinteCode } from '../tools/train.mjs';
import { boucle } from '../tools/train-boucle.mjs';
import { BACKLOG, SORTIE_ROUGE } from './helpers/depot-train.js';

describe('train de fusion (US-008) : décisions pures', () => {
    test('US-008 : file lue ligne à ligne (commentaires, FIN, étapes faites, essai=N)', () => {
        assert.equal(lireLigne('   # commentaire'), null);
        assert.equal(lireLigne(''), null);
        assert.deepEqual(lireLigne('FIN'), { fin: true });
        const e = lireLigne('branche US-135-gel-grave copie=US-135-gel-grave extras=anomalies,images titre=gel_grave_(US-135) essai=2 # note');
        assert.equal(e.type, 'branche');
        assert.equal(e.nom, 'US-135-gel-grave');
        assert.equal(e.copie, 'US-135-gel-grave');
        assert.deepEqual(e.extras, ['anomalies', 'images']);
        assert.equal(e.titre, 'gel grave (US-135)');
        assert.equal(e.ligne, 'branche US-135-gel-grave copie=US-135-gel-grave extras=anomalies,images titre=gel_grave_(US-135) essai=2');
        const lot = lireLigne('lot lot07 copie=optimisation commits=c8dabde,aaa apres=lot06 titre=lot_7');
        assert.deepEqual(lot.commits, ['c8dabde', 'aaa']);
        assert.equal(lot.apres, 'lot06');
        assert.equal(lireLigne('branche x copie=x').titre, 'x');

        const file = '# file\nbranche a copie=a\nbranche b copie=b\nbranche a copie=a essai=2\nFIN\nbranche c copie=c\n';
        assert.equal(prochaineEtape(file, []).etape.nom, 'a');
        assert.equal(prochaineEtape(file, ['branche a copie=a']).etape.nom, 'b');
        assert.equal(prochaineEtape(file, ['branche a copie=a', 'branche b copie=b']).etape.ligne, 'branche a copie=a essai=2');
        assert.deepEqual(prochaineEtape(file, ['branche a copie=a', 'branche b copie=b', 'branche a copie=a essai=2']), { fin: true });
        assert.equal(prochaineEtape('branche a copie=a\n', ['branche a copie=a']), null, 'rien à faire : attente');
    });

    test('US-008 : récit d\'une étape (titre, puis nom), titre du commit de version tenu à 100 caractères', () => {
        assert.equal(recitDe(lireLigne('branche gel-qualite-vol copie=g titre=gel_iPad_(US-134)')), 'US-134');
        assert.equal(recitDe(lireLigne('branche US-010-pas-manques copie=u')), 'US-010');
        assert.equal(recitDe(lireLigne('lot lot08 copie=o commits=c9d525a')), 'lot08');
        assert.equal(PLAFOND, 3);
        const t = titreVersion('échec Turnstile détaillé, case dans le panneau, messages en phrases simples et encore bien plus long que prévu');
        assert.ok(t.length <= 100, t);
        assert.match(t, /^chore\(tooling\): numéro de version de échec Turnstile/);
    });

    test('US-109 : numéro de version refait quand il ne correspond plus au nombre de commits (essai sorti après le rebase)', () => {
        const base = { tete: 'f4a4788', dernierNumero: 'f4a4788', numero: 952, commits: 952 };
        assert.equal(numeroARefaire(base), false, 'dernier commit de numéro, numéro juste : rien à refaire');
        assert.equal(numeroARefaire({ ...base, numero: 948 }), true, 'rebasé au premier essai, sorti avant le numéro : 0.948 après la 0.949');
        assert.equal(numeroARefaire({ ...base, tete: 'abc1234' }), true, 'commits venus après le dernier numéro');
        assert.equal(numeroARefaire({ ...base, rebase: true }), true);
        assert.equal(numeroARefaire({ ...base, forcer: true }), true);
    });

    test('US-008 : échecs relevés dans la sortie de Playwright et des tests Node', () => {
        const e = echecsPlaywright(SORTIE_ROUGE);
        assert.deepEqual(e.map((x) => x.cle), ['chromium tests/e2e/vol.spec.js:12', 'webkit-iphone tests/e2e/iphone.spec.js:30']);
        assert.equal(e[1].fichier, 'tests/e2e/iphone.spec.js');
        assert.equal(e[1].titre, 'iPhone › parcours Campagne');
        assert.deepEqual(titresEchecs(SORTIE_ROUGE), ['chromium › décollage du Cessna', 'webkit-iphone › iPhone › parcours Campagne']);
        assert.deepEqual(echecsPlaywright('  12 passed (9.6m)'), []);
        // (tests paramétrés, tous à la même ligne du fichier : chaque titre compte, US-188)
        const images = ['campagne', 'ville'].map((c, i) => `  ${i + 1}) [chromium] › tests\\e2e\\images-vol.spec.js:98:17 › iphone › ${c} `).join('\n');
        assert.deepEqual(titresEchecs(images), ['chromium › iphone › campagne', 'chromium › iphone › ville']);
        const node = '✔ bon (1ms)\n✖ failing tests:\n\ntest at tests\\a.test.js:3:1\n✖ masse et centrage (2.5ms)\n  AssertionError\nℹ fail 1';
        assert.deepEqual(echecsNode(node), ['masse et centrage']);
    });

    test('US-008 : décision sur un check:full rouge (rouge, rejeu seul, comparaison à main, fichiers du récit)', () => {
        const echecs = echecsPlaywright(SORTIE_ROUGE);
        const [a, b] = echecs.map((x) => x.cle);
        // Rouge hors tests de bout en bout (étape Node) : compte, pas de relance
        let d = jugerRouge({ echecs: [], rejeuSeul: {}, surMain: {}, touches: {} });
        assert.deepEqual([d.compte, d.relancer, d.instable], [true, false, false]);
        // Un test reste rouge rejoué seul : compte, la branche sort
        d = jugerRouge({ echecs, rejeuSeul: { [a]: true, [b]: false }, surMain: {}, touches: {} });
        assert.deepEqual([d.compte, d.relancer, d.instable], [true, false, false]);
        assert.match(d.raison, /rouges rejoués seuls.*iphone/);
        // Verts rejoués seuls, rouges aussi sur main, hors des fichiers du récit : instables, ne comptent pas, relance
        d = jugerRouge({ echecs, rejeuSeul: { [a]: true, [b]: true }, surMain: { [a]: true, [b]: true }, touches: { [a]: false, [b]: false } });
        assert.deepEqual([d.compte, d.relancer, d.instable], [false, true, true]);
        assert.equal(d.recitsBacklog.length, 2);
        assert.match(d.recitsBacklog[0], /instable.*vol\.spec\.js.*décollage du Cessna.*docs\/backlog\.md/);
        // Verts rejoués seuls mais verts sur main : comptent (le récit est suspect), relance unique quand même
        d = jugerRouge({ echecs, rejeuSeul: { [a]: true, [b]: true }, surMain: { [a]: true, [b]: false }, touches: {} });
        assert.deepEqual([d.compte, d.relancer, d.instable], [true, true, false]);
        assert.match(d.raison, /verts sur main/);
        // Rouges aussi sur main, mais le récit touche le test : compte
        d = jugerRouge({ echecs, rejeuSeul: { [a]: true, [b]: true }, surMain: { [a]: true, [b]: true }, touches: { [b]: true } });
        assert.deepEqual([d.compte, d.relancer, d.instable], [true, true, false]);
        assert.match(d.raison, /fichiers du récit/);
    });

    test('US-008 : plafond de 3 check:full rouges comptés par récit (instables à part)', () => {
        const rouge = (compte) => ({ compte, instable: !compte });
        const etat = { 'US-1': [rouge(true), rouge(false), rouge(true)], 'US-2': [rouge(true), rouge(true), rouge(true)] };
        assert.equal(rougesComptes(etat, 'US-1'), 2);
        assert.equal(plafondAtteint(etat, 'US-1'), false);
        assert.equal(plafondAtteint(etat, 'US-2'), true);
        assert.equal(plafondAtteint(etat, 'US-3'), false);
    });

    test('US-008 : conflit de rebase sur une insertion pure de la branche, reportée dans le texte de main', () => {
        // (main a changé le début, la branche a inséré une ligne plus loin : contexte de 120 caractères intact)
        const milieu = `${'texte du backlog '.repeat(12)}\nligne 1\n`;
        const base = `début\n${milieu}ligne 2\nfin\n`;
        const ours = `début changé par main\n${milieu}ligne 2\nfin\n`;
        const theirs = `début\n${milieu}ligne 1 bis\nligne 2\nfin\n`;
        assert.equal(insertionPure(base, ours, theirs), `début changé par main\n${milieu}ligne 1 bis\nligne 2\nfin\n`);
        assert.equal(insertionPure(base, ours, `début\n${milieu}ligne B\nfin\n`), null, 'pas une insertion pure');
        assert.equal(insertionPure(base, `autre\n${milieu.replace('ligne 1', 'ligne un')}ligne 2\nfin\n`, theirs), null, 'contexte disparu de main');
    });

    test('US-008 : dossier du train hors du dépôt (sorties/chaine des chantiers), ESME_TRAIN_DOSSIER pour un autre', () => {
        const d = dossiersParDefaut('C:/x/ESME-SIMU-2', {});
        assert.equal(d.chantiers.replace(/\\/g, '/'), 'C:/x/ESME-SIMU-2-chantiers');
        assert.equal(d.dossier.replace(/\\/g, '/'), 'C:/x/ESME-SIMU-2-chantiers/sorties/chaine');
        // (chemins absolus du système : D:/train n'est pas absolu sous Linux)
        const autre = (n) => join(tmpdir(), n);
        const e = dossiersParDefaut('C:/x/ESME-SIMU-2', { ESME_TRAIN_DOSSIER: autre('train'), ESME_CHANTIERS_DOSSIER: autre('ch') });
        assert.deepEqual([e.dossier, e.chantiers], [autre('train'), autre('ch')]);
    });
});

// Actions factices : chaque check:full suit le scénario donné (true vert, false rouge, sortie SORTIE_ROUGE)
function factices(scenario, over = {}) {
    const appels = { checkFull: 0, fusion: [], rejouer: 0, rejouerSurMain: 0 };
    const releves = new Map();
    const sha = 'c'.repeat(40);
    const actions = {
        copieExiste: () => true, propre: () => true, fetch: () => {}, tete: () => sha, branche: () => 'chantier/US-300-x',
        statutCi: async () => ({ etat: 'absent' }), rebase: () => ({ ok: true, rebase: false }), backlog: () => BACKLOG, deps: () => true, check: () => true,
        version: () => ({ ok: true, numero: 42 }), releve: (copie, c) => releves.get(c) ?? null,
        checkFull: (copie, sortie) => {
            const ok = scenario[appels.checkFull++] ?? false;
            releves.set(sha, { commit: sha, ok, seconds: 60 });
            writeFileSync(sortie, ok ? '  12 passed' : SORTIE_ROUGE);
        },
        fichiersRecit: () => ['js/Autre.js'], testsTouches: () => new Set(),
        rejouer: (copie, echecs) => { appels.rejouer++; return Object.fromEntries(echecs.map((e) => [e.cle, false])); },
        rejouerSurMain: (echecs) => { appels.rejouerSurMain++; return Object.fromEntries(echecs.map((e) => [e.cle, true])); },
        extra: () => 0, rejouerTitres: () => true,
        fusion: (copie, branche) => { appels.fusion.push(branche); return { ok: true }; },
        ...over,
    };
    return { actions, appels };
}

function dossierTrain(lignes) {
    const root = mkdtempSync(join(tmpdir(), 'esme-train-'));
    const dossier = join(root, 'sorties');
    mkdirSync(dossier);
    writeFileSync(join(dossier, 'file.txt'), lignes.join('\n') + '\n');
    const lire = (f) => (existsSync(join(dossier, f)) ? readFileSync(join(dossier, f), 'utf8') : '');
    return { root, dossier, lire, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

describe('train de fusion (US-008) : déroulé sur actions factices', () => {
    test('US-008 : plafond de 3 check:full rouges sur un récit, puis arrêt et rapport ; 4e essai refusé sans check:full', async () => {
        const t = dossierTrain([1, 2, 3, 4].map((n) => `branche US-300-x copie=x essai=${n}`));
        try {
            const { actions, appels } = factices([false, false, false, false]);
            const resultats = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(resultats.map((r) => r.statut), ['sorti', 'sorti', 'plafond', 'plafond']);
            assert.equal(appels.checkFull, 3, 'aucun 4e check:full');
            assert.deepEqual(appels.fusion, []);
            assert.deepEqual(resultats[0].echecs, ['chromium tests/e2e/vol.spec.js:12', 'webkit-iphone tests/e2e/iphone.spec.js:30']);
            const rapport = t.lire('rapports/US-300.txt');
            assert.match(rapport, /3 check:full rouges/);
            assert.match(rapport, /vol\.spec\.js:12/);
            assert.match(rapport, /rejoué seul/);
            assert.equal(JSON.parse(t.lire('rouges.json'))['US-300'].length, 3);
            assert.match(t.lire('chaine.log'), /PLAFOND US-300/);
            assert.equal(t.lire('fait.txt').trim().split('\n').length, 4);
        } finally { t.cleanup(); }
    });

    test('US-008 : test instable (vert seul, rouge sur main, hors du récit) : ne compte pas, relance unique, récit de backlog indiqué', async () => {
        const t = dossierTrain(['branche US-301-y copie=y']);
        try {
            const { actions, appels } = factices([false, true], { rejouer: (c, echecs) => Object.fromEntries(echecs.map((e) => [e.cle, true])) });
            const [r] = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.equal(r.statut, 'fusionné');
            assert.equal(appels.checkFull, 2, 'une relance');
            assert.deepEqual(appels.fusion, ['chantier/US-300-x']);
            const essais = JSON.parse(t.lire('rouges.json'))['US-301'];
            assert.deepEqual(essais.map((e) => [e.compte, e.instable]), [[false, true]]);
            assert.match(t.lire('instables.txt'), /vol\.spec\.js.*docs\/backlog\.md/);
            assert.match(t.lire('chaine.log'), /instable/i);
        } finally { t.cleanup(); }
    });

    test('US-008 : vert rejoué seul mais vert sur main : compte ; seconde relance refusée (une seule)', async () => {
        const t = dossierTrain(['branche US-302-z copie=z']);
        try {
            const { actions, appels } = factices([false, false], {
                rejouer: (c, echecs) => Object.fromEntries(echecs.map((e) => [e.cle, true])),
                rejouerSurMain: (echecs) => Object.fromEntries(echecs.map((e) => [e.cle, false])),
            });
            const [r] = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.equal(r.statut, 'sorti');
            assert.equal(appels.checkFull, 2);
            assert.deepEqual(JSON.parse(t.lire('rouges.json'))['US-302'].map((e) => e.compte), [true, true]);
        } finally { t.cleanup(); }
    });

    test('US-008 : intégration continue rouge sur la tête : la branche sort sans check:full ; check rouge : sort avec ses échecs', async () => {
        const t = dossierTrain(['branche US-303-ci copie=a', 'branche US-304-check copie=b']);
        try {
            let ci = 0;
            const { actions, appels } = factices([], {
                statutCi: async () => (ci++ === 0 ? { etat: 'rouge', details: 'check : https://exemple/run/1' } : { etat: 'inconnu' }),
                check: (copie, sortie) => { writeFileSync(sortie, '✖ failing tests:\n✖ masse et centrage (2ms)\n'); return false; },
            });
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => r.statut), ['sorti', 'sorti']);
            assert.match(res[0].raison, /intégration continue rouge/);
            assert.deepEqual(res[0].echecs, ['check : https://exemple/run/1']);
            assert.deepEqual(res[1].echecs, ['masse et centrage']);
            assert.equal(appels.checkFull, 0);
            assert.deepEqual(t.lire('saute.txt').trim().split('\n'), ['US-303-ci', 'US-304-check']);
        } finally { t.cleanup(); }
    });

    test('US-107 : critères du récit refusés (niveau A sans relecture de Milan) : la branche sort avant check:full, sans rouge compté', async () => {
        const t = dossierTrain(['branche US-305-a copie=a', 'branche US-300-x copie=b']);
        try {
            const fiche = "### US-305 — récit A\n\n- Niveau : A\n- Critères d'acceptation :\n  - Étant donné un iPhone, quand la carte charge, alors pas de gel.\n";
            let branche = 'chantier/US-305-a';
            const { actions, appels } = factices([true], {
                backlog: () => `${fiche}\n${BACKLOG}`,
                branche: () => { const b = branche; branche = 'chantier/US-300-x'; return b; },
            });
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => r.statut), ['sorti', 'fusionné']);
            assert.match(res[0].raison, /critères du récit refusés : US-305 niveau A : mention « relu par Milan le JJ\/MM » absente/);
            assert.equal(appels.checkFull, 1, 'aucun check:full pour la branche refusée');
            assert.deepEqual(appels.fusion, ['chantier/US-300-x']);
            assert.equal(t.lire('rouges.json'), '', 'aucun rouge compté');
            assert.match(t.lire('chaine.log'), /SORTI US-305-a : critères du récit refusés/);
            assert.match(t.lire('chaine.log'), /US-300-x : critères du récit : US-300 niveau E/);
            assert.equal(t.lire('saute.txt').trim(), 'US-305-a');
        } finally { t.cleanup(); }
    });
});

describe('train de fusion : ancienne chaîne en marche', () => {
    test('chaine.sh en marche : son processus est trouvé ; la recherche ne se trouve pas elle-même (train refusé à tort, 16/12/2026)', async () => {
        const leurre = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'chaine.sh'], { stdio: 'ignore', windowsHide: true });
        try {
            await new Promise((r) => setTimeout(r, 300));
            const pids = chaineShEnMarche();
            assert.ok(pids.includes(leurre.pid), `processus « chaine.sh » trouvé : ${pids.join(', ')}`);
            const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
            assert.deepEqual(pids.filter((pid) => !vivant(pid)), [], 'aucun processus disparu : pas la recherche elle-même');
        } finally { leurre.kill(); }
    });
});

// Note de sprint (US-109) : le train ajoute chaque fusion à sprints/sprint-N-fusions.md de son dossier (hors du dépôt),
// sprint calculé depuis la date (sprint 1 = lundi 14/12/2026, une semaine chacun) ; --reporter-sprint N la recopie dans
// docs/sprints/sprint-N.md d'une copie sur une branche
describe('note de sprint (US-109)', () => {
    test('US-109 : numéro du sprint aux bornes (dimanche 20/12 23:59 = sprint 1, lundi 21/12 00:00 = sprint 2)', () => {
        assert.equal(numeroSprint(new Date(2026, 11, 13, 23, 59, 59)), 0, 'sprint 0 jusqu\'au dimanche 13/12');
        assert.equal(numeroSprint(new Date(2026, 11, 14, 0, 0, 0)), 1, 'lundi 14/12 00:00');
        assert.equal(numeroSprint(new Date(2026, 11, 16, 14, 42)), 1);
        assert.equal(numeroSprint(new Date(2026, 11, 20, 23, 59, 59)), 1, 'dimanche 20/12 23:59');
        assert.equal(numeroSprint(new Date(2026, 11, 21, 0, 0, 0)), 2, 'lundi 21/12 00:00');
        assert.equal(numeroSprint(new Date(2026, 11, 27, 23, 59)), 2);
        assert.equal(numeroSprint(new Date(2026, 11, 28, 0, 0)), 3);
        assert.equal(numeroSprint(new Date(2027, 2, 29, 0, 0)), 16, 'après le passage à l\'heure d\'été : toujours un lundi');
        assert.equal(numeroSprint(new Date(2027, 2, 28, 23, 59)), 15);
    });

    test('US-109 : ligne de fusion (date, branche, récit, version, durée du check:full) et report dans la note sans doublon', () => {
        const ligne = ligneFusionSprint({ date: new Date(2026, 11, 16, 14, 42, 12), branche: 'chantier/US-107-criteres', recit: 'US-107', numero: 945, secondes: 1980 });
        assert.equal(ligne, '| 16/12/2026 14:42 | chantier/US-107-criteres | US-107 | 0.945 | 33 min (1980 s) |');
        assert.equal(ligneFusionSprint({ date: new Date(2026, 11, 16, 9, 5), branche: 'chantier/ci-linux', numero: 938 }),
            '| 16/12/2026 09:05 | chantier/ci-linux | — | 0.938 | non mesuré |');
        const note = `# Sprint 1\n\n## Fusions (ajoutées par le train)\n\n${MARQUE_FUSIONS_DEBUT}\n| Date | Branche | Récit | Version | check:full |\n| --- | --- | --- | --- | --- |\n${ligne}\n${MARQUE_FUSIONS_FIN}\n\n## Suite\n`;
        const autre = ligneFusionSprint({ date: new Date(2026, 11, 17, 8, 0), branche: 'chantier/US-109-note-sprint', recit: 'US-109', numero: 950, secondes: 1900 });
        const r = reporterFusions(note, `${enteteFusionsSprint(1)}${ligne}\n${autre}\n`);
        assert.equal(r.ajoutees, 1, 'la ligne déjà présente n\'est pas recopiée');
        assert.match(r.note, new RegExp(`${ligne.replace(/[|()]/g, '\\$&')}\\n${autre.replace(/[|()]/g, '\\$&')}\\n${MARQUE_FUSIONS_FIN}\\n\\n## Suite`));
        assert.deepEqual(reporterFusions(r.note, autre), { note: r.note, ajoutees: 0 });
        assert.equal(reporterFusions('# Sprint 1 sans marques\n', autre), null);
    });

});

// US-187 (décision de Milan du 23/12/2026, méthodes 1 à 3) : le train se relance sur son code neuf entre deux branches,
// simule le rebase de chaque ligne nouvelle dès son entrée dans la file, décide test:images d'après les fichiers touchés
describe('train de fusion : moins de temps perdu (US-187)', () => {
    test('US-187 : empreinte du code du train : train.mjs et ses modules locaux importés (directement ou non), pas les autres', () => {
        const root = mkdtempSync(join(tmpdir(), 'esme-train-code-'));
        try {
            const tools = join(root, 'tools');
            mkdirSync(tools);
            const ecrire = (f, t) => writeFileSync(join(tools, f), t);
            ecrire('train.mjs', "import { a } from './a.mjs';\nimport { readFileSync } from 'node:fs';\nexport { e } from \"./e.mjs\";\nconst d = await import('./d.mjs');\n");
            ecrire('a.mjs', "export { b } from './b.mjs';\nexport const a = 1;\n");
            ecrire('b.mjs', "import './a.mjs';\nexport const b = 1;\n");
            ecrire('d.mjs', 'export const d = 1;\n');
            ecrire('e.mjs', 'export const e = 1;\n');
            ecrire('c.mjs', 'export const c = 1;\n');
            const e0 = empreinteCode(tools);
            assert.deepEqual(Object.keys(e0).sort(), ['tools/a.mjs', 'tools/b.mjs', 'tools/d.mjs', 'tools/e.mjs', 'tools/train.mjs']);
            ecrire('c.mjs', 'export const c = 2;\n');
            assert.deepEqual(changementsCode(e0, empreinteCode(tools)), [], 'module non importé : pas de relance');
            ecrire('b.mjs', "import './a.mjs';\nexport const b = 2;\n");
            assert.deepEqual(changementsCode(e0, empreinteCode(tools)), ['tools/b.mjs'], 'import indirect changé');
            ecrire('a.mjs', "export { b } from './b.mjs';\nexport { c } from './c.mjs';\nexport const a = 1;\n");
            assert.deepEqual(changementsCode(e0, empreinteCode(tools)), ['tools/a.mjs', 'tools/b.mjs', 'tools/c.mjs'], 'nouveau module importé');
        } finally { rmSync(root, { recursive: true, force: true }); }
    });

    test('US-187 : code changé pendant une étape : la branche va au bout (check:full, fusion), puis relance notée, verrou rendu ; relancé, il reprend la file', async () => {
        const t = dossierTrain(['branche US-300-x copie=x', 'branche US-301-y copie=y']);
        try {
            let decisions = 'v1';
            const { actions, appels } = factices([true, true]);
            const checkFull = actions.checkFull;
            // (le code du train change sur le disque pendant le check:full de la première branche : fusion poussée par un autre poste)
            actions.checkFull = (copie, sortie) => { decisions = 'v2'; return checkFull(copie, sortie); };
            actions.empreinteCode = () => ({ 'tools/train.mjs': 'h1', 'tools/train-decisions.mjs': decisions });
            let pulls = 0;
            actions.majCode = () => { pulls++; return null; };
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => [r.nom, r.statut]), [['US-300-x', 'fusionné']], 'seconde branche laissée au train relancé');
            assert.deepEqual(res.relancer, { fichiers: ['tools/train-decisions.mjs'] });
            assert.equal(appels.fusion.length, 1, 'étape en cours menée jusqu\'à la fusion');
            assert.ok(pulls >= 2, 'mise à jour de la copie du train tentée avant chaque comparaison');
            const log = t.lire('chaine.log');
            assert.match(log, /code du train changé depuis son démarrage \(tools\/train-decisions\.mjs\) : relance avec le code neuf/);
            assert.ok(log.indexOf('FUSIONNÉ US-300-x') < log.indexOf('code du train changé'), 'relance après la fusion, jamais pendant l\'étape');
            assert.equal(existsSync(join(t.dossier, 'train.verrou')), false, 'verrou rendu avant la relance');
            assert.equal(t.lire('fait.txt').trim(), 'branche US-300-x copie=x');
            // Train relancé (code neuf, stable) : reprend le verrou et la file
            const res2 = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res2.map((r) => [r.nom, r.statut]), [['US-301-y', 'fusionné']]);
            assert.equal(res2.relancer, undefined);
            assert.equal(existsSync(join(t.dossier, 'train.verrou')), false);
        } finally { t.cleanup(); }
    });

    test('US-187 : npm run train : la boucle relance le train tant qu\'il sort avec le code convenu ; vrai arrêt ou Ctrl+C : pas de relance', async () => {
        const silence = () => {};
        let n = 0;
        const codes = [CODE_RELANCE, CODE_RELANCE, 0];
        assert.equal(await boucle({ lancer: async () => codes[n++], log: silence, attenteMs: 0, signaux: new EventEmitter() }), 0);
        assert.equal(n, 3, 'relancé deux fois, puis arrêt normal');
        n = 0;
        assert.equal(await boucle({ lancer: async () => { n++; return 1; }, log: silence, attenteMs: 0, signaux: new EventEmitter() }), 1);
        assert.equal(n, 1, 'erreur du train : pas de relance');
        const signaux = new EventEmitter();
        n = 0;
        // (au-delà de 3 lancements : arrêt, pour qu'une boucle qui ignorerait Ctrl+C échoue au lieu de tourner sans fin)
        const code = await boucle({ lancer: async () => { n++; signaux.emit('SIGINT'); return n < 3 ? CODE_RELANCE : 0; }, log: silence, attenteMs: 0, signaux });
        assert.equal(n, 1, 'Ctrl+C : pas de relance');
        assert.notEqual(code, 0);
        assert.equal(signaux.listenerCount('SIGINT'), 0, 'écoute de Ctrl+C rendue');

        // Vrais processus : un faux train qui demande une relance au premier lancement, puis s'arrête ; arguments transmis
        const root = mkdtempSync(join(tmpdir(), 'esme-train-boucle-'));
        try {
            const script = join(root, 'faux-train.mjs'), marque = join(root, 'lancements.txt');
            writeFileSync(script, [
                "import { appendFileSync, existsSync, readFileSync } from 'node:fs';",
                `const marque = ${JSON.stringify(marque)};`,
                "const deja = existsSync(marque) ? readFileSync(marque, 'utf8').split('\\n').filter(Boolean).length : 0;",
                "appendFileSync(marque, `${process.pid} ${process.argv.slice(2).join(' ')}\\n`);",
                `process.exitCode = deja === 0 ? ${CODE_RELANCE} : 0;`, ''].join('\n'));
            assert.equal(await boucle({ script, args: ['--une-fois'], log: silence, attenteMs: 0, signaux: new EventEmitter() }), 0);
            const lancements = readFileSync(marque, 'utf8').trim().split('\n');
            assert.equal(lancements.length, 2, 'un nouveau processus pour le code neuf');
            assert.notEqual(lancements[0].split(' ')[0], lancements[1].split(' ')[0]);
            assert.ok(lancements.every((l) => l.endsWith(' --une-fois')), 'arguments transmis à chaque lancement');
        } finally { rmSync(root, { recursive: true, force: true }); }
    });

    test('US-187 : test:images décidé d\'après les fichiers touchés (liste de CLAUDE.md), forcé par extras=images, sinon pas lancé', () => {
        for (const f of ['js/sim/WorldLoading.js', 'js/sim/Warmup.js', 'simulator.js', 'js/Graphics.js', 'js/Overlay.js', 'js/C172Model.js',
            'js/Cockpit.js', 'js/Panel172.js', 'js/F15Model.js', 'js/F15Cockpit.js', 'js/R44Model.js', 'js/FGAnimator.js', 'js/Liveries.js',
            'asset/c172p.glb', 'asset/f15/f15-cockpit.glb', 'asset/r44/liveries/rouge.png', 'js/Lighting.js', 'js/AircraftLights.js', 'js/RunwayLights.js']) {
            const d = decisionImages([], ['docs/backlog.md', f]);
            assert.deepEqual([d.statut, d.extras, d.fichier], ['ajouté', ['images'], f], f);
        }
        for (const f of ['docs/backlog.md', 'tools/train.mjs', 'tests/train.test.js', 'js/FlightModel.js', 'js/Version.js', 'js/ATC.js', 'CLAUDE.md']) {
            const d = decisionImages(['anomalies'], [f]);
            assert.deepEqual([d.statut, d.extras], ['non', ['anomalies']], f);
        }
        assert.deepEqual(decisionImages(['anomalies'], ['js/Graphics.js']).extras, ['anomalies', 'images'], 'ajouté après les autres');
        const force = decisionImages(['images'], ['docs/backlog.md']);
        assert.deepEqual([force.statut, force.extras], ['forcé', ['images']]);
        assert.deepEqual(decisionImages([], null).extras, ['images'], 'fichiers illisibles : dans le doute, lancé');
        assert.ok(MOTIFS_IMAGES.length && MOTIFS_IMAGES.every((m) => m.motif instanceof RegExp && m.quoi), 'chaque motif dit ce qu\'il couvre');
    });

    test('US-188 : test:images : code d\'erreur sans échec nommé ou bilan incomplet : rouge ; échecs tous connus sur main : passe', async () => {
        const echec = (n, titre) => `  ${n}) [chromium] › tests\\e2e\\images-vol.spec.js:98:17 › ${titre} `;
        const connus = ['chromium › campagne', 'chromium › ville'];
        const juger = (code, ...l) => jugerImages({ code, sortie: l.join('\n'), reference: connus });
        assert.match(juger(1, 'Error: Cannot find module').rouge, /sans aucun échec nommé/);
        assert.match(juger(null).rouge, /sans aucun échec nommé/, 'tué par un signal');
        assert.match(juger(1, echec(1, 'campagne')).rouge, /bilan de rien/, 'interrompu avant le bilan');
        assert.match(juger(1, echec(1, 'campagne'), '  2 failed').rouge, /1 échec\(s\) nommé\(s\) pour un bilan de 2/);
        assert.deepEqual([juger(1, echec(1, 'campagne'), echec(2, 'ville'), '  2 failed', '  8 skipped', '  14 passed (1.5h)')].map((x) => [x.rouge, x.nouveaux]), [[null, []]]);
        assert.deepEqual(juger(1, echec(1, 'campagne'), echec(2, 'mer'), '  2 failed').nouveaux, ['chromium › mer'], 'nouvel échec après un échec connu à la même ligne');
        assert.deepEqual(juger(0, '  24 passed (1.5h)'), { rouge: null, nouveaux: [], titres: [] });

        const t = dossierTrain(['branche US-300-x copie=x extras=images', 'branche US-301-y copie=y extras=images']);
        try {
            writeFileSync(join(t.dossier, 'reference-images.txt'), connus.join('\n'));
            const { actions, appels } = factices([true, true], { extra: (copie, nom, sortie) => {
                writeFileSync(sortie, basename(copie) === 'x' ? 'Error: banc planté' : [echec(1, 'campagne'), '  1 failed'].join('\n'));
                return 1;
            } });
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => r.statut), ['sorti', 'fusionné']);
            assert.match(res[0].raison, /test:images ROUGE : code 1 sans aucun échec nommé/);
            assert.equal(appels.fusion.length, 1);
            assert.match(t.lire('chaine.log'), /US-301-y : test:images sans échec nouveau face à main \(code 1\)/);
        } finally { t.cleanup(); }
    });

    test('US-187 : test:images ajouté par le train avec le fichier qui l\'a décidé, gardé quand la ligne le force, sinon noté absent', async () => {
        const t = dossierTrain(['branche US-300-x copie=x', 'branche US-301-y copie=y', 'branche US-302-z copie=z extras=images']);
        try {
            const touches = { x: ['docs/backlog.md', 'js/Graphics.js'], y: ['docs/backlog.md'], z: ['docs/backlog.md'] };
            const lances = { x: [], y: [], z: [] };
            const { actions } = factices([true, true, true], {
                fichiersRecit: (copie) => touches[basename(copie)],
                extra: (copie, nom) => { lances[basename(copie)].push(nom); return 0; },
            });
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => r.statut), ['fusionné', 'fusionné', 'fusionné']);
            assert.deepEqual(lances, { x: ['images'], y: [], z: ['images'] });
            const log = t.lire('chaine.log');
            assert.match(log, /US-300-x : test:images ajouté par le train : js\/Graphics\.js touché/);
            assert.match(log, /US-301-y : pas de test:images/);
            assert.match(log, /US-302-z : test:images forcé par la ligne de la file \(extras=images\)/);
        } finally { t.cleanup(); }
    });
});

// ---------------------------------------------------------------------------------------------------------------------
// US-188 : numéro de version et empreintes refaits avant npm run check ; fusions groupées

describe('train de fusion : numéro de version avant le check (US-188)', () => {
    test('US-188 : ordre d\'une étape seule : rebase, numéro (une seule fois), npm run check, check:full', async () => {
        const t = dossierTrain(['branche US-300-x copie=x']);
        try {
            const ordre = [];
            const { actions } = factices([true]);
            for (const k of ['rebase', 'version', 'check', 'checkFull']) { const f = actions[k]; actions[k] = (...a) => { ordre.push(k); return f(...a); }; }
            await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(ordre, ['rebase', 'version', 'check', 'checkFull']);
        } finally { t.cleanup(); }
    });
});

describe('train de fusion : fusions groupées (US-188)', () => {
    const ligne = (n, reste = '') => `branche ${n} copie=${n}${reste}`;

    test('US-188 : fusions groupées allumées par défaut, éteintes ou réglées par la ligne « groupes » de la file, jamais prise pour une étape', () => {
        assert.equal(groupesFile('branche a copie=a\n'), 3, 'allumées par défaut (accord de Milan du 23/12/2026)');
        assert.equal(groupesFile('groupes non # essai\nbranche a copie=a\n'), 0);
        assert.equal(groupesFile('groupes 2\n'), 2);
        assert.equal(groupesFile('groupes non\ngroupes oui\n'), 3, 'la dernière l\'emporte');
        for (const l of ['groupes non', 'Groupes Non', 'groupes=non', 'groupes = non', 'groupes : non', 'groupe non', 'groupes 0', 'groupes 1', 'GROUPES=NON # pause']) {
            assert.deepEqual(reglageGroupes(`${l}\n`), { taille: 0, illisible: null }, l);
        }
        for (const l of ['groupes 7', 'groupes', 'groupes nno', 'groupes non merci']) assert.deepEqual(reglageGroupes(`${l}\n`), { taille: 0, illisible: l }, `${l} : éteintes, signalée`);
        assert.deepEqual(reglageGroupes('groupes nno\ngroupes 2\n'), { taille: 2, illisible: null });
        assert.equal(groupesFile('FIN\ngroupes non\n'), 3, 'après FIN : pas lue');
        assert.equal(prochaineEtape('groupes non\nbranche a copie=a\n', []).etape.nom, 'a');
        assert.equal(prochaineEtape('groupes non\n', []), null);
        assert.deepEqual(etapesEnAttente('groupes 2\nbranche a copie=a\n', []).map((e) => e.nom), ['a']);
    });

    test('US-188 : pile composée : 2 ou 3 branches dans l\'ordre ; ni récit déjà rouge, ni ligne à reprendre seule, ni même copie ou récit deux fois', () => {
        const file = (...l) => etapesEnAttente(l.join('\n'), []);
        const noms = (...a) => composerPile(...a).map((e) => e.nom);
        const [a, b, c, d] = ['US-1-a', 'US-2-b', 'US-3-c', 'US-4-d'].map((n) => ligne(n));
        assert.deepEqual(noms(file(a)), [], 'une seule branche : seule');
        assert.deepEqual(noms(file(a, b)), ['US-1-a', 'US-2-b']);
        assert.deepEqual(noms(file(a, b, c, d)), ['US-1-a', 'US-2-b', 'US-3-c']);
        assert.deepEqual(noms(file(a, b, c), { max: 2 }), ['US-1-a', 'US-2-b']);
        assert.deepEqual(noms(file(a, b, c), { max: 0 }), []);
        const rouges = (r) => (r === 'US-2' ? 1 : 0);
        assert.deepEqual(noms(file(a, b, c), { rouges }), ['US-1-a', 'US-3-c'], 'récit déjà rouge jamais empilé');
        assert.deepEqual(noms(file(b, a, c), { rouges }), [], 'récit déjà rouge en tête : passe seul');
        assert.deepEqual(noms(file(a, b, c), { seules: [a] }), []);
        assert.deepEqual(noms(file(a, b, c), { seules: [b] }), ['US-1-a', 'US-3-c']);
        assert.deepEqual(noms(file(a, `${a} essai=2`, c)), ['US-1-a', 'US-3-c'], 'même copie : une ligne par pile');
        assert.deepEqual(noms(file(a, b, `${b} essai=2`, c), { seules: [b] }), ['US-1-a', 'US-3-c'], 'essai 2 jamais avant l\'essai 1');
        assert.deepEqual(noms(file(a, `${b} apres=US-1-a`, c)), ['US-1-a', 'US-3-c'], 'apres= : jamais empilée');
        assert.deepEqual(noms(file(`${a} apres=x`, b, c)), []);
        assert.deepEqual(noms(file(a, 'lot lot07 copie=o commits=abc', c)), [], 'rien ne passe devant un lot');
    });

    // Pile sur actions factices : tete par copie, HEAD de pile-train suivi ; refus par nom de branche
    function facticesPile(refus = {}) {
        const j = { checkFull: [], fusion: [], extra: [], places: [], check: [], deps: [] };
        const releves = new Map();
        let pile = 'origin', membre = null;
        const estPile = (copie) => basename(copie) === 'pile-train';
        const nomDe = (copie) => (estPile(copie) ? membre : basename(copie));
        const { actions } = factices([], {
            tete: (copie) => (estPile(copie) ? pile : `tete-${basename(copie)}`), branche: (copie) => `chantier/${basename(copie)}`,
            propre: (copie) => refus[basename(copie)] !== 'modifiée',
            statutCi: async (sha) => ({ etat: refus[sha.slice(5)] === 'ci' ? 'rouge' : 'vert' }),
            preparerPile: () => ({ ok: true }),
            placerPile: (copie, sha) => { j.places.push(sha); pile = sha; membre = sha.replace(/^(tete|pile)-/, ''); return { ok: true }; },
            rebase: (copie) => { if (refus[nomDe(copie)] === 'conflit' && estPile(copie)) return { ok: false, raison: 'conflit sur js/X.js' }; if (estPile(copie)) pile = `pile-${membre}`; return { ok: true, rebase: true }; },
            fichiersRecit: () => ['docs/backlog.md'],
            check: (copie) => { j.check.push(nomDe(copie)); return refus[nomDe(copie)] !== 'check'; },
            releve: (copie, sha) => releves.get(sha) ?? null,
            checkFull: (copie, sortie) => {
                j.checkFull.push(basename(copie));
                const ok = refus.checkFull !== basename(copie);
                releves.set(actions.tete(copie), { ok, seconds: 60 });
                writeFileSync(sortie, ok ? '' : SORTIE_ROUGE);
            },
            extra: (copie, x) => { j.extra.push(`${basename(copie)} ${x}`); return 0; },
            recaler: () => true,
            deps: (copie) => { if (estPile(copie)) j.deps.push(pile); return true; },
            contient: (copie, rev) => (refus.contient ? refus.contient(rev, j) : false),
            fusion: (copie, branche) => { j.fusion.push(`${branche} ${actions.tete(copie)}`); if (refus.panne?.(j)) throw new Error('réseau coupé'); return refus.fusion === branche ? { ok: false, message: 'essai' } : { ok: true }; },
        });
        return { actions, j };
    }
    const trainFactice = async (lignesFile, refus, corps) => {
        const t = dossierTrain(lignesFile);
        try {
            const { actions, j } = facticesPile(refus);
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {}, pausesFusion: [0, 0] });
            await corps({ t, j, res, issue: res.map((r) => [r.nom, r.statut, r.pile]) });
        } finally { t.cleanup(); }
    };

    test('US-188 : membre refusé (copie modifiée, CI rouge, conflit, critères, npm run check rouge) retiré de la pile sans arrêter les autres, repris seul', async () => {
        for (const [quoi, nom, raison] of [['modifiée', 'US-301-b', /copie de travail modifiée/], ['ci', 'US-301-b', /intégration continue rouge/],
            ['conflit', 'US-301-b', /conflit sur js\/X\.js/], ['critères', 'US-999-b', /US-999 introuvable/], ['check', 'US-301-b', /npm run check ROUGE/]]) {
            await trainFactice([ligne('US-300-a'), ligne(nom), ligne('US-302-c')], { [nom]: quoi }, ({ t, j, issue }) => {
                // (le conflit factice n'existe que sur la pile : la branche seule passe)
                assert.deepEqual(issue, [['US-300-a', 'fusionné', 2], ['US-302-c', 'fusionné', 2], [nom, quoi === 'conflit' ? 'fusionné' : 'sorti', undefined]], quoi);
                assert.equal(j.fusion[0], 'train/pile pile-US-302-c', quoi);
                assert.equal(j.checkFull.filter((x) => x === 'pile-train').length, 1);
                const l = t.lire('chaine.log').split('\n').find((x) => x.includes(`${nom} : retiré de la pile`));
                assert.match(l, raison);
                assert.equal(t.lire('rouges.json'), '', 'aucun rouge compté');
                assert.equal(j.deps.at(-1), 'pile-US-302-c');
            });
            // (membre refusé en dernier : ses paquets restaient dans node_modules pour le check:full du haut)
            if (quoi === 'check') {
                await trainFactice([ligne('US-300-a'), ligne('US-302-c'), ligne(nom)], { [nom]: quoi }, ({ j }) => {
                    assert.deepEqual(j.deps, ['pile-US-300-a', 'pile-US-302-c', `pile-${nom}`, 'pile-US-302-c'], 'npm ci revu sur le commit du haut avant son check:full');
                });
            }
        }
        // Un seul membre restant : pas de pile, il passe seul
        await trainFactice([ligne('US-300-a'), ligne('US-301-b')], { 'US-301-b': 'check' }, ({ j, issue }) => {
            assert.deepEqual(issue, [['US-300-a', 'fusionné', undefined], ['US-301-b', 'sorti', undefined]]);
            assert.deepEqual(j.checkFull, ['US-300-a']);
        });
    });

    test('US-188 : panne de réseau pendant npm run fusion : retentée sans refaire check:full ; origin/main avancée : reprise une par une ; main avancée sans push : attendue, puis poussée', async () => {
        const deux = [ligne('US-300-a'), ligne('US-301-b')];
        // (origin/main toujours dans le commit vérifié ; sommet pas encore dans origin/main ni dans main)
        const contient = (origine, main) => (rev, j) => (rev === 'origin/main' || rev === 'main' ? (rev === 'main' && main) : origine(j));
        await trainFactice(deux, { panne: (j) => j.fusion.length < 3, contient: contient(() => true) }, ({ t, j, issue }) => {
            assert.deepEqual(issue, [['US-300-a', 'fusionné', 2], ['US-301-b', 'fusionné', 2]]);
            assert.deepEqual([j.checkFull.length, j.fusion.length], [1, 3]);
            assert.equal(t.lire('chaine.log').match(/npm run fusion en panne \(réseau coupé\) ; nouvel essai/g).length, 2);
        });
        await trainFactice(deux, { panne: (j) => j.fusion.length === 1, contient: contient(() => false) }, ({ t, j, issue }) => {
            assert.deepEqual(issue.map((x) => x[2]), [undefined, undefined]);
            assert.deepEqual(j.checkFull, ['pile-train', 'US-300-a', 'US-301-b']);
            assert.match(t.lire('chaine.log'), /PILE ABANDONNÉE .*origin\/main a avancé pendant la panne/);
        });
        // Un refus du verrou n'est jamais retenté
        await trainFactice(deux, { fusion: 'train/pile', contient: contient(() => true) }, ({ j }) => assert.equal(j.fusion.filter((x) => x.startsWith('train/pile')).length, 1));
        // Réseau absent jusqu'au bout, main locale déjà avancée : rien d'autre ne passe, la pile est reprise au lancement suivant
        const t = dossierTrain(deux);
        try {
            let coupe = true;
            const { actions, j } = facticesPile({ panne: () => coupe, contient: contient(() => true, true) });
            const lancer = () => lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {}, pausesFusion: [0] });
            assert.deepEqual([...await lancer()], []);
            assert.match(t.lire('chaine.log'), /fusionné dans main, pas encore poussé/);
            assert.equal(t.lire('seules.txt') + t.lire('fait.txt'), '');
            coupe = false;
            assert.deepEqual((await lancer()).map((r) => [r.nom, r.statut, r.pile]), [['US-300-a', 'fusionné', 2], ['US-301-b', 'fusionné', 2]]);
            assert.deepEqual(j.checkFull, ['pile-train']);
        } finally { t.cleanup(); }
    });

    test('US-188 : réseau coupé avant l\'avance de main : pile verte gardée, puis fusionnée ; push refusé alors qu\'origin répond : alerte', async () => {
        const deux = [ligne('US-300-a'), ligne('US-301-b')];
        for (const avancee of [false, true]) {
            const t = dossierTrain(deux);
            try {
                let coupe = false, refuse = true;
                const { actions, j } = facticesPile({ panne: () => { if (!avancee) coupe = refuse; return refuse; }, contient: (rev) => rev === 'main' && avancee });
                actions.fetch = () => { if (coupe) throw new Error('réseau coupé'); };
                const lancer = () => lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {}, pausesFusion: [] });
                assert.deepEqual([...await lancer()], []);
                assert.deepEqual([...await lancer()], []);
                assert.match(t.lire('chaine.log'), avancee ? /fusionné dans main, pas encore poussé/ : /vérifié, pas encore fusionné/);
                assert.equal(/=== ALERTE : .*push refusé 2 fois/.test(t.lire('chaine.log')), avancee);
                assert.equal(t.lire('seules.txt') + t.lire('fait.txt'), '');
                coupe = refuse = false;
                assert.deepEqual((await lancer()).map((r) => [r.nom, r.statut, r.pile]), [['US-300-a', 'fusionné', 2], ['US-301-b', 'fusionné', 2]]);
                assert.deepEqual(j.checkFull, ['pile-train']);
            } finally { t.cleanup(); }
        }
    });

    test('US-188 : motif de rejeu par titre : trouve le titre (parenthèses, points, guillemets) sans rien que cmd ou JSON.stringify change', () => {
        for (const titre of ['F-15 multijoueur (3 joueurs), Ville', 'C172 [Bas] 1.5 ? 100 % "net" a\\b', 'R44 — Mer, iPhone']) {
            const m = motifTitre(titre);
            assert.match(titre, new RegExp(m));
            assert.equal(JSON.stringify(m), `"${m}"`);
            assert.doesNotMatch(m, /[%!^&|<>"\\]/);
        }
        assert.doesNotMatch('F-15 seul, Ville', new RegExp(motifTitre('F-15 multijoueur (3 joueurs), Ville')));
    });

    test('US-188 : test:images pour un seul membre, une fois ; pile rouge ou fusion refusée : reprise une par une, rien compté ; « groupes non » : aucune pile ; récit déjà rouge : jamais empilé', async () => {
        const trois = [ligne('US-300-a'), ligne('US-301-b', ' extras=images'), ligne('US-302-c')];
        await trainFactice(trois, {}, ({ j, issue }) => {
            assert.deepEqual(issue, [['US-300-a', 'fusionné', 3], ['US-301-b', 'fusionné', 3], ['US-302-c', 'fusionné', 3]]);
            assert.deepEqual([j.checkFull, j.extra, j.check], [['pile-train'], ['pile-train images'], ['US-300-a', 'US-301-b', 'US-302-c']]);
        });
        await trainFactice(trois, { fusion: 'train/pile' }, ({ t, issue }) => {
            assert.deepEqual(issue.map((x) => x[2]), [undefined, undefined, undefined]);
            assert.match(t.lire('chaine.log'), /PILE ABANDONNÉE .*npm run fusion refusée \(essai\)/);
        });
        await trainFactice(['groupes non', ...trois], {}, ({ t, j, issue }) => {
            assert.deepEqual(issue.map((x) => x[1]), ['fusionné', 'fusionné', 'fusionné']);
            assert.deepEqual(j.checkFull, ['US-300-a', 'US-301-b', 'US-302-c']);
            assert.match(t.lire('chaine.log'), /fusions groupées : éteintes/);
        });
        await trainFactice(['groupes nno', ...trois], {}, ({ t, j }) => {
            assert.deepEqual(j.checkFull, ['US-300-a', 'US-301-b', 'US-302-c']);
            assert.equal(t.lire('chaine.log').match(/LIGNE ILLISIBLE « groupes nno »/g).length, 1, 'signalée une fois');
        });
        await trainFactice(trois, { checkFull: 'pile-train' }, ({ t, j, issue }) => {
            assert.deepEqual(issue.map((x) => x[2]), [undefined, undefined, undefined]);
            assert.deepEqual(j.checkFull, ['pile-train', 'US-300-a', 'US-301-b', 'US-302-c'], 'pile rouge : une par une, jamais refaite');
            assert.equal(t.lire('rouges.json'), '', 'rouge de la pile compté pour aucun récit');
            assert.match(t.lire('chaine.log'), /PILE ABANDONNÉE \(US-300-a, US-301-b, US-302-c\) : check:full ROUGE.*vol\.spec\.js:12.*rien compté/);
        });
        const t = dossierTrain(trois);
        try {
            writeFileSync(join(t.dossier, 'rouges.json'), JSON.stringify({ 'US-301': [{ compte: true, echecs: [] }], 'US-302': [{ compte: false, instable: true, echecs: [] }] }));
            const { actions } = facticesPile();
            const res = await lancerTrain({ dossier: t.dossier, chantiers: t.root, actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => [r.nom, r.pile]), [['US-300-a', 2], ['US-302-c', 2], ['US-301-b', undefined]]);
        } finally { t.cleanup(); }
    });
});
