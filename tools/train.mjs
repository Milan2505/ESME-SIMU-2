// npm run train (US-008) : train de fusion des chantiers, repris de la chaîne qui vivait hors du dépôt
// (../ESME-SIMU-2-chantiers/sorties/chaine/chaine.sh, session unique du 11/12/2026), même file, même comportement.
// Une étape à la fois, dans l'ordre de la file : fetch, statut de l'intégration continue de la tête (rouge : la branche
// sort), rebase sur origin/main (ou cherry-pick des commits d'un lot), critères d'acceptation du récit dans
// docs/backlog.md de la copie (US-107 : refus = la branche sort, sans check:full ni rouge compté), npm ci si
// package-lock.json a changé, numéro de version et empreintes (tools/version.sh, commit : avant le check, qui refuse des
// empreintes d'index.html périmées par un rebase sans conflit, US-188), npm run check, npm run check:full (verrou GPU pris
// par check-full.mjs), tests longs demandés (extras), puis npm run fusion (tools/fusion.mjs : refuse tout commit sans relevé check:full vert à lui).
// Rouge de check:full : les tests en échec sont rejoués seuls ; s'ils passent tous, ils sont rejoués sur la copie de main
// (comparaison) et check:full est relancé une seule fois ; sinon la branche sort du train avec la liste de ses échecs
// (chaine.log, saute.txt). Chaque check:full rouge compte pour son récit (US-xxx du titre ou du nom), sauf tests instables
// (verts rejoués seuls, rouges aussi sur main, hors des fichiers du récit : CLAUDE.md, « Méthode de travail ») : le train
// l'écrit (chaine.log, instables.txt) avec le récit de backlog à écrire. Au 3e rouge compté : récit arrêté, rapport à
// Milan dans rapports/<récit>.txt, toute nouvelle ligne du récit refusée sans check:full jusqu'à --remettre.
// Note de sprint (US-109) : chaque fusion ajoute une ligne à sprints/sprint-N-fusions.md du dossier du train (hors du
// dépôt : main reste propre, le train ne commite rien) ; --reporter-sprint N la recopie dans docs/sprints/sprint-N.md.
// Moins de temps perdu (US-187, décision de Milan du 23/12/2026, méthodes 1 à 3, aucune règle de vérification changée) :
// 1. entre deux branches seulement, après un git pull --ff-only de sa propre copie (sur main et propre), le train compare
// l'empreinte de son code (tools/train.mjs et les modules de tools/ qu'il importe, directement ou non) à celle de son
// démarrage ; changée : il l'écrit dans chaine.log, rend train.verrou et sort avec CODE_RELANCE, que la boucle de
// npm run train (tools/train-boucle.mjs) relance avec le code neuf ;
// 2. à chaque lecture de la file, chaque ligne branche nouvelle est rebasée à blanc (git merge-tree, objets seuls : ni
// copie de travail, ni dossier temporaire, ni branche modifiée) sur origin/main puis après chaque branche qui la précède
// dans la file ; les conflits que le train résout seul sont tus, les autres écrits tout de suite (« conflit prévu »),
// la branche reste dans la file ;
// 3. test:images ajouté d'après les fichiers touchés depuis origin/main (MOTIFS_IMAGES de tools/train-decisions.mjs,
// liste de CLAUDE.md), gardé quand la ligne porte extras=images, et la décision écrite dans chaine.log.
// Fusions groupées (US-188, accord de Milan du 23/12/2026), allumées par défaut, éteintes par une ligne « groupes non » de
// la file (« groupes 2 » : par deux) : quand 2 ou 3 branches attendent, elles sont rebasées l'une sur l'autre dans la copie
// dédiée ../<dépôt>-chantiers/pile-train (branche train/pile ; les copies des chantiers ne sont pas touchées avant la
// fusion), chacune avec ses contrôles d'une étape seule (copie propre, intégration continue, conflits, critères, numéro et
// empreintes, npm run check) : un membre refusé est retiré de la pile sans arrêter les autres et repris seul à son tour.
// Puis un seul check:full et les tests longs demandés par au moins un membre, sur le commit du haut, et npm run fusion de
// ce commit exact (tools/fusion.mjs inchangé). Pile rouge ou fusion refusée : ses branches sont reprises une par une
// (seules.txt), le rouge n'est compté pour aucun récit. Jamais empilé : un récit qui a déjà un check:full rouge compté, une
// ligne apres=<étape>. La fusion est écrite avant d'être lancée (pile-fusion.json) : un train arrêté, ou une panne de réseau
// pendant le push, la reprend au même commit, sans refaire check:full. Une branche qui a reçu des commits pendant la pile
// garde ses commits (recalages.json) : à son étape suivante, eux seuls sont rejoués sur main.
// Logique pure (file, décisions) : tools/train-decisions.mjs ; ici, les appels à git et npm (actionsReelles), que les
// tests remplacent (tests/train.test.js).
//
// Dossier du train (hors du dépôt) : ../<dépôt>-chantiers/sorties/chaine, ou ESME_TRAIN_DOSSIER ; copies (copie=<dossier>)
// relatives à ../<dépôt>-chantiers, ou ESME_CHANTIERS_DOSSIER. Fichiers : file.txt (une étape par ligne, relue à chaque
// tour, voir train-decisions.mjs lireLigne), fait.txt, saute.txt, seules.txt (lignes à ne plus empiler, US-188),
// pile-fusion.json, recalages.json (US-188), chaine.log, logs/, rouges.json, instables.txt,
// rapports/, reference-images.txt, sprints/ (fusions par sprint, US-109), train.verrou (un seul train à la fois).
// Usage (npm run train passe par tools/train-boucle.mjs) : npm run train [-- --une-fois] ; npm run train -- --etat ; npm run train -- --remettre US-xxx ;
// npm run train -- --reporter-sprint N (dans une copie sur une branche, jamais sur main : clôture du sprint N).
// ESME_TRAIN_REJEUX_MAIN : essais d'un test sur la copie de main (3 par défaut ; rouge une fois = « échoue sur main »).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRecord } from './verrou.mjs';
import { statutCi, GENERES } from './chantiers.mjs';
import { resolveGeneratedConflicts, regenerate } from './asset-hashes.mjs';
import { mainWorktree } from './fusion.mjs';
import { e2eFiles, specsTouchees } from './test-touches.mjs';
import { PLAFOND, echecsNode, echecsPlaywright, insertionPure, jugerRouge, plafondAtteint, prochaineEtape, rapportPlafond,
    recitDe, rougesComptes, titresEchecs, titreVersion, criteresRecit, enteteFusionsSprint, idRecitBranche, ligneFusionSprint,
    numeroSprint, reporterFusions, numeroARefaire, CODE_RELANCE, changementsCode, importsLocaux, etapesEnAttente,
    decisionImages, composerPile, reglageGroupes, jugerImages } from './train-decisions.mjs';

const COAUTEUR = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';
const TOOLS = dirname(fileURLToPath(import.meta.url));
// Copie et branche des fusions groupées (US-188 ; hors de chantier/ : la pile n'est pas un chantier de npm run chantiers)
const COPIE_PILE = 'pile-train';
const BRANCHE_PILE = 'train/pile';

// Dossiers par défaut à partir de la racine du dépôt principal (voir l'en-tête)
export function dossiersParDefaut(racine, env = process.env) {
    const chantiers = env.ESME_CHANTIERS_DOSSIER ? resolve(env.ESME_CHANTIERS_DOSSIER) : join(dirname(racine), `${basename(racine)}-chantiers`);
    const dossier = env.ESME_TRAIN_DOSSIER ? resolve(env.ESME_TRAIN_DOSSIER) : join(chantiers, 'sorties', 'chaine');
    return { chantiers, dossier };
}

// Racine du dépôt principal (celui du dossier .git commun), depuis n'importe quelle copie git worktree
export function racineDepot(cwd = process.cwd()) {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim();
    const abs = isAbsolute(common) ? common : resolve(cwd, common);
    return basename(abs) === '.git' ? dirname(abs) : abs;
}

const lire = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const lignes = (t) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
// Écrit à côté puis renommé : un train arrêté pendant l'écriture ne laisse jamais un JSON tronqué (pile et recalages perdus)
const ecrireJson = (fichier, valeur) => {
    writeFileSync(`${fichier}.neuf`, JSON.stringify(valeur, null, 2));
    renameSync(`${fichier}.neuf`, fichier);
};
// Motif de -g pour le titre d'un test : tout caractère spécial d'une expression régulière ou de cmd devient « . ».
// (Protégés par « \ », ils arrivaient doublés à travers cmd : un titre à parenthèses ne trouvait aucun test, faux rouge.)
export const motifTitre = (titre) => titre.replace(/[[\]()*+?.^$|{}\\"%!&<>]/g, '.');
const court = (sha) => String(sha ?? '').slice(0, 7);
const horodatage = (d = new Date()) => {
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

// Empreinte du code du train (US-187, méthode 1) : { 'tools/<module>': sha256 du contenu } de l'entrée (train.mjs) et
// de tous les modules locaux qu'elle importe, de proche en proche, dans le dossier des outils (un import vers un fichier
// absent compte aussi : empreinte « absent »)
export function empreinteCode(dossier = TOOLS, entree = 'train.mjs') {
    const res = {};
    const aVoir = [resolve(dossier, entree)];
    while (aVoir.length) {
        const fichier = aVoir.pop();
        const cle = relative(dirname(dossier), fichier).replace(/\\/g, '/');
        if (cle in res) continue;
        if (!existsSync(fichier)) { res[cle] = 'absent'; continue; }
        const texte = readFileSync(fichier);
        res[cle] = createHash('sha256').update(texte).digest('hex');
        for (const spec of importsLocaux(texte.toString('utf8'))) {
            const cible = resolve(dirname(fichier), spec);
            // (modules locaux du dossier des outils seulement : tools/*.mjs)
            if (dirname(cible) === resolve(dossier)) aVoir.push(cible);
        }
    }
    return res;
}

// ---------------------------------------------------------------------------------------------------------------------
// Appels à git et npm (remplacés par les tests)

// majCode : git pull --ff-only de la copie du train (US-187), seulement pour le vrai train (jamais dans les tests), au
// plus une fois toutes les intervalleMajMs
export function actionsReelles({ dossier, rejeuxMain = Number(process.env.ESME_TRAIN_REJEUX_MAIN ?? 3), majCode = false,
    intervalleMajMs = 5 * 60_000 } = {}) {
    const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).trim();
    const essayer = (f) => { try { f(); return true; } catch { return false; } };
    // Commande dans un shell (npm, npx : .cmd sous Windows), sortie ajoutée au fichier donné ; rend le code de sortie
    const lancer = (cwd, commande, args, sortie, env = process.env) => {
        const fd = openSync(sortie, 'a');
        try {
            const a = args.map((x) => (/[\s"&|<>^()%!]/.test(x) ? JSON.stringify(x) : x));
            return spawnSync([commande, ...a].join(' '), { cwd, stdio: ['ignore', fd, fd], shell: true, env, windowsHide: true }).status;
        } finally { closeSync(fd); }
    };
    const gitLog = (cwd, sortie, ...a) => {
        const fd = openSync(sortie, 'a');
        try { return spawnSync('git', a, { cwd, stdio: ['ignore', fd, fd], env: { ...process.env, GIT_EDITOR: 'true' }, windowsHide: true }).status; } finally { closeSync(fd); }
    };
    const numero = (cwd) => Number(/VERSION = (\d+)/.exec(lire(join(cwd, 'js/Version.js')))?.[1] ?? 0);
    const enRebase = (cwd) => ['rebase-merge', 'rebase-apply'].some((p) => existsSync(resolve(cwd, git(cwd, 'rev-parse', '--git-path', p))));
    // Branche de la pile posée sur un commit, dans sa copie dédiée : fichiers régénérés laissés modifiés par un train arrêté
    // remis au commit ; tout autre fichier modifié ou non suivi : refus (rien n'est jeté)
    const placerPile = (cwd, commit, sortie) => {
        const modifies = lignes(git(cwd, '-c', 'core.quotePath=false', 'diff', '--name-only', 'HEAD'));
        const autres = [...modifies.filter((x) => x !== 'index.html' && !GENERES.includes(x)), ...lignes(git(cwd, 'ls-files', '--others', '--exclude-standard'))];
        if (autres.length) return { ok: false, raison: `copie de la pile modifiée (${cwd} : ${autres.slice(0, 5).join(', ')})` };
        if (modifies.length) git(cwd, 'restore', '--source=HEAD', '--staged', '--worktree', '--', ...modifies);
        return gitLog(cwd, sortie, 'switch', '-q', '-C', BRANCHE_PILE, commit) === 0 ? { ok: true } : { ok: false, raison: `branche ${BRANCHE_PILE} impossible à placer` };
    };
    const deps = (cwd, sortie) => {
        const h = git(cwd, 'hash-object', 'package-lock.json');
        const marque = join(cwd, 'node_modules', '.esme-lock');
        if (existsSync(marque) && lire(marque).trim() === h) return true;
        if (lancer(cwd, 'npm', ['ci', '--no-audit', '--no-fund'], sortie) !== 0) return false;
        writeFileSync(marque, h);
        return true;
    };
    const rejouerUn = (cwd, e, config, sortie) => lancer(cwd, 'npx', ['playwright', 'test', ...(config ? ['-c', config] : []), `${e.fichier}:${e.ligne}`,
        `--project=${e.projet}`], sortie) === 0;

    // Copie du train (celle de ses fichiers tools/) mise à jour par git pull --ff-only, seulement sur main et propre ;
    // rend la ligne à écrire dans chaine.log, ou null (rien de neuf, pas sur main, copie modifiée, trop tôt)
    let derniereMaj = -Infinity, derniereErreur = null;
    const majCopieTrain = () => {
        if (Date.now() - derniereMaj < intervalleMajMs) return null;
        derniereMaj = Date.now();
        const cwd = dirname(TOOLS);
        try {
            if (git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD') !== 'main' || git(cwd, 'status', '--porcelain') !== '') return null;
            const avant = git(cwd, 'rev-parse', 'HEAD');
            git(cwd, 'pull', '--ff-only', '-q');
            const apres = git(cwd, 'rev-parse', 'HEAD');
            derniereErreur = null;
            return avant === apres ? null : `copie du train avancée de ${court(avant)} à ${court(apres)} (git pull --ff-only)`;
        } catch (err) {
            const m = `git pull --ff-only impossible dans la copie du train (${String(err.stderr || err.message).trim().split(/\r?\n/)[0]})`;
            if (m === derniereErreur) return null;
            derniereErreur = m;
            return m;
        }
    };

    return {
        empreinteCode: () => empreinteCode(),
        ...(majCode ? { majCode: majCopieTrain } : {}),

        // Rebase à blanc (US-187, méthode 2) : fusion simulée de theirs sur ours par git merge-tree (objets seuls, ni
        // copie de travail ni branche touchée). Rend { ok, propre, tree, conflits: { chemin: { 1, 2, 3 : objet de
        // l'étage } } }, ou { ok: false, erreur }
        mergeTree: (cwd, ours, theirs) => {
            const r = spawnSync('git', ['merge-tree', '--write-tree', '-z', '--no-messages', ours, theirs],
                { cwd, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true });
            if (r.status !== 0 && r.status !== 1) return { ok: false, erreur: String(r.stderr || r.error?.message || `code ${r.status}`).trim().split(/\r?\n/)[0] };
            const [tree, ...reste] = r.stdout.split('\0');
            const conflits = {};
            for (const x of reste) {
                const m = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]*)$/.exec(x);
                if (m) (conflits[m[4]] ??= {})[m[3]] = m[2];
            }
            return { ok: true, propre: r.status === 0, tree: tree.trim(), conflits };
        },
        // Contenu d'un objet (« <tree>:<chemin> », oid d'un blob) ; null s'il n'existe pas
        contenu: (cwd, objet) => { try { return execFileSync('git', ['cat-file', '-p', objet], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }); } catch { return null; } },
        // Arbre simulé où les conflits résolus seuls le sont vraiment ({ chemin: { oid } ou { texte } }) : merge-tree y laisse
        // les marqueurs de conflit. Objets et index à part (dans le dossier git commun), aucune copie touchée
        resoudreArbre: (cwd, tree, resolus) => {
            const index = resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir'), `esme-train-index-${process.pid}`);
            const avec = (input, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, GIT_INDEX_FILE: index } }).trim();
            try {
                avec('', 'read-tree', tree);
                const infos = Object.entries(resolus).map(([chemin, r]) => `100644 ${r.oid ?? avec(r.texte, 'hash-object', '-w', '--stdin')}\t${chemin}\n`);
                avec(infos.join(''), 'update-index', '--index-info');
                return avec('', 'write-tree');
            } finally { rmSync(index, { force: true }); }
        },
        // Commit d'un arbre simulé (objet seul, aucune référence : ramassé plus tard par git gc), identité propre au train
        commitTree: (cwd, tree, parents) => execFileSync('git', ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', 'rebase à blanc du train (US-187), objet seul'],
            { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_AUTHOR_NAME: 'train ESME', GIT_AUTHOR_EMAIL: 'train@esme.invalid',
                GIT_COMMITTER_NAME: 'train ESME', GIT_COMMITTER_EMAIL: 'train@esme.invalid' } }).trim(),

        copieExiste: (copie) => existsSync(copie),
        propre: (copie) => git(copie, 'status', '--porcelain') === '',
        fetch: (copie) => git(copie, 'fetch', '-q', 'origin'),
        tete: (copie) => git(copie, 'rev-parse', 'HEAD'),
        branche: (copie) => git(copie, 'rev-parse', '--abbrev-ref', 'HEAD'),
        statutCi: (sha) => statutCi(sha),
        releve: (copie, sha) => readRecord(copie, sha),
        deps,

        // Lot : branche refaite depuis origin/main, commits repris par cherry-pick
        preparerLot: (copie, branche, commits, sortie) => {
            if (gitLog(copie, sortie, 'switch', '-q', '-C', branche, 'origin/main') !== 0) return { ok: false, raison: `branche ${branche}` };
            for (const c of commits) {
                if (gitLog(copie, sortie, 'cherry-pick', '-x', c) !== 0) {
                    gitLog(copie, sortie, 'cherry-pick', '--abort');
                    return { ok: false, raison: `conflit au cherry-pick de ${c}` };
                }
            }
            return { ok: true };
        },

        // Copie dédiée des fusions groupées (US-188), créée au premier usage depuis une copie du dépôt, posée sur
        // origin/main ; rebase laissé en plan par un train arrêté : abandonné. Rend { ok, raison }
        preparerPile: (copie, depuis, sortie) => {
            if (!existsSync(copie)) {
                return gitLog(depuis, sortie, 'worktree', 'add', '-q', '-B', BRANCHE_PILE, copie, 'origin/main') === 0
                    ? { ok: true } : { ok: false, raison: `git worktree add impossible (${copie})` };
            }
            // (préfixe vide : le dossier est la racine d'une copie, pas un dossier ordinaire dans une autre)
            if (!essayer(() => { if (git(copie, 'rev-parse', '--show-prefix') !== '') throw new Error('pas une copie'); })) return { ok: false, raison: `${copie} n'est pas une copie git` };
            if (enRebase(copie)) gitLog(copie, sortie, 'rebase', '--abort');
            const b = git(copie, 'rev-parse', '--abbrev-ref', 'HEAD');
            if (b !== BRANCHE_PILE) return { ok: false, raison: `copie de la pile sur ${b}, pas sur ${BRANCHE_PILE}` };
            return placerPile(copie, 'origin/main', sortie);
        },
        placerPile,
        // Après la fusion d'une pile : branche du chantier avancée sur son commit fusionné (comme après une étape seule),
        // seulement si elle n'a pas bougé depuis l'empilage et que sa copie est propre ; rend true si c'est fait. Avant :
        // sauvegarde nommée (sauvegarde/pile/…). Un commit arrivé entre la lecture et le reset (ORIG_HEAD) est remis.
        recaler: (copie, branche, ancien, nouveau, sortie) => {
            if (git(copie, 'rev-parse', '--abbrev-ref', 'HEAD') !== branche || git(copie, 'status', '--porcelain') !== '') return false;
            const tete = git(copie, 'rev-parse', 'HEAD');
            if (tete === nouveau) return true;
            if (tete !== ancien || gitLog(copie, sortie, 'branch', '-f', `sauvegarde/pile/${branche.replace(/^chantier\//, '')}-${court(ancien)}`, ancien) !== 0
                || gitLog(copie, sortie, 'reset', '-q', '--keep', nouveau) !== 0) return false;
            const quittee = git(copie, 'rev-parse', 'ORIG_HEAD');
            if (quittee === ancien) return true;
            // (commit tardif gardé sous un nom avant d'être remis : jamais dans le seul reflog)
            gitLog(copie, sortie, 'branch', '-f', `sauvegarde/pile/${branche.replace(/^chantier\//, '')}-${court(quittee)}`, quittee);
            gitLog(copie, sortie, 'reset', '-q', '--keep', quittee);
            return false;
        },
        // Le commit ancetre est-il dans rev ? (commit inconnu : non)
        contient: (cwd, rev, ancetre) => essayer(() => git(cwd, 'merge-base', '--is-ancestor', ancetre, rev)),

        // Rebase sur origin/main (ou sur le haut de la pile : sur ; depuis : seulement les commits venus après celui-là) ; conflits résolus seuls : fichiers régénérés (js/Version.js, js/AssetHashes.js), lignes
        // générées d'index.html (carte d'import et préchargements des modules, version : US-173, tools/asset-hashes.mjs
        // --resoudre ; empreintes refaites d'après les fichiers de l'étape) et insertion pure de la branche dans un .md ;
        // tout autre conflit : rebase abandonné
        rebase: (copie, sortie, sur = 'origin/main', depuis = null) => {
            if (essayer(() => git(copie, 'merge-base', '--is-ancestor', sur, 'HEAD'))) return { ok: true, rebase: false };
            gitLog(copie, sortie, 'rebase', ...(depuis ? ['--onto', sur, depuis] : [sur]));
            for (let n = 0; enRebase(copie); n++) {
                if (n > 200) { gitLog(copie, sortie, 'rebase', '--abort'); return { ok: false, raison: 'rebase bloqué' }; }
                const conflits = lignes(git(copie, 'diff', '--name-only', '--diff-filter=U'));
                const bloquants = [];
                for (const f of conflits) {
                    if (f === 'index.html') continue;   // (après les autres : ses empreintes sont refaites d'après eux)
                    if (GENERES.includes(f)) { gitLog(copie, sortie, 'checkout', '--theirs', '--', f); git(copie, 'add', '--', f); continue; }
                    if (f.endsWith('.md')) {
                        const etage = (k) => execFileSync('git', ['show', `:${k}:${f}`], { cwd: copie, encoding: 'utf8', maxBuffer: 64 << 20 });
                        let texte = null;
                        try { texte = insertionPure(etage(1), etage(2), etage(3)); } catch { /* fichier absent d'un côté : pas une insertion */ }
                        if (texte !== null) { writeFileSync(join(copie, f), texte); git(copie, 'add', '--', f); appendFileSync(sortie, `insertion reportée dans ${f}\n`); continue; }
                    }
                    bloquants.push(f);
                }
                if (conflits.includes('index.html') && !bloquants.length) {
                    const page = join(copie, 'index.html');
                    const texte = resolveGeneratedConflicts(lire(page));
                    if (texte === null) bloquants.push('index.html');
                    else {
                        writeFileSync(page, texte);
                        regenerate(copie);
                        git(copie, 'add', '--', ...['index.html', 'js/AssetHashes.js'].filter((g) => existsSync(join(copie, g))));
                        appendFileSync(sortie, 'lignes générées d\'index.html résolues et refaites (tools/asset-hashes.mjs)\n');
                    }
                }
                if (bloquants.length) { gitLog(copie, sortie, 'rebase', '--abort'); return { ok: false, raison: `conflit sur ${bloquants.join(', ')}` }; }
                const vide = essayer(() => git(copie, 'diff', '--cached', '--quiet'));
                if (vide) { gitLog(copie, sortie, 'rebase', '--skip'); continue; }
                // --continue rend aussi un échec quand le commit SUIVANT est en conflit : le tour suivant le résout. Échec
                // sans conflit (identité git absente, hook…) : abandon, jamais --skip, qui jetterait le commit de la branche
                if (gitLog(copie, sortie, 'rebase', '--continue') !== 0 && enRebase(copie)
                    && !lignes(git(copie, 'diff', '--name-only', '--diff-filter=U')).length) {
                    gitLog(copie, sortie, 'rebase', '--abort');
                    return { ok: false, raison: 'rebase --continue impossible hors conflit (voir le journal)' };
                }
            }
            return { ok: true, rebase: true };
        },

        backlog: (copie) => lire(join(copie, 'docs', 'backlog.md')),
        check: (copie, sortie) => lancer(copie, 'npm', ['run', 'check'], sortie) === 0,

        // Numéro de version : après un rebase, un cherry-pick, ou des commits venus après le dernier numéro
        version: (copie, { forcer = false, rebase = false, titre, ver = null, sortie }) => {
            const dernier = git(copie, 'log', '-1', '--format=%H', '--', 'js/Version.js');
            const aRefaire = numeroARefaire({ forcer, rebase, tete: git(copie, 'rev-parse', 'HEAD'), dernierNumero: dernier,
                numero: numero(copie), commits: Number(git(copie, 'rev-list', '--count', 'HEAD')) });
            if (!aRefaire) return { ok: true, numero: numero(copie) };
            const ancien = numero(copie);
            if (lancer(copie, 'sh', ['tools/version.sh'], sortie) !== 0) return { ok: false };
            const n = numero(copie);
            if (ver && existsSync(join(copie, ver))) {
                writeFileSync(join(copie, ver), lire(join(copie, ver)).replace(new RegExp(`Version 0\\.${ancien}\\b`, 'g'), `Version 0.${n}`));
                git(copie, 'add', '--', ver);
            }
            const message = `${titreVersion(titre)}\n\nNuméro de version après la reprise du chantier sur main (sh tools/version.sh), train de fusion\n(tools/train.mjs, US-008).\n\n${COAUTEUR}\n`;
            try { execFileSync('git', ['commit', '-q', '-F', '-'], { cwd: copie, input: message, stdio: ['pipe', 'ignore', 'pipe'] }); } catch { return { ok: false }; }
            return { ok: true, numero: n };
        },

        checkFull: (copie, sortie) => lancer(copie, 'npm', ['run', 'check:full'], sortie),
        fichiersRecit: (copie, base = 'origin/main') => lignes(git(copie, 'diff', '--name-only', `${base}...HEAD`)),
        testsTouches: (copie, fichiers) => specsTouchees({ changed: fichiers, ...e2eFiles(copie) }),
        rejouer: (copie, echecs, config, sortie) => Object.fromEntries(echecs.map((e) => [e.cle, rejouerUn(copie, e, config, sortie)])),

        // Mêmes tests sur la copie où main est extraite (celle de npm run fusion) : rouge une fois sur rejeuxMain = échoue sur main
        rejouerSurMain: (echecs, { copie, config = null, sortie }) => {
            const main = mainWorktree(copie);
            if (!main || !deps(main, sortie)) return {};
            return Object.fromEntries(echecs.map((e) => {
                let rouge = false;
                for (let k = 0; k < rejeuxMain && !rouge; k++) rouge = !rejouerUn(main, e, config, sortie);
                return [e.cle, rouge];
            }));
        },

        extra: (copie, nom, sortie) => lancer(copie, 'npm', ['run', `test:${nom}`], sortie),
        // test:images rejoué par titre (« projet › titre ») : la ligne ne suffit pas (test paramétré, une ligne = toutes les cartes)
        rejouerTitres: (copie, titres, sortie) => titres.every((t) => {
            const [projet, ...reste] = t.split(' › ');
            const motif = motifTitre(reste.join(' › ').split(' › ').at(-1));
            return lancer(copie, 'npx', ['playwright', 'test', '-c', 'playwright.images.config.js', 'tests/e2e/images-vol.spec.js',
                `--project=${projet}`, '-g', motif], sortie) === 0;
        }),
        referenceImages: (copie, sortie) => { lancer(copie, 'npm', ['run', 'test:images'], sortie); return titresEchecs(lire(sortie)); },
        // panne : échec sans refus du verrou (tools/fusion.mjs écrit « REFUSÉE »), donc fetch ou push impossible : à retenter
        // sha : le commit vérifié, donné à la place de la branche (elle a pu recevoir un autre commit, sans ses tests longs)
        fusion: (copie, branche, sortie, sha = branche) => {
            const avant = lire(sortie).length;
            if (lancer(copie, 'npm', ['run', 'fusion', '--', sha], sortie) === 0) return { ok: true };
            const refus = /\[fusion\] REFUSÉE : (.*)/.exec(lire(sortie).slice(avant))?.[1];
            return { ok: false, panne: !refus, message: refus ?? `voir logs/${basename(sortie)}` };
        },
        dossier,
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Déroulé d'une étape

// npm run fusion, retentée après une panne (réseau : fetch ou push impossible), jamais après un refus du verrou, tant que
// origin/main est toujours dans le commit vérifié sha ; check:full n'est pas refait, tools/fusion.mjs juge chaque essai
const PAUSES_FUSION = [10_000, 30_000, 60_000, 120_000];
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
async function fusionner({ copie, branche, sha, nom, A, say, slog, pauses = PAUSES_FUSION }) {
    for (let k = 0; ; k++) {
        let fu;
        try { fu = await A.fusion(copie, branche, slog, sha); } catch (err) { fu = { ok: false, panne: true, message: String(err.stderr || err.message).trim().split(/\r?\n/)[0] }; }
        if (fu.ok || !fu.panne || k >= pauses.length) return fu;
        say(`${nom} : npm run fusion en panne (${fu.message}) ; nouvel essai dans ${Math.round(pauses[k] / 1000)} s, sans refaire check:full`);
        await attendre(pauses[k]);
        try { await A.fetch(copie); } catch { /* réseau toujours absent : l'essai suivant le dira */ }
        if (!(await A.contient(copie, sha, 'origin/main'))) return { ok: false, panne: false, message: 'origin/main a avancé pendant la panne' };
    }
}

// Commits d'une branche déjà fusionnés par une pile sous un autre sha (recalages.json : { branche: { ancienne, fusionnee } }) :
// depuis = l'ancienne tête, pour ne rejouer que les commits venus après elle. Branche réécrite depuis : raison (les rejouer
// pourrait insérer deux fois le même texte). Aucun cas : {}.
async function dejaFusionne(f, copie, branche, sur, A) {
    const r = lireJson(f.recalages)[branche];
    if (!r || await A.contient(copie, 'HEAD', r.fusionnee) || !(await A.contient(copie, sur, r.fusionnee))) return {};
    if (await A.contient(copie, 'HEAD', r.ancienne)) return { depuis: r.ancienne };
    return { raison: `${branche} a été réécrite depuis sa fusion groupée (${court(r.ancienne)} fusionné en ${court(r.fusionnee)}) : ses commits déjà dans main `
        + `seraient rejoués ; ne garder que les nouveaux : git rebase --onto main <dernier commit déjà fusionné> ${branche}` };
}

async function checkFullAvecRejeu({ e, nom, recit, copie, sha, A, say, f, etat, plafond, slog }) {
    const deja = await A.releve(copie, sha);
    if (deja?.ok) { say(`${nom} : check:full déjà VERT sur ${court(sha)} (${Math.round((deja.seconds ?? 0) / 60)} min), relevé repris`); return { ok: true, secondes: deja.seconds }; }
    for (let k = 1; k <= 2; k++) {
        if (plafondAtteint(etat, recit, plafond)) return { ok: false, plafond: true };
        const sortie = join(f.logs, `check-full-${nom}-${k}.log`);
        writeFileSync(sortie, '');
        say(`${nom} : check:full n°${k} sur ${court(sha)}…`);
        await A.checkFull(copie, sortie);
        const rec = await A.releve(copie, sha);
        if (rec?.ok) { say(`${nom} : check:full VERT (${Math.round((rec.seconds ?? 0) / 60)} min)`); return { ok: true, secondes: rec.seconds }; }
        const texte = lire(sortie);
        const node = echecsNode(texte);
        const echecs = node.length ? [] : echecsPlaywright(texte);
        const liste = [...node, ...echecs.map((x) => x.cle)];
        say(`${nom} : check:full ROUGE n°${k} : ${liste.join(' ; ') || `aucun test nommé (étape npm run check, verrou ou autre), voir logs/${basename(sortie)}`}`);
        let rejeuSeul = {}, surMain = {}, touches = {};
        if (echecs.length) {
            say(`${nom} : rejeu seul de ${echecs.map((x) => x.cle).join(' ; ')}`);
            rejeuSeul = await A.rejouer(copie, echecs, null, slog);
            if (echecs.every((x) => rejeuSeul[x.cle])) {
                say(`${nom} : verts rejoués seuls ; comparaison à main et aux fichiers du récit`);
                surMain = await A.rejouerSurMain(echecs, { copie, config: null, sortie: slog });
                const specs = await A.testsTouches(copie, await A.fichiersRecit(copie));
                touches = Object.fromEntries(echecs.map((x) => [x.cle, specs.has(x.fichier)]));
            }
        }
        const d = jugerRouge({ echecs, rejeuSeul, surMain, touches });
        (etat[recit] ??= []).push({ date: new Date().toISOString(), nom, commit: sha, n: k, compte: d.compte, instable: d.instable, echecs: liste,
            raison: d.raison, rejeuSeul, surMain });
        ecrireJson(f.rouges, etat);
        say(`${nom} : ${d.raison} ; ${d.compte ? `rouge compté (${rougesComptes(etat, recit)}/${plafond} pour ${recit})` : 'ne compte pas dans les essais'}`);
        for (const t of d.recitsBacklog) {
            say(`TEST INSTABLE (${recit}) : ${t}`);
            appendFileSync(f.instables, `${new Date().toISOString()} ${recit} ${t}\n`);
        }
        if (plafondAtteint(etat, recit, plafond)) return { ok: false, plafond: true };
        if (!d.relancer || k === 2) return { ok: false, raison: `check:full rouge (${d.raison})`, echecs: liste };
        say(`${nom} : relance unique de check:full`);
    }
    return { ok: false, raison: 'check:full rouge', echecs: [] };
}

async function testsLongs({ e, nom, copie, A, say, f, slog }) {
    for (const x of e.extras) {
        const sortie = join(f.logs, `${x}-${nom}.log`);
        writeFileSync(sortie, '');
        say(`${nom} : npm run test:${x}…`);
        const code = await A.extra(copie, x, sortie);
        const texte = lire(sortie);
        if (x === 'images') {
            const { rouge, nouveaux } = jugerImages({ code, sortie: texte, reference: lignes(lire(f.referenceImages)) });
            if (rouge) return { ok: false, raison: `test:images ROUGE : ${rouge}, voir logs/${basename(sortie)}`, echecs: [] };
            if (nouveaux.length) {
                say(`${nom} : test:images, échecs absents de la référence de main : ${nouveaux.join(' ; ')}`);
                if (!(await A.rejouerTitres(copie, nouveaux, slog))) return { ok: false, raison: 'test:images ROUGE (nouveaux échecs, rouges rejoués seuls)', echecs: nouveaux };
                say(`${nom} : nouveaux échecs de test:images verts rejoués seuls`);
            } else say(`${nom} : test:images sans échec nouveau face à main (code ${code})`);
        } else if (code !== 0) {
            const echecs = echecsPlaywright(texte);
            const rejeu = echecs.length ? await A.rejouer(copie, echecs, `playwright.${x}.config.js`, slog) : {};
            if (!echecs.length || !echecs.every((y) => rejeu[y.cle])) return { ok: false, raison: `test:${x} ROUGE (voir logs/${basename(sortie)})`, echecs: echecs.map((y) => y.cle) };
            say(`${nom} : test:${x} : échecs verts rejoués seuls`);
        } else say(`${nom} : test:${x} VERT`);
        if (!(await A.propre(copie))) return { ok: false, raison: `copie modifiée par test:${x}`, echecs: [] };
    }
    return { ok: true };
}

export async function executerEtape(e, { dossier, chantiers, actions: A, say, plafond = PLAFOND, maintenant = () => new Date(), pausesFusion }) {
    const f = fichiers(dossier);
    const nom = e.nom;
    const recit = recitDe(e);
    const slog = join(f.logs, `${nom}.log`);
    const fin = (statut, raison, echecs = []) => {
        if (statut === 'plafond') {
            const etat = lireEtat(f);
            mkdirSync(f.rapports, { recursive: true });
            writeFileSync(join(f.rapports, `${recit}.txt`), rapportPlafond(recit, etat[recit] ?? [], { plafond }));
            say(`PLAFOND ${recit} (${nom}) : ${rougesComptes(etat, recit)} check:full rouges comptés, récit arrêté ; rapport à Milan : rapports/${recit}.txt`);
        } else say(`SORTI ${nom} : ${raison}${echecs.length ? ` ; échecs : ${echecs.join(' ; ')}` : ''}`);
        appendFileSync(f.saute, `${nom}\n`);
        return { nom, recit, statut, raison: raison ?? 'plafond de check:full rouges atteint', echecs };
    };
    const copie = e.copie ? resolve(chantiers, e.copie) : null;
    if (!copie || !(await A.copieExiste(copie))) return fin('sorti', `copie introuvable (${copie})`);
    say(`=== ${nom} (${e.type}) dans ${basename(copie)}`);
    if (e.apres && lignes(lire(f.saute)).includes(e.apres)) return fin('sorti', `dépend de ${e.apres}, sorti du train`);
    if (!(await A.propre(copie))) return fin('sorti', 'copie de travail modifiée');
    try { await A.fetch(copie); } catch { return fin('sorti', 'fetch impossible'); }

    if (e.type === 'reference-images') {
        if (!(await A.deps(copie, slog))) return fin('sorti', 'npm ci en échec');
        const sortie = join(f.logs, 'reference-images.log');
        writeFileSync(sortie, '');
        say(`reference-images : npm run test:images sur ${court(await A.tete(copie))}…`);
        const titres = await A.referenceImages(copie, sortie);
        writeFileSync(f.referenceImages, titres.map((t) => `${t}\n`).join(''));
        say(`reference-images : ${titres.length} échec(s) de référence sur main`);
        return { nom, recit, statut: 'référence', echecs: titres };
    }

    // Plafond déjà atteint (lignes suivantes du même récit) : refusé sans rien lancer
    if (plafondAtteint(lireEtat(f), recit, plafond)) return fin('plafond');

    let branche, rebase = false;
    if (e.type === 'lot') {
        branche = `chantier/opt-${nom}`;
        const r = await A.preparerLot(copie, branche, e.commits, slog);
        if (!r.ok) return fin('sorti', r.raison);
        rebase = true;
    } else {
        branche = await A.branche(copie);
        const tete = await A.tete(copie);
        const ci = await A.statutCi(tete);
        say(`${nom} : intégration continue sur ${court(tete)} : ${ci.etat}`);
        if (ci.etat === 'rouge') return fin('sorti', `intégration continue rouge sur ${court(tete)}`, ci.details ? ci.details.split(' ; ') : []);
        const deja = await dejaFusionne(f, copie, branche, 'origin/main', A);
        if (deja.raison) return fin('sorti', deja.raison);
        const r = await A.rebase(copie, slog, 'origin/main', deja.depuis);
        if (!r.ok) return fin('sorti', `rebase sur origin/main impossible${r.raison ? ` (${r.raison})` : ''}`);
        rebase = r.rebase;
    }
    // Critères d'acceptation du récit (US-107), lus dans docs/backlog.md de la copie rebasée : un refus fait sortir la
    // branche sans check:full, sans compter comme un rouge
    const crit = criteresRecit(await A.backlog(copie), branche);
    if (!crit.ok) return fin('sorti', `critères du récit refusés : ${crit.raison}`);
    say(`${nom} : critères du récit : ${crit.raison}`);
    // test:images décidé d'après les fichiers touchés depuis origin/main (US-187, méthode 3 ; diff illisible : lancé)
    let touches = null;
    try { touches = await A.fichiersRecit(copie); } catch { /* dans le doute, test:images */ }
    const images = decisionImages(e.extras, touches);
    say(`${nom} : ${images.note}`);
    const etapeTests = { ...e, extras: images.extras };
    if (!(await A.deps(copie, slog))) return fin('sorti', 'npm ci en échec');
    // Numéro et empreintes avant le check (US-188) : un rebase sans conflit laisse la carte d'import d'index.html périmée,
    // que tests/module-empreintes.test.js refuse (branches sorties à tort le 23/12/2026) ; rien à refaire : aucun commit
    const v = await A.version(copie, { forcer: e.type === 'lot', rebase, titre: e.titre, ver: e.ver, sortie: slog });
    if (!v.ok) return fin('sorti', 'numéro de version');
    say(`${nom} : npm run check…`);
    const sortieCheck = join(f.logs, `check-${nom}.log`);
    writeFileSync(sortieCheck, '');
    if (!(await A.check(copie, sortieCheck))) return fin('sorti', `npm run check ROUGE (voir logs/${basename(sortieCheck)})`, echecsNode(lire(sortieCheck)));
    const sha = await A.tete(copie);
    say(`${nom} : ${court(sha)} sur ${branche} ; version 0.${v.numero}`);

    const etat = lireEtat(f);
    const cf = await checkFullAvecRejeu({ e, nom, recit, copie, sha, A, say, f, etat, plafond, slog });
    if (cf.plafond) return fin('plafond');
    if (!cf.ok) return fin('sorti', cf.raison, cf.echecs);
    const tl = await testsLongs({ e: etapeTests, nom, copie, A, say, f, slog });
    if (!tl.ok) return fin('sorti', `tests longs rouges : ${tl.raison}`, tl.echecs);
    const fu = await fusionner({ copie, branche, sha, nom, A, say, slog, pauses: pausesFusion });
    if (!fu.ok) return fin('sorti', `npm run fusion refusée${fu.message ? ` (${fu.message})` : ''}`);
    say(`FUSIONNÉ ${nom} : version 0.${v.numero}, check:full ${Math.round((cf.secondes ?? 0) / 60)} min, main = ${court(sha)}`);
    // Note de sprint (US-109) : une ligne par fusion, hors du dépôt ; une erreur ici ne défait pas la fusion
    try {
        // (récit : US-xxx du nom de la branche, sinon « — »)
        const r = noterFusionSprint(dossier, { date: maintenant(), branche, recit: idRecitBranche(branche), numero: v.numero, secondes: cf.secondes });
        say(`${nom} : fusion notée pour le sprint ${r.sprint} (sprints/${basename(r.fichier)})`);
    } catch (err) { say(`${nom} : fusion non notée pour la note de sprint (${err.message})`); }
    return { nom, recit, statut: 'fusionné', sha, numero: v.numero, echecs: [] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Fusions groupées (US-188)

// Empile les étapes données (composerPile), vérifie et fusionne le commit du haut. Chaque ligne finit dans fait.txt
// (fusionnée) ou dans seules.txt (à reprendre seule : executerEtape, règles inchangées, rouges comptés) ; rend les
// résultats des branches fusionnées.
export async function executerPile(etapes, { dossier, chantiers, actions: A, say, maintenant = () => new Date(), pausesFusion }) {
    const f = fichiers(dossier);
    const nomPile = `pile-${etapes.map(recitDe).join('-')}`;
    const slog = join(f.logs, `${nomPile}.log`);
    const pile = join(chantiers, COPIE_PILE);
    const aPart = (e) => appendFileSync(f.seules, `${e.ligne}\n`);
    const retirer = (e, raison, echecs = []) => {
        aPart(e);
        say(`${e.nom} : retiré de la pile (${raison}${echecs.length ? ` ; échecs : ${echecs.join(' ; ')}` : ''}) ; repris seul à son tour`);
    };
    const abandonner = (reste, raison, echecs = []) => {
        reste.forEach(aPart);
        say(`PILE ABANDONNÉE (${reste.map((e) => e.nom).join(', ')}) : ${raison}${echecs.length ? ` ; échecs : ${echecs.join(' ; ')}` : ''} ; `
            + 'reprise branche par branche, rien compté contre les récits');
        return [];
    };
    say(`=== pile de ${etapes.length} branches : ${etapes.map((e) => e.nom).join(', ')} (fusions groupées, US-188)`);

    // Contrôles des copies, avant de créer la pile
    const candidats = [];
    for (const e of etapes) {
        const copie = resolve(chantiers, e.copie);
        if (!(await A.copieExiste(copie))) { retirer(e, `copie introuvable (${copie})`); continue; }
        if (!(await A.propre(copie))) { retirer(e, 'copie de travail modifiée'); continue; }
        candidats.push({ e, copie });
    }
    const etapesDe = (liste) => liste.map((m) => m.e);
    if (candidats.length < 2) return abandonner(etapesDe(candidats), 'moins de deux branches à empiler');
    try { await A.fetch(candidats[0].copie); } catch { return abandonner(etapesDe(candidats), 'fetch impossible'); }
    const prete = await A.preparerPile(pile, candidats[0].copie, slog);
    if (!prete.ok) return abandonner(etapesDe(candidats), prete.raison);

    // Empilage : chaque branche rebasée sur le haut de la pile, avec les contrôles d'une étape seule
    const membres = [];
    let sommet = await A.tete(pile);
    for (const [i, { e, copie }] of candidats.entries()) {
        const nom = e.nom;
        const branche = await A.branche(copie);
        const tete = await A.tete(copie);
        const refus = await (async () => {
            // (main ou commit détaché : npm run fusion les refuse pour une étape seule)
            if (branche === 'main' || branche === 'HEAD') return { raison: `copie sur ${branche}, pas sur une branche de chantier` };
            const ci = await A.statutCi(tete);
            say(`${nom} : intégration continue sur ${court(tete)} : ${ci.etat}`);
            if (ci.etat === 'rouge') return { raison: `intégration continue rouge sur ${court(tete)}`, echecs: ci.details ? ci.details.split(' ; ') : [] };
            const place = await A.placerPile(pile, tete, slog);
            if (!place.ok) return { raison: place.raison };
            const deja = await dejaFusionne(f, pile, branche, sommet, A);
            if (deja.raison) return { raison: deja.raison };
            const r = await A.rebase(pile, slog, sommet, deja.depuis);
            if (!r.ok) return { raison: `rebase sur la pile impossible${r.raison ? ` (${r.raison})` : ''}` };
            const crit = criteresRecit(await A.backlog(pile), branche);
            if (!crit.ok) return { raison: `critères du récit refusés : ${crit.raison}` };
            say(`${nom} : critères du récit : ${crit.raison}`);
            let touches = null;
            try { touches = await A.fichiersRecit(pile, sommet); } catch { /* dans le doute, test:images */ }
            const images = decisionImages(e.extras, touches);
            say(`${nom} : ${images.note}`);
            if (!(await A.deps(pile, slog))) return { raison: 'npm ci en échec' };
            const v = await A.version(pile, { rebase: r.rebase, titre: e.titre, ver: e.ver, sortie: slog });
            if (!v.ok) return { raison: 'numéro de version' };
            say(`${nom} : npm run check sur la pile…`);
            const sortieCheck = join(f.logs, `check-pile-${nom}.log`);
            writeFileSync(sortieCheck, '');
            if (!(await A.check(pile, sortieCheck))) return { raison: `npm run check ROUGE (voir logs/${basename(sortieCheck)})`, echecs: echecsNode(lire(sortieCheck)) };
            const sha = await A.tete(pile);
            membres.push({ e, nom, recit: recitDe(e), ligne: e.ligne, copie, branche, tete, sha, numero: v.numero, extras: images.extras });
            say(`${nom} : empilé, ${court(sha)} ; version 0.${v.numero}`);
            return null;
        })();
        if (!refus) { sommet = membres.at(-1).sha; continue; }
        retirer(e, refus.raison, refus.echecs);
        const place = await A.placerPile(pile, sommet, slog);
        if (!place.ok) return abandonner([...etapesDe(membres), ...etapesDe(candidats.slice(i + 1))], place.raison);
    }
    if (membres.length < 2) return abandonner(etapesDe(membres), 'moins de deux branches empilées');
    // (un membre retiré qui changeait package-lock.json a laissé ses paquets : node_modules remis à ceux du commit du haut)
    if (!(await A.deps(pile, slog))) return abandonner(etapesDe(membres), 'npm ci en échec sur le commit du haut');

    // Vérification et fusion du commit du haut
    const sortie = join(f.logs, `check-full-${nomPile}.log`);
    writeFileSync(sortie, '');
    say(`${nomPile} : check:full de la pile (${membres.map((m) => m.nom).join(', ')}) sur ${court(sommet)}…`);
    await A.checkFull(pile, sortie);
    const rec = await A.releve(pile, sommet);
    if (!rec?.ok) {
        const texte = lire(sortie);
        const node = echecsNode(texte);
        return abandonner(etapesDe(membres), `check:full ROUGE sur ${court(sommet)} (voir logs/${basename(sortie)})`, node.length ? node : echecsPlaywright(texte).map((x) => x.cle));
    }
    const minutes = Math.round((rec.seconds ?? 0) / 60);
    say(`${nomPile} : check:full VERT (${minutes} min)`);
    const tl = await testsLongs({ e: { extras: [...new Set(membres.flatMap((m) => m.extras))] }, nom: nomPile, copie: pile, A, say, f, slog });
    if (!tl.ok) return abandonner(etapesDe(membres), `tests longs rouges : ${tl.raison}`, tl.echecs);
    // Fusion écrite avant d'être lancée : un train arrêté ici la reprend (reprendreFusion)
    const fusion = { nomPile, pile, sommet, secondes: rec.seconds, taille: membres.length,
        membres: membres.map(({ nom, recit, ligne, copie, branche, tete, sha, numero }) => ({ nom, recit, ligne, copie, branche, tete, sha, numero })) };
    ecrireJson(f.pileFusion, fusion);
    return (await reprendreFusion({ dossier, actions: A, say, maintenant, pausesFusion })).resultats;
}

// Fusion d'une pile vérifiée (pile-fusion.json) : tout de suite, ou reprise au tour suivant après un arrêt du train ou une
// panne de réseau. Commit déjà dans origin/main : il ne reste qu'à l'écrire. Sinon npm run fusion du même commit (le verrou
// relit son relevé). Refusée : branches reprises une par une. Panne après l'avance de main locale : attente (rien d'autre ne
// peut être fusionné avant ce push), de même tant que le réseau est coupé avant elle. Rend { resultats, attente }.
async function reprendreFusion({ dossier, actions: A, say, maintenant, pausesFusion }) {
    const f = fichiers(dossier);
    const p = lireJson(f.pileFusion);
    if (!p.sommet) { if (existsSync(f.pileFusion)) unlinkSync(f.pileFusion); return { resultats: [], attente: false }; }
    const slog = join(f.logs, `${p.nomPile}.log`);
    const joignable = async () => { try { await A.fetch(p.pile); return true; } catch { return false; } };
    await joignable();
    if (!(await A.contient(p.pile, 'origin/main', p.sommet))) {
        const fu = await fusionner({ copie: p.pile, branche: BRANCHE_PILE, sha: p.sommet, nom: p.nomPile, A, say, slog, pauses: pausesFusion });
        if (!fu.ok) {
            const avancee = fu.panne && await A.contient(p.pile, 'main', p.sommet);
            const reseau = !fu.panne || await joignable();
            // Réseau coupé avant l'avance de main : la pile verte est gardée, comme après
            if (avancee || !reseau) {
                say(`${p.nomPile} : ${court(p.sommet)} ${avancee ? 'fusionné dans main, pas encore poussé' : 'vérifié, pas encore fusionné'} (${fu.message}) ; retenté avant toute autre branche`);
                // Origin répond et le push échoue encore : pas une coupure (authentification, droits), l'attente ne suffira pas
                p.refus = reseau ? (p.refus ?? 0) + 1 : 0;
                if (p.refus >= 2) say(`=== ALERTE : ${p.nomPile} : push refusé ${p.refus} fois alors qu'origin répond (authentification ?), voir logs/${basename(slog)} ; la file attend`);
                ecrireJson(f.pileFusion, p);
                return { resultats: [], attente: true };
            }
            appendFileSync(f.seules, p.membres.map((m) => `${m.ligne}\n`).join(''));
            unlinkSync(f.pileFusion);
            say(`PILE ABANDONNÉE (${p.membres.map((m) => m.nom).join(', ')}) : npm run fusion refusée${fu.message ? ` (${fu.message})` : ''} ; `
                + 'reprise branche par branche, rien compté contre les récits');
            return { resultats: [], attente: false };
        }
    }
    const faites = new Set(lignes(lire(f.fait)));
    appendFileSync(f.fait, p.membres.filter((m) => !faites.has(m.ligne)).map((m) => `${m.ligne}\n`).join(''));

    const date = maintenant();
    const minutes = Math.round((p.secondes ?? 0) / 60);
    const res = [];
    while (p.membres.length) {
        const m = p.membres[0];
        say(`FUSIONNÉ ${m.nom} : version 0.${m.numero}, check:full ${minutes} min (commun à la pile de ${p.taille}), main = ${court(p.sommet)}`);
        // (une erreur ici ne défait pas la fusion)
        try {
            const r = noterFusionSprint(dossier, { date, branche: m.branche, recit: idRecitBranche(m.branche), numero: m.numero, secondes: p.secondes, pile: p.taille });
            say(`${m.nom} : fusion notée pour le sprint ${r.sprint} (sprints/${basename(r.fichier)})`);
        } catch (err) { say(`${m.nom} : fusion non notée pour la note de sprint (${err.message})`); }
        let recalee = false;
        try { recalee = await A.recaler(m.copie, m.branche, m.tete, m.sha, slog); } catch { /* laissée où elle est */ }
        say(recalee ? `${m.nom} : ${m.branche} avancée de ${court(m.tete)} à ${court(m.sha)}, son commit fusionné`
            : `${m.nom} : ${m.branche} laissée où elle est (changée depuis l'empilage de ${court(m.tete)}) : ce qui y a été ajouté n'est pas dans main, `
                + 'et sera seul rejoué à sa prochaine étape');
        // Ancienne tête et tête fusionnée gardées tant que la branche n'est pas recalée (dejaFusionne)
        const recalages = lireJson(f.recalages);
        delete recalages[m.branche];
        if (!recalee) recalages[m.branche] = { ancienne: m.tete, fusionnee: m.sha };
        ecrireJson(f.recalages, recalages);
        res.push({ nom: m.nom, recit: m.recit, statut: 'fusionné', sha: m.sha, numero: m.numero, echecs: [], pile: p.taille });
        p.membres.shift();
        ecrireJson(f.pileFusion, p);
    }
    unlinkSync(f.pileFusion);
    return { resultats: res, attente: false };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rebase à blanc (US-187, méthode 2)

// Fichiers en conflit qui arrêteraient le rebase du train (mêmes règles que A.rebase : fichiers régénérés, lignes
// générées d'index.html, insertion pure dans un .md résolus seuls ; tout autre conflit bloque). Rend { bloquants, resolus }
// (resolus : contenu résolu de chaque autre fichier en conflit, pour A.resoudreArbre)
async function trierConflits(m, copie, A) {
    const bloquants = [], resolus = {};
    for (const [chemin, etages] of Object.entries(m.conflits)) {
        if (GENERES.includes(chemin)) {
            if (etages[3]) resolus[chemin] = { oid: etages[3] };
            continue;
        }
        if (chemin === 'index.html') {
            const brut = await A.contenu(copie, `${m.tree}:index.html`);
            const texte = brut === null ? null : resolveGeneratedConflicts(brut);
            if (texte !== null) { resolus[chemin] = { texte }; continue; }
        } else if (chemin.endsWith('.md') && etages[1] && etages[2] && etages[3]) {
            const [base, ours, theirs] = await Promise.all([1, 2, 3].map((k) => A.contenu(copie, etages[k])));
            const texte = base !== null && ours !== null && theirs !== null ? insertionPure(base, ours, theirs) : null;
            if (texte !== null) { resolus[chemin] = { texte }; continue; }
        }
        bloquants.push(chemin);
    }
    // (conflit annoncé par git sans fichier nommé : bloquant aussi)
    if (!m.propre && !Object.keys(m.conflits).length) bloquants.push('(conflit sans fichier nommé)');
    return { bloquants: bloquants.sort(), resolus };
}

// Simule l'intégration de la branche de l'étape e sur origin/main, puis après chaque branche qui la précède dans la file
// (precedentes, dans l'ordre ; une précédente en conflit bloquant sortirait du train : elle n'est pas comptée). Écrit
// chaque nouveau conflit bloquant dans chaine.log (« conflit prévu »), sans toucher aucune copie ni branche ; rend
// { statut: 'propre' | 'conflit' | 'erreur' | 'non simulé', conflits: [{ apres, fichiers }] }
export async function rebaseABlanc(e, precedentes, { chantiers, actions: A, say }) {
    if (e.type !== 'branche' || !e.copie || !A.mergeTree) return { statut: 'non simulé', conflits: [] };
    const copie = resolve(chantiers, e.copie);
    if (!(await A.copieExiste(copie))) return { statut: 'non simulé', conflits: [] };
    const tete = await A.tete(copie);
    // États successifs de main : origin/main, puis origin/main + chaque branche d'avant (commits simulés, objets seuls)
    const etats = [{ apres: null, rev: 'origin/main' }];
    for (const p of precedentes) {
        if (p.type !== 'branche' || !p.copie || p.copie === e.copie) continue;
        const cp = resolve(chantiers, p.copie);
        if (!(await A.copieExiste(cp))) continue;
        const tp = await A.tete(cp);
        const dernier = etats.at(-1).rev;
        const m = await A.mergeTree(copie, dernier, tp);
        if (!m.ok) continue;
        const { bloquants, resolus } = await trierConflits(m, copie, A);
        if (bloquants.length) continue;
        // (US-188 : sans cela, les marqueurs laissés dans index.html annonçaient un faux conflit à toutes les suivantes)
        const tree = Object.keys(resolus).length ? await A.resoudreArbre(copie, m.tree, resolus) : m.tree;
        etats.push({ apres: p.nom, rev: await A.commitTree(copie, tree, [dernier, tp]) });
    }
    const vus = new Set();
    const conflits = [];
    for (const etat of etats) {
        const m = await A.mergeTree(copie, etat.rev, tete);
        if (!m.ok) {
            say(`${e.nom} : rebase à blanc impossible (${m.erreur})`);
            return { statut: 'erreur', conflits };
        }
        const nouveaux = (await trierConflits(m, copie, A)).bloquants.filter((c) => !vus.has(c));
        if (!nouveaux.length) continue;
        for (const c of nouveaux) vus.add(c);
        conflits.push({ apres: etat.apres, fichiers: nouveaux });
        say(`${e.nom} : conflit prévu ${etat.apres ? `après ${etat.apres} (avant elle dans la file)` : 'au rebase sur origin/main'}, sur ${nouveaux.join(', ')} `
            + '(rebase à blanc ; la branche reste dans la file)');
    }
    if (!conflits.length) {
        const n = etats.length - 1;
        say(`${e.nom} : rebase à blanc sans conflit (origin/main${n ? ` et ${n} branche${n > 1 ? 's' : ''} avant elle dans la file` : ''})`);
    }
    return { statut: conflits.length ? 'conflit' : 'propre', conflits };
}

// ---------------------------------------------------------------------------------------------------------------------
// Boucle du train

function fichiers(dossier) {
    return { file: join(dossier, 'file.txt'), fait: join(dossier, 'fait.txt'), saute: join(dossier, 'saute.txt'), seules: join(dossier, 'seules.txt'),
        pileFusion: join(dossier, 'pile-fusion.json'), recalages: join(dossier, 'recalages.json'), log: join(dossier, 'chaine.log'),
        logs: join(dossier, 'logs'), rouges: join(dossier, 'rouges.json'), instables: join(dossier, 'instables.txt'),
        rapports: join(dossier, 'rapports'), referenceImages: join(dossier, 'reference-images.txt'), verrou: join(dossier, 'train.verrou'),
        sprints: join(dossier, 'sprints') };
}
function lireJson(fichier) {
    try { return JSON.parse(lire(fichier) || '{}'); } catch { return {}; }
}
const lireEtat = (f) => lireJson(f.rouges);
const vivant = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Un seul train à la fois sur un dossier (fichier train.verrou : pid) ; verrou d'un processus mort repris
function prendreVerrou(f) {
    for (let essai = 0; essai < 2; essai++) {
        try { writeFileSync(f.verrou, String(process.pid), { flag: 'wx' }); return () => { try { unlinkSync(f.verrou); } catch { /* déjà rendu */ } }; } catch {
            const pid = Number(lire(f.verrou).trim());
            if (pid && pid !== process.pid && vivant(pid)) throw new Error(`un train tourne déjà sur ce dossier (pid ${pid}, ${f.verrou})`);
            try { unlinkSync(f.verrou); } catch { /* repris par un autre */ }
        }
    }
    throw new Error(`verrou du train impossible à prendre (${f.verrou})`);
}

export async function lancerTrain({ dossier, chantiers, actions, uneFois = false, attenteMs = 120_000, log = console.log, plafond = PLAFOND,
    maintenant = () => new Date(), pausesFusion }) {
    const f = fichiers(dossier);
    mkdirSync(f.logs, { recursive: true });
    for (const x of [f.file, f.fait, f.saute]) if (!existsSync(x)) writeFileSync(x, '');
    const say = (t) => { const l = `[${horodatage()}] ${t}`; appendFileSync(f.log, `${l}\n`); log(l); };
    const rendre = prendreVerrou(f);
    const resultats = [];
    // (US-187 : empreinte du code au démarrage ; lignes de la file déjà rebasées à blanc par ce processus)
    const codeDepart = actions.empreinteCode ? await actions.empreinteCode() : null;
    const verifiees = new Set();
    let groupes = null;
    try {
        say(`=== train démarré (pid ${process.pid}, dossier ${dossier})`);
        for (;;) {
            // Entre deux branches seulement : code du train changé depuis le démarrage (après la mise à jour de sa
            // copie) : verrou rendu (finally), sortie avec CODE_RELANCE pour tools/train-boucle.mjs
            if (codeDepart) {
                const maj = actions.majCode ? await actions.majCode() : null;
                if (maj) say(maj);
                const fichiers = changementsCode(codeDepart, await actions.empreinteCode());
                if (fichiers.length) {
                    say(`=== code du train changé depuis son démarrage (${fichiers.join(', ')}) : relance avec le code neuf`);
                    resultats.relancer = { fichiers };
                    break;
                }
            }
            // Fusion d'une pile laissée en plan (train arrêté, réseau coupé) : finie avant toute autre étape
            if (existsSync(f.pileFusion)) {
                const r = await reprendreFusion({ dossier, actions, say, maintenant, pausesFusion });
                resultats.push(...r.resultats);
                if (r.attente) {
                    if (uneFois) { say('=== push de la pile en attente du réseau, train arrêté (--une-fois)'); break; }
                    await attendre(attenteMs);
                    continue;
                }
            }
            const texteFile = lire(f.file);
            const faites = lignes(lire(f.fait));
            // Rebase à blanc de chaque ligne nouvelle, dès son entrée dans la file (une erreur ici n'arrête pas le train)
            const attente = etapesEnAttente(texteFile, faites);
            for (const [k, e] of attente.entries()) {
                if (verifiees.has(e.ligne)) continue;
                verifiees.add(e.ligne);
                try { await rebaseABlanc(e, attente.slice(0, k), { chantiers, actions, say }); } catch (err) { say(`${e.nom} : rebase à blanc impossible (${err.message})`); }
            }
            // Fusions groupées (US-188) ; chaque ligne d'une pile finit faite ou à reprendre seule : jamais deux fois la même pile
            const { taille, illisible } = actions.preparerPile ? reglageGroupes(texteFile) : { taille: 0, illisible: null };
            const reglage = illisible ? `LIGNE ILLISIBLE « ${illisible} » (attendu : groupes non, 2, 3 ou oui) : fusions groupées éteintes tant qu'elle est là`
                : `fusions groupées : ${taille ? `${taille} branches au plus par pile (ligne « groupes non » de la file : éteintes)` : 'éteintes (ligne « groupes » de la file)'}`;
            if (actions.preparerPile && reglage !== groupes) say(reglage);
            groupes = reglage;
            const pile = composerPile(attente, { max: taille, seules: lignes(lire(f.seules)), rouges: (recit) => rougesComptes(lireEtat(f), recit) });
            if (pile.length) {
                try { resultats.push(...await executerPile(pile, { dossier, chantiers, actions, say, maintenant, pausesFusion })); } catch (err) {
                    // (erreur après le lancement de la fusion : pile-fusion.json la reprend au tour suivant)
                    if (existsSync(f.pileFusion)) { say(`fusion de la pile interrompue (${err.message}) : reprise`); await attendre(uneFois ? 0 : 5000); continue; }
                    say(`PILE ABANDONNÉE (${pile.map((e) => e.nom).join(', ')}) : erreur du train (${err.message}) ; reprise branche par branche`);
                    appendFileSync(f.seules, pile.map((e) => `${e.ligne}\n`).join(''));
                }
                continue;
            }
            const p = prochaineEtape(texteFile, faites);
            if (p?.fin) { say('=== FIN du train (ligne FIN de la file)'); break; }
            if (!p) {
                if (uneFois) { say('=== file faite, train arrêté (--une-fois)'); break; }
                await new Promise((r) => setTimeout(r, attenteMs));
                continue;
            }
            let r;
            try {
                r = await executerEtape(p.etape, { dossier, chantiers, actions, say, plafond, maintenant, pausesFusion });
            } catch (err) {
                say(`SORTI ${p.etape.nom} : erreur du train (${err.message})`);
                appendFileSync(f.saute, `${p.etape.nom}\n`);
                r = { nom: p.etape.nom, recit: recitDe(p.etape), statut: 'sorti', raison: `erreur du train : ${err.message}`, echecs: [] };
            }
            resultats.push(r);
            appendFileSync(f.fait, `${p.etape.ligne}\n`);
        }
    } finally { rendre(); }
    return resultats;
}

// Processus de l'ancienne chaîne (bash chaine.sh) encore en marche : pids (le train ne doit pas tourner en même temps
// sur la même file : deux rebase dans la même copie)
// (motif [c]haine.sh : la commande de recherche contient le motif sans contenir « chaine.sh », elle ne se trouve pas
// elle-même ; avec « chaine.sh » en clair, PowerShell ou sh -c se trouvaient toujours : train refusé à tort, 16/12/2026)
export function chaineShEnMarche() {
    try {
        const commande = process.platform === 'win32'
            ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
                "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '[c]haine\\.sh' } | ForEach-Object { $_.ProcessId }"]]
            : ['sh', ['-c', "pgrep -f '[c]haine[.]sh' || true"]];
        const out = execFileSync(commande[0], commande[1], { encoding: 'utf8', windowsHide: true, timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] });
        return lignes(out).map(Number).filter((pid) => pid && pid !== process.pid);
    } catch {
        return [];
    }
}

// État du train (sans rien lancer)
export function etatTrain(dossier, { chaine = chaineShEnMarche() } = {}) {
    const f = fichiers(dossier);
    const p = prochaineEtape(lire(f.file), lignes(lire(f.fait)));
    const etat = lireEtat(f);
    const groupes = reglageGroupes(lire(f.file));
    const pid = Number(lire(f.verrou).trim());
    const derniere = lignes(lire(f.log)).at(-1) ?? 'aucune';
    const sortie = [`Dossier du train : ${dossier}`,
        `Train en marche : ${pid && vivant(pid) ? `oui (pid ${pid})` : 'non'}`,
        `Ancienne chaîne (chaine.sh) en marche : ${chaine.length ? `oui (pid ${chaine.join(', ')})` : 'non'}`,
        `Dernière ligne de chaine.log : ${derniere}`,
        `Prochaine étape : ${p?.fin ? 'FIN' : p ? p.etape.ligne : 'aucune (file faite)'}`,
        `Fusions groupées : ${groupes.illisible ? `ligne illisible « ${groupes.illisible} », éteintes` : groupes.taille ? `${groupes.taille} branches au plus par pile` : 'éteintes'}`,
        `Sortis du train (saute.txt) : ${lignes(lire(f.saute)).slice(-10).join(', ') || 'aucun'}`, 'Rouges par récit :'];
    for (const [recit, essais] of Object.entries(etat)) {
        if (recit.includes('#remis-')) continue;
        sortie.push(`- ${recit} : ${rougesComptes(etat, recit)}/${PLAFOND} comptés, ${essais.filter((x) => x.instable).length} instable(s)`);
    }
    return sortie.join('\n');
}

// Note de sprint (US-109) : ajoute la ligne d'une fusion à sprints/sprint-N-fusions.md du dossier du train (en-tête
// écrit à la première fusion du sprint) ; rend { sprint, fichier }
export function noterFusionSprint(dossier, fusion) {
    const sprint = numeroSprint(fusion.date);
    const f = fichiers(dossier);
    mkdirSync(f.sprints, { recursive: true });
    const fichier = join(f.sprints, `sprint-${sprint}-fusions.md`);
    if (!existsSync(fichier)) writeFileSync(fichier, enteteFusionsSprint(sprint));
    appendFileSync(fichier, `${ligneFusionSprint(fusion)}\n`);
    return { sprint, fichier };
}

// Clôture du sprint n (US-109) : recopie sprints/sprint-n-fusions.md dans la section « Fusions (ajoutées par le train) »
// de docs/sprints/sprint-n.md de la copie donnée, qui doit être sur une branche (jamais main : elle reste propre, la
// note passe par le train comme le reste). Rend { ok, message }.
export function reporterSprint(dossier, copie, n) {
    if (!Number.isInteger(n) || n < 1) return { ok: false, message: `numéro de sprint invalide (${n})` };
    const git = (...a) => execFileSync('git', a, { cwd: copie, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const branche = git('rev-parse', '--abbrev-ref', 'HEAD');
    if (branche === 'main') return { ok: false, message: 'copie sur main : reporter les fusions sur une branche (main reste propre)' };
    const source = join(fichiers(dossier).sprints, `sprint-${n}-fusions.md`);
    if (!existsSync(source)) return { ok: false, message: `aucune fusion notée pour le sprint ${n} (${source})` };
    const cible = join(git('rev-parse', '--show-toplevel'), 'docs', 'sprints', `sprint-${n}.md`);
    if (!existsSync(cible)) return { ok: false, message: `note du sprint absente (${cible})` };
    const r = reporterFusions(lire(cible), lire(source));
    if (!r) return { ok: false, message: `section « Fusions (ajoutées par le train) » sans ses marques dans ${cible}` };
    if (r.ajoutees) writeFileSync(cible, r.note);
    return { ok: true, message: `${r.ajoutees} fusion(s) reportée(s) dans docs/sprints/sprint-${n}.md (branche ${branche})` };
}

// Remet à zéro le compte d'un récit (après accord de Milan) : ses essais sont gardés sous une autre clé
export function remettre(dossier, recit) {
    const f = fichiers(dossier);
    const etat = lireEtat(f);
    if (!etat[recit]) return false;
    etat[`${recit}#remis-${new Date().toISOString()}`] = etat[recit];
    delete etat[recit];
    ecrireJson(f.rouges, etat);
    return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const { dossier, chantiers } = dossiersParDefaut(racineDepot());
    if (args.includes('--etat')) console.log(etatTrain(dossier));
    else if (args.includes('--reporter-sprint')) {
        const r = reporterSprint(dossier, process.cwd(), Number(args[args.indexOf('--reporter-sprint') + 1]));
        console.log(`[train] ${r.message}`);
        process.exitCode = r.ok ? 0 : 1;
    }
    else if (args.includes('--remettre')) {
        const recit = args[args.indexOf('--remettre') + 1];
        const ok = recit && remettre(dossier, recit);
        console.log(ok ? `[train] compte de ${recit} remis à zéro` : `[train] aucun rouge enregistré pour ${recit ?? '(récit manquant)'}`);
        process.exitCode = ok ? 0 : 1;
    } else if (chaineShEnMarche().length) {
        console.error(`[train] l'ancienne chaîne (chaine.sh) tourne encore (pid ${chaineShEnMarche().join(', ')}) sur la même file : la laisser finir (ligne FIN) avant de lancer le train`);
        process.exitCode = 1;
    } else {
        try {
            const res = await lancerTrain({ dossier, chantiers, actions: actionsReelles({ dossier, majCode: true }), uneFois: args.includes('--une-fois') });
            // (US-187 : code changé ; verrou déjà rendu, tools/train-boucle.mjs relance avec le code neuf)
            if (res.relancer) process.exitCode = CODE_RELANCE;
        } catch (err) {
            console.error(`[train] ${err.message}`);
            process.exitCode = 1;
        }
    }
}
