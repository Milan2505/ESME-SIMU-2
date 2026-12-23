// Rebase du train de fusion sur un dépôt jetable (tests/helpers/depot-train.js), vrai git : aucun commit perdu, lignes
// générées d'index.html résolues seules (US-173), rebase à blanc (US-187), commits déjà fusionnés par une pile jamais
// rejoués, sauvegarde avant de recaler une branche (US-188). Sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { lancerTrain, actionsReelles, rebaseABlanc } from '../tools/train.mjs';
import { moduleHashes } from '../tools/asset-hashes.mjs';
import { runFusion } from '../tools/fusion.mjs';
import { lireLigne } from '../tools/train-decisions.mjs';
import { LONG, depotTrain, ecrire, git, lire, releverCheckFull } from './helpers/depot-train.js';

test('rebase --continue impossible hors conflit (identité git absente, CI du 16/12/2026) : rebase abandonné, commit de la branche gardé', () => depotTrain('rebase', async (d) => {
    const cles = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL'];
    const avantEnv = Object.fromEntries(cles.map((k) => [k, process.env[k]]));
    const copie = d.chantier('x', { 'notes.md': `${LONG}ligne 1\nligne 1 bis\nligne 2\n` });
    d.avancerMain({ 'notes.md': `${LONG}ligne 1\nligne deux\n` });
    const [sha] = d.shas('chantier/x');
    // (aucune identité, ni devinée : comme la CI sans user.name)
    const config = join(d.fusion, '.git', 'config'), vide = join(d.root, 'vide.gitconfig');
    writeFileSync(config, readFileSync(config, 'utf8').replace(/\[user\][\s\S]*?(?=\n\[)/, '[user]\n\tuseConfigOnly = true'));
    writeFileSync(vide, '');
    try {
        Object.assign(process.env, { GIT_CONFIG_GLOBAL: vide, GIT_CONFIG_NOSYSTEM: '1' });
        for (const k of cles.slice(2)) delete process.env[k];
        const r = actionsReelles({ dossier: d.root }).rebase(copie, join(d.root, 'journal.log'));
        assert.equal(r.ok, false, 'rebase refusé');
        assert.match(r.raison, /continue impossible/);
        assert.equal(git(copie, 'rev-parse', 'HEAD'), sha, 'commit de la branche gardé, rebase abandonné');
        assert.match(lire(copie, 'notes.md'), /ligne 1 bis/);
    } finally {
        for (const [k, v] of Object.entries(avantEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
}));

test('US-173 : conflit de rebase sur la carte d\'import et la version d\'index.html : résolu seul, empreintes refaites d\'après les fichiers', () => depotTrain('index', async (d) => {
    const sortie = join(d.root, 'journal.log');
    // (lignes générées telles que tools/asset-hashes.mjs les écrit, préchargement d'un module compris)
    const page = (h, v) => ['<html><head>', `<meta name="esme-version" content="${v}">`, '<script type="importmap">', '{', '  "imports": {',
        '    "three": "./lib/three.js",', ...Object.entries(h).map(([f, x], i, all) => `    "./${f}": "./${f}?h=${x}"${i < all.length - 1 ? ',' : ''}`),
        '  }', '}', '</script>', `<link rel="modulepreload" href="js/A.js?h=${h['js/A.js']}">`, '</head><body>texte</body></html>', ''].join('\n');
    const versionner = (dir, fichiers, v) => {
        ecrire(dir, { ...fichiers, 'js/Version.js': `export const VERSION = ${v};\n` });
        ecrire(dir, { 'index.html': page(moduleHashes(dir), v) });
    };
    versionner(d.fusion, {}, 1);
    d.avancerMain({});
    const copie = d.chantier('x', { 'x.txt': 'x\n' });
    versionner(copie, { 'js/B.js': 'export const B = 2;\n' }, 3);
    d.commit(copie, 'branche : B');
    versionner(d.fusion, { 'js/A.js': 'export const A = 2;\n' }, 2);
    d.avancerMain({});
    const actions = actionsReelles({ dossier: d.root });
    assert.deepEqual(actions.rebase(copie, sortie), { ok: true, rebase: true }, existsSync(sortie) ? readFileSync(sortie, 'utf8') : '');
    const html = lire(copie, 'index.html');
    assert.doesNotMatch(html, /<<<<<<<|>>>>>>>/);
    assert.equal(html, page(moduleHashes(copie), 3), 'empreintes des fichiers rebasés (A de main, B de la branche), version de la branche');
    assert.match(lire(copie, 'js/A.js'), /A = 2/);
    assert.match(lire(copie, 'js/B.js'), /B = 2/);
    // (autre conflit dans index.html : rebase abandonné, comme avant)
    d.avancerMain({ 'index.html': lire(d.fusion, 'index.html').replace('texte', 'texte de main') });
    ecrire(copie, { 'index.html': html.replace('texte', 'texte de la branche') });
    d.commit(copie, 'branche : texte');
    const r2 = actions.rebase(copie, sortie);
    assert.equal(r2.ok, false);
    assert.match(r2.raison, /index\.html/);
}));

test('US-187 : rebase à blanc dès l\'entrée dans la file : conflits prévus (origin/main, branche d\'avant) écrits tout de suite, conflits résolus seuls tus, rien modifié', () => depotTrain('blanc', async (d) => {
    const page = (dir, v) => lire(dir, 'index.html').replace(/content="\d+"/, `content="${v}"`);
    const copies = [
        d.chantier('US-201-a', { 'js/A.js': 'x = 2 (A)\n' }),
        d.chantier('US-202-b', { 'js/A.js': 'x = 3 (B)\n' }),                 // en conflit avec A, pas avec main
        d.chantier('US-300-c', { 'js/C.js': 'y = 3 (C)\n' }),                 // en conflit avec main
        // (fichier régénéré, insertion pure dans un .md, ligne générée d'index.html : résolus seuls par le train)
        d.chantier('US-301-d', { 'js/Version.js': 'export const VERSION = 3;\n', 'notes.md': `${LONG}ligne 1\nligne 1 bis\nligne 2\n`, 'index.html': page(d.fusion, 3) }),
    ];
    d.avancerMain({ 'js/C.js': 'y = 2 (main)\n', 'js/Version.js': 'export const VERSION = 2;\n', 'notes.md': `${LONG}ligne 1\nligne deux\n`, 'index.html': page(d.fusion, 2) });
    // (toutes les références, HEAD de chaque copie comprise : for-each-ref ; copies modifiées : status)
    const photo = () => [git(d.fusion, 'for-each-ref', '--format=%(refname) %(objectname) %(worktreepath)'), ...[d.fusion, ...copies].map((c) => git(c, 'status', '--porcelain'))];
    const avant = photo();
    const { tete, branche, copieExiste, mergeTree, contenu, commitTree } = actionsReelles({ dossier: d.dossier });
    const fusions = [];
    const actions = { tete, branche, copieExiste, mergeTree, contenu, commitTree, propre: () => true, fetch: () => {}, statutCi: async () => ({ etat: 'absent' }),
        rebase: () => ({ ok: true, rebase: false }), backlog: (c) => lire(c, 'docs/backlog.md'), deps: () => true, check: () => true, version: () => ({ ok: true, numero: 42 }),
        releve: () => ({ ok: true, seconds: 60 }), fichiersRecit: () => ['js/Autre.js'], fusion: (c, b) => { fusions.push(b); return { ok: true }; } };
    d.file(...copies.map((c) => `branche ${basename(c)} copie=${basename(c)}`));
    const res = await lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {} });
    assert.deepEqual(res.map((r) => r.statut), ['fusionné', 'fusionné', 'fusionné', 'fusionné'], 'aucune branche retirée de la file');
    assert.equal(fusions.length, 4);
    const log = d.log();
    assert.match(log, /US-202-b : conflit prévu après US-201-a \(avant elle dans la file\), sur js\/A\.js/);
    assert.match(log, /US-300-c : conflit prévu au rebase sur origin\/main, sur js\/C\.js/);
    assert.doesNotMatch(log, /US-201-a : conflit prévu/);
    assert.doesNotMatch(log, /US-301-d : conflit prévu/, 'js/Version.js, insertion pure, version d\'index.html : résolus seuls');
    assert.match(log, /US-301-d : rebase à blanc sans conflit/);
    assert.equal(log.match(/US-300-c : conflit prévu/g).length, 1, 'une ligne vérifiée une seule fois');
    assert.ok(log.indexOf('US-300-c : conflit prévu') < log.indexOf('=== US-201-a'), 'écrit dès la lecture de la file, avant la première étape');
    assert.deepEqual(photo(), avant, 'aucune copie, aucune branche modifiée');
}));

test('US-188 : rebase à blanc après une branche dont le conflit d\'index.html se résout seul : aucun faux conflit pour les suivantes ; vrai conflit toujours annoncé', () => depotTrain('blanc2', async (d) => {
    // (23/12/2026, 20:05 : « conflit prévu après US-180, sur index.html » pour trois branches qui n'y changeaient que la version)
    const page = (v, texte = 'texte') => lire(d.fusion, 'index.html').replace(/content="\d+"/, `content="${v}"`).replace('<body>texte', `<body>${texte}`);
    const version = (v, n) => ({ 'js/Version.js': `export const VERSION = ${v};\n`, 'index.html': page(v), 'notes.md': `${LONG}ligne 1\n${n}\nligne 2\n` });
    const etape = (n, fichiers) => { d.chantier(n, fichiers); return lireLigne(`branche ${n} copie=${n}`); };
    const [a, b] = [etape('US-180-a', version(3, 'ajout a')), etape('US-186-b', { ...version(4, ''), 'notes.md': `${LONG}ligne 1\nligne 2\n` })];
    const [c, e] = [etape('US-201-c', { 'index.html': page(5, 'texte de C') }), etape('US-202-e', { 'index.html': page(6, 'texte de E') })];
    d.avancerMain({ 'js/Version.js': 'export const VERSION = 2;\n', 'index.html': page(2), 'notes.md': `${LONG}ligne 1\nligne deux\n` });
    const lignes = [];
    const options = { chantiers: d.chantiers, actions: actionsReelles({ dossier: d.dossier }), say: (t) => lignes.push(t) };
    assert.deepEqual(await rebaseABlanc(b, [a], options), { statut: 'propre', conflits: [] }, lignes.join('\n'));
    assert.deepEqual(await rebaseABlanc(e, [a, c], options), { statut: 'conflit', conflits: [{ apres: 'US-201-c', fichiers: ['index.html'] }] });
    assert.deepEqual(lignes.map((l) => l.replace(/ \(.*/, '')), ['US-186-b : rebase à blanc sans conflit', 'US-202-e : conflit prévu après US-201-c']);
    assert.deepEqual(readdirSync(join(d.fusion, '.git')).filter((f) => f.startsWith('esme-train-index')), [], 'index à part effacé');
}));

test('US-188 : commits ajoutés pendant une pile : seuls rejoués ensuite (bloc du backlog jamais inséré deux fois) ; branche réécrite : sortie avec la raison ; sauvegarde avant de recaler', () => depotTrain('deja', async (d) => {
    const { rebase, contient, recaler, tete, branche } = actionsReelles({ dossier: d.dossier });
    const sortie = join(d.dossier, 'journal.log');
    // La branche insère un bloc ; la pile l'a fusionné sous un autre sha (rebasé après un changement voisin de main)
    const copie = d.chantier('US-300-x', { 'notes.md': `${LONG}ligne 1\nbloc de la branche\nligne 2\n` });
    d.avancerMain({ 'notes.md': `${LONG}ligne 1\nligne deux\n` });
    d.avancerMain({ 'notes.md': `${LONG}ligne 1\nbloc de la branche\nligne deux\n` });
    d.avancerMain({ 'notes.md': `${LONG}ligne 1\nbloc de la branche\nligne deux, puis corrigée\n` });
    const [ancienne, fusionnee, main] = d.shas('chantier/US-300-x', 'main~1', 'main');
    // Un agent a commité pendant la pile
    ecrire(copie, { 'tard.txt': 'tard\n' });
    d.commit(copie, 'ajouté pendant la pile');
    const recalages = join(d.dossier, 'recalages.json');
    writeFileSync(recalages, JSON.stringify({ 'chantier/US-300-x': { ancienne, fusionnee } }));
    const actions = { rebase, contient, tete, branche, copieExiste: () => true, propre: () => true, fetch: () => {}, statutCi: async () => ({ etat: 'absent' }),
        backlog: (c) => lire(c, 'docs/backlog.md'), deps: () => true, check: () => true, version: () => ({ ok: true, numero: 42 }), fichiersRecit: () => ['tard.txt'],
        releve: () => null, checkFull: (c, s) => { releverCheckFull(c); actions.releve = () => ({ ok: true, seconds: 60 }); writeFileSync(s, ''); },
        fusion: (c, b) => runFusion({ cwd: c, target: b, log: () => {} }) };
    const train = (...lignes) => { d.file(...lignes); return lancerTrain({ dossier: d.dossier, chantiers: d.chantiers, actions, uneFois: true, log: () => {} }); };
    const [r] = await train('branche US-300-x copie=US-300-x');
    assert.equal(r.statut, 'fusionné', d.log());
    assert.equal(git(d.fusion, 'log', '--format=%s', `${main}..main`), 'ajouté pendant la pile', 'seul le commit nouveau rejoué');
    assert.equal(lire(d.fusion, 'notes.md').split('bloc de la branche').length - 1, 1, 'bloc présent une seule fois');
    assert.equal(lire(d.fusion, 'tard.txt'), 'tard\n');

    // Branche réécrite depuis (ni l'ancienne tête ni la tête fusionnée dedans) : sortie, rien rejoué
    const autre = d.chantier('US-301-y', { 'y.txt': 'y\n' });
    git(autre, 'reset', '-q', '--hard', 'main~3');
    ecrire(autre, { 'y.txt': 'réécrit\n' });
    d.commit(autre, 'réécrit');
    const [reecrite] = d.shas('chantier/US-301-y');
    writeFileSync(recalages, JSON.stringify({ 'chantier/US-301-y': { ancienne, fusionnee } }));
    const [r2] = await train('branche US-301-y copie=US-301-y');
    assert.equal(r2.statut, 'sorti');
    assert.match(r2.raison, /US-301-y a été réécrite depuis sa fusion groupée .*git rebase --onto main/);
    assert.equal(d.shas('chantier/US-301-y')[0], reecrite);

    // Recalage : sauvegarde nommée de l'ancienne tête ; branche qui a bougé ou copie modifiée : laissée
    assert.equal(recaler(autre, 'chantier/US-301-y', ancienne, main, sortie), false, 'pas la tête attendue');
    ecrire(autre, { 'z.txt': 'z\n' });
    assert.equal(recaler(autre, 'chantier/US-301-y', reecrite, main, sortie), false, 'copie modifiée');
    git(autre, 'clean', '-fq');
    assert.equal(recaler(autre, 'chantier/US-301-y', reecrite, main, sortie), true);
    assert.deepEqual(d.shas('chantier/US-301-y', `sauvegarde/pile/US-301-y-${reecrite.slice(0, 7)}`), [main, reecrite]);
    assert.equal(existsSync(join(d.dossier, 'recalages.json.neuf')), false, 'écriture par renommage, rien laissé à côté');

    // npm run fusion reçoit le commit vérifié, pas la branche (elle a pu avancer)
    const tard = d.chantier('US-302-z', { 'z.txt': 'vérifié' });
    releverCheckFull(tard);
    const [verifie] = d.shas('chantier/US-302-z');
    ecrire(tard, { 'z.txt': 'après la vérification' });
    d.commit(tard, 'après la vérification');
    assert.equal(runFusion({ cwd: tard, target: verifie, log: () => {} }).ok, true);
    assert.equal(d.shas('main')[0], verifie, 'le commit arrivé après n\'est pas fusionné');
}));
