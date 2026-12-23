// Train de fusion (tools/train.mjs, décisions pures dans tools/train-decisions.mjs, US-008) : une branche à la fois dans
// l'ordre de la file, rebase sur origin/main, npm run check, numéro de version, check:full, tests longs, npm run fusion.
// Une branche rouge sort du train avec la liste de ses échecs ; plafond de 3 check:full rouges par récit, puis arrêt et
// rapport ; un test instable (rejoué seul vert, rouge aussi sur main, hors des fichiers du récit) ne compte pas et devient
// un récit du backlog. Sans navigateur : décisions pures, train sur actions factices, et un dépôt jetable (origin nu,
// main extraite dans une copie, chantiers en git worktree) où le vrai verrou de fusion (check-full.mjs, fusion.mjs) juge.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { lireLigne, prochaineEtape, recitDe, echecsPlaywright, echecsNode, titresEchecs, jugerRouge, rougesComptes,
    plafondAtteint, insertionPure, titreVersion, PLAFOND, numeroSprint, ligneFusionSprint, reporterFusions, enteteFusionsSprint,
    MARQUE_FUSIONS_DEBUT, MARQUE_FUSIONS_FIN, numeroARefaire, CODE_RELANCE, changementsCode, decisionImages, MOTIFS_IMAGES } from '../tools/train-decisions.mjs';
import { lancerTrain, actionsReelles, dossiersParDefaut, chaineShEnMarche, reporterSprint, empreinteCode } from '../tools/train.mjs';
import { boucle } from '../tools/train-boucle.mjs';
import { OFFICIAL_STEPS, readRecord, writeRecord } from '../tools/verrou.mjs';
import { regenerate } from '../tools/asset-hashes.mjs';
import { runCheckFull } from '../tools/check-full.mjs';
import { runFusion } from '../tools/fusion.mjs';

const SORTIE_ROUGE = [
    'Running 3 tests using 3 workers',
    '  1) [chromium] › tests\\e2e\\vol.spec.js:12:1 › décollage du Cessna ',
    '  2) [webkit-iphone] › tests\\e2e\\iphone.spec.js:30:5 › iPhone › parcours Campagne ',
    '  1) [chromium] › tests\\e2e\\vol.spec.js:12:1 › décollage du Cessna ',
    '  2 failed',
    '    [chromium] › tests\\e2e\\vol.spec.js:12:1 › décollage du Cessna ',
    '  1 passed (2.0m)',
].join('\n');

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

// Backlog des branches factices (US-107 : le train y lit les critères du récit avant le check:full) : niveau E, critères écrits
const BACKLOG = [300, 301, 302, 303, 304, 201, 202].map((n) => `### US-${n} — récit ${n}\n\n- Statut : À faire · Niveau : E\n- Critères d'acceptation :\n  - outil vérifié.\n`).join('\n');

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

// Dépôt jetable : origin nu, main extraite dans « fusion », deux chantiers en git worktree ; vrai check:full (étapes du
// package.json jetable, rouges si ROUGE) et vraie fusion (tools/fusion.mjs, poussée vers l'origin nu)
const ENV = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...ENV }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const PACKAGE = JSON.stringify({ private: true, scripts: {
    check: 'node -e "process.exit(0)"',
    'test:e2e': 'node -e "process.exit(process.env.ROUGE === \'e2e\' ? 1 : 0)"',
} });

describe('train de fusion (US-008) : dépôt jetable', () => {
    test('US-008 : branche rouge refusée (sort du train, main et origin inchangées) ; branche verte rebasée (conflits résolus), fusionnée, poussée', async () => {
        const root = mkdtempSync(join(tmpdir(), 'esme-train-depot-'));
        try {
            const origin = join(root, 'origin.git'), fusion = join(root, 'chantiers', 'fusion'), dossier = join(root, 'chantiers', 'sorties', 'chaine');
            mkdirSync(dossier, { recursive: true });
            mkdirSync(join(fusion, '..'), { recursive: true });
            execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
            execFileSync('git', ['clone', '-q', origin, fusion], { stdio: 'ignore' });
            git(fusion, 'config', 'core.hooksPath', '.no-hooks');
            git(fusion, 'config', 'core.autocrlf', 'false');
            // (identité dans le dépôt : le rebase du train passe par l'environnement du processus, sans identité sur la CI)
            git(fusion, 'config', 'user.name', 'Test');
            git(fusion, 'config', 'user.email', 'test@example.invalid');
            git(fusion, 'checkout', '-q', '-b', 'main');
            // (notes.md : la branche verte y insère une ligne juste avant celle que main change : conflit de rebase
            // résolu par insertion pure ; js/Version.js changé des deux côtés : régénéré, repris de la branche)
            const long = `${'texte du backlog '.repeat(12)}\n`;
            mkdirSync(join(fusion, 'js'));
            writeFileSync(join(fusion, 'package.json'), PACKAGE);
            writeFileSync(join(fusion, 'js', 'Version.js'), 'export const VERSION = 1;\n');
            writeFileSync(join(fusion, 'notes.md'), `${long}ligne 1\nligne 2\n`);
            // (fiches des deux récits, lues par le train dans la copie rebasée : US-107)
            mkdirSync(join(fusion, 'docs'));
            writeFileSync(join(fusion, 'docs', 'backlog.md'), BACKLOG);
            git(fusion, 'add', '.');
            git(fusion, 'commit', '-q', '-m', 'départ');
            git(fusion, 'push', '-q', 'origin', 'main');
            const chantier = (nom, fichiers) => {
                const dir = join(root, 'chantiers', nom);
                git(fusion, 'worktree', 'add', '-q', '-b', `chantier/${nom}`, dir, 'main');
                for (const [f, t] of Object.entries(fichiers)) writeFileSync(join(dir, f), t);
                git(dir, 'add', '.');
                git(dir, 'commit', '-q', '-m', nom);
                return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
            };
            const rouge = chantier('US-202-rouge', { 'rouge.txt': 'rouge\n' });
            const vert = chantier('US-201-vert', { 'vert.txt': 'vert\n', 'js/Version.js': 'export const VERSION = 3;\n',
                'notes.md': `${long}ligne 1\nligne 1 bis\nligne 2\n` });
            // main avance après l'ouverture des chantiers (autre fusion, poussée)
            writeFileSync(join(fusion, 'js', 'Version.js'), 'export const VERSION = 2;\n');
            writeFileSync(join(fusion, 'notes.md'), `${long}ligne 1\nligne deux\n`);
            git(fusion, 'commit', '-q', '-am', 'main avance');
            git(fusion, 'push', '-q', 'origin', 'main');
            const avant = git(origin, 'rev-parse', 'main');

            const actions = {
                ...actionsReelles({ dossier }),
                statutCi: async () => ({ etat: 'inconnu' }), deps: () => true, check: () => true,
                version: () => ({ ok: true, numero: 2 }), testsTouches: () => new Set(),
                // vrai check:full (étapes officielles du package.json jetable, relevé esme-verifications), rouge pour la branche rouge
                checkFull: async (copie, sortie) => {
                    const env = { ...process.env };
                    if (copie.includes('rouge')) env.ROUGE = 'e2e'; else delete env.ROUGE;
                    await runCheckFull({ cwd: copie, log: () => {}, stdio: 'ignore', gpuLock: () => () => {}, env });
                    writeFileSync(sortie, copie.includes('rouge') ? SORTIE_ROUGE : '  12 passed');
                },
                rejouer: (copie, echecs) => Object.fromEntries(echecs.map((e) => [e.cle, false])),
                rejouerSurMain: () => ({}),
                // vraie fusion (tools/fusion.mjs : verrou du relevé check:full), poussée vers l'origin nu
                fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }),
            };
            const train = () => lancerTrain({ dossier, chantiers: join(root, 'chantiers'), actions, uneFois: true, log: () => {} });

            // 1. La branche rouge seule : refusée, sort du train avec ses échecs ; main et origin inchangées
            writeFileSync(join(dossier, 'file.txt'), 'branche US-202-rouge copie=US-202-rouge\n');
            const [r] = await train();
            assert.equal(r.statut, 'sorti');
            assert.match(r.raison, /check:full rouge/);
            assert.deepEqual(r.echecs, ['chromium tests/e2e/vol.spec.js:12', 'webkit-iphone tests/e2e/iphone.spec.js:30']);
            assert.equal(git(origin, 'rev-parse', 'main'), avant, 'origin/main inchangée');
            assert.equal(git(fusion, 'rev-parse', 'HEAD'), avant, 'main locale inchangée');
            assert.notEqual(git(rouge.dir, 'rev-parse', 'HEAD'), rouge.sha, 'rebasée sur origin/main avant check:full');
            assert.match(runFusion({ cwd: rouge.dir, target: 'chantier/US-202-rouge', push: false, log: () => {} }).message, /ROUGE/,
                'le verrou de fusion la refuse aussi');

            // 2. Branche verte ajoutée à la file (relue) : rebase avec conflits résolus, check:full vert, fusionnée, poussée
            writeFileSync(join(dossier, 'file.txt'), 'branche US-202-rouge copie=US-202-rouge\nbranche US-201-vert copie=US-201-vert\n');
            const res = await train();
            assert.deepEqual(res.map((x) => [x.nom, x.statut]), [['US-201-vert', 'fusionné']], 'étape faite pas rejouée');
            const tete = git(vert.dir, 'rev-parse', 'HEAD');
            assert.notEqual(tete, vert.sha, 'rebasée');
            assert.equal(git(origin, 'rev-parse', 'main'), tete, 'branche verte poussée sur origin/main');
            assert.equal(git(fusion, 'rev-parse', 'HEAD'), tete);
            assert.equal(readFileSync(join(fusion, 'notes.md'), 'utf8'), `${long}ligne 1\nligne 1 bis\nligne deux\n`, 'insertion reportée dans le texte de main');
            assert.equal(existsSync(join(fusion, 'rouge.txt')), false, 'rien de la branche rouge dans main');
            const log = readFileSync(join(dossier, 'chaine.log'), 'utf8');
            assert.match(log, /SORTI US-202-rouge.*vol\.spec\.js:12/);
            assert.match(log, /FUSIONNÉ US-201-vert/);
            assert.equal(readFileSync(join(dossier, 'saute.txt'), 'utf8').trim(), 'US-202-rouge');
        } finally { rmSync(root, { recursive: true, force: true }); }
    });
});

describe('train de fusion : rebase sans perte de commit', () => {
    test('rebase --continue impossible hors conflit (identité git absente, CI du 16/12/2026) : rebase abandonné, commit de la branche gardé', () => {
        const root = mkdtempSync(join(tmpdir(), 'esme-train-rebase-'));
        const cles = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL'];
        const avantEnv = Object.fromEntries(cles.map((k) => [k, process.env[k]]));
        try {
            const origin = join(root, 'origin.git'), copie = join(root, 'copie'), sortie = join(root, 'journal.log');
            const vide = join(root, 'vide.gitconfig');
            writeFileSync(vide, '');
            execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
            execFileSync('git', ['clone', '-q', origin, copie], { stdio: 'ignore' });
            git(copie, 'config', 'core.hooksPath', '.no-hooks');
            git(copie, 'config', 'core.autocrlf', 'false');
            git(copie, 'config', 'user.useConfigOnly', 'true');   // aucune identité devinée : comme la CI sans user.name
            git(copie, 'checkout', '-q', '-b', 'main');
            const long = `${'texte du backlog '.repeat(12)}\n`;
            writeFileSync(join(copie, 'notes.md'), `${long}ligne 1\nligne 2\n`);
            git(copie, 'add', '.');
            git(copie, 'commit', '-q', '-m', 'départ');
            git(copie, 'push', '-q', 'origin', 'main');
            git(copie, 'checkout', '-q', '-b', 'chantier/x');
            writeFileSync(join(copie, 'notes.md'), `${long}ligne 1\nligne 1 bis\nligne 2\n`);
            git(copie, 'commit', '-q', '-am', 'insertion');
            const sha = git(copie, 'rev-parse', 'HEAD');
            git(copie, 'checkout', '-q', 'main');
            writeFileSync(join(copie, 'notes.md'), `${long}ligne 1\nligne deux\n`);
            git(copie, 'commit', '-q', '-am', 'main avance');
            git(copie, 'push', '-q', 'origin', 'main');
            git(copie, 'checkout', '-q', 'chantier/x');
            Object.assign(process.env, { GIT_CONFIG_GLOBAL: vide, GIT_CONFIG_NOSYSTEM: '1' });
            for (const k of cles.slice(2)) delete process.env[k];
            const r = actionsReelles({ dossier: root }).rebase(copie, sortie);
            assert.equal(r.ok, false, 'rebase refusé');
            assert.match(r.raison, /continue impossible/);
            assert.equal(git(copie, 'rev-parse', 'HEAD'), sha, 'commit de la branche gardé, rebase abandonné');
            assert.match(readFileSync(join(copie, 'notes.md'), 'utf8'), /ligne 1 bis/);
        } finally {
            for (const [k, v] of Object.entries(avantEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('train de fusion : lignes générées d\'index.html (US-173)', () => {
    test('conflit de rebase sur la carte d\'import et la version d\'index.html : résolu seul, empreintes refaites d\'après les fichiers', async () => {
        const { moduleHashes } = await import('../tools/asset-hashes.mjs');
        const root = mkdtempSync(join(tmpdir(), 'esme-train-index-'));
        const avantEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
        try {
            Object.assign(process.env, ENV);
            const origin = join(root, 'origin.git'), copie = join(root, 'copie'), sortie = join(root, 'journal.log');
            execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
            execFileSync('git', ['clone', '-q', origin, copie], { stdio: 'ignore' });
            git(copie, 'config', 'core.hooksPath', '.no-hooks');
            git(copie, 'config', 'core.autocrlf', 'false');
            git(copie, 'checkout', '-q', '-b', 'main');
            mkdirSync(join(copie, 'js'));
            const ecrire = (f, t) => writeFileSync(join(copie, f), t);
            const page = (h, v) => ['<html><head>', `<meta name="esme-version" content="${v}">`, '<script type="importmap">', '{', '  "imports": {',
                '    "three": "./lib/three.js",', ...Object.entries(h).map(([f, x], i, all) => `    "./${f}": "./${f}?h=${x}"${i < all.length - 1 ? ',' : ''}`),
                '  }', '}', '</script>', `<link rel="modulepreload" href="js/A.js?h=${h['js/A.js']}">`, '</head><body>texte</body></html>', ''].join('\n');
            const versionner = (v) => { ecrire('js/Version.js', `export const VERSION = ${v};\n`); ecrire('index.html', page(moduleHashes(copie), v)); };
            ecrire('js/A.js', 'export const A = 1;\n');
            ecrire('js/B.js', 'export const B = 1;\n');
            versionner(1);
            git(copie, 'add', '.');
            git(copie, 'commit', '-q', '-m', 'départ');
            git(copie, 'push', '-q', 'origin', 'main');
            git(copie, 'checkout', '-q', '-b', 'chantier/x');
            ecrire('js/B.js', 'export const B = 2;\n');
            versionner(3);
            git(copie, 'commit', '-q', '-am', 'branche : B');
            git(copie, 'checkout', '-q', 'main');
            ecrire('js/A.js', 'export const A = 2;\n');
            versionner(2);
            git(copie, 'commit', '-q', '-am', 'main : A');
            git(copie, 'push', '-q', 'origin', 'main');
            git(copie, 'checkout', '-q', 'chantier/x');
            const r = actionsReelles({ dossier: root }).rebase(copie, sortie);
            assert.deepEqual(r, { ok: true, rebase: true }, readFileSync(sortie, 'utf8'));
            const html = readFileSync(join(copie, 'index.html'), 'utf8');
            assert.doesNotMatch(html, /<<<<<<<|>>>>>>>/);
            assert.equal(html, page(moduleHashes(copie), 3), 'empreintes des fichiers rebasés (A de main, B de la branche), version de la branche');
            assert.match(readFileSync(join(copie, 'js/A.js'), 'utf8'), /A = 2/);
            assert.match(readFileSync(join(copie, 'js/B.js'), 'utf8'), /B = 2/);
            // (autre conflit dans index.html : rebase abandonné, comme avant)
            git(copie, 'checkout', '-q', 'main');
            ecrire('index.html', readFileSync(join(copie, 'index.html'), 'utf8').replace('texte', 'texte de main'));
            git(copie, 'commit', '-q', '-am', 'main : texte');
            git(copie, 'push', '-q', 'origin', 'main');
            git(copie, 'checkout', '-q', 'chantier/x');
            ecrire('index.html', readFileSync(join(copie, 'index.html'), 'utf8').replace('texte', 'texte de la branche'));
            git(copie, 'commit', '-q', '-am', 'branche : texte');
            const r2 = actionsReelles({ dossier: root }).rebase(copie, sortie);
            assert.equal(r2.ok, false);
            assert.match(r2.raison, /index\.html/);
        } finally {
            for (const [k, v] of Object.entries(avantEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
            rmSync(root, { recursive: true, force: true });
        }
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

    test('US-109 : fusions du dépôt jetable notées dans le fichier de leur sprint (20/12 23:59 : sprint 1 ; 21/12 00:00 : sprint 2), dépôt propre', async () => {
        const root = mkdtempSync(join(tmpdir(), 'esme-train-sprint-'));
        try {
            const origin = join(root, 'origin.git'), fusion = join(root, 'chantiers', 'fusion'), dossier = join(root, 'chantiers', 'sorties', 'chaine');
            mkdirSync(dossier, { recursive: true });
            execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
            execFileSync('git', ['clone', '-q', origin, fusion], { stdio: 'ignore' });
            for (const [k, v] of [['core.hooksPath', '.no-hooks'], ['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.invalid']]) git(fusion, 'config', k, v);
            git(fusion, 'checkout', '-q', '-b', 'main');
            mkdirSync(join(fusion, 'docs'));
            writeFileSync(join(fusion, 'package.json'), PACKAGE);
            writeFileSync(join(fusion, 'docs', 'backlog.md'), BACKLOG);
            git(fusion, 'add', '.');
            git(fusion, 'commit', '-q', '-m', 'départ');
            git(fusion, 'push', '-q', 'origin', 'main');
            const chantier = (nom) => {
                const dir = join(root, 'chantiers', nom);
                git(fusion, 'worktree', 'add', '-q', '-b', `chantier/${nom}`, dir, 'main');
                writeFileSync(join(dir, `${nom}.txt`), `${nom}\n`);
                git(dir, 'add', '.');
                git(dir, 'commit', '-q', '-m', nom);
                return dir;
            };
            const premier = chantier('US-201-vert'), second = chantier('US-300-x');
            const numeros = { [premier]: 950, [second]: 951 };
            const actions = {
                ...actionsReelles({ dossier }),
                statutCi: async () => ({ etat: 'inconnu' }), deps: () => true, check: () => true, testsTouches: () => new Set(),
                version: (copie) => ({ ok: true, numero: numeros[copie] }),
                checkFull: async (copie, sortie) => {
                    await runCheckFull({ cwd: copie, log: () => {}, stdio: 'ignore', gpuLock: () => () => {}, env: { ...process.env, ROUGE: '' } });
                    writeFileSync(sortie, '  12 passed');
                },
                fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }),
            };
            // (horloge du train : la première fusion le dimanche 20/12 à 23:59, la seconde le lundi 21/12 à 00:00)
            const heures = [new Date(2026, 11, 20, 23, 59, 30), new Date(2026, 11, 21, 0, 0, 0)];
            writeFileSync(join(dossier, 'file.txt'), 'branche US-201-vert copie=US-201-vert\nbranche US-300-x copie=US-300-x\n');
            const res = await lancerTrain({ dossier, chantiers: join(root, 'chantiers'), actions, uneFois: true, log: () => {}, maintenant: () => heures.shift() });
            assert.deepEqual(res.map((r) => r.statut), ['fusionné', 'fusionné']);
            const duree = (dir) => {
                const s = readRecord(dir, git(dir, 'rev-parse', 'HEAD')).seconds;
                return `${Math.round(s / 60)} min (${s} s)`;
            };
            const s1 = readFileSync(join(dossier, 'sprints', 'sprint-1-fusions.md'), 'utf8');
            const s2 = readFileSync(join(dossier, 'sprints', 'sprint-2-fusions.md'), 'utf8');
            assert.ok(s1.startsWith(enteteFusionsSprint(1)), 'en-tête du sprint 1');
            assert.equal(s1.slice(enteteFusionsSprint(1).length), `| 20/12/2026 23:59 | chantier/US-201-vert | US-201 | 0.950 | ${duree(premier)} |\n`);
            assert.equal(s2.slice(enteteFusionsSprint(2).length), `| 21/12/2026 00:00 | chantier/US-300-x | US-300 | 0.951 | ${duree(second)} |\n`);
            assert.match(readFileSync(join(dossier, 'chaine.log'), 'utf8'), /US-300-x : fusion notée pour le sprint 2 \(sprints\/sprint-2-fusions\.md\)/);
            assert.equal(git(fusion, 'status', '--porcelain'), '', 'main propre : rien écrit dans le dépôt');
            assert.equal(git(origin, 'rev-parse', 'main'), git(second, 'rev-parse', 'HEAD'), 'aucun commit du train après la fusion');

            // Clôture : refusée sur main ; sur une branche, la ligne du sprint 1 recopiée dans docs/sprints/sprint-1.md
            assert.match(reporterSprint(dossier, fusion, 1).message, /sur main/);
            mkdirSync(join(premier, 'docs', 'sprints'), { recursive: true });
            writeFileSync(join(premier, 'docs', 'sprints', 'sprint-1.md'), `# Sprint 1\n\n${MARQUE_FUSIONS_DEBUT}\n${MARQUE_FUSIONS_FIN}\n`);
            const r = reporterSprint(dossier, premier, 1);
            assert.equal(r.ok, true, r.message);
            assert.match(readFileSync(join(premier, 'docs', 'sprints', 'sprint-1.md'), 'utf8'), /\| 20\/12\/2026 23:59 \| chantier\/US-201-vert \| US-201 \| 0\.950 \|/);
            assert.equal(reporterSprint(dossier, premier, 3).ok, false, 'aucune fusion notée au sprint 3');
        } finally { rmSync(root, { recursive: true, force: true }); }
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

    test('US-187 : rebase à blanc dès l\'entrée dans la file : conflits prévus (origin/main, branche d\'avant) écrits tout de suite, conflits résolus seuls tus, rien modifié', async () => {
        const root = mkdtempSync(join(tmpdir(), 'esme-train-blanc-'));
        try {
            const origin = join(root, 'origin.git'), fusion = join(root, 'chantiers', 'fusion'), dossier = join(root, 'chantiers', 'sorties', 'chaine');
            mkdirSync(dossier, { recursive: true });
            execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
            execFileSync('git', ['clone', '-q', origin, fusion], { stdio: 'ignore' });
            for (const [k, v] of [['core.hooksPath', '.no-hooks'], ['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.invalid']]) git(fusion, 'config', k, v);
            git(fusion, 'checkout', '-q', '-b', 'main');
            const long = `${'texte du backlog '.repeat(12)}\n`;
            const page = (v) => `<html><head>\n<meta name="esme-version" content="${v}">\n</head><body>texte</body></html>\n`;
            const ecrire = (dir, fichiers) => { for (const [f, t] of Object.entries(fichiers)) writeFileSync(join(dir, f), t); };
            mkdirSync(join(fusion, 'js'));
            ecrire(fusion, { 'js/X.js': 'x = 1\n', 'js/Y.js': 'y = 1\n', 'js/Version.js': 'export const VERSION = 1;\n', 'notes.md': `${long}ligne 1\nligne 2\n`,
                'index.html': page(1) });
            git(fusion, 'add', '.');
            git(fusion, 'commit', '-q', '-m', 'départ');
            git(fusion, 'push', '-q', 'origin', 'main');
            const chantier = (nom, fichiers) => {
                const dir = join(root, 'chantiers', nom);
                git(fusion, 'worktree', 'add', '-q', '-b', `chantier/${nom}`, dir, 'main');
                ecrire(dir, fichiers);
                git(dir, 'commit', '-q', '-am', nom);
                return dir;
            };
            const copies = [
                chantier('US-201-a', { 'js/X.js': 'x = 2 (A)\n' }),
                chantier('US-202-b', { 'js/X.js': 'x = 3 (B)\n' }),                 // en conflit avec A, pas avec main
                chantier('US-300-c', { 'js/Y.js': 'y = 3 (C)\n' }),                 // en conflit avec main
                // (fichier régénéré, insertion pure dans un .md, ligne générée d'index.html : résolus seuls par le train)
                chantier('US-301-d', { 'js/Version.js': 'export const VERSION = 3;\n', 'notes.md': `${long}ligne 1\nligne 1 bis\nligne 2\n`, 'index.html': page(3) }),
            ];
            ecrire(fusion, { 'js/Y.js': 'y = 2 (main)\n', 'js/Version.js': 'export const VERSION = 2;\n', 'notes.md': `${long}ligne 1\nligne deux\n`, 'index.html': page(2) });
            git(fusion, 'commit', '-q', '-am', 'main avance');
            git(fusion, 'push', '-q', 'origin', 'main');
            const photo = () => [git(fusion, 'for-each-ref', '--format=%(refname) %(objectname)'),
                ...[fusion, ...copies].map((d) => `${git(d, 'rev-parse', 'HEAD')} ${git(d, 'status', '--porcelain')}`)];
            const avant = photo();

            const reelles = actionsReelles({ dossier });
            const { actions, appels } = factices([], {
                tete: reelles.tete, branche: reelles.branche, mergeTree: reelles.mergeTree, contenu: reelles.contenu, commitTree: reelles.commitTree,
                releve: () => ({ ok: true, seconds: 60 }),
            });
            writeFileSync(join(dossier, 'file.txt'), `${copies.map((d) => `branche ${basename(d)} copie=${basename(d)}`).join('\n')}\n`);
            const res = await lancerTrain({ dossier, chantiers: join(root, 'chantiers'), actions, uneFois: true, log: () => {} });
            assert.deepEqual(res.map((r) => r.statut), ['fusionné', 'fusionné', 'fusionné', 'fusionné'], 'aucune branche retirée de la file');
            assert.equal(appels.fusion.length, 4);
            const log = readFileSync(join(dossier, 'chaine.log'), 'utf8');
            assert.match(log, /US-202-b : conflit prévu après US-201-a \(avant elle dans la file\), sur js\/X\.js/);
            assert.match(log, /US-300-c : conflit prévu au rebase sur origin\/main, sur js\/Y\.js/);
            assert.doesNotMatch(log, /US-201-a : conflit prévu/);
            assert.doesNotMatch(log, /US-301-d : conflit prévu/, 'js/Version.js, insertion pure, version d\'index.html : résolus seuls');
            assert.match(log, /US-301-d : rebase à blanc sans conflit/);
            assert.equal(log.match(/US-300-c : conflit prévu/g).length, 1, 'une ligne vérifiée une seule fois');
            assert.ok(log.indexOf('US-300-c : conflit prévu') < log.indexOf('=== US-201-a'), 'écrit dès la lecture de la file, avant la première étape');
            assert.deepEqual(photo(), avant, 'aucune copie, aucune branche modifiée');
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

// Dépôt jetable avec le vrai numéro de version (tools/version.sh, tools/asset-hashes.mjs) : npm run check y est rouge
// quand les empreintes d'index.html sont périmées (défaut du 23/12/2026) ou quand rouge-check.txt existe. reel : vraies
// commandes (sh, npm, étapes de check:full) ; sinon les mêmes règles sans processus (numéro, empreintes, relevé écrit par
// tools/verrou.mjs), git et verrou de fusion restant les vrais
async function depotVersionne(nom, { reel = false } = {}, corps) {
    const root = mkdtempSync(join(tmpdir(), `esme-train-${nom}-`));
    const cles = [...Object.keys(ENV), 'PATH'];
    const avantEnv = Object.fromEntries(cles.map((k) => [k, process.env[k]]));
    try {
        Object.assign(process.env, ENV);
        // (sh de Git pour Windows : absent du PATH hors de Git Bash)
        if (process.platform === 'win32') process.env.PATH = `${resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '..', '..', '..', 'bin')};${process.env.PATH}`;
        const origin = join(root, 'origin.git'), chantiers = join(root, 'chantiers'), fusion = join(chantiers, 'fusion'), dossier = join(chantiers, 'sorties', 'chaine');
        mkdirSync(dossier, { recursive: true });
        execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
        execFileSync('git', ['clone', '-q', origin, fusion], { stdio: 'ignore' });
        for (const [k, v] of [['core.hooksPath', '.no-hooks'], ['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.invalid']]) git(fusion, 'config', k, v);
        git(fusion, 'checkout', '-q', '-b', 'main');
        const ecrire = (dir, fichiers) => { for (const [f, t] of Object.entries(fichiers)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); } };
        const versionner = (dir) => {
            if (reel) { execFileSync('sh', ['tools/version.sh'], { cwd: dir, stdio: 'ignore' }); return; }
            const n = Number(git(dir, 'rev-list', '--count', '--all') === '0' ? 0 : git(dir, 'rev-list', '--count', 'HEAD')) + 1;
            ecrire(dir, { 'js/Version.js': `export const VERSION = ${n};\n` });
            regenerate(dir);
            git(dir, 'add', 'js/Version.js', 'js/AssetHashes.js', 'index.html');
        };
        for (const f of ['version.sh', 'asset-hashes.mjs', 'publication.mjs']) ecrire(fusion, { [`tools/${f}`]: readFileSync(new URL(`../tools/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n') });
        ecrire(fusion, {
            'package.json': JSON.stringify({ private: true, type: 'module', scripts: { check: 'node tools/verif.mjs', 'test:e2e': 'node -e "process.exit(process.env.ROUGE === \'e2e\' ? 1 : 0)"' } }),
            'tools/verif.mjs': "import { existsSync } from 'node:fs';\nif (existsSync('rouge-check.txt')) { console.log('✖ failing tests:\\n✖ essai rouge (1ms)'); process.exit(1); }\nprocess.argv.push('--verifier');\nprocess.argv[1] = (await import('node:path')).resolve('tools/asset-hashes.mjs');\nawait import('./asset-hashes.mjs');\n",
            'docs/backlog.md': BACKLOG, 'js/A.js': 'export const A = 1;\n', 'js/B.js': 'export const B = 1;\n', 'js/C.js': 'export const C = 1;\n',
            // (entrées de la carte assez éloignées : une branche qui en change une seule se rebase sans conflit)
            'index.html': `<html><head>\n<meta name="esme-version" content="0">\n${'<!-- écart -->\n'.repeat(8)}<script type="importmap">\n{\n  "imports": {\n    "three": "./lib/three.js"\n  }\n}\n</script>\n</head><body>texte</body></html>\n`,
        });
        const commit = (dir, message, { version = true } = {}) => {
            git(dir, 'add', '.');
            if (version) versionner(dir);
            git(dir, 'commit', '-q', '-m', message);
            return git(dir, 'rev-parse', 'HEAD');
        };
        commit(fusion, 'départ');
        git(fusion, 'push', '-q', 'origin', 'main');
        const chantier = (n, fichiers, options) => {
            const dir = join(chantiers, n);
            git(fusion, 'worktree', 'add', '-q', '-b', `chantier/${n}`, dir, 'main');
            ecrire(dir, fichiers);
            commit(dir, n, options);
            return dir;
        };
        const avancerMain = (fichiers, options) => { ecrire(fusion, fichiers); const s = commit(fusion, 'main avance', options); git(fusion, 'push', '-q', 'origin', 'main'); return s; };
        const log = () => readFileSync(join(dossier, 'chaine.log'), 'utf8');
        const journal = { check: [], checkFull: [], extra: [] };
        const reelles = actionsReelles({ dossier });
        const verifier = (dir) => { const c = regenerate(dir, { write: false }); return !c.assets && !c.index && !existsSync(join(dir, 'rouge-check.txt')); };
        const versionCourte = (dir, { rebase, titre }) => {
            const numero = () => Number(/VERSION = (\d+)/.exec(readFileSync(join(dir, 'js/Version.js'), 'utf8'))[1]);
            const commits = Number(git(dir, 'rev-list', '--count', 'HEAD'));
            if (numeroARefaire({ rebase, tete: git(dir, 'rev-parse', 'HEAD'), dernierNumero: git(dir, 'log', '-1', '--format=%H', '--', 'js/Version.js'), numero: numero(), commits })) {
                versionner(dir);
                git(dir, 'commit', '-q', '-m', titreVersion(titre));
            }
            return { ok: true, numero: numero() };
        };
        const actions = {
            ...reelles, statutCi: async () => ({ etat: 'inconnu' }), deps: () => true, testsTouches: () => new Set(),
            check: (copie, sortie) => { journal.check.push(basename(copie)); return reel ? reelles.check(copie, sortie) : verifier(copie); },
            ...(reel ? {} : { version: versionCourte }),
            // (vrai check:full, relevé compris ; rouge : copies à rendre rouges)
            checkFull: async (copie, sortie) => {
                journal.checkFull.push(basename(copie));
                const rouge = journal.rouge?.(basename(copie)) ?? false;
                if (!reel) {
                    const ok = !rouge && verifier(copie) && git(copie, 'status', '--porcelain') === '';
                    writeRecord(copie, { commit: git(copie, 'rev-parse', 'HEAD'), steps: OFFICIAL_STEPS, args: [], clean: true, ok, date: new Date().toISOString(), seconds: 60 });
                } else await runCheckFull({ cwd: copie, log: () => {}, stdio: 'ignore', gpuLock: () => () => {}, env: { ...process.env, ROUGE: rouge ? 'e2e' : '' } });
                writeFileSync(sortie, rouge ? SORTIE_ROUGE : '  12 passed');
            },
            rejouer: (copie, echecs) => Object.fromEntries(echecs.map((e) => [e.cle, false])), rejouerSurMain: () => ({}),
            extra: (copie, x) => { journal.extra.push(`${basename(copie)} ${x}`); return 0; },
            fusion: (copie, branche) => runFusion({ cwd: copie, target: branche, log: () => {} }),
        };
        const train = (lignesFile, over = {}) => {
            writeFileSync(join(dossier, 'file.txt'), `${lignesFile.join('\n')}\n`);
            return lancerTrain({ dossier, chantiers, actions: { ...actions, ...over }, uneFois: true, log: () => {} });
        };
        return await corps({ root, origin, chantiers, fusion, dossier, chantier, avancerMain, ecrire, commit, log, journal, actions, train });
    } finally {
        for (const [k, v] of Object.entries(avantEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
        rmSync(root, { recursive: true, force: true });
    }
}

describe('train de fusion : numéro de version avant le check (US-188)', () => {
    test('US-188 : rebase sans conflit, empreintes d\'index.html périmées : refaites et commitées avant npm run check, un seul commit de version', () => depotVersionne('numero', { reel: true }, async (d) => {
        // (branche commitée sans numéro : aucun conflit au rebase, mais la carte d'import de main ignore son js/B.js)
        const dir = d.chantier('US-300-b', { 'js/B.js': 'export const B = 2;\n' }, { version: false });
        d.avancerMain({ 'js/A.js': 'export const A = 2;\n' });
        const res = await d.train(['branche US-300-b copie=US-300-b']);
        assert.deepEqual(res.map((r) => [r.statut, r.raison]), [['fusionné', undefined]], d.log());
        assert.deepEqual(d.journal.check, ['US-300-b']);
        assert.equal(git(dir, 'rev-list', '--count', 'HEAD'), '4', 'départ, main avance, branche, un seul commit de version');
        assert.match(git(dir, 'log', '-1', '--format=%s'), /numéro de version/);
        assert.match(readFileSync(join(dir, 'js/Version.js'), 'utf8'), /VERSION = 4;/);
        assert.equal(git(d.origin, 'rev-parse', 'main'), git(dir, 'rev-parse', 'HEAD'));
    }));

    test('US-188 : sans rebase et numéro juste : aucun commit de version ; check rouge après le numéro, puis essai suivant : pas de second commit', () => depotVersionne('numero2', {}, async (d) => {
        const juste = d.chantier('US-300-b', { 'js/B.js': 'export const B = 2;\n' });
        const tete = git(juste, 'rev-parse', 'HEAD');
        const [r] = await d.train(['branche US-300-b copie=US-300-b']);
        assert.equal(r.statut, 'fusionné', d.log());
        assert.equal(git(juste, 'rev-parse', 'HEAD'), tete, 'commit de la branche fusionné tel quel');
        const rouge = d.chantier('US-301-c', { 'js/C.js': 'export const C = 2;\n', 'rouge-check.txt': 'x\n' });
        d.avancerMain({ 'js/A.js': 'export const A = 2;\n' });
        const res = await d.train(['branche US-301-c copie=US-301-c', 'branche US-301-c copie=US-301-c essai=2']);
        assert.deepEqual(res.map((x) => x.statut), ['sorti', 'sorti']);
        assert.match(res[1].raison, /npm run check ROUGE/);
        assert.equal(git(rouge, 'log', '--format=%s', 'origin/main..HEAD').match(/numéro de version/g).length, 1);
    }));
});
