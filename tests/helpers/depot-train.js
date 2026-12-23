// Dépôt jetable des tests du train de fusion (tests/train-depot, train-rebase, train-pile) : origin nu, main extraite dans
// « fusion », chantiers en git worktree. Un lancement de git coûte 30 ms au calme et 0,7 s sur un poste chargé (23/12/2026) :
// le dépôt modèle est créé une fois par fichier de test puis copié sans aucun processus, et les lectures sont groupées.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { regenerate } from '../../tools/asset-hashes.mjs';
import { actionsReelles } from '../../tools/train.mjs';
import { OFFICIAL_STEPS, writeRecord } from '../../tools/verrou.mjs';

// Backlog des branches factices (US-107 : le train y lit les critères du récit avant le check:full) : niveau E, critères écrits
export const BACKLOG = [300, 301, 302, 303, 304, 201, 202].map((n) => `### US-${n} — récit ${n}\n\n- Statut : À faire · Niveau : E\n- Critères d'acceptation :\n  - outil vérifié.\n`).join('\n');

export const SORTIE_ROUGE = [
    'Running 3 tests using 3 workers',
    '  1) [chromium] › tests\\e2e\\vol.spec.js:12:1 › décollage du Cessna ',
    '  2) [webkit-iphone] › tests\\e2e\\iphone.spec.js:30:5 › iPhone › parcours Campagne ',
    '  1) [chromium] › tests\\e2e\\vol.spec.js:12:1 › décollage du Cessna ',
    '  2 failed',
    '    [chromium] › tests\\e2e\\vol.spec.js:12:1 › décollage du Cessna ',
    '  1 passed (2.0m)',
].join('\n');

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const ecrire = (dir, fichiers) => {
    for (const [f, t] of Object.entries(fichiers)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), t); }
};
export const lire = (...chemin) => readFileSync(join(...chemin), 'utf8');

// Texte assez long pour que le contexte d'une insertion (120 caractères) reste intact
export const LONG = `${'texte du backlog '.repeat(12)}\n`;

const outil = (f) => lire(import.meta.dirname, '..', '..', 'tools', f).replace(/\r\n/g, '\n');
const CONFIG = (origin) => `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tlogallrefupdates = true\n\tautocrlf = false\n\thooksPath = .no-hooks\n`
    + `[user]\n\tname = Test\n\temail = test@example.invalid\n[gc]\n\tauto = 0\n`
    + `[remote "origin"]\n\turl = ${origin.replace(/\\/g, '/')}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`;

let modele = null;
function creerModele() {
    const root = mkdtempSync(join(tmpdir(), 'esme-train-modele-'));
    process.on('exit', () => rmSync(root, { recursive: true, force: true }));
    const origin = join(root, 'origin.git'), fusion = join(root, 'chantiers', 'fusion');
    execFileSync('git', ['init', '-q', '-b', 'main', fusion]);
    writeFileSync(join(fusion, '.git', 'config'), CONFIG(origin));
    ecrire(fusion, {
        // npm run check : empreintes à jour (tools/asset-hashes.mjs --verifier) ; test:e2e : rouge avec ROUGE=e2e
        'package.json': JSON.stringify({ private: true, type: 'module', scripts: { check: 'node tools/asset-hashes.mjs --verifier',
            'test:e2e': 'node -e "process.exit(process.env.ROUGE === \'e2e\' ? 1 : 0)"' } }),
        'tools/version.sh': outil('version.sh'), 'tools/asset-hashes.mjs': outil('asset-hashes.mjs'), 'tools/publication.mjs': outil('publication.mjs'),
        'docs/backlog.md': BACKLOG, 'notes.md': `${LONG}ligne 1\nligne 2\n`,
        'js/A.js': 'export const A = 1;\n', 'js/B.js': 'export const B = 1;\n', 'js/C.js': 'export const C = 1;\n', 'js/Version.js': 'export const VERSION = 1;\n',
        // (carte d'import loin de la version : une branche qui ne change qu'un module se rebase sans conflit)
        'index.html': `<html><head>\n<meta name="esme-version" content="0">\n${'<!-- écart -->\n'.repeat(8)}<script type="importmap">\n{\n  "imports": {\n    "three": "./lib/three.js"\n  }\n}\n</script>\n</head><body>texte</body></html>\n`,
    });
    regenerate(fusion);
    git(fusion, 'add', '.');
    git(fusion, 'commit', '-q', '-m', 'départ');
    execFileSync('git', ['clone', '-q', '--bare', fusion, origin], { stdio: 'ignore' });
    ecrire(fusion, { '.git/refs/remotes/origin/main': lire(fusion, '.git/refs/heads/main') });
    return root;
}

// Copie du modèle : { root, chantiers, fusion, dossier (du train), chantier(), avancerMain(), commit(), shas(), log(), … }
export async function depotTrain(nom, corps) {
    modele ??= creerModele();
    const root = mkdtempSync(join(tmpdir(), `esme-train-${nom}-`));
    try {
        cpSync(modele, root, { recursive: true });
        const origin = join(root, 'origin.git'), chantiers = join(root, 'chantiers'), fusion = join(chantiers, 'fusion'), dossier = join(chantiers, 'sorties', 'chaine');
        writeFileSync(join(fusion, '.git', 'config'), CONFIG(origin));
        mkdirSync(dossier, { recursive: true });
        // Numéro et empreintes comme tools/version.sh (n : commits, celui qu'on prépare compris), sans processus
        const versionner = (dir, n) => { ecrire(dir, { 'js/Version.js': `export const VERSION = ${n};\n` }); regenerate(dir); };
        const commit = (dir, message) => { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', message); };
        return await corps({
            root, origin, chantiers, fusion, dossier, commit, versionner,
            // version : numéro à écrire dans le commit (null : commit sans numéro)
            chantier: (n, fichiers, version = null) => {
                const dir = join(chantiers, n);
                git(fusion, 'worktree', 'add', '-q', '-b', `chantier/${n}`, dir, 'main');
                ecrire(dir, fichiers);
                if (version) versionner(dir, version);
                commit(dir, n);
                return dir;
            },
            avancerMain: (fichiers, version = null) => {
                ecrire(fusion, fichiers);
                if (version) versionner(fusion, version);
                commit(fusion, 'main avance');
                git(fusion, 'push', '-q', 'origin', 'main');
            },
            // Têtes en une seule lecture (références communes à toutes les copies) ; origin : la vraie, dans le dépôt nu
            shas: (...refs) => git(fusion, 'rev-parse', ...refs).split('\n'),
            teteOrigin: () => git(origin, 'rev-parse', 'main'),
            log: () => lire(dossier, 'chaine.log'),
            file: (...lignes) => writeFileSync(join(dossier, 'file.txt'), `${lignes.join('\n')}\n`),
        });
    } finally { rmSync(root, { recursive: true, force: true }); }
}

// Relevé de check:full du commit extrait dans la copie, écrit par tools/verrou.mjs (celui que relit le vrai verrou de fusion)
export function releverCheckFull(copie, { ok = true, secondes = 60 } = {}) {
    writeRecord(copie, { commit: git(copie, 'rev-parse', 'HEAD'), steps: OFFICIAL_STEPS, args: [], clean: true, ok, date: new Date().toISOString(), seconds: secondes });
}

// sh de Git pour Windows ajouté au PATH pendant f (absent hors de Git Bash) : tools/version.sh
export async function avecSh(f) {
    const avant = process.env.PATH;
    if (process.platform === 'win32') process.env.PATH = `${resolve(git(tmpdir(), '--exec-path'), '..', '..', '..', 'bin')};${avant}`;
    try { return await f(); } finally { process.env.PATH = avant; }
}

// Actions réelles du train, sans relance sur son code neuf (US-187) : un fichier de tools/ modifié pendant les tests les
// arrêterait entre deux branches
export const actionsTest = (dossier) => ({ ...actionsReelles({ dossier }), empreinteCode: () => ({}) });
