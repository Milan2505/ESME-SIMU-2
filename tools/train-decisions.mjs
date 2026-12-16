// Train de fusion (US-008) : logique pure, sans git ni npm (tools/train.mjs fait les appels). Lecture de la file,
// récit d'une étape, échecs relevés dans les sorties de Playwright et des tests Node, décision sur un check:full rouge
// (rejeu seul, comparaison à main, fichiers du récit : règle des tests instables de CLAUDE.md, « Méthode de travail »),
// plafond de 3 check:full rouges comptés par récit, conflit de rebase sur une insertion pure, rapport à Milan.
// Testé par tests/train.test.js.

export const PLAFOND = 3;

// Une ligne de la file (file.txt), sans son commentaire :
//   branche <nom> copie=<dossier> [extras=images,chargement,anomalies,initiation] [ver=<fichier>] [titre=<titre_avec_soulignés>] [essai=N]
//   lot <nom> copie=<dossier> commits=<c1,c2> titre=<titre> [extras=…] [apres=<lot>]
//   reference-images ref copie=<dossier>
//   FIN
// Rend null (ligne vide ou commentaire), { fin: true }, ou l'étape. essai=N ne sert qu'à rendre la ligne unique
// (fait.txt retient les lignes faites mot pour mot).
export function lireLigne(brute) {
    const ligne = brute.replace(/#.*/, '').trim();
    if (!ligne) return null;
    if (ligne === 'FIN') return { fin: true };
    const [type, nom = '', ...options] = ligne.split(/\s+/);
    const etape = { ligne, type, nom: type === 'reference-images' ? 'reference-images' : nom, copie: null, extras: [], ver: null,
        commits: [], titre: nom, apres: null };
    for (const kv of options) {
        const i = kv.indexOf('=');
        if (i < 0) continue;
        const [k, v] = [kv.slice(0, i), kv.slice(i + 1)];
        if (k === 'copie') etape.copie = v;
        else if (k === 'extras') etape.extras = v.split(',').filter(Boolean);
        else if (k === 'ver') etape.ver = v;
        else if (k === 'commits') etape.commits = v.split(',').filter(Boolean);
        else if (k === 'titre') etape.titre = v.replace(/_/g, ' ');
        else if (k === 'apres') etape.apres = v;
    }
    return etape;
}

// Première étape de la file pas encore faite : { etape }, { fin: true } (FIN atteint), ou null (rien à faire : attendre)
export function prochaineEtape(texteFile, faites) {
    const fait = new Set(faites.map((l) => l.trim()));
    for (const brute of texteFile.split(/\r?\n/)) {
        const e = lireLigne(brute);
        if (!e) continue;
        if (e.fin) return { fin: true };
        if (!fait.has(e.ligne)) return { etape: e };
    }
    return null;
}

// Récit d'une étape : US-xxx du titre, sinon du nom, sinon le nom (lots de l'optimisation : lot08…)
export function recitDe(etape) {
    for (const t of [etape.titre, etape.nom]) {
        const m = /US-\d+(?:\.\d+)*/i.exec(t ?? '');
        if (m) return m[0].toUpperCase();
    }
    return etape.nom;
}

// Tests en échec d'une sortie Playwright (lignes « 1) [projet] › fichier:ligne:col › titre ») : un par test
export function echecsPlaywright(sortie) {
    const vus = new Map();
    for (const l of sortie.split(/\r?\n/)) {
        const m = /^ +\d+\) \[([^\]]+)\] › (\S+?):(\d+):\d+ › (.*?)\s*$/.exec(l);
        if (!m) continue;
        const fichier = m[2].replace(/\\/g, '/');
        const cle = `${m[1]} ${fichier}:${m[3]}`;
        if (!vus.has(cle)) vus.set(cle, { projet: m[1], fichier, ligne: Number(m[3]), titre: m[4], cle });
    }
    return [...vus.values()];
}

// Titres des tests en échec (« projet › titre », sans fichier ni ligne) : clé de comparaison de test:images avec main
export function titresEchecs(sortie) {
    return echecsPlaywright(sortie).map((e) => `${e.projet} › ${e.titre}`);
}

// Tests Node en échec (section « ✖ failing tests: » du rapporteur de node --test)
export function echecsNode(sortie) {
    const lignes = sortie.split(/\r?\n/);
    const debut = lignes.findIndex((l) => /✖ failing tests:/.test(l));
    const titres = new Set();
    for (const l of lignes.slice(debut + 1)) {
        const m = /^\s*✖ (.*?)(?: \([\d.]+m?s\))?\s*$/.exec(l);
        if (m && !/failing tests:/.test(m[1])) titres.add(m[1]);
    }
    return [...titres];
}

// Décision sur un check:full rouge. echecs : tests de bout en bout en échec (echecsPlaywright) ; rejeuSeul[cle] : vert
// rejoué seul ; surMain[cle] : rouge aussi sur main ; touches[cle] : test touché par les fichiers du récit.
// Règle (CLAUDE.md) : un rouge ne compte pas dans les 3 essais seulement si ses tests (1) passent rejoués seuls,
// (2) échouent pareil sur main, (3) ne touchent aucun fichier du récit ; chacun devient alors un récit du backlog.
// Relance unique de check:full quand tous passent rejoués seuls (comme la chaîne d'avant).
export function jugerRouge({ echecs, rejeuSeul = {}, surMain = {}, touches = {} }) {
    const cles = (liste) => liste.map((e) => e.cle).join(' ; ');
    if (!echecs.length) {
        return { compte: true, relancer: false, instable: false, recitsBacklog: [],
            raison: 'rouge hors des tests de bout en bout (npm run check, verrou ou autre étape) : rien à rejouer' };
    }
    const rouges = echecs.filter((e) => rejeuSeul[e.cle] !== true);
    if (rouges.length) return { compte: true, relancer: false, instable: false, recitsBacklog: [], raison: `rouges rejoués seuls : ${cles(rouges)}` };
    const vertsSurMain = echecs.filter((e) => surMain[e.cle] !== true);
    const touches_ = echecs.filter((e) => touches[e.cle] === true);
    if (!vertsSurMain.length && !touches_.length) {
        return { compte: false, relancer: true, instable: true,
            raison: `tests instables (verts rejoués seuls, rouges aussi sur main, hors des fichiers du récit) : ${cles(echecs)}`,
            recitsBacklog: echecs.map((e) => `Test instable ${e.projet} ${e.fichier}:${e.ligne} « ${e.titre} » : vert rejoué seul, rouge aussi sur main, `
                + 'hors des fichiers du récit ; récit à écrire dans docs/backlog.md (ou à ajouter au récit qui le couvre déjà, ex. US-010, US-011)') };
    }
    const pourquoi = [];
    if (vertsSurMain.length) pourquoi.push(`verts rejoués seuls mais verts sur main (ou main non rejouée) : ${cles(vertsSurMain)}`);
    if (touches_.length) pourquoi.push(`touchés par les fichiers du récit : ${cles(touches_)}`);
    return { compte: true, relancer: true, instable: false, recitsBacklog: [], raison: pourquoi.join(' ; ') };
}

// État des rouges : { récit: [{ date, nom, commit, n, compte, instable, echecs, raison }] }
export const rougesComptes = (etat, recit) => (etat[recit] ?? []).filter((e) => e.compte).length;
export const plafondAtteint = (etat, recit, plafond = PLAFOND) => rougesComptes(etat, recit) >= plafond;

// Rapport à Milan au plafond (méthode : tests en échec, hypothèses, ce qui a été essayé)
export function rapportPlafond(recit, essais, { plafond = PLAFOND, date = new Date().toISOString() } = {}) {
    const comptes = essais.filter((e) => e.compte);
    return [
        `Train de fusion (US-008) : récit ${recit} arrêté, ${comptes.length} check:full rouges comptés (plafond ${plafond}, CLAUDE.md, « Méthode de travail »).`,
        `Date : ${date}`,
        '',
        'Essais (check:full rouges) :',
        ...essais.map((e) => `- ${e.date} ${e.nom} n°${e.n} sur ${String(e.commit).slice(0, 7)} : ${e.compte ? 'compté' : 'ne compte pas (instable)'} ; `
            + `tests en échec : ${e.echecs.length ? e.echecs.join(' ; ') : 'aucun test nommé (npm run check ou autre étape, voir logs/)'} ; ${e.raison}`),
        '',
        'Ce qui a été essayé : chaque test en échec rejoué seul ; quand tous passaient, comparaison à main (rejoués sur la copie de main) et relance unique de check:full.',
        'Hypothèses : à écrire par le chantier avant toute reprise (le train n\'en forme pas).',
        `Reprise : après accord de Milan, npm run train -- --remettre ${recit} (compte remis à zéro), puis remettre la ligne dans file.txt.`,
        '',
    ].join('\n');
}

// Premier ligne du commit de version, 100 caractères au plus (au-delà, le hook commit-msg la réécrit)
export function titreVersion(titre, max = 100) {
    const t = `chore(tooling): numéro de version de ${titre}`;
    return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

// Conflit de rebase : quand la branche (theirs, commit rejoué) n'a fait qu'insérer du texte par rapport à la base,
// l'insertion est reportée dans le texte de main (ours) au même contexte (120, 60 puis 30 caractères avant). Rend le
// texte résolu, ou null (pas une insertion pure, ou contexte introuvable une seule fois).
export function insertionPure(base, ours, theirs) {
    let i = 0;
    while (i < base.length && base[i] === theirs[i]) i++;
    let j = 0;
    while (j < base.length - i && base[base.length - 1 - j] === theirs[theirs.length - 1 - j]) j++;
    if (base.slice(i, base.length - j) !== '') return null;
    const ins = theirs.slice(i, theirs.length - j);
    for (const span of [120, 60, 30]) {
        const ctx = base.slice(Math.max(0, i - span), i);
        if (ours.split(ctx).length === 2) return ours.replace(ctx, () => ctx + ins);
    }
    return null;
}
