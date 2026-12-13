// Relais des rapports (Worker Cloudflare « esme-rapports ») : partie pure, sans réseau.
//  - nettoyerRapport : schéma du rapport du jeu (fichier « Envoyer le rapport », js/sim/Diagnostic.js
//    anomalyReportData, sans les images), champs inconnus retirés, chaînes et listes tronquées ;
//  - signature : anomalie principale + appareil + version (regroupement des rapports en une issue) ;
//  - titre, corps de l'issue et du commentaire : tout texte venu du joueur dans un bloc de code neutralisé (ni
//    mention, ni lien actif, ni HTML : GitHub n'interprète rien dans un bloc de code).
// Tests : tests/relais-rapports.test.js.

export const TAILLE_MAX = 64 * 1024;          // octets du corps de la requête
export const CORPS_ISSUE_MAX = 60000;          // caractères du corps d'une issue (GitHub : 65 536 au plus)
export const MARQUEUR_RAPPORT = '<!-- esme-rapport -->';   // dans chaque commentaire (plafond quotidien)
export const LIBELLE_RAPPORT = 'rapport-auto';
export const GRAVITES = [ 'info', 'alerte', 'grave' ];   // (js/AnomalyThresholds.js : KINDS)

const TRONQUE = ' … [tronqué]';
const TYPE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const CLE = /^[A-Za-z0-9_-]{1,40}$/;

// --- Briques du schéma ---
function chaine(valeur, max) {
    if (typeof valeur !== 'string') return undefined;
    return valeur.length > max ? valeur.slice(0, max) + TRONQUE : valeur;
}
function nombre(valeur) {
    return typeof valeur === 'number' && Number.isFinite(valeur) ? valeur : undefined;
}
function booleen(valeur) {
    return typeof valeur === 'boolean' ? valeur : undefined;
}
// Valeur simple : nombre, booléen, chaîne courte ou null
function simple(valeur, max = 200) {
    if (valeur === null) return null;
    return nombre(valeur) ?? booleen(valeur) ?? chaine(valeur, max);
}
// Objet libre peu profond (valeurs d'une anomalie, erreurs) : clés sûres, valeurs simples ou listes courtes de valeurs simples
function plat(valeur, { cles = 24, max = 200 } = {}) {
    if (!valeur || typeof valeur !== 'object' || Array.isArray(valeur)) return undefined;
    const sortie = {};
    for (const [k, v] of Object.entries(valeur).slice(0, cles)) {
        if (!CLE.test(k)) continue;
        const s = Array.isArray(v) ? v.slice(0, 8).map((x) => simple(x, max)).filter((x) => x !== undefined) : simple(v, max);
        if (s !== undefined) sortie[k] = s;
    }
    return sortie;
}
// Objet à champs connus : { champ: fonction de nettoyage }
function champs(valeur, schema) {
    if (!valeur || typeof valeur !== 'object' || Array.isArray(valeur)) return undefined;
    const sortie = {};
    for (const [k, f] of Object.entries(schema)) {
        if (!(k in valeur)) continue;
        const v = f(valeur[k]);
        if (v !== undefined) sortie[k] = v;
    }
    return sortie;
}
function liste(valeur, max, f) {
    if (!Array.isArray(valeur)) return undefined;
    return valeur.slice(0, max).map(f).filter((x) => x !== undefined);
}
const texte = (max) => (v) => chaine(v, max);
const nombres = (max) => (v) => liste(v, max, nombre);
const textes = (n, max) => (v) => liste(v, n, (x) => chaine(x, max));
const ou = (...fs) => (v) => { for (const f of fs) { const r = f(v); if (r !== undefined) return r; } return undefined; };
const nul = (v) => (v === null ? null : undefined);

// --- Schéma du rapport ---
const REGLAGES_CONTEXTE = { preset: texte(20), auto: booleen, resolution: ou(texte(20), nombre), antialias: nombre, taa: booleen,
    shadows: nombre, clouds: nombre, cloudRender: texte(20), lighting: texte(20), sky: texte(20), fps: nombre, flightModel: texte(20),
    rapportPixels: nombre };
const CONTEXTE = { version: nombre, appareil: texte(40), gpu: texte(120), navigateur: texte(60), carte: texte(32), avion: texte(20),
    phase: texte(40), vue: texte(30), meteo: texte(30), multijoueur: booleen, position: nombres(3), kt: nombre, ft: nombre,
    reglages: (v) => champs(v, REGLAGES_CONTEXTE) };

function anomalie(a) {
    if (!a || typeof a !== 'object' || typeof a.type !== 'string' || !TYPE.test(a.type)) return undefined;
    const sortie = champs(a, { type: (v) => v, famille: texte(30), valeurs: (v) => plat(v), fois: nombre, t: nombre, derniere: nombre,
        le: texte(30), contexte: (v) => champs(v, CONTEXTE) });
    sortie.gravite = GRAVITES.includes(a.gravite) ? a.gravite : 'info';
    return sortie;
}

const POSTE = { userAgent: texte(300), platform: texte(40), memoireGo: ou(nombre, nul), coeurs: ou(nombre, nul),
    ecran: (v) => champs(v, { largeur: nombre, hauteur: nombre, densite: nombre }), fenetre: (v) => champs(v, { largeur: nombre, hauteur: nombre }),
    pleinEcran: booleen, zoomNavigateur: nombre, carteGraphique: texte(120), vendeur: texte(80), webgl2: booleen, maxTexture: nombre,
    maxSamples: nombre, demiFlottants: booleen };

const TENTATIVE = (v) => champs(v, { url: texte(160), status: nombre, ms: nombre, attempt: nombre, received: nombre, version: nombre, message: texte(200) });
const RESEAU = { requests: nombre, retries: nombre, resumed: nombre, hashed: nombre, newer: nombre, offlineWaits: nombre, active: nombre,
    queued: nombre, idle: nombre, failures: (v) => liste(v, 10, TENTATIVE), attemptsFailed: (v) => liste(v, 10, TENTATIVE) };

const A_COUP = (v) => champs(v, { at: nombre, image: nombre, horsImage: nombre, parts: textes(6, 120), joueurs: nombre, missiles: nombre,
    avion: texte(20), vue: texte(30) });
const ERREUR = (v) => (typeof v === 'string' ? chaine(v, 300) : champs(v, { partie: texte(40), message: texte(300), pile: texte(600), fois: nombre,
    premiere: nombre, derniere: nombre }));

function reglages(v) {
    const sortie = champs(v, { preset: texte(20), auto: booleen });
    if (!sortie) return undefined;
    if (v.valeurs && typeof v.valeurs === 'object' && !Array.isArray(v.valeurs)) {
        sortie.valeurs = {};
        for (const [k, x] of Object.entries(v.valeurs).slice(0, 60)) {
            const s = CLE.test(k) ? simple(x, 40) : undefined;
            if (s !== undefined && s !== null) sortie.valeurs[k] = s;
        }
    }
    return sortie;
}

function resume(v) {
    const sortie = champs(v, { total: nombre, graves: nombre });
    if (!sortie) return undefined;
    if (v.parType && typeof v.parType === 'object') {
        sortie.parType = {};
        for (const [k, n] of Object.entries(v.parType).slice(0, 40)) if (TYPE.test(k) && nombre(n) !== undefined) sortie.parType[k] = n;
    }
    return sortie;
}

const RAPPORT = {
    version: (v) => v, versionDate: texte(20), date: texte(30), carte: texte(32), appareil: texte(40),
    origine: texte(30),           // (« erreur », « panneau-p » : d'où le joueur a envoyé le rapport)
    message: texte(500),          // message d'erreur affiché au joueur
    commentaire: texte(1000),     // mot du joueur
    poste: (v) => champs(v, POSTE), reglages, resume,
    anomalies: (v) => liste(v, 50, anomalie), journal: texte(12000), erreurs: (v) => liste(v, 20, ERREUR),
    aCoups: (v) => liste(v, 40, A_COUP), reseau: (v) => champs(v, RESEAU),
};

// Rapport du jeu -> { ok: true, rapport } (nettoyé) ou { ok: false, erreur }
export function nettoyerRapport(brut) {
    if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return { ok: false, erreur: 'rapport-invalide' };
    if (!Number.isInteger(brut.version) || brut.version < 1 || brut.version > 1e6) return { ok: false, erreur: 'version-invalide' };
    if ('anomalies' in brut && !Array.isArray(brut.anomalies)) return { ok: false, erreur: 'anomalies-invalides' };
    const rapport = champs(brut, RAPPORT);
    rapport.anomalies ??= [];
    return { ok: true, rapport };
}

// --- Signature ---
// Anomalie principale : la plus grave (grave > alerte > info), puis la plus répétée (fois), puis la première relevée
export function anomaliePrincipale(rapport) {
    let meilleure = null;
    for (const a of rapport.anomalies ?? []) {
        if (!meilleure) { meilleure = a; continue; }
        const g = GRAVITES.indexOf(a.gravite) - GRAVITES.indexOf(meilleure.gravite);
        const f = (a.fois ?? 1) - (meilleure.fois ?? 1);
        if (g > 0 || (g === 0 && f > 0) || (g === 0 && f === 0 && (a.t ?? Infinity) < (meilleure.t ?? Infinity))) meilleure = a;
    }
    return meilleure;
}

// Texte affichable sans risque (titre, ligne de l'issue) : lettres, chiffres, espaces et tirets (sans point : pas de
// lien automatique de GitHub sur « www.exemple.fr »)
function propre(valeur, max) {
    return String(valeur ?? '').replace(/[^\p{L}\p{N} -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}
// Pour un libellé GitHub : minuscules sans accents, [a-z0-9-]
function slug(valeur, max) {
    return String(valeur).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
        .slice(0, max).replace(/^-+|-+$/g, '') || 'x';
}

// Signature d'un rapport (rapports de même signature : une seule issue) :
//   type  = type de l'anomalie principale (voir anomaliePrincipale) ; sans anomalie : « erreur-affichee » si le joueur a vu
//           un message d'erreur (champ message), sinon « sans-anomalie » ;
//   appareil = classe d'appareil du jeu (contexte.appareil de l'anomalie principale : « ordinateur », « tablette iOS »,
//           « téléphone Android »… ; sinon champ appareil du rapport ; sinon « inconnu ») : même clé que
//           groupReports de js/AnomalyReport.js et tools/rapports.mjs (type, appareil, version) ;
//   version = numéro de version du jeu (rapport.version).
// gravite : celle de l'anomalie principale ; erreur affichée : grave ; sans anomalie : info.
// libelle : « sig:<type>/<appareil>/v<version> » en [a-z0-9-], 50 caractères au plus (limite des libellés GitHub).
export function signature(rapport) {
    const principale = anomaliePrincipale(rapport);
    const type = principale?.type ?? (rapport.message ? 'erreur-affichee' : 'sans-anomalie');
    const gravite = principale?.gravite ?? (rapport.message ? 'grave' : 'info');
    const appareil = propre(principale?.contexte?.appareil ?? rapport.appareil, 32) || 'inconnu';
    const version = rapport.version;
    const fin = `/v${version}`;
    const appareilSlug = slug(appareil, 16);
    const typeSlug = slug(type, 50 - 'sig:'.length - 1 - appareilSlug.length - fin.length);
    return { type, appareil, version, gravite, principale, texte: `${type} | ${appareil} | v${version}`, libelle: `sig:${typeSlug}/${appareilSlug}${fin}` };
}

// --- Markdown ---
// Bloc de code : aucune suite de trois accents graves dans le texte (un espace sans chasse entre eux), le bloc ne peut
// donc pas être refermé par le texte ; GitHub n'interprète ni mention, ni lien, ni HTML dans un bloc de code.
export function blocDeCode(contenu, langage = 'text') {
    const neutre = String(contenu).replace(/`{3,}/g, (suite) => suite.split('').join('​'));
    return '```' + langage + '\n' + neutre + '\n```';
}

export function titreIssue(sig) {
    return `[rapport] ${propre(sig.type, 64)} · ${sig.appareil} · v${sig.version}`;
}

// Lignes de tête (hors bloc de code : seulement des valeurs passées par propre ou slug)
function entete(rapport, sig, recu) {
    const p = sig.principale;
    const avion = propre(p?.contexte?.avion, 20) || '?';
    const carte = propre(rapport.carte ?? p?.contexte?.carte, 32) || '?';
    // (types déjà limités à [a-z0-9-] par le schéma, gravité à la liste fermée, fois à un nombre)
    const autres = (rapport.anomalies ?? []).filter((a) => a !== p).map((a) => `${a.type} (${a.gravite}${a.fois > 1 ? `, ×${Math.round(a.fois)}` : ''})`);
    return [
        `Signature : ${sig.texte}`,
        `Gravité : ${sig.gravite} · carte : ${carte} · avion : ${avion} · reçu le ${recu}`,
        `Autres anomalies : ${autres.length ? autres.slice(0, 20).join(' ; ') : 'aucune'}`,
    ].join('\n');
}

// Parties en bloc de code : message et mot du joueur, anomalie principale, journal, rapport complet (JSON compact)
function blocs(rapport, sig, place) {
    const sortie = [];
    if (rapport.message) sortie.push('Message d\'erreur affiché :\n\n' + blocDeCode(rapport.message));
    if (rapport.commentaire) sortie.push('Mot du joueur :\n\n' + blocDeCode(rapport.commentaire));
    if (sig.principale) sortie.push('Anomalie principale :\n\n' + blocDeCode(JSON.stringify(sig.principale, null, 1), 'json'));
    const { journal, ...reste } = rapport;
    if (journal) sortie.push('Journal :\n\n' + blocDeCode(journal));
    let json = JSON.stringify(reste);
    const deja = sortie.join('\n\n').length;
    const libre = place - deja - 200;
    if (json.length > libre) json = json.slice(0, Math.max(0, libre)) + TRONQUE;
    sortie.push('Rapport complet (JSON nettoyé par le relais) :\n\n' + blocDeCode(json, 'json'));
    return sortie.join('\n\n');
}

export function corpsIssue(rapport, sig, recu) {
    const tete = [
        `<!-- esme-signature: ${sig.texte.replace(/-{2,}/g, '-')} -->`,
        'Rapport envoyé depuis le simulateur (relais esme-rapports). Les rapports suivants de même signature arrivent en commentaires.',
        '',
        entete(rapport, sig, recu),
    ].join('\n');
    return tete + '\n\n' + blocs(rapport, sig, CORPS_ISSUE_MAX - tete.length);
}

export function corpsCommentaire(rapport, sig, recu) {
    const tete = [ MARQUEUR_RAPPORT, 'Nouveau rapport de même signature.', '', entete(rapport, sig, recu) ].join('\n');
    return tete + '\n\n' + blocs(rapport, sig, CORPS_ISSUE_MAX - tete.length);
}
