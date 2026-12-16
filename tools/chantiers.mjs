// npm run chantiers (US-008) : tableau des chantiers ouverts, calculé depuis git, pour ne jamais avoir plus de 3 récits
// ouverts (CLAUDE.md, « Méthode de travail ») ni deux chantiers sur les mêmes fichiers.
// Chantier ouvert : branche chantier/* qui a encore des commits à fusionner dans main (ni fusionnée, ni reprise commit
// pour commit par cherry-pick). Pour chacun : branche, récit (US-xxx tiré du nom), copie de travail (git worktree list)
// et si elle est modifiée, dernier commit, avance et retard sur main, statut de l'intégration continue (US-007, tâche
// « check » de .github/workflows/check.yml, lue sans jeton sur l'API publique de GitHub ; « inconnu » sans réponse),
// dernier relevé check:full du commit de tête (<.git commun>/esme-verifications, tools/verrou.mjs), fichiers touchés
// depuis la base commune avec main.
// Alertes : un même fichier touché par deux chantiers (js/Version.js et js/AssetHashes.js exceptés : régénérés à chaque
// fusion par tools/version.sh), plus de 3 chantiers ouverts (ceux au-delà, par ordre d'ouverture, sont nommés).
// Options : --sans-ci (aucun accès réseau), --json, --base=<ref> (main par défaut), --tous (branches fusionnées
// comprises), --tous-fichiers.
// Testé par tests/chantiers.test.js (dépôt jetable).
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRecord } from './verrou.mjs';

export const PLAFOND = 3;
export const GENERES = ['js/Version.js', 'js/AssetHashes.js'];
export const DEPOT_GITHUB = 'Milan2505/ESME-SIMU-2';
// Tâche de l'intégration continue (job « check » de .github/workflows/check.yml)
const TACHE_CI = 'check';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }).trim();
const lignes = (texte) => texte.split('\n').map((l) => l.trim()).filter(Boolean);

// Récit tiré du nom de la branche (chantier/US-005.10-lot8 -> US-005.10), null sans identifiant
export function recitDe(branche) {
    const m = /US-\d+(?:\.\d+)*/i.exec(branche ?? '');
    return m ? m[0].toUpperCase() : null;
}

// État de l'intégration continue d'après la réponse de GET /repos/<dépôt>/commits/<sha>/check-runs
export function etatCi(reponse) {
    const runs = (reponse?.check_runs ?? []).filter((r) => r.name === TACHE_CI);
    if (!runs.length) return 'absent';
    if (runs.some((r) => r.status !== 'completed')) return 'en cours';
    if (runs.some((r) => ['failure', 'timed_out', 'startup_failure', 'action_required'].includes(r.conclusion))) return 'rouge';
    if (runs.every((r) => r.conclusion === 'success')) return 'vert';
    return runs.map((r) => r.conclusion).join('/');
}

// Statut de l'intégration continue d'un commit : { etat, details } ; sans jeton (dépôt public), « inconnu » si l'API ne
// répond pas (hors ligne, limite de 60 requêtes par heure dépassée, dépôt privé…)
export async function statutCi(sha, { fetch = globalThis.fetch, depot = DEPOT_GITHUB, delai = 8000 } = {}) {
    try {
        const reponse = await fetch(`https://api.github.com/repos/${depot}/commits/${sha}/check-runs?per_page=100`, {
            headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'esme-chantiers' }, signal: AbortSignal.timeout(delai) });
        // (422 « No commit found for SHA » : commit absent de GitHub, branche jamais poussée par npm run pousser)
        if (reponse.status === 422) return { etat: 'non poussé', details: null };
        if (!reponse.ok) return { etat: 'inconnu', details: `HTTP ${reponse.status}` };
        const json = await reponse.json();
        const echecs = (json.check_runs ?? []).filter((r) => r.name === TACHE_CI && r.conclusion && r.conclusion !== 'success');
        return { etat: etatCi(json), details: echecs.map((r) => `${r.name} : ${r.html_url}`).join(' ; ') || null };
    } catch (e) {
        return { etat: 'inconnu', details: e.message };
    }
}

// Copies de travail par branche (git worktree list --porcelain)
function copiesParBranche(cwd) {
    const copies = new Map();
    let chemin = null;
    for (const l of git(cwd, 'worktree', 'list', '--porcelain').split('\n')) {
        if (l.startsWith('worktree ')) chemin = l.slice(9);
        if (l.startsWith('branch refs/heads/')) copies.set(l.slice(18), chemin);
    }
    return copies;
}

// Chantiers ouverts, par ordre d'ouverture (premier commit propre au chantier)
export function lireChantiers({ cwd = process.cwd(), base = 'main', tous = false } = {}) {
    const copies = copiesParBranche(cwd);
    const branches = lignes(git(cwd, 'for-each-ref', ...(tous ? [] : [`--no-merged=${base}`]), '--format=%(refname:short)', 'refs/heads/chantier/'));
    const chantiers = [];
    for (const branche of branches) {
        // (commits déjà dans main sous une autre empreinte, par cherry-pick ou rebase : ne comptent pas)
        const avance = Number(git(cwd, 'rev-list', '--count', '--cherry-pick', '--right-only', '--no-merges', `${base}...${branche}`));
        if (!avance && !tous) continue;
        const [sha, date, sujet] = git(cwd, 'log', '-1', '--format=%H%x00%cI%x00%s', branche).split('\0');
        const propres = lignes(git(cwd, 'log', '--format=%ct', `${base}..${branche}`));
        const copie = copies.get(branche) ?? null;
        let modifiee = false;
        if (copie) { try { modifiee = git(copie, 'status', '--porcelain', '--untracked-files=no').length > 0; } catch { modifiee = null; } }
        chantiers.push({
            branche, recit: recitDe(branche), copie, modifiee, sha, date, sujet, avance,
            retard: Number(git(cwd, 'rev-list', '--count', `${branche}..${base}`)),
            debut: Number(propres.at(-1) ?? 0),
            fichiers: lignes(git(cwd, 'diff', '--name-only', `${base}...${branche}`)).sort(),
            releve: readRecord(cwd, sha),
        });
    }
    return chantiers.sort((a, b) => a.debut - b.debut || a.branche.localeCompare(b.branche));
}

// Chevauchements et plafond (chantiers dans l'ordre d'ouverture)
export function analyser(chantiers, { plafond = PLAFOND, generes = GENERES } = {}) {
    const parFichier = new Map();
    for (const c of chantiers) {
        for (const f of c.fichiers) {
            if (generes.includes(f)) continue;
            if (!parFichier.has(f)) parFichier.set(f, []);
            parFichier.get(f).push(c.branche);
        }
    }
    const chevauchements = [...parFichier].filter(([, b]) => b.length > 1).map(([fichier, branches]) => ({ fichier, branches }))
        .sort((a, b) => a.fichier.localeCompare(b.fichier));
    const ordre = [...chantiers].sort((a, b) => (a.debut ?? 0) - (b.debut ?? 0));
    const auDela = ordre.slice(plafond).map((c) => c.branche);
    const alertes = [];
    if (auDela.length) alertes.push(`${chantiers.length} chantiers ouverts, plafond ${plafond} : au-delà du plafond (ouverts en dernier) : ${auDela.join(', ')}`);
    // (regroupés par ensemble de chantiers : deux vieux chantiers peuvent partager des centaines de fichiers)
    const groupes = new Map();
    for (const { fichier, branches } of chevauchements) {
        const cle = branches.join(', ');
        if (!groupes.has(cle)) groupes.set(cle, []);
        groupes.get(cle).push(fichier);
    }
    for (const [cle, fichiers] of groupes) {
        const vus = fichiers.slice(0, 6);
        alertes.push(`Même fichier touché par plusieurs chantiers (${cle}) : ${vus.join(', ')}${fichiers.length > vus.length ? `, … +${fichiers.length - vus.length}` : ''}`);
    }
    return { chevauchements, auDela, alertes };
}

// Dernier relevé check:full : « VERT 30 min 16/12 », « ROUGE 16/12 », « aucun »
export function resumeReleve(r) {
    if (!r) return 'aucun';
    const jour = r.date ? ` ${r.date.slice(8, 10)}/${r.date.slice(5, 7)}` : '';
    if (r.ok) return `VERT ${Math.round((r.seconds ?? 0) / 60)} min${jour}`;
    return `ROUGE${jour}${r.clean === false ? ' (copie modifiée)' : ''}`;
}

const couper = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export function formater(chantiers, analyse, { base = 'main', tousFichiers = false } = {}) {
    const colonnes = [['Branche', (c) => c.branche], ['US', (c) => c.recit ?? '—'],
        ['Copie', (c) => (c.copie ? basename(c.copie) + (c.modifiee ? ' (modifiée)' : '') : '—')],
        ['Dernier commit', (c) => `${c.sha.slice(0, 7)} ${c.date.slice(0, 10)} ${couper(c.sujet, 44)}`],
        ['Avance', (c) => String(c.avance)], ['Retard', (c) => String(c.retard)], ['CI', (c) => c.ci ?? 'non lu'],
        ['check:full', (c) => resumeReleve(c.releve)], ['Fichiers', (c) => String(c.fichiers.length)]];
    const cellules = chantiers.map((c) => colonnes.map(([, f]) => f(c)));
    const largeurs = colonnes.map(([t], i) => Math.max(t.length, ...cellules.map((l) => l[i].length)));
    const ligne = (vals) => vals.map((v, i) => v.padEnd(largeurs[i])).join('  ').trimEnd();
    const sortie = [`Chantiers ouverts : ${chantiers.length} (plafond ${PLAFOND}), base ${base}`, '',
        ligne(colonnes.map(([t]) => t)), ...cellules.map(ligne), ''];
    sortie.push(analyse.alertes.length ? 'Alertes :' : 'Alertes : aucune');
    for (const a of analyse.alertes) sortie.push(`- ${a}`);
    sortie.push('', `Fichiers touchés depuis la base commune avec ${base} :`);
    for (const c of chantiers) {
        const liste = tousFichiers ? c.fichiers : c.fichiers.slice(0, 12);
        const reste = c.fichiers.length - liste.length;
        sortie.push(`- ${c.branche} (${c.fichiers.length}) : ${liste.join(', ')}${reste > 0 ? `, … +${reste}` : ''}`);
    }
    return sortie.join('\n');
}

// Tableau complet ; statut(sha) : statut de l'intégration continue (null : non lu, --sans-ci)
export async function tableauChantiers({ cwd = process.cwd(), base = 'main', statut = statutCi, tous = false, tousFichiers = false } = {}) {
    const chantiers = lireChantiers({ cwd, base, tous });
    if (statut) {
        const etats = await Promise.all(chantiers.map((c) => statut(c.sha)));
        chantiers.forEach((c, i) => { c.ci = etats[i].etat; c.ciDetails = etats[i].details ?? null; });
    }
    const analyse = analyser(chantiers);
    return { chantiers, analyse, texte: formater(chantiers, analyse, { base, tousFichiers }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const base = args.find((a) => a.startsWith('--base='))?.slice(7) ?? 'main';
    const r = await tableauChantiers({ base, statut: args.includes('--sans-ci') ? null : statutCi, tous: args.includes('--tous'),
        tousFichiers: args.includes('--tous-fichiers') });
    if (args.includes('--json')) console.log(JSON.stringify({ chantiers: r.chantiers, analyse: r.analyse }, null, 2));
    else console.log(r.texte);
}
