// npm run train (US-008) : train de fusion des chantiers, repris de la chaîne qui vivait hors du dépôt
// (../ESME-SIMU-2-chantiers/sorties/chaine/chaine.sh, session unique du 11/12/2026), même file, même comportement.
// Une étape à la fois, dans l'ordre de la file : fetch, statut de l'intégration continue de la tête (rouge : la branche
// sort), rebase sur origin/main (ou cherry-pick des commits d'un lot), critères d'acceptation du récit dans
// docs/backlog.md de la copie (US-107 : refus = la branche sort, sans check:full ni rouge compté), npm ci si
// package-lock.json a changé, npm run check,
// numéro de version (tools/version.sh, commit), npm run check:full (verrou GPU pris par check-full.mjs), tests longs
// demandés (extras), puis npm run fusion (tools/fusion.mjs : refuse tout commit sans relevé check:full vert à lui).
// Rouge de check:full : les tests en échec sont rejoués seuls ; s'ils passent tous, ils sont rejoués sur la copie de main
// (comparaison) et check:full est relancé une seule fois ; sinon la branche sort du train avec la liste de ses échecs
// (chaine.log, saute.txt). Chaque check:full rouge compte pour son récit (US-xxx du titre ou du nom), sauf tests instables
// (verts rejoués seuls, rouges aussi sur main, hors des fichiers du récit : CLAUDE.md, « Méthode de travail ») : le train
// l'écrit (chaine.log, instables.txt) avec le récit de backlog à écrire. Au 3e rouge compté : récit arrêté, rapport à
// Milan dans rapports/<récit>.txt, toute nouvelle ligne du récit refusée sans check:full jusqu'à --remettre.
// Note de sprint (US-109) : chaque fusion ajoute une ligne à sprints/sprint-N-fusions.md du dossier du train (hors du
// dépôt : main reste propre, le train ne commite rien) ; --reporter-sprint N la recopie dans docs/sprints/sprint-N.md.
// Logique pure (file, décisions) : tools/train-decisions.mjs ; ici, les appels à git et npm (actionsReelles), que les
// tests remplacent (tests/train.test.js).
//
// Dossier du train (hors du dépôt) : ../<dépôt>-chantiers/sorties/chaine, ou ESME_TRAIN_DOSSIER ; copies (copie=<dossier>)
// relatives à ../<dépôt>-chantiers, ou ESME_CHANTIERS_DOSSIER. Fichiers : file.txt (une étape par ligne, relue à chaque
// tour, voir train-decisions.mjs lireLigne), fait.txt, saute.txt, chaine.log, logs/, rouges.json, instables.txt,
// rapports/, reference-images.txt, sprints/ (fusions par sprint, US-109), train.verrou (un seul train à la fois).
// Usage : npm run train [-- --une-fois] ; npm run train -- --etat ; npm run train -- --remettre US-xxx ;
// npm run train -- --reporter-sprint N (dans une copie sur une branche, jamais sur main : clôture du sprint N).
// ESME_TRAIN_REJEUX_MAIN : essais d'un test sur la copie de main (3 par défaut ; rouge une fois = « échoue sur main »).
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRecord } from './verrou.mjs';
import { statutCi, GENERES } from './chantiers.mjs';
import { resolveGeneratedConflicts, regenerate } from './asset-hashes.mjs';
import { mainWorktree } from './fusion.mjs';
import { e2eFiles, specsTouchees } from './test-touches.mjs';
import { PLAFOND, echecsNode, echecsPlaywright, insertionPure, jugerRouge, plafondAtteint, prochaineEtape, rapportPlafond,
    recitDe, rougesComptes, titresEchecs, titreVersion, criteresRecit, enteteFusionsSprint, idRecitBranche, ligneFusionSprint,
    numeroSprint, reporterFusions, numeroARefaire } from './train-decisions.mjs';

const COAUTEUR = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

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
const court = (sha) => String(sha ?? '').slice(0, 7);
const horodatage = (d = new Date()) => {
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

// ---------------------------------------------------------------------------------------------------------------------
// Appels à git et npm (remplacés par les tests)

export function actionsReelles({ dossier, rejeuxMain = Number(process.env.ESME_TRAIN_REJEUX_MAIN ?? 3) } = {}) {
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

    return {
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

        // Rebase sur origin/main ; conflits résolus seuls : fichiers régénérés (js/Version.js, js/AssetHashes.js), lignes
        // générées d'index.html (carte d'import et préchargements des modules, version : US-173, tools/asset-hashes.mjs
        // --resoudre ; empreintes refaites d'après les fichiers de l'étape) et insertion pure de la branche dans un .md ;
        // tout autre conflit : rebase abandonné
        rebase: (copie, sortie) => {
            if (essayer(() => git(copie, 'merge-base', '--is-ancestor', 'origin/main', 'HEAD'))) return { ok: true, rebase: false };
            gitLog(copie, sortie, 'rebase', 'origin/main');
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
        fichiersRecit: (copie) => lignes(git(copie, 'diff', '--name-only', 'origin/main...HEAD')),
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
            const motif = reste.join(' › ').split(' › ').at(-1).replace(/[[\]()*+?.^$|{}\\]/g, '\\$&');
            return lancer(copie, 'npx', ['playwright', 'test', '-c', 'playwright.images.config.js', 'tests/e2e/images-vol.spec.js',
                `--project=${projet}`, '-g', motif], sortie) === 0;
        }),
        referenceImages: (copie, sortie) => { lancer(copie, 'npm', ['run', 'test:images'], sortie); return titresEchecs(lire(sortie)); },
        fusion: (copie, branche, sortie) => (lancer(copie, 'npm', ['run', 'fusion', '--', branche], sortie) === 0
            ? { ok: true } : { ok: false, message: `voir logs/${basename(sortie)}` }),
        dossier,
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Déroulé d'une étape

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
        writeFileSync(f.rouges, JSON.stringify(etat, null, 2));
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
            const reference = new Set(lignes(lire(f.referenceImages)));
            const nouveaux = titresEchecs(texte).filter((t) => !reference.has(t));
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

export async function executerEtape(e, { dossier, chantiers, actions: A, say, plafond = PLAFOND, maintenant = () => new Date() }) {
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
        const r = await A.rebase(copie, slog);
        if (!r.ok) return fin('sorti', `rebase sur origin/main impossible${r.raison ? ` (${r.raison})` : ''}`);
        rebase = r.rebase;
    }
    // Critères d'acceptation du récit (US-107), lus dans docs/backlog.md de la copie rebasée : un refus fait sortir la
    // branche sans check:full, sans compter comme un rouge
    const crit = criteresRecit(await A.backlog(copie), branche);
    if (!crit.ok) return fin('sorti', `critères du récit refusés : ${crit.raison}`);
    say(`${nom} : critères du récit : ${crit.raison}`);
    if (!(await A.deps(copie, slog))) return fin('sorti', 'npm ci en échec');
    say(`${nom} : npm run check…`);
    const sortieCheck = join(f.logs, `check-${nom}.log`);
    writeFileSync(sortieCheck, '');
    if (!(await A.check(copie, sortieCheck))) return fin('sorti', `npm run check ROUGE (voir logs/${basename(sortieCheck)})`, echecsNode(lire(sortieCheck)));
    const v = await A.version(copie, { forcer: e.type === 'lot', rebase, titre: e.titre, ver: e.ver, sortie: slog });
    if (!v.ok) return fin('sorti', 'numéro de version');
    const sha = await A.tete(copie);
    say(`${nom} : ${court(sha)} sur ${branche} ; version 0.${v.numero}`);

    const etat = lireEtat(f);
    const cf = await checkFullAvecRejeu({ e, nom, recit, copie, sha, A, say, f, etat, plafond, slog });
    if (cf.plafond) return fin('plafond');
    if (!cf.ok) return fin('sorti', cf.raison, cf.echecs);
    const tl = await testsLongs({ e, nom, copie, A, say, f, slog });
    if (!tl.ok) return fin('sorti', `tests longs rouges : ${tl.raison}`, tl.echecs);
    const fu = await A.fusion(copie, branche, slog);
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
// Boucle du train

function fichiers(dossier) {
    return { file: join(dossier, 'file.txt'), fait: join(dossier, 'fait.txt'), saute: join(dossier, 'saute.txt'), log: join(dossier, 'chaine.log'),
        logs: join(dossier, 'logs'), rouges: join(dossier, 'rouges.json'), instables: join(dossier, 'instables.txt'),
        rapports: join(dossier, 'rapports'), referenceImages: join(dossier, 'reference-images.txt'), verrou: join(dossier, 'train.verrou'),
        sprints: join(dossier, 'sprints') };
}
function lireEtat(f) {
    try { return JSON.parse(lire(f.rouges) || '{}'); } catch { return {}; }
}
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
    maintenant = () => new Date() }) {
    const f = fichiers(dossier);
    mkdirSync(f.logs, { recursive: true });
    for (const x of [f.file, f.fait, f.saute]) if (!existsSync(x)) writeFileSync(x, '');
    const say = (t) => { const l = `[${horodatage()}] ${t}`; appendFileSync(f.log, `${l}\n`); log(l); };
    const rendre = prendreVerrou(f);
    const resultats = [];
    try {
        say(`=== train démarré (pid ${process.pid}, dossier ${dossier})`);
        for (;;) {
            const p = prochaineEtape(lire(f.file), lignes(lire(f.fait)));
            if (p?.fin) { say('=== FIN du train (ligne FIN de la file)'); break; }
            if (!p) {
                if (uneFois) { say('=== file faite, train arrêté (--une-fois)'); break; }
                await new Promise((r) => setTimeout(r, attenteMs));
                continue;
            }
            let r;
            try {
                r = await executerEtape(p.etape, { dossier, chantiers, actions, say, plafond, maintenant });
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
    const pid = Number(lire(f.verrou).trim());
    const derniere = lignes(lire(f.log)).at(-1) ?? 'aucune';
    const sortie = [`Dossier du train : ${dossier}`,
        `Train en marche : ${pid && vivant(pid) ? `oui (pid ${pid})` : 'non'}`,
        `Ancienne chaîne (chaine.sh) en marche : ${chaine.length ? `oui (pid ${chaine.join(', ')})` : 'non'}`,
        `Dernière ligne de chaine.log : ${derniere}`,
        `Prochaine étape : ${p?.fin ? 'FIN' : p ? p.etape.ligne : 'aucune (file faite)'}`,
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
    writeFileSync(f.rouges, JSON.stringify(etat, null, 2));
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
            await lancerTrain({ dossier, chantiers, actions: actionsReelles({ dossier }), uneFois: args.includes('--une-fois') });
        } catch (err) {
            console.error(`[train] ${err.message}`);
            process.exitCode = 1;
        }
    }
}
