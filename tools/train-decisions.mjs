// Train de fusion (US-008) : logique pure, sans git ni npm (tools/train.mjs fait les appels). Lecture de la file,
// récit d'une étape, échecs relevés dans les sorties de Playwright et des tests Node, décision sur un check:full rouge
// (rejeu seul, comparaison à main, fichiers du récit : règle des tests instables de CLAUDE.md, « Méthode de travail »),
// plafond de 3 check:full rouges comptés par récit, conflit de rebase sur une insertion pure, rapport à Milan,
// critères d'acceptation du récit dans le backlog (US-107), note de sprint (US-109 : numéro du sprint, ligne de fusion).
// Testé par tests/train.test.js et tests/criteres-recit.test.js.

export const PLAFOND = 3;

// ---------------------------------------------------------------------------------------------------------------------
// Train plus rapide (US-187, décision de Milan du 23/12/2026 : méthodes 1 à 3, aucune règle de vérification changée).

// Méthode 1 : code de sortie de tools/train.mjs qui demande à tools/train-boucle.mjs (npm run train) de le relancer avec
// le code neuf (75 : EX_TEMPFAIL, « réessayer » ; ni une erreur ordinaire 1, ni Ctrl+C)
export const CODE_RELANCE = 75;

// Modules locaux importés par un module (import … from './x.mjs', export … from './x.mjs', import './x.mjs',
// import('./x.mjs')) : spécificateurs relatifs seulement (node:…, paquets : ignorés)
export function importsLocaux(texte) {
    const vus = new Set();
    const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.\.?\/[^'"]+)\1/g;
    for (let m; (m = re.exec(String(texte ?? ''))); ) vus.add(m[2]);
    return [...vus];
}

// Fichiers changés entre deux empreintes du code ({ chemin: empreinte }) : changés, ajoutés ou retirés, triés
export function changementsCode(avant, apres) {
    const chemins = new Set([...Object.keys(avant ?? {}), ...Object.keys(apres ?? {})]);
    return [...chemins].filter((c) => avant?.[c] !== apres?.[c]).sort();
}

// Étapes de la file pas encore faites, dans l'ordre, jusqu'à FIN (les lignes après FIN ne passeront jamais)
export function etapesEnAttente(texteFile, faites) {
    const fait = new Set(faites.map((l) => l.trim()));
    const res = [];
    for (const brute of texteFile.split(/\r?\n/)) {
        const e = lireLigne(brute);
        if (!e) continue;
        if (e.fin) break;
        if (!e.reglage && !fait.has(e.ligne)) res.push(e);
    }
    return res;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fusions groupées (US-188, accord de Milan du 23/12/2026) : allumées par défaut, 3 branches au plus par pile.
export const PILE_MAX = 3;

// Taille des piles demandée par la file : ligne « groupes non » (éteintes), « groupes 2 », « groupes 3 » ou « groupes
// oui » ; la dernière avant FIN l'emporte, sans ligne PILE_MAX ; valeur inconnue : éteintes (0)
export const groupesFile = (texteFile) => reglageGroupes(texteFile).taille;

// Même lecture, avec la ligne retenue quand elle est illisible (« groupes nno ») : piles éteintes, à signaler
export function reglageGroupes(texteFile) {
    let taille = PILE_MAX, illisible = null;
    for (const brute of texteFile.split(/\r?\n/)) {
        const e = lireLigne(brute);
        if (e?.fin) break;
        if (e?.reglage) { taille = e.groupes ?? 0; illisible = e.groupes === null ? e.ligne : null; }
    }
    return { taille, illisible };
}

// Branches à empiler, dans l'ordre de la file ([] : la tête de la file passe seule). Jamais empilées : une ligne à
// reprendre seule (seules : pile rouge ou membre retiré), une ligne apres=<étape> (son étape doit être passée avant), un
// récit qui a déjà un check:full rouge compté (rouges(récit)),
// une seconde ligne de la même copie ou du même récit (essai suivant : après la première, même si elle n'est pas prise).
// Un lot ou reference-images arrête la recherche : rien ne passe devant.
export function composerPile(attente, { max = PILE_MAX, seules = [], rouges = () => 0 } = {}) {
    if (max < 2) return [];
    const aPart = new Set(seules.map((l) => l.trim()));
    const copies = new Set(), recits = new Set(), pile = [];
    for (const e of attente) {
        if (e.type !== 'branche' || !e.copie) break;
        const recit = recitDe(e);
        const prise = !e.apres && !aPart.has(e.ligne) && !copies.has(e.copie) && !recits.has(recit) && rouges(recit) === 0;
        copies.add(e.copie);
        recits.add(recit);
        if (prise) pile.push(e);
        else if (!pile.length) return [];
        if (pile.length === max) break;
    }
    return pile.length >= 2 ? pile : [];
}

// Méthode 3 : fichiers dont la modification demande test:images, traduits de CLAUDE.md (ligne test:images, « quand
// lancer » : préchauffage `js/sim/WorldLoading.js` et `prepareForDisplay`, `Graphics.js`, `Overlay.js`, modèles et
// cabines, lumières de la scène) et de .claude/rules/ (vol.md « Modèles 3D et cabines », simulateur.md « Première minute
// de vol sans image de plus de 100 ms »). Dans le doute, le fichier est dans la liste.
export const MOTIFS_IMAGES = [
    // Préchauffage : prepareAircraft, holdUncompiled / warmUp, variantes de nuit (WorldLoading.js) ; prepareForDisplay
    // (js/sim/Warmup.js et simulator.js, qui crée aussi les lumières de la scène)
    { motif: /^js\/sim\/(?:WorldLoading|Warmup)\.js$/, quoi: 'préchauffage' },
    { motif: /^simulator\.js$/, quoi: 'prepareForDisplay et lumières de la scène (simulator.js)' },
    // Rendu : Graphics.js (passes précompilées, precompilePasses), Overlay.js (passe des transparents) ; TemporalAA.js,
    // passe du lissage temporel précompilée avec les autres (dans le doute)
    { motif: /^js\/(?:Graphics|Overlay|TemporalAA)\.js$/, quoi: 'rendu (Graphics, Overlay, passes précompilées)' },
    // Modèles 3D et cabines (vol.md) : Cessna, F-15, R44, chargement et optimisations des modèles
    { motif: /^js\/(?:C172Model|Cockpit|Panel172|InstrumentArt|PanelControls|Controls3D|ControlSurfaces|Liveries|F15Model|F15Cockpit|F15Displays|R44Model|FGAnimator|Utils3d|ObjWorker|ObjData|MergeStatic|CanvasMemory|Normals)\.js$/,
        quoi: 'modèles 3D et cabines' },
    // Fichiers des modèles : GLB et OBJ (matières, archives), dossiers des appareils et du porte-avions (livrées comprises)
    { motif: /^asset\/(?:.*\.(?:glb|gltf|obj|obj\.gz|mtl)|(?:f15|r44|carrier)\/.*|c172p[^/]*|cessna[^/]*|cabin[^/]*)$/, quoi: 'fichiers des modèles et cabines' },
    // Lumières de la scène (le nombre de lumières fait la variante des programmes) : éclairage, feux de l'appareil, feux
    // de piste et du sol, lumières des aérodromes et du décor, autres joueurs (avions montrés en vol, test multijoueur)
    { motif: /^js\/(?:Lighting|AircraftLights|LightFlare|GroundLights|RunwayLights|Airport|Scenery|RemotePlayers)\.js$/, quoi: 'lumières de la scène' },
];

// test:images d'une étape : forcé par la ligne (extras=images), ajouté quand un fichier touché depuis origin/main est
// dans MOTIFS_IMAGES (le premier trouvé l'a décidé), sinon pas lancé. fichiers null (diff illisible) : ajouté, dans le
// doute. Rend { statut: 'forcé' | 'ajouté' | 'non', extras, fichier, note } (note : la ligne de chaine.log).
export function decisionImages(extras, fichiers) {
    if (extras.includes('images')) return { statut: 'forcé', extras, fichier: null, note: 'test:images forcé par la ligne de la file (extras=images)' };
    if (!fichiers) return { statut: 'ajouté', extras: [...extras, 'images'], fichier: null, note: 'test:images ajouté par le train : fichiers de la branche illisibles (dans le doute, lancé)' };
    for (const fichier of fichiers) {
        const m = MOTIFS_IMAGES.find((x) => x.motif.test(fichier));
        if (m) return { statut: 'ajouté', extras: [...extras, 'images'], fichier, note: `test:images ajouté par le train : ${fichier} touché (${m.quoi})` };
    }
    return { statut: 'non', extras, fichier: null,
        note: 'pas de test:images : aucun fichier de sa liste touché (préchauffage, rendu, modèles et cabines, lumières de la scène : MOTIFS_IMAGES de tools/train-decisions.mjs)' };
}

// Une ligne de la file (file.txt), sans son commentaire :
//   branche <nom> copie=<dossier> [extras=images,chargement,anomalies,initiation] [ver=<fichier>] [titre=<titre_avec_soulignés>] [essai=N]
//   lot <nom> copie=<dossier> commits=<c1,c2> titre=<titre> [extras=…] [apres=<lot>]
//   reference-images ref copie=<dossier>
//   groupes non|2|3|oui   (réglage des fusions groupées, jamais « faite » : reglageGroupes ; « Groupes non », « groupes=non »
//                          acceptés ; valeur illisible : groupes null)
//   FIN
// Rend null (ligne vide ou commentaire), { fin: true }, { reglage: true, groupes }, ou l'étape. essai=N ne sert qu'à rendre la ligne unique
// (fait.txt retient les lignes faites mot pour mot).
export function lireLigne(brute) {
    const ligne = brute.replace(/#.*/, '').trim();
    if (!ligne) return null;
    if (ligne === 'FIN') return { fin: true };
    const reglage = /^groupes?(?=[\s=:]|$)[\s=:]*(.*)$/i.exec(ligne);
    if (reglage) return { reglage: true, ligne, groupes: { non: 0, 0: 0, 1: 0, 2: 2, 3: 3, oui: PILE_MAX }[reglage[1].toLowerCase()] ?? null };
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
        if (!e.reglage && !fait.has(e.ligne)) return { etape: e };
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

// Titres des tests en échec (« projet › titre », sans fichier ni ligne) : clé de comparaison de test:images avec main.
// Lus un par un : les tests de test:images sont paramétrés, tous à la même ligne du fichier, et echecsPlaywright n'en garde
// qu'un par ligne (US-188 : jusqu'au 23/12/2026, seul le premier échec de chaque projet était comparé à main)
export function titresEchecs(sortie) {
    const titres = sortie.split(/\r?\n/).map((l) => /^ +\d+\) \[([^\]]+)\] › \S+?:\d+:\d+ › (.*?)\s*$/.exec(l)).filter(Boolean);
    return [...new Set(titres.map((m) => `${m[1]} › ${m[2]}`))];
}

// Verdict de test:images : { nouveaux } (titres absents de la référence de main, à rejouer seuls), ou { rouge } quand le
// lancement a échoué sans bilan complet : aucun échec nommé, ou un nombre d'échecs nommés différent du bilan « N failed »
// (banc planté ou interrompu : il n'a pas tout mesuré). Code 1 avec tous ses échecs nommés et connus sur main : passe.
export function jugerImages({ code, sortie, reference }) {
    const titres = titresEchecs(sortie);
    if (code !== 0) {
        if (!titres.length) return { rouge: `code ${code} sans aucun échec nommé (banc planté ou interrompu)`, nouveaux: [], titres };
        const bilan = [...sortie.matchAll(/^\s+(\d+) failed\s*$/gm)].at(-1)?.[1];
        if (Number(bilan) !== titres.length) return { rouge: `code ${code}, ${titres.length} échec(s) nommé(s) pour un bilan de ${bilan ?? 'rien'} (banc interrompu)`, nouveaux: [], titres };
    }
    const connus = new Set(reference);
    return { rouge: null, nouveaux: titres.filter((t) => !connus.has(t)), titres };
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

// Numéro de version à refaire ? tools/version.sh écrit (commits de HEAD + 1) avant le commit qu'il prépare : un dernier
// commit de numéro juste porte donc exactement le nombre de commits de HEAD. Refait après un rebase, pour un lot, quand
// des commits sont venus après le dernier numéro, ou quand le numéro ne correspond plus (rebase d'un essai précédent
// sorti avant le numéro : le 16/12/2026, US-109 serait entré dans main en 0.948 après la 0.949).
export function numeroARefaire({ forcer = false, rebase = false, tete, dernierNumero, numero, commits }) {
    return forcer || rebase || tete !== dernierNumero || numero !== commits;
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

// ---------------------------------------------------------------------------------------------------------------------
// Critères d'acceptation d'un récit avant le check:full (US-107, décision de Milan du 16/12/2026). Le train lit
// docs/backlog.md de la copie de la branche, après le rebase sur main :
// - branche sans identifiant US (chantier/opt-lot08, backlog-statuts-1612…) : pas contrôlée, acceptée ;
// - récit introuvable (titre « ### US-xxx — », « #### US-xxx — » ou « **US-xxx — … ** ») : refusée ;
// - pas de rubrique « Critères » dans la fiche (« - Critères d'acceptation… », « - Critères : … ») : refusée ;
// - niveau A ou B, ou récit de sécurité (« sécurité » dans le niveau, ou niveau S) : refusée sans « relu par Milan le
//   JJ/MM » (relus, relue… acceptés) ; en A et B, refusée aussi sans Gherkin (Étant donné / Quand / Alors) dans les
//   critères ; niveaux C, D et E : les critères suffisent. Niveau à plusieurs lettres (« A à D selon le lot »,
//   « C ; B si… ») : la plus exigeante compte. Niveau introuvable : refusée.
// Le niveau se lit dans « Niveau : X » (fiche à titre ###), sinon dans la ligne de titre en gras d'un sous-récit
// (« **US-005.1 — …** · Fait · Haute · 1 pt · A · ENF-1 »).

// Identifiant US d'un nom de branche (chantier/US-123-nom, US-016.2-nom), en majuscules ; null sans identifiant
export function idRecitBranche(branche) {
    const m = /(?:^|\/)US-(\d+(?:\.\d+)?)(?=$|[-_/])/i.exec(String(branche ?? ''));
    return m ? `US-${m[1]}` : null;
}

// Fiche d'un récit : lignes depuis son titre jusqu'au titre suivant (titre markdown ou titre en gras d'un récit) ; null
// si introuvable
export function ficheRecit(backlog, id) {
    const lignes = String(backlog ?? '').split(/\r?\n/);
    const echappe = id.replace(/\./g, '\\.');
    const titre = new RegExp(`^(?:#{2,4}\\s+|\\*\\*)${echappe}\\s+[—–-]`, 'i');
    const debut = lignes.findIndex((l) => titre.test(l));
    if (debut < 0) return null;
    let fin = debut + 1;
    while (fin < lignes.length && !/^(?:#{1,6}\s|\*\*US-\d)/.test(lignes[fin])) fin++;
    return lignes.slice(debut, fin);
}

const abrege = (t, max = 40) => (t.length <= max ? t : `${t.slice(0, max - 1)}…`);
const lettre = (c) => `(?<![\\p{L}\\p{N}])${c}(?![\\p{L}\\p{N}'’-])`;

// Texte du niveau d'une fiche : « Niveau : … » jusqu'au « · » suivant, sinon le segment niveau de la ligne de titre en gras
function niveauFiche(fiche) {
    const texte = fiche.join('\n').replace(/\n[ \t]+(?!-\s)/g, ' ');
    const m = /Niveau\s*:\s*([^·\n]+)/i.exec(texte);
    if (m) return m[1].trim();
    if (!fiche[0].startsWith('**')) return null;
    const fin = fiche.findIndex((l, i) => i > 0 && !l.trim());
    const titre = fiche.slice(0, fin < 0 ? fiche.length : fin).join(' ');
    const apres = titre.slice(titre.indexOf('**', 2) + 2);
    const seg = apres.split('·').map((s) => s.trim()).find((s) => new RegExp(`^${lettre('[A-ES]')}`, 'u').test(s) || /sécurité/i.test(s));
    return seg ?? null;
}

// Rubrique des critères : sa ligne et les lignes en retrait qui la suivent (jusqu'à la rubrique suivante « - … »)
function rubriqueCriteres(fiche) {
    const i = fiche.findIndex((l, k) => k > 0 && /^\s*-\s+(?:\*\*)?Critères\b|^#{3,6}\s+Critères\b/i.test(l));
    if (i < 0) return null;
    let j = i + 1;
    while (j < fiche.length && !/^-\s/.test(fiche[j]) && !/^#{1,6}\s/.test(fiche[j])) j++;
    return fiche.slice(i, j).join(' ').replace(/\s+/g, ' ');
}

// Rend { ok, raison } pour la branche donnée (voir plus haut)
export function criteresRecit(backlog, branche) {
    const id = idRecitBranche(branche);
    if (!id) return { ok: true, raison: `branche ${branche} sans identifiant US : critères non contrôlés` };
    const fiche = ficheRecit(backlog, id);
    if (!fiche) return { ok: false, raison: `${id} introuvable dans docs/backlog.md (titre « ### ${id} — » ou « **${id} — » attendu)` };
    const criteres = rubriqueCriteres(fiche);
    if (!criteres) return { ok: false, raison: `${id} sans rubrique « Critères d'acceptation » dans docs/backlog.md (à écrire avant la branche, US-107)` };
    const niveau = niveauFiche(fiche);
    if (!niveau) return { ok: false, raison: `${id} sans niveau (« Niveau : A à E ») dans docs/backlog.md` };
    const lettres = new Set(niveau.replace(/\([^()]*\)/g, ' ').match(new RegExp(lettre('[A-ES]'), 'gu')) ?? []);
    const securite = lettres.has('S') || /s[ée]curit[ée]/i.test(niveau);
    const ab = lettres.has('A') || lettres.has('B');
    if (!ab && !securite) {
        if (!lettres.size) return { ok: false, raison: `${id} : niveau illisible (« ${niveau} ») dans docs/backlog.md` };
        return { ok: true, raison: `${id} niveau ${abrege(niveau)} : critères écrits, relecture de Milan non exigée` };
    }
    const fiche1 = fiche.join(' ').replace(/\s+/g, ' ');
    const manques = [];
    if (!/relu(?:e|s|es)?\s+par\s+Milan\s+le\s+\d{1,2}\/\d{1,2}/i.test(fiche1)) manques.push('mention « relu par Milan le JJ/MM » absente');
    if (ab) {
        const gherkin = [['Étant donné', /[ée]tant\s+donn[ée]/iu], ['Quand', new RegExp(lettre('quand'), 'iu')], ['Alors', new RegExp(lettre('alors'), 'iu')]]
            .filter(([, re]) => !re.test(criteres)).map(([mot]) => mot);
        if (gherkin.length) manques.push(`critères sans Gherkin (${gherkin.join(', ')} absent${gherkin.length > 1 ? 's' : ''})`);
    }
    const quoi = `${id} niveau ${abrege(niveau)}${securite && !ab ? ' (sécurité)' : ''}`;
    if (manques.length) return { ok: false, raison: `${quoi} : ${manques.join(' ; ')} (US-107)` };
    return { ok: true, raison: `${quoi} : critères relus par Milan${ab ? ', en Gherkin' : ''}` };
}

// ---------------------------------------------------------------------------------------------------------------------
// Note de sprint (US-109, critères relus par Milan le 16/12/2026). Sprints d'une semaine, du lundi 0 h au dimanche 23:59
// (docs/methode.md § 4, heure locale du poste) ; le sprint 1 commence le lundi 14/12/2026. Après chaque FUSIONNÉ, le
// train ajoute une ligne (date, branche, récit, version, durée du check:full) à sprints/sprint-N-fusions.md de son
// dossier, hors du dépôt : main reste propre et le train ne commite rien. À la clôture du sprint, sur une branche,
// npm run train -- --reporter-sprint N recopie ces lignes dans la section « Fusions (ajoutées par le train) » de
// docs/sprints/sprint-N.md, entre les deux marques ci-dessous (lignes déjà présentes ignorées).

export const DEBUT_SPRINT_1 = { annee: 2026, mois: 12, jour: 14 };
export const MARQUE_FUSIONS_DEBUT = '<!-- train:fusions:debut -->';
export const MARQUE_FUSIONS_FIN = '<!-- train:fusions:fin -->';

// Numéro du sprint d'une date (jours du calendrier local : le passage à l'heure d'été ne décale pas la borne) ; 0 avant
// le sprint 1 (sprint 0, jusqu'au 13/12/2026)
export function numeroSprint(date = new Date()) {
    const jour = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const debut = Date.UTC(DEBUT_SPRINT_1.annee, DEBUT_SPRINT_1.mois - 1, DEBUT_SPRINT_1.jour);
    return Math.max(0, Math.floor((jour - debut) / 86_400_000 / 7) + 1);
}

// En-tête du fichier des fusions d'un sprint (tableau markdown, une ligne par fusion)
export function enteteFusionsSprint(n) {
    return [`# Sprint ${n} : fusions ajoutées par le train`, '',
        `Écrit par \`npm run train\` (tools/train.mjs, US-109) après chaque fusion ; à recopier à la clôture du sprint dans`,
        `\`docs/sprints/sprint-${n}.md\` par \`npm run train -- --reporter-sprint ${n}\`, sur une branche.`, '',
        '| Date | Branche | Récit | Version | check:full |', '| --- | --- | --- | --- | --- |', ''].join('\n');
}

// Ligne d'une fusion : date et heure locales, branche, récit (US-xxx, sinon « — »), version, durée du check:full
// (minutes et secondes du relevé ; « non mesuré » sans relevé ; pile : nombre de récits du même check:full, US-188)
export function ligneFusionSprint({ date, branche, recit = null, numero, secondes = null, pile = 0 }) {
    const p = (n) => String(n).padStart(2, '0');
    const quand = `${p(date.getDate())}/${p(date.getMonth() + 1)}/${date.getFullYear()} ${p(date.getHours())}:${p(date.getMinutes())}`;
    const duree = Number.isFinite(secondes) ? `${Math.round(secondes / 60)} min (${Math.round(secondes)} s)${pile > 1 ? `, commun à ${pile} récits` : ''}` : 'non mesuré';
    return `| ${quand} | ${branche} | ${recit ?? '—'} | 0.${numero} | ${duree} |`;
}

// Recopie les lignes de fusion (texte de sprint-N-fusions.md) dans la note du sprint, avant la marque de fin ; lignes
// déjà dans la section ignorées. Rend { note, ajoutees }, ou null sans les deux marques.
export function reporterFusions(note, fusions) {
    const debut = note.indexOf(MARQUE_FUSIONS_DEBUT);
    const fin = note.indexOf(MARQUE_FUSIONS_FIN);
    if (debut < 0 || fin < debut) return null;
    const deja = new Set(note.slice(debut, fin).split(/\r?\n/).map((l) => l.trim()));
    const nouvelles = [...new Set(String(fusions ?? '').split(/\r?\n/).map((l) => l.trim())
        .filter((l) => /^\|\s*\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\s*\|/.test(l) && !deja.has(l)))];
    if (!nouvelles.length) return { note, ajoutees: 0 };
    const avant = note.slice(0, fin);
    const saut = avant.endsWith('\n') ? '' : '\n';
    return { note: `${avant}${saut}${nouvelles.map((l) => `${l}\n`).join('')}${note.slice(fin)}`, ajoutees: nouvelles.length };
}
