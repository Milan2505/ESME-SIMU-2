// Banc de mesure des nuages (chantier « nuages zéro défaut », docs/nuages-zero-defaut.md §3.8) : joue les scénarios d'un
// lot de la matrice (tools/nuages/matrice.mjs) sur une copie du site, dans Chromium AVEC fenêtre sur la vraie carte
// graphique (tools/mesure-commun.mjs), relève chaque scénario par la sonde (sonde.mjs, horloge imposée), le place par le
// pilote (pilote.mjs), le mesure (metriques.mjs), le juge (seuils.mjs), garde une image et une courte séquence. Extérieur
// au jeu : aucune ligne du jeu ne change pour lui, il mesure aussi la copie de référence (--copie).
//
//   node tools/nuages/banc.mjs --lot=<nom> --serie=<avant|apres|nom> [--copie=<dossier>] [--scenario=<id>[,<id>…]]
//        [--reprise] [--repetitions=N] [--sans-captures] [--sortie=<dossier>] [--profil=rtx|intel|iphone] [--masques]
//        [--garder] [--releves=<dossier>]
//   node tools/nuages/banc.mjs --remesurer --lot=<nom> --serie=<nom> [--sortie=<dossier>] [--releves=<dossier>]
//        (métriques et verdicts de metriques.json refaits sur les relevés gardés, sans navigateur)
//   node tools/nuages/banc.mjs --planchers --lot=repetabilite --serie=<nom> [--sortie=<dossier>]
//        (plancher de bruit de chaque métrique d'une série à plusieurs passages, contre son seuil ; planchers.json)
//   node tools/nuages/banc.mjs --cout --copies=<A>,<B> [--tours=3] [--lot=cout] [--sortie=<dossier>]
//   node tools/nuages/banc.mjs --simulation --lot=<nom> --serie=<nom> …   (relevés de synthèse, aucun navigateur : exerce
//        sorties, reprise et rapport ; --simulation-echec : un scénario toujours non valable ; --arret-apres=N : arrêt
//        brutal après N scénarios, comme un processus tué)
// Aussi par tools/scintillement.mjs --matrice=<lot> et tools/stabilite.mjs --matrice=<lot> (mêmes options).
//
// Sorties d'une série : docs/captures/nuages-zero-defaut/<série>/ (lots cause-N : causes/cause-NN/<série>/) : par scénario
// <id>.jpg (960 × 540) et <id>.webm (cadrage detail de la sonde, VP9 ; repli <id>.gif sans perte), metriques.json écrit
// après chaque scénario (--reprise saute ce qui est fait). Budget : 45 Mo par série, annoncé en fin de série.
// --garder : relevé brut de chaque scénario valable dans .nzd/releves/<série>/ (lots cause-N : sous-dossier
// cause-NN) : <id>.releve.gz, passages suivants <id>.passage-N.releve.gz (v8.serialize puis gzip, ~12 Mo, hors dépôt). Une
// métrique corrigée plus tard se réapplique par --remesurer à une série déjà jouée (la série « avant » ne se rejoue pas).
// --repetitions=N : N passages de la liste, chacun dans son propre lancement du navigateur (le bruit d'un lancement à
// l'autre est celui qui sépare deux séries) ; valeurs = médiane, `essais` et `dispersion` gardés.
// Verrou commun de la carte graphique (tools/verrou-gpu.mjs) : pris avant le premier navigateur (séries, coût), gardé jusqu'à
// la sortie ; un autre banc qui le tient fait attendre (ESME_VERROU_GPU_ATTENTE minutes au plus) : voir verrouGpu().
// Code de sortie : 0 tout valable, 1 un scénario au moins en échec (non valable deux fois, ou page bloquée), 2 usage.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import { cpus } from 'node:os';
import { execFileSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT, LAUNCH, chromium, serve, gamePage } from '../mesure-commun.mjs';
import { prendreVerrouGpu } from '../verrou-gpu.mjs';
import { startFlight } from '../captures.mjs';
import { png, gifGris, encoderSequence, versJpeg } from './media.mjs';
import { imageBascule } from './metriques.mjs';

export const CAPTURES = resolve(ROOT, 'docs/captures/nuages-zero-defaut');
export const BUDGET_SERIE = 45e6;              // octets par série (consigne)
export const SCENARIOS_SERIE = 265;            // scénarios d'une série complète (consigne du budget ; 261 avant le lot halo)
export const RELEVES = resolve(ROOT, '.nzd/releves');   // relevés bruts gardés (--garder), hors dépôt
// Séquence visée : 45 Mo pour 261 scénarios font 172 Ko chacun, metriques.json compris (~10 Ko par scénario) ; l'image
// JPEG (960 de large, qualité QUALITE_JPEG de media.mjs) en prend 10 à 35 Ko, la séquence le reste avec une marge (le
// débit constant de VP9 déborde sur une séquence de 3,5 s ; il reste souvent sous la cible). Mesures : §3.8
export const OCTETS_SEQUENCE = 120_000;
export const DELAI_SCENARIO = 120_000;         // ms : une page bloquée n'arrête pas la série
const DELAI_PAGE = 300_000;                    // ms : chargement d'une page (menus, carte, hangar, départ)

// --- Profils (§3.3) ----------------------------------------------------------------------------------------------------

// rtx et intel : écran de portable 1280 × 720 en densité 1,5, résolution du jeu figée à 1 (sauf événement resolution) ;
// iphone : comme tools/scintillement.mjs --iphone (Chromium qui se présente comme un iPhone 13 à l'horizontale : le jeu
// prend les réglages d'iPhone, sans lissage temporel ; pas le GPU d'un iPhone)
const ECRAN_PC = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 };
export const PROFILS = {
    rtx: { cadence: 60, lancement: [], contexte: ECRAN_PC },
    intel: { cadence: 30, lancement: ['--force_low_power_gpu'], contexte: ECRAN_PC },
    iphone: { cadence: 30, lancement: [], contexte: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }, tactile: true },
};
// (marque de nos navigateurs dans la liste des processus : le relevé de coût reconnaît les AUTRES Chromium de mesure)
const MARQUE = `--nzd-banc=${process.pid}`;

// Verrou commun de la carte graphique (tools/verrou-gpu.mjs, 05/12/2026) : un seul banc de mesure sur la carte graphique à
// la fois, toutes copies du dépôt confondues. Le relevé de coût de la cause 1 a tourné pendant un test Playwright d'un autre
// chantier sur la même carte (image 7,4-7,9 ms au lieu de 5,9-6,0 ms sur la RTX, nuages 2,13 ms des deux côtés) sans que
// attendreCalme() le voie. Pris avant le premier navigateur : ouvrir() (séries des lots de la matrice, lot e2e compris ;
// tools/nuages/defauts.mjs) et cout() avant sa première attente de machine calme ; une fois par processus, gardé jusqu'à sa
// sortie (pas de trou entre deux passages où un autre banc s'intercale) ; jamais sans navigateur (--simulation,
// --remesurer, --planchers). ESME_VERROU_GPU_ATTENTE : attente au plus, en minutes (60 par défaut), puis erreur qui nomme le
// tenant. attendreCalme() reste le second filet (bancs qui ne prennent pas le verrou).
let verrou = null;
export function verrouGpu() {
    verrou ??= prendreVerrouGpu({ nom: 'tools/nuages/banc.mjs', attenteMax: Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 60) * 60_000 })
        .catch((e) => { verrou = null; throw e; });
    return verrou;
}

// Navigateur d'un profil sur une copie : { profil, serveur, navigateur, contexte, atelier(), fermer() }. LAUNCH et CONTEXT
// de mesure-commun.mjs ne sont pas modifiés (d'autres outils les règlent à l'import) : options copiées
export async function ouvrir(profil, { copie = ROOT, serveur = null } = {}) {
    // (verrou en premier : rien ne se lance avant lui)
    await verrouGpu();
    const p = PROFILS[profil];
    if (!p) throw new Error(`profil inconnu : ${profil} (${Object.keys(PROFILS).join(', ')})`);
    const contexteOptions = { ...p.contexte, serviceWorkers: 'block' };
    if (p.tactile) contexteOptions.userAgent = (await import(pathToFileURL(resolve(ROOT, 'tests/e2e/webkit-iphone.js')).href)).IPHONE_UA;
    const args = LAUNCH.args.filter((a) => a !== '--force_low_power_gpu').concat(p.lancement, MARQUE);
    const propre = !serveur;
    serveur ??= await serve(copie);
    const navigateur = await chromium.launch({ ...LAUNCH, args });
    const contexte = await navigateur.newContext(contexteOptions);
    // Atelier : page vide du même navigateur, dans un autre contexte (gamePage prend la première page du contexte du jeu),
    // à une adresse localhost (contexte sûr : WebCodecs) ; encode séquences et JPEG
    let atelier = null;
    return {
        profil, serveur, navigateur, contexte, copie,
        async atelier() {
            if (atelier && !atelier.isClosed()) return atelier;
            const c = await navigateur.newContext();
            atelier = await c.newPage();
            const url = `${serveur.url}__nzd-atelier`;
            await atelier.route(url, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>atelier du banc</title>' }));
            await atelier.goto(url);
            return atelier;
        },
        async fermer() {
            await navigateur.close().catch(() => {});
            if (propre) serveur.close();
        },
    };
}

// --- Modules des autres lots -------------------------------------------------------------------------------------------

// Chargés à la demande : le banc tourne en --simulation avant qu'ils existent (remplaçants minimaux, signalés)
async function charger(nom) {
    const url = new URL(`./${nom}`, import.meta.url);
    if (!existsSync(fileURLToPath(url))) return null;
    return import(url.href);
}
export async function modules({ simulation = false } = {}) {
    const [matrice, metriques, seuils, sonde, pilote] = await Promise.all(['matrice.mjs', 'metriques.mjs', 'seuils.mjs', 'sonde.mjs', 'pilote.mjs'].map(charger));
    const manque = [];
    if (!matrice) manque.push('matrice.mjs');
    if (!metriques) manque.push('metriques.mjs');
    if (!seuils) manque.push('seuils.mjs');
    if (!simulation) {
        if (!sonde) manque.push('sonde.mjs');
        if (!pilote) manque.push('pilote.mjs');
        if (manque.length) throw Object.assign(new Error(`modules absents (${manque.join(', ')}) ; --simulation tourne sans eux`), { usage: true });
    } else if (manque.length) console.log(`[banc] simulation avec remplaçants pour ${manque.join(', ')} (lots pas encore sur le disque)`);
    return {
        matrice: matrice ?? REMPLACANTS.matrice, metriques: metriques ?? REMPLACANTS.metriques, seuils: seuils ?? REMPLACANTS.seuils,
        sonde, pilote, remplacants: manque,
    };
}

// --- Outils ------------------------------------------------------------------------------------------------------------

const attente = (ms) => new Promise((r) => setTimeout(r, ms));
function avecDelai(promesse, ms, quoi) {
    let minuterie;
    return Promise.race([promesse, new Promise((_, non) => { minuterie = setTimeout(() => non(Object.assign(new Error(`${quoi} : plus de ${Math.round(ms / 1000)} s`), { delai: true })), ms); })])
        .finally(() => clearTimeout(minuterie));
}
const mediane = (v) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
function ecrireJson(fichier, objet) {
    // (écrit à côté puis renommé : un arrêt brutal pendant l'écriture ne laisse jamais un fichier tronqué)
    mkdirSync(dirname(fichier), { recursive: true });
    writeFileSync(`${fichier}.tmp`, JSON.stringify(objet, null, 1));
    renameSync(`${fichier}.tmp`, fichier);
}
function commitDe(copie) {
    try {
        const id = execFileSync('git', ['-C', copie, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        const modifie = execFileSync('git', ['-C', copie, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim().length > 0;
        return { id, modifie };
    } catch { return { id: null, modifie: null }; }
}
const taille = (f) => (existsSync(f) ? statSync(f).size : 0);
const mo = (o) => `${(o / 1e6).toFixed(2)} Mo`;

// N images du jeu (rappels de requestAnimationFrame, donc images de l'horloge imposée par la sonde)
export function attendreImages(page, n) {
    return page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r(k) : requestAnimationFrame(f)); requestAnimationFrame(f); }), Math.max(1, n));
}

// Carte graphique lue dans la page (nom du moteur WebGL)
async function carteGraphique(page) {
    return page.evaluate(() => {
        const gl = window.esmeDebug?.renderer?.getContext?.();
        if (!gl) return null;
        const e = gl.getExtension('WEBGL_debug_renderer_info');
        return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }).catch(() => null);
}

// Dossier d'une série : lots cause-N à part (§3.8)
export function dossierSerie(lot, serie) {
    const m = /^cause-(\d+)$/.exec(lot ?? '');
    if (lot === 'halo') return resolve(CAPTURES, 'causes', 'halo', serie);
    return m ? resolve(CAPTURES, 'causes', `cause-${m[1].padStart(2, '0')}`, serie) : resolve(CAPTURES, serie);
}

// --- Relevés gardés (--garder, --remesurer ; §3.8) ----------------------------------------------------------------------

// Dossier des relevés bruts d'une série : lots cause-N à part, comme les captures (un scénario commun à deux lots a un
// relevé par lot : chaque metriques.json se refait sur ce qu'il a lui-même mesuré)
export function dossierReleves(lot, serie) {
    const m = /^cause-(\d+)$/.exec(lot ?? '');
    if (lot === 'halo') return resolve(RELEVES, serie, 'halo');
    return m ? resolve(RELEVES, serie, `cause-${m[1].padStart(2, '0')}`) : resolve(RELEVES, serie);
}
// Nom du relevé d'un passage (compté de 1) : le premier sans suffixe
export const fichierReleve = (id, passage = 1) => (passage > 1 ? `${id}.passage-${passage}.releve.gz` : `${id}.releve.gz`);

// Même format que defauts.mjs --garder : v8.serialize (tableaux typés gardés tels quels) puis gzip rapide. Écrit à côté
// puis renommé : un arrêt brutal ne laisse pas un relevé tronqué qui passerait pour bon
export function ecrireReleve(dossier, id, releve, passage = 1) {
    mkdirSync(dossier, { recursive: true });
    const fichier = resolve(dossier, fichierReleve(id, passage));
    writeFileSync(`${fichier}.tmp`, gzipSync(serialize(releve), { level: 1 }));
    renameSync(`${fichier}.tmp`, fichier);
    return fichier;
}
export function lireReleve(dossier, id, passage = 1) {
    const fichier = resolve(dossier, fichierReleve(id, passage));
    return existsSync(fichier) ? deserialize(gunzipSync(readFileSync(fichier))) : null;
}

// --- Validité (§3.4) ---------------------------------------------------------------------------------------------------

// Contrôles du banc sur un relevé (§3.3, §3.7), gardés dans metriques.json (etat.controles) :
// - cadence : temps simulé écoulé pendant la mesure contre images / cadence (s), images sautées par le jeu ;
// - départ : écart entre la pose de l'appareil à l'appel de depart() et le point de départ de sa trajectoire (m), temps du
//   pilote à la fin (il doit valoir la durée du mouvement, appareil figé) ;
// - phase fixe : plus grand écart de position (m) et d'orientation (°) de la caméra entre la première image fixe et les
//   suivantes ; chemin de la caméra pendant le mouvement (m), pour information.
// pilote : état rendu par pilote.etat après la mesure, repere : ce que preparer a rendu (null : contrôles du pilote omis)
export function controles(releve, scenario, pilote = null, repere = null) {
    const e = releve.etat ?? {}, images = releve.images ?? [], cadence = releve.cadence ?? scenario.cadence;
    const c = { images: images.length, cadence, tempsSimule: e.tempsSimule ?? null, tempsAttendu: images.length / cadence,
        imagesSautees: e.imagesSautees ?? 0, imagesRedessinees: e.imagesRedessinees ?? 0 };
    c.ecartTemps = Number.isFinite(c.tempsSimule) ? Math.abs(c.tempsSimule - c.tempsAttendu) : null;
    const pos = (i) => i.camera?.position, quat = (i) => { const q = i.camera?.quaternion; return Array.isArray(q) ? q : q ? [q.x, q.y, q.z, q.w] : null; };
    const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI;
    const fixes = images.filter((i) => i.phase === 'fixe' && pos(i) && quat(i)), mouvement = images.filter((i) => i.phase === 'mouvement' && pos(i));
    c.cameraFixe = fixes.length > 1 ? {
        position: Math.max(...fixes.map((i) => distance(pos(i), pos(fixes[0])))), rotation: Math.max(...fixes.map((i) => angle(quat(i), quat(fixes[0])))),
    } : null;
    let chemin = 0;
    for (let k = 1; k < mouvement.length; k++) chemin += distance(pos(mouvement[k]), pos(mouvement[k - 1]));
    c.cameraMouvement = mouvement.length > 1 ? { chemin, premierPas: distance(pos(mouvement[1]), pos(mouvement[0])) } : null;
    if (pilote) {
        const T = scenario.images.mouvement / cadence, r0 = pilote.releve?.[0], d = repere?.depart;
        c.pilote = { parti: pilote.parti, fige: pilote.fige, t: pilote.t, duree: T,
            // (écart exact relevé par le pilote à l'appel de depart() ; à défaut celui des positions arrondies du compte rendu)
            ecartDepart: Number.isFinite(pilote.ecartDepart) ? pilote.ecartDepart : r0 && d ? Math.hypot(r0.x - d.x, r0.y - d.y, r0.z - d.z) : null };
        // (avions distants, relus à la fin de la mesure : connus du réseau, modèle affiché, dans l'image, non cachés par
        // l'appareil piloté)
        if (scenario.joueurs) {
            const l = pilote.distants ?? [];
            c.distants = { demandes: scenario.joueurs, presents: l.filter((x) => x.present).length, affiches: l.filter((x) => x.modele).length, dansLeCadre: l.filter((x) => x.modele && x.cadre).length,
                visibles: l.filter((x) => x.modele && x.cadre && !x.masque).length };
        }
        // (événement du scénario : fait par le pilote à mi-mouvement, avec son effet)
        if (scenario.evenement) c.evenement = (pilote.evenements ?? []).find((x) => x.nom === scenario.evenement) ?? null;
        // (bascule de vue : la mesure écarte l'image où le scénario la place, imageBascule ; le pilote l'a-t-il faite là ?
        // l'image i est prise au temps (i + 1) / cadence)
        if (scenario.camera === 'changement') {
            const vue = (pilote.evenements ?? []).find((x) => x.nom === 'vue');
            c.bascule = { attendue: imageBascule(scenario, images), image: vue ? Math.ceil(vue.t * cadence - 1e-6) - 1 : null };
        }
    }
    return c;
}

// Tolérances des contrôles : le temps simulé est une somme de flottants (10^-12 s près) ; la caméra figée est reposée à
// l'identique ; le point de départ du pilote est arrondi à 0,1 m dans son compte rendu
const TOLERANCES = { temps: 1e-6, position: 1e-3, rotation: 1e-3, depart: 0.2 };

// Relevé valable : phase « vol » pendant toute la mesure, aucune erreur de page, le nombre d'images demandé, cadence
// imposée tenue, appareil parti au départ de la mesure et figé à la fin du mouvement, caméra immobile en phase fixe
export function valable(releve, scenario, erreursPage = [], pilote = null, repere = null) {
    if (!releve) return { ok: false, raison: 'aucun relevé' };
    const e = releve.etat ?? {};
    const phases = Array.isArray(e.phaseJeu) ? e.phaseJeu : [e.phaseJeu];
    if (phases.some((p) => p !== 'vol')) return { ok: false, raison: `phase du jeu ${[...new Set(phases)].join(', ')} (vol attendu)` };
    const erreurs = [...(e.erreurs ?? []), ...erreursPage];
    if (erreurs.length) return { ok: false, raison: `erreurs de page : ${[...new Set(erreurs)].slice(0, 3).join(' | ').slice(0, 300)}` };
    const voulu = scenario.images.mouvement + scenario.images.fixe, eu = releve.images?.length ?? 0;
    if (eu !== voulu) return { ok: false, raison: `${eu} images relevées sur ${voulu}` };
    const c = controles(releve, scenario, pilote, repere);
    if (c.imagesSautees) return { ok: false, raison: `cadence non tenue : ${c.imagesSautees} image(s) sautée(s) par le jeu` };
    if (c.ecartTemps !== null && c.ecartTemps > TOLERANCES.temps) return { ok: false, raison: `cadence non tenue : ${c.tempsSimule.toFixed(4)} s simulées pour ${eu} images à ${c.cadence} i/s (${c.tempsAttendu.toFixed(4)} s attendues)` };
    if (c.pilote) {
        if (!c.pilote.parti || !c.pilote.fige || Math.abs(c.pilote.t - c.pilote.duree) > TOLERANCES.temps) return { ok: false, raison: `pilote non synchronisé : parti ${c.pilote.parti}, figé ${c.pilote.fige}, t = ${c.pilote.t} s pour un mouvement de ${c.pilote.duree} s` };
        if (c.pilote.ecartDepart !== null && c.pilote.ecartDepart > TOLERANCES.depart) return { ok: false, raison: `appareil à ${c.pilote.ecartDepart.toFixed(2)} m de son point de départ à l'appel de depart()` };
    }
    // Un scénario à avions distants sans avion distant à l'image, ou à événement sans événement, mesure autre chose que ce
    // qu'il annonce : non valable (tous connus du réseau et affichés, deux au moins dans l'image sans être cachés par
    // l'appareil piloté : le troisième est derrière le nuage par construction ; événement fait)
    if (c.distants && (c.distants.presents < c.distants.demandes || c.distants.affiches < c.distants.demandes || c.distants.visibles < Math.min(2, c.distants.demandes))) return { ok: false, raison: `avions distants : ${c.distants.presents} connus, ${c.distants.affiches} affichés, ${c.distants.dansLeCadre} dans l'image, ${c.distants.visibles} non cachés par l'appareil sur ${c.distants.demandes}` };
    if (c.pilote && scenario.evenement && !c.evenement) return { ok: false, raison: `événement ${scenario.evenement} non déclenché par le pilote` };
    // (bascule de vue ailleurs qu'à l'image écartée par la mesure : la coupure compterait pour une saute, ou une vraie
    // saute passerait pour la coupure)
    if (c.bascule && c.bascule.image !== c.bascule.attendue) return { ok: false, raison: `bascule de vue ${c.bascule.image === null ? 'non faite par le pilote' : `à l'image ${c.bascule.image}`} (attendue à l'image ${c.bascule.attendue})` };
    if (c.cameraFixe && (c.cameraFixe.position > TOLERANCES.position || c.cameraFixe.rotation > TOLERANCES.rotation)) return { ok: false, raison: `phase fixe pas fixe : caméra déplacée de ${c.cameraFixe.position.toFixed(4)} m, tournée de ${c.cameraFixe.rotation.toFixed(4)}°` };
    return { ok: true };
}

// --- Exploitation d'un relevé : métriques, verdict, fichiers -----------------------------------------------------------

function normaliserMesure(r) {
    if (r && typeof r === 'object' && 'valeurs' in r && typeof r.valeurs === 'object') return { valeurs: r.valeurs, sansObjet: r.sansObjet ?? {}, details: r.details };
    const { sansObjet = {}, ...valeurs } = r ?? {};
    return { valeurs, sansObjet };
}

// Image de la sonde : Buffer / Uint8Array PNG, adresse data:, ou points bruts { largeur, hauteur, donnees, canaux? }
function versPng(image) {
    if (!image) return null;
    if (typeof image === 'string') return Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
    if (image instanceof Uint8Array) return Buffer.from(image);
    if (image.donnees) {
        const l = image.largeur, h = image.hauteur, c = image.canaux ?? image.donnees.length / (l * h);
        return png(l, h, image.donnees instanceof Uint8Array ? image.donnees : Uint8Array.from(image.donnees), c);
    }
    if (image.png) return versPng(image.png);
    throw new Error('capture de la sonde : format inconnu');
}

// Séquence du cadrage detail : WebM par l'atelier (navigateur), sinon GIF sans perte écrit ici, raccourci (dernières images
// consécutives gardées : le scintillement se voit d'une image à la suivante) jusqu'à tenir dans le budget
async function ecrireSequence(releve, scenario, dossier, atelier, octetsVises) {
    const d = releve.detail, images = (releve.images ?? []).map((i) => i.detail).filter(Boolean);
    if (!d || !images.length) return null;
    const cadence = releve.cadence ?? scenario.cadence ?? 60;
    if (atelier) {
        try {
            const { donnees } = await encoderSequence(atelier, { largeur: d.largeur, hauteur: d.hauteur, images, cadence, octetsVises });
            writeFileSync(resolve(dossier, `${scenario.id}.webm`), donnees);
            return `${scenario.id}.webm`;
        } catch (e) {
            console.log(`   séquence WebM impossible (${e.message.split('\n')[0]}) : GIF à la place`);
        }
    }
    const gris = images.map((im) => {
        if (im.length === d.largeur * d.hauteur) return im;
        const c = im.length / (d.largeur * d.hauteur), g = new Uint8Array(d.largeur * d.hauteur);
        for (let i = 0; i < g.length; i++) g[i] = Math.round(0.2126 * im[i * c] + 0.7152 * im[i * c + 1] + 0.0722 * im[i * c + 2]);
        return g;
    });
    let suite = gris, gif = gifGris(d.largeur, d.hauteur, suite, cadence);
    while (gif.length > octetsVises * 1.5 && suite.length > 8) {
        suite = suite.slice(Math.floor(suite.length / 2));
        gif = gifGris(d.largeur, d.hauteur, suite, cadence);
    }
    writeFileSync(resolve(dossier, `${scenario.id}.gif`), gif);
    return `${scenario.id}.gif`;
}

// Résumé de l'état gardé dans metriques.json (le relevé brut n'est pas gardé : plusieurs dizaines de Mo)
function resumeEtat(releve, extra = {}) {
    const anomalies = releve.anomalies ?? [];
    const familles = {};
    for (const a of anomalies) { const f = a.famille ?? a.family ?? 'autre'; familles[f] = (familles[f] ?? 0) + 1; }
    return {
        ...(releve.etat ?? {}), compose: releve.compose ?? releve.etat?.compose ?? false,
        remises: releve.remises ?? [], anomalies: anomalies.slice(0, 20), anomaliesParFamille: familles,
        // (cadrage detail choisi à l'exécution par une règle sur l'image : gardé, pour savoir ce qui a été mesuré)
        detail: releve.detail ?? null,
        lointainMesurable: releve.lointain !== null && releve.lointain !== undefined, ...extra,
    };
}

export async function exploiter(releve, scenario, { api, reference = null }) {
    const { valeurs, sansObjet, details } = normaliserMesure(await api.metriques.mesurer(releve, scenario));
    const verdict = api.seuils.juger(valeurs, scenario, reference);
    // (détails des métriques gardés s'ils sont courts : metriques.json reste lisible)
    // (profils du halo gardés à part : la preuve d'un liseré se lit dans leur forme, et les autres détails sont souvent longs)
    const court = details && JSON.stringify(details).length <= 4000 ? details : details?.halo ? { halo: details.halo } : undefined;
    return { valeurs, sansObjet, verdict, details: court };
}

// Options de la sonde pour un scénario (sonde.mjs : demarrer) ; segment de coût : temps réel, 300 images après 2 s
// Options du pilote : la graine de l'événement « graine » vient de la matrice (le pilote en garde une copie par défaut)
const optionsPilote = (api) => ({ graineEvenement: api.matrice.GRAINES?.evenement });
// (silhouette de l'appareil piloté : scénarios du halo autour de l'avion seulement, hors segment de coût)
const optionsSonde = (s, cout, api = null) => ({ stabilisation: s.images.stabilisation, mouvement: s.images.mouvement, fixe: s.images.fixe, cout, scenario: s.id, cadence: s.cadence ?? PROFILS[s.profil]?.cadence,
    silhouette: !cout && Boolean(api?.matrice?.avecSilhouette?.(s)) });

// --- Un scénario dans une page -----------------------------------------------------------------------------------------

// Joue un scénario dans une page déjà en vol (profil, carte, préréglage, appareil du scénario) :
// preparer, stabilisation, demarrer / attente / arreter, mesurer, juger, image et séquence.
// options : { api (modules()), dossier (sortie ; aucun fichier sans), captures (true), atelier (page ou null),
//             reference (entrée « avant » du scénario), octetsSequence, erreurs (tableau des erreurs de la page),
//             garder ({ dossier, passage } : relevé brut écrit s'il est valable) }
// -> { valable, raison?, valeurs, sansObjet, verdict, etat, fichiers, duree }
export async function jouer(page, scenario, options = {}) {
    const { api, dossier = null, captures = true, atelier = null, reference = null, octetsSequence = OCTETS_SEQUENCE, erreurs = [] } = options;
    const t0 = Date.now(), dejaVues = erreurs.length;
    // (ce que le pilote rend : combinaison composée, nuage choisi… gardé dans l'état du scénario)
    const prepare = await api.pilote.preparer(page, scenario, optionsPilote(api));
    const extra = prepare && typeof prepare === 'object' ? { pilote: prepare, ...(prepare.compose !== undefined ? { compose: prepare.compose } : {}) } : {};
    // (stabilisation comptée par la sonde, horloge imposée déjà armée : mêmes images d'un passage à l'autre)
    await api.sonde.demarrer(page, optionsSonde(scenario, false, api));
    const releve = await api.sonde.arreter(page, { delai: DELAI_SCENARIO - 15_000 });
    // (événements faits par le pilote pendant la mesure : vue, météo, résolution…)
    // (état du pilote illisible : les contrôles du départ, des avions distants et de l'événement ne se feraient pas, et
    // le scénario passerait pour valable sans eux)
    let pilErreur = null;
    const pil = await api.pilote.etat?.(page).catch((e) => { pilErreur = e.message.split('\n')[0]; return null; });
    if (pilErreur) return { valable: false, raison: `état du pilote illisible : ${pilErreur}`, etat: releve ? resumeEtat(releve, extra) : null, duree: (Date.now() - t0) / 1000 };
    // (état du jeu après la mesure : l'effet d'un événement s'y relit, et où sont les avions distants dans l'image)
    if (pil) Object.assign(extra, { evenementsPilote: pil.evenements, meteoPilote: pil.meteo,
        finPilote: { couverture: pil.couverture, graine: pil.graine, prereglage: pil.prereglage, rapport: pil.rapport, vue: pil.vue }, distants: pil.distants?.length ? pil.distants : undefined });
    if (releve) extra.controles = controles(releve, scenario, pil, prepare?.repere);
    const v = valable(releve, scenario, erreurs.slice(dejaVues), pil, prepare?.repere);
    if (!v.ok) return { valable: false, raison: v.raison, etat: releve ? resumeEtat(releve, extra) : null, duree: (Date.now() - t0) / 1000 };
    // (gardé avant la mesure : une métrique qui échoue ne fait pas perdre le relevé)
    if (options.garder) ecrireReleve(options.garder.dossier, scenario.id, releve, options.garder.passage ?? 1);
    const { valeurs, sansObjet, verdict, details } = await exploiter(releve, scenario, { api, reference });
    const fichiers = {};
    if (captures && dossier) {
        mkdirSync(dossier, { recursive: true });
        const image = versPng(await api.sonde.capture(page));
        if (image) {
            if (atelier) { writeFileSync(resolve(dossier, `${scenario.id}.jpg`), await versJpeg(atelier, image, 960)); fichiers.image = `${scenario.id}.jpg`; } else { writeFileSync(resolve(dossier, `${scenario.id}.png`), image); fichiers.image = `${scenario.id}.png`; }
        }
        const s = await ecrireSequence(releve, scenario, dossier, atelier, octetsSequence);
        if (s) fichiers.sequence = s;
    }
    // (--masques : dernier masque du relevé, image entière et cadrage detail, pour le regarder ; hors budget, hors rapport)
    if (options.masques && dossier && releve.masques?.length) {
        mkdirSync(dossier, { recursive: true });
        const m = releve.masques[releve.masques.length - 1];
        writeFileSync(resolve(dossier, `${scenario.id}.masque.png`), png(releve.plein.largeur, releve.plein.hauteur, m.plein, 1));
        writeFileSync(resolve(dossier, `${scenario.id}.masque-detail.png`), png(releve.detail.largeur, releve.detail.hauteur, m.detail, 1));
        // (où ça scintille : dernière image du cadrage detail, et écart moyen d'une image fixe à la suivante, × 16)
        const fixes = releve.images.filter((i) => i.phase === 'fixe').map((i) => i.detail), n = releve.detail.largeur * releve.detail.hauteur;
        if (fixes.length > 1) {
            const ecart = new Float32Array(n);
            for (let k = 1; k < fixes.length; k++) for (let i = 0; i < n; i++) ecart[i] += Math.abs(fixes[k][i] - fixes[k - 1][i]);
            writeFileSync(resolve(dossier, `${scenario.id}.detail.png`), png(releve.detail.largeur, releve.detail.hauteur, fixes[fixes.length - 1], 1));
            writeFileSync(resolve(dossier, `${scenario.id}.ecart-fixe.png`), png(releve.detail.largeur, releve.detail.hauteur, Uint8Array.from(ecart, (v) => Math.min(255, Math.round(v / (fixes.length - 1) * 16))), 1));
        }
        // (halo : dernier relevé de la silhouette de chaque phase, luminance du recadrage et bord de la silhouette en noir)
        for (const [nom, forme] of Object.entries(api.metriques.silhouettesParPhase?.(releve) ?? {})) {
            const { largeur: l, hauteur: ht } = forme, vue = Uint8Array.from(forme.luminance);
            for (let y = 0; y < ht; y++) for (let x = 0; x < l; x++) {
                const i = y * l + x;
                if (forme.silhouette[i] && ((x > 0 && !forme.silhouette[i - 1]) || (x < l - 1 && !forme.silhouette[i + 1]) || (y > 0 && !forme.silhouette[i - l]) || (y < ht - 1 && !forme.silhouette[i + l]))) vue[i] = 0;
            }
            writeFileSync(resolve(dossier, `${scenario.id}.silhouette-${nom}.png`), png(l, ht, vue, 1));
        }
    }
    return { valable: true, valeurs, sansObjet, verdict, details, etat: resumeEtat(releve, extra), fichiers, duree: (Date.now() - t0) / 1000 };
}

// --- Page d'un groupe (profil, carte, préréglage, appareil) ------------------------------------------------------------

const cleDePage = (s) => [s.profil, s.carte, s.prereglage, s.appareil, s.evenement === 'resolution' ? 'auto' : 1].join('|');

export async function ouvrirPage(banc, scenario, api) {
    const page = await gamePage(banc.contexte);
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    if (PROFILS[banc.profil].tactile) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
    // (diagnostic continu actif, interface neutralisée : pas de proposition d'envoi pendant la mesure, §3.3)
    await page.addInitScript(() => { try { localStorage.setItem('esme-rapports-propose', 'non'); } catch { /* */ } });
    // Appareil retenu par le jeu d'une page à l'autre du même contexte (localStorage « avion ») : oublié une fois par
    // page. startFlight ne choisit l'appareil au hangar que s'il n'est pas le Cessna : après une page de F-15, une page
    // de Cessna partait en F-15 (« appareil f15 en vol, c172 demandé », rtx-063 puis rtx-014).
    await page.addInitScript(() => { try { if (!sessionStorage.getItem('nzd-avion-oublie')) { localStorage.removeItem('avion'); sessionStorage.setItem('nzd-avion-oublie', '1'); } } catch { /* */ } });
    await api.sonde.installer(page, { cadence: scenario.cadence ?? PROFILS[banc.profil].cadence });
    await api.pilote.avantChargement?.(page, scenario);
    // (fps: 0 : limite d'i/s du préréglage levée, la cadence est celle de l'horloge imposée ; Bas limite à 30 i/s et le
    // jeu sauterait une image sur deux de la cadence 60 du profil rtx)
    const overrides = { resolution: scenario.evenement === 'resolution' ? 'auto' : 1, fps: 0 };
    await avecDelai(startFlight(page, banc.serveur, scenario.carte, scenario.prereglage, overrides, false, 60, scenario.appareil), DELAI_PAGE, 'chargement de la page');
    return { page, erreurs, cle: cleDePage(scenario) };
}

export async function fermerPage(p) {
    if (!p) return;
    await avecDelai(p.page.close({ runBeforeUnload: false }), 10_000, 'fermeture de la page').catch(() => {});
}

// --- Relevés de synthèse (--simulation) --------------------------------------------------------------------------------

function alea(graine) {
    let x = graine >>> 0;
    return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hache(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

// Relevé au format de la sonde (§3.4), sans navigateur : trois nuages flous sur un ciel en dégradé, translatés pendant le
// mouvement, figés ensuite ; tramage ± 0,5 ; « avant » : scintillement dans les nuages (fort pour un scénario sur trois),
// nuages lointains qui clignotent, une remise à zéro de temps en temps ; « après » : presque propre
export function releveSynthese(scenario, serie = 'avant', essai = 0) {
    const r = alea(hache(`${scenario.id}|${serie}|${essai}`)), h = hache(scenario.id);
    const cadence = scenario.cadence ?? 60, { mouvement: nM, fixe: nF } = scenario.images, n = nM + nF;
    const avant = serie === 'avant', defaut = avant ? (h % 3 === 0 ? 4 : 0.6) : 0.1;
    const P = { largeur: 320, hauteur: 180 }, D = { largeur: 256, hauteur: 144, x: 820, y: 380 }, E = 6;   // natif 1920 × 1080
    const nuages = [{ x: 960, y: 450, rx: 380, ry: 160 }, { x: 400, y: 300, rx: 260, ry: 120 }, { x: 1500, y: 350, rx: 300, ry: 110 }];
    const opacite = (x, y, dx) => {
        let o = 0;
        for (const c of nuages) { const u = (x - c.x - dx) / c.rx, v = (y - c.y) / c.ry; o = Math.max(o, Math.exp(-(u * u + v * v) * 1.5)); }
        return o;
    };
    const lum = (x, y, o) => (120 + 60 * y / 1080) * (1 - o) + 235 * o;
    const images = [], masques = [], presence = [];
    const C = 40, L = 22;
    for (let i = 0; i < n; i++) {
        const dx = (i < nM ? i : nM) * 1.5, mvt = i < nM;
        const plein = new Uint8Array(P.largeur * P.hauteur), detail = new Uint8Array(D.largeur * D.hauteur);
        const mp = new Uint8Array(plein.length), md = new Uint8Array(detail.length);
        for (let y = 0; y < P.hauteur; y++) for (let x = 0; x < P.largeur; x++) {
            const X = x * E + 3, Y = y * E + 3, o = opacite(X, Y, dx);
            plein[y * P.largeur + x] = Math.max(0, Math.min(255, Math.round(lum(X, Y, o) + (r() - 0.5) + defaut * (r() - 0.5) * 2 * o)));
            mp[y * P.largeur + x] = Math.round(o * 255);
        }
        for (let y = 0; y < D.hauteur; y++) for (let x = 0; x < D.largeur; x++) {
            const X = D.x + x, Y = D.y + y, o = opacite(X, Y, dx);
            detail[y * D.largeur + x] = Math.max(0, Math.min(255, Math.round(lum(X, Y, o) + (r() - 0.5) + defaut * (r() - 0.5) * 2 * o)));
            md[y * D.largeur + x] = Math.round(o * 255);
        }
        images.push({
            phase: mvt ? 'mouvement' : 'fixe', t: i / cadence, plein, detail,
            camera: { position: [-dx, 1000 + (mvt ? i * 0.06 : nM * 0.06), -Math.min(i, nM)], quaternion: [0, 0, 0, 1], fov: 60, aspect: 16 / 9 }, exposition: 1,
        });
        if (i % 6 === 0 || i === n - 1) masques.push({ image: i, plein: mp, detail: md });
        const p = new Uint8Array(C * L);
        for (let k = 0; k < C * 4; k++) p[k] = (k * 7) % 5 === 0 ? 1 : 0;
        if (avant && h % 2 === 0 && Math.floor(i / 2) % 2 === 0) for (let k = 3; k < C * 4; k += 11) p[k] ^= 1;
        presence.push(p);
    }
    return {
        version: 1, scenario: scenario.id, cadence, plein: { ...P }, detail: { ...D }, images, masques,
        lointain: { colonnes: C, lignes: L, presence },
        remises: avant && h % 4 === 1 ? [{ image: Math.floor(n / 3), cible: 'nuages', raison: 'taille' }] : [],
        anomalies: [],
        etat: { phaseJeu: 'vol', volumiques: scenario.prereglage !== 'bas', taa: scenario.profil !== 'iphone', rendu: [1920, 1080], ratio: 1, images: n, erreurs: [], notes: ['relevé de synthèse (--simulation)'], tempsSimule: n / cadence, imagesSautees: 0 },
        gpu: null,
    };
}

// Remplaçants minimaux pour --simulation tant qu'un lot manque (jamais pour une vraie série : modules() refuse)
const REMPLACANTS = {
    matrice: {
        lot(nom) {
            const base = { appareil: 'c172', manoeuvre: 'palier', position: 'flanc', meteo: 'jour60', heure: 'midi', carte: 'campagne', prereglage: 'ultra', profil: 'rtx', camera: 'exterieure', joueurs: 0, evenement: null, cadence: 60, graine: 20261130, images: { stabilisation: 120, mouvement: 120, fixe: 90 }, remisesAttendues: [] };
            const vars = [{}, { position: 'dans' }, { appareil: 'f15', manoeuvre: 'montee5000', position: 'travers' }, { profil: 'iphone', cadence: 30, images: { stabilisation: 60, mouvement: 60, fixe: 45 } }, { heure: 'coucher', camera: 'cabine' }, { carte: 'provence', meteo: 'nuageux' }];
            return vars.map((v, k) => { const s = { ...base, ...v, lots: [nom] }; s.id = `${s.profil}-${String(k + 1).padStart(3, '0')}-${s.appareil}-${s.manoeuvre}-${s.position}-${s.meteo}-${s.heure}-${s.carte}-${s.prereglage}-${s.camera === 'exterieure' ? 'ext' : s.camera}`; return s; });
        },
    },
    metriques: {
        // (écart moyen d'une image à la suivante sur le cadrage detail, phase fixe : seulement pour exercer le banc)
        mesurer(releve) {
            const f = releve.images.filter((i) => i.phase === 'fixe').map((i) => i.detail);
            let s = 0, k = 0;
            for (let j = 1; j < f.length; j++) for (let i = 0; i < f[j].length; i += 7) { s += Math.abs(f[j][i] - f[j - 1][i]); k++; }
            return { scintillementFixe: k ? s / k : null, remisesInattendues: releve.remises.length };
        },
    },
    seuils: {
        SEUILS: { scintillementFixe: { max: 0.8, unite: 'niveaux' }, remisesInattendues: { max: 0, unite: 'remises' } },
        juger(m) {
            const depassements = [];
            if (m.scintillementFixe > 0.8) depassements.push({ nom: 'scintillementFixe', valeur: m.scintillementFixe, seuil: 0.8 });
            if (m.remisesInattendues > 0) depassements.push({ nom: 'remisesInattendues', valeur: m.remisesInattendues, seuil: 0 });
            return { ok: !depassements.length, depassements };
        },
    },
};

// --- Série -------------------------------------------------------------------------------------------------------------

function options(argv) {
    const o = (nom) => argv.find((a) => a.startsWith(`--${nom}=`))?.slice(nom.length + 3);
    const a = (nom) => argv.includes(`--${nom}`);
    return {
        lot: o('lot') ?? o('matrice') ?? null, serie: o('serie') ?? null, copie: resolve(o('copie') ?? ROOT),
        scenarios: o('scenario')?.split(',').filter(Boolean) ?? null, reprise: a('reprise'),
        repetitions: o('repetitions') === undefined ? null : Number(o('repetitions')), captures: !a('sans-captures'),
        sortie: o('sortie') ? resolve(o('sortie')) : null, profil: o('profil') ?? null,
        simulation: a('simulation') || a('simulation-echec'), simulationEchec: a('simulation-echec'),
        arretApres: o('arret-apres') === undefined ? null : Number(o('arret-apres')),
        octetsSequence: Number(o('octets-sequence') ?? OCTETS_SEQUENCE),
        cout: a('cout'), copies: o('copies')?.split(',').map((c) => resolve(c)) ?? null, tours: Number(o('tours') ?? 3),
        masques: a('masques'), garder: a('garder'), remesurer: a('remesurer'), planchers: a('planchers'), releves: o('releves') ? resolve(o('releves')) : null,
        calmeMax: Number(o('calme-max') ?? 600),   // s : attente d'une machine calme avant un passage de coût, puis « perturbe »
        // segment de coût : images mesurées et chauffe en ms (défauts : COUT de sonde.mjs)
        imagesCout: o('images-cout') ? Number(o('images-cout')) : undefined, chauffe: o('chauffe') ? Number(o('chauffe')) : undefined,
    };
}

function resumeScenario(s) {
    // (images et remisesAttendues : ce qu'il faut à metriques.mesurer pour remesurer un scénario sorti de la matrice)
    const { id, lots, appareil, manoeuvre, position, meteo, heure, carte, prereglage, profil, camera, joueurs, evenement, cadence, graine, images, remisesAttendues } = s;
    return { id, lots, appareil, manoeuvre, position, meteo, heure, carte, prereglage, profil, camera, joueurs, evenement, cadence, graine, images, remisesAttendues };
}

// Valeurs de plusieurs passages : médiane par métrique, et écart entre le plus haut et le plus bas
function combiner(essais) {
    const noms = [...new Set(essais.flatMap((e) => Object.keys(e)))], valeurs = {}, dispersion = {};
    for (const n of noms) {
        const v = essais.map((e) => e[n]).filter(Number.isFinite);
        valeurs[n] = v.length ? mediane(v) : null;
        dispersion[n] = v.length > 1 ? Math.max(...v) - Math.min(...v) : null;
    }
    return { valeurs, dispersion };
}

// Résultat d'un scénario d'après ses passages valables : un passage, ses valeurs ; plusieurs, la médiane jugée, les
// valeurs de chaque passage (`essais`) et leur étendue (`dispersion`). `passages` : nombre de passages faits.
function resultat(essais, premier, s, ref, api, repetitions) {
    const plusieurs = repetitions > 1;
    const { valeurs, dispersion } = plusieurs ? combiner(essais) : { valeurs: essais[0], dispersion: undefined };
    const verdict = plusieurs ? api.seuils.juger(valeurs, s, ref) : premier.verdict;
    return { valeurs, sansObjet: premier.sansObjet, details: premier.details, verdict, etat: premier.etat, fichiers: premier.fichiers,
        essais: plusieurs ? essais : undefined, dispersion, passages: essais.length };
}

// --remesurer : métriques et verdicts d'une série refaits sur ses relevés gardés (--garder), sans navigateur, avec les
// métriques et les seuils du moment. Ne touche ni aux images ni à l'état relevé ; un scénario sans relevé garde ses
// valeurs et est signalé. Code de sortie : 0 tout refait, 1 un relevé au moins manquait.
export async function remesurer(opt, api = null) {
    if (!opt.lot) throw Object.assign(new Error('--lot=<nom> manquant'), { usage: true });
    const serieNom = opt.serie ?? 'essai';
    api ??= await modules({ simulation: true });
    const dossier = opt.sortie ?? dossierSerie(opt.lot, serieNom), fichierJson = resolve(dossier, 'metriques.json');
    if (!existsSync(fichierJson)) throw Object.assign(new Error(`pas de série à remesurer : ${relative(ROOT, fichierJson)} absent`), { usage: true });
    const doc = JSON.parse(readFileSync(fichierJson, 'utf8'));
    const releves = opt.releves ?? (doc.releves ? resolve(ROOT, doc.releves) : dossierReleves(opt.lot, serieNom));
    if (!existsSync(releves)) throw Object.assign(new Error(`relevés gardés introuvables : ${releves} (série jouée sans --garder ?)`), { usage: true });
    let reference = null;
    if (serieNom !== 'avant') {
        const ref = resolve(opt.sortie ? dirname(dossier) : dirname(dossierSerie(opt.lot, 'avant')), 'avant', 'metriques.json');
        if (existsSync(ref)) reference = JSON.parse(readFileSync(ref, 'utf8'));
    }
    const refaits = [], manquants = [], changes = [];
    for (const [id, entree] of Object.entries(doc.scenarios ?? {})) {
        if (entree.echec) continue;
        // (scénario de la matrice du moment ; sorti de la matrice depuis : son résumé gardé dans la série)
        let s; try { s = api.matrice.scenario?.(id) ?? api.matrice.lot(opt.lot).find((x) => x.id === id); } catch { s = null; }
        s ??= entree.scenario;
        const ref = reference?.scenarios?.[id] ?? null, n = entree.passages ?? entree.essais?.length ?? 1, mesures = [];
        for (let p = 1; p <= n; p++) {
            const releve = lireReleve(releves, id, p);
            if (!releve) break;
            mesures.push(await exploiter(releve, s, { api, reference: ref }));
        }
        if (mesures.length < n) { manquants.push(id); console.log(`   ${id} : relevé gardé absent (passage ${mesures.length + 1} sur ${n}), valeurs laissées`); continue; }
        const avant = entree.valeurs ?? {};
        const r = resultat(mesures.map((x) => x.valeurs), { ...mesures[0], etat: entree.etat, fichiers: entree.fichiers }, s, ref, api, n);
        Object.assign(entree, r);
        const diff = Object.keys(r.valeurs).filter((k) => r.valeurs[k] !== avant[k] && !(r.valeurs[k] === null && avant[k] === undefined));
        if (diff.length) changes.push({ id, metriques: diff });
        refaits.push(id);
        console.log(`   ${id} : ${entree.verdict?.ok ? 'sous les seuils' : `${entree.verdict?.depassements?.length} dépassement(s)`}${diff.length ? ` ; changé : ${diff.join(', ')}` : ' ; inchangé'}`);
    }
    doc.remesure = { date: new Date().toISOString(), commit: commitDe(ROOT), refaits: refaits.length, manquants, changes };
    ecrireJson(fichierJson, doc);
    console.log(`[banc] ${refaits.length} scénario(s) remesuré(s) sur relevés gardés, ${changes.length} changé(s), ${manquants.length} sans relevé ; ${relative(ROOT, fichierJson)}`);
    return manquants.length ? 1 : 0;
}

// --- Planchers de bruit (§3.6, §3.9) -----------------------------------------------------------------------------------

// Plancher d'une métrique d'après une série à plusieurs passages (lot repetabilite) : le plus grand écart d'un passage à
// la médiane de son scénario, tous scénarios et passages confondus. `seuils` (SEUILS) : une métrique à portée (irrégularité
// de la montée) n'a son plancher que sur les scénarios où elle se juge ; le pire écart ailleurs est gardé à part
// (horsPortee). `instables` : métrique mesurée à un passage et sans objet à un autre (le scénario est au bord de son objet).
// -> { planchers: { nom: { plancher, scenario, mediane, valeurs, scenarios, passages, horsPortee } }, instables }
export function planchers(doc, seuils = null) {
    const res = {}, instables = [];
    for (const [id, e] of Object.entries(doc?.scenarios ?? {})) {
        if (e.echec || !(e.essais?.length > 1)) continue;
        for (const nom of new Set(e.essais.flatMap((x) => Object.keys(x)))) {
            const v = e.essais.map((x) => x[nom]).filter(Number.isFinite);
            if (v.length && v.length < e.essais.length) instables.push({ scenario: id, nom, mesures: v.length, passages: e.essais.length });
            if (v.length < 2) continue;
            const med = mediane(v), ecart = Math.max(...v.map((x) => Math.abs(x - med)));
            const r = res[nom] ??= { plancher: null, scenario: null, mediane: null, valeurs: null, scenarios: 0, passages: 0, horsPortee: null };
            if (seuils?.[nom]?.portee && !seuils[nom].portee(e.scenario)) {
                if (!r.horsPortee || ecart > r.horsPortee.ecart) r.horsPortee = { ecart, scenario: id, mediane: med };
                continue;
            }
            r.scenarios++;
            r.passages = Math.max(r.passages, v.length);
            if (r.plancher === null || ecart > r.plancher) Object.assign(r, { plancher: ecart, scenario: id, mediane: med, valeurs: v });
        }
    }
    return { planchers: res, instables };
}

// --planchers : tableau des planchers d'une série à plusieurs passages contre les seuils (rapport seuil / plancher : 3 au
// moins, §3.6), écrit aussi dans <série>/planchers.json. Code de sortie 0 : les valeurs se reportent à la main dans
// seuils.mjs (champ plancher), verifierPlanchers() dit ensuite ce qui est à revoir.
export async function tableauPlanchers(opt, api = null) {
    if (!opt.lot) throw Object.assign(new Error('--lot=<nom> manquant'), { usage: true });
    api ??= await modules({ simulation: true });
    const dossier = opt.sortie ?? dossierSerie(opt.lot, opt.serie ?? 'repetabilite'), fichierJson = resolve(dossier, 'metriques.json');
    if (!existsSync(fichierJson)) throw Object.assign(new Error(`pas de série : ${relative(ROOT, fichierJson)} absent`), { usage: true });
    const doc = JSON.parse(readFileSync(fichierJson, 'utf8')), S = api.seuils.SEUILS ?? {}, { planchers: p, instables } = planchers(doc, S);
    const nb = (v) => (v === null || v === undefined ? '-' : Math.abs(v) >= 100 ? v.toFixed(0) : Number(v.toPrecision(3)).toString());
    console.log(`[banc] planchers de la série ${doc.serie} (lot ${doc.lot}, ${doc.repetitions} passages, commit ${doc.commit?.id?.slice(0, 7) ?? '?'})`);
    console.log(`   ${'métrique'.padEnd(26)} ${'plancher'.padStart(9)} ${'seuil'.padStart(7)} ${'rapport'.padStart(8)}  pire scénario (médiane ; passages)`);
    const lignes = [];
    for (const nom of Object.keys(S)) {
        const r = p[nom], max = S[nom].max;
        const rapport = r && max !== undefined && r.plancher > 0 ? max / r.plancher : null;
        const verdict = !r ? 'non mesuré' : max === undefined ? 'seuil relatif ou minimal' : r.plancher === 0 ? 'ok (aucun écart)' : rapport >= 3 ? 'ok' : 'À REVOIR (moins de 3 fois)';
        lignes.push({ nom, plancher: r?.plancher ?? null, seuil: max ?? null, rapport, verdict, scenario: r?.scenario ?? null, mediane: r?.mediane ?? null, valeurs: r?.valeurs ?? null, scenarios: r?.scenarios ?? 0, horsPortee: r?.horsPortee ?? null });
        console.log(`   ${nom.padEnd(26)} ${nb(r?.plancher).padStart(9)} ${nb(max).padStart(7)} ${(rapport === null ? '-' : rapport >= 1000 ? '> 1000' : nb(rapport)).padStart(8)}  ${verdict}${r?.scenario ? ` ; ${r.scenario.slice(0, 7)} (${nb(r.mediane)} ; ${r.valeurs.map(nb).join(' / ')})` : ''}${r?.horsPortee ? ` ; hors portée : ${nb(r.horsPortee.ecart)} sur ${r.horsPortee.scenario.slice(0, 7)}` : ''}`);
    }
    for (const i of instables) console.log(`   instable : ${i.nom} mesurée à ${i.mesures} passage(s) sur ${i.passages} (${i.scenario})`);
    ecrireJson(resolve(dossier, 'planchers.json'), { date: new Date().toISOString(), serie: doc.serie, lot: doc.lot, repetitions: doc.repetitions, commit: doc.commit, lignes, instables });
    console.log(`[banc] ${relative(ROOT, resolve(dossier, 'planchers.json'))}`);
    return 0;
}

// api : modules des autres lots (modules() par défaut ; un essai peut en donner d'autres)
export async function serie(opt, api = null) {
    if (!opt.lot) throw Object.assign(new Error('--lot=<nom> manquant'), { usage: true });
    const serieNom = opt.serie ?? (opt.simulation ? 'simulation' : 'essai');
    api ??= await modules({ simulation: opt.simulation });
    let liste = api.matrice.lot(opt.lot);
    if (!liste?.length) throw Object.assign(new Error(`lot vide ou inconnu : ${opt.lot}`), { usage: true });
    if (opt.scenarios) {
        const inconnus = opt.scenarios.filter((id) => !liste.some((s) => s.id === id));
        if (inconnus.length) throw Object.assign(new Error(`scénarios hors du lot ${opt.lot} : ${inconnus.join(', ')}`), { usage: true });
        liste = liste.filter((s) => opt.scenarios.includes(s.id));
    }
    if (opt.profil) liste = liste.filter((s) => s.profil === opt.profil);
    const repetitions = opt.repetitions ?? (opt.lot === 'repetabilite' ? 3 : 1);
    const dossier = opt.sortie ?? dossierSerie(opt.lot, serieNom);
    mkdirSync(dossier, { recursive: true });
    const fichierJson = resolve(dossier, 'metriques.json');
    // Référence : la série « avant » du même lot (seuils relatifs : coût)
    let reference = null;
    if (serieNom !== 'avant') {
        const f = resolve(opt.sortie ? dirname(dossier) : dirname(dossierSerie(opt.lot, 'avant')), 'avant', 'metriques.json');
        if (existsSync(f)) reference = JSON.parse(readFileSync(f, 'utf8'));
    }
    const existant = (opt.reprise || opt.scenarios) && existsSync(fichierJson) ? JSON.parse(readFileSync(fichierJson, 'utf8')) : null;
    const doc = existant ?? { version: 1, scenarios: {} };
    // (plusieurs lots dans la même série, par --reprise : la série « avant » réunit rtx, intel, iphone et multijoueur dans
    // un dossier ; l'ordre et la liste des lots s'ajoutent, sinon le rapport ne montrait que le dernier lot joué)
    const lots = [...new Set([...(doc.lots ?? (doc.lot ? [doc.lot] : [])), opt.lot])];
    const ordre = [...new Set([...(existant?.ordre ?? []), ...liste.map((s) => s.id)])];
    Object.assign(doc, {
        serie: serieNom, lot: opt.lot, lots, copie: opt.copie, commit: opt.simulation ? { id: null, modifie: null, simulation: true } : commitDe(opt.copie),
        date: new Date().toISOString(), cartesGraphiques: doc.cartesGraphiques ?? {}, simulation: opt.simulation || undefined,
        repetitions, ordre, modulesRemplaces: api.remplacants.length ? api.remplacants : undefined,
    });
    doc.carteGraphique ??= null;
    const sauver = () => ecrireJson(fichierJson, doc);
    // (fait : sans échec, et tous ses passages joués)
    const fait = (id) => doc.scenarios[id] && !doc.scenarios[id].echec && (doc.scenarios[id].passages ?? 1) >= repetitions;
    const aJouer = liste.filter((s) => !(opt.reprise && fait(s.id)));
    console.log(`[banc] lot ${opt.lot}, série ${serieNom} : ${liste.length} scénarios, ${liste.length - aJouer.length} déjà faits, ${repetitions} passage(s) ; sortie ${relative(ROOT, dossier) || '.'}`);
    if (!opt.simulation) console.log(`[banc] copie mesurée ${opt.copie} (commit ${doc.commit.id?.slice(0, 7) ?? '?'}${doc.commit.modifie ? ', modifiée' : ''})`);

    let banc = null, courante = null, joues = 0;
    const t0 = Date.now();
    // Passages : la liste entière est jouée `repetitions` fois, chaque passage dans son propre lancement du navigateur
    // (deux séries à comparer sont deux lancements : c'est ce bruit-là que mesure le lot repetabilite, pas celui de deux
    // mesures à la suite dans la même page). État de chaque scénario gardé d'un passage à l'autre.
    const suivi = new Map(aJouer.map((s) => [s.id, { essais: [], premier: null, raison: null, tentatives: 0, duree: 0 }]));
    const releves = opt.garder ? opt.releves ?? dossierReleves(opt.lot, serieNom) : null;
    if (releves) { doc.releves = relative(ROOT, releves).replaceAll('\\', '/'); console.log(`[banc] relevés bruts gardés dans ${doc.releves}`); }
    try {
        for (let rep = 0; rep < repetitions; rep++) {
            if (rep > 0 && !opt.simulation) {
                await fermerPage(courante); courante = null;
                await banc?.fermer(); banc = null;
                console.log(`[banc] passage ${rep + 1} sur ${repetitions} : nouveau lancement du navigateur`);
            }
            for (const s of aJouer) {
                const e = suivi.get(s.id);
                if (e.raison) continue;
                const ref = reference?.scenarios?.[s.id] ?? null;
                const debut = Date.now();
                let res = null;
                // (non valable : rejoué une fois, puis noté en échec avec sa raison, §3.4)
                for (let k = 0; k < 2 && !res?.valable; k++) {
                    e.tentatives++;
                    try {
                        if (opt.simulation) {
                            const releve = releveSynthese(s, serieNom, rep);
                            if ((opt.simulationEchec && s === aJouer[aJouer.length - 1]) || (k === 0 && rep === 0 && s === aJouer[1])) releve.etat.phaseJeu = 'crash';
                            const v = valable(releve, s);
                            if (v.ok && releves) ecrireReleve(releves, s.id, releve, rep + 1);
                            const m = v.ok ? await exploiter(releve, s, { api, reference: ref }) : null;
                            const fichiers = {};
                            if (!v.ok) res = { valable: false, raison: v.raison };
                            else if (opt.captures && rep === 0) {
                                const last = releve.images[releve.images.length - 1];
                                writeFileSync(resolve(dossier, `${s.id}.png`), png(releve.plein.largeur, releve.plein.hauteur, last.plein, 1));
                                fichiers.image = `${s.id}.png`;
                                const q = await ecrireSequence(releve, s, dossier, null, opt.octetsSequence);
                                if (q) fichiers.sequence = q;
                            }
                            if (v.ok) res = { valable: true, ...m, etat: resumeEtat(releve, { controles: controles(releve, s) }), fichiers };
                        } else {
                            if (!banc || banc.profil !== s.profil) {
                                await fermerPage(courante); courante = null;
                                await banc?.fermer();
                                banc = await ouvrir(s.profil, { copie: opt.copie });
                            }
                            if (!courante || courante.cle !== cleDePage(s) || courante.page.isClosed()) {
                                await fermerPage(courante); courante = null;
                                courante = await ouvrirPage(banc, s, api);
                                const carte = await carteGraphique(courante.page);
                                if (carte) { doc.cartesGraphiques[s.profil] = carte; doc.carteGraphique ??= carte; }
                            }
                            const atelier = opt.captures && rep === 0 ? await banc.atelier() : null;
                            res = await avecDelai(jouer(courante.page, s, { api, dossier, captures: opt.captures && rep === 0, atelier, reference: ref, octetsSequence: opt.octetsSequence, erreurs: courante.erreurs, masques: opt.masques,
                                garder: releves ? { dossier: releves, passage: rep + 1 } : null }), DELAI_SCENARIO, `scénario ${s.id}`);
                        }
                    } catch (err) {
                        res = { valable: false, raison: err.delai ? err.message : `erreur : ${err.message.split('\n')[0]}` };
                        // (page dans un état inconnu : la suivante repart d'une page neuve ; navigateur refait s'il est perdu)
                        await fermerPage(courante); courante = null;
                        if (banc && !banc.navigateur.isConnected()) { await banc.fermer(); banc = null; }
                    }
                    if (!res.valable) console.log(`   ${s.id} : non valable (${res.raison})${k === 0 ? ', rejoué' : ''}`);
                }
                e.duree += (Date.now() - debut) / 1000;
                if (!res.valable) e.raison = res.raison;
                else { e.essais.push(res.valeurs); e.premier ??= res; }
                // (écrit après chaque passage : un arrêt brutal garde les passages faits ; --reprise rejoue les scénarios
                // dont il manque un passage)
                const entree = { scenario: resumeScenario(s), tentatives: e.tentatives, duree: e.duree };
                // (état du relevé refusé gardé : on y lit pourquoi, contrôles et avions distants compris)
                if (e.raison) Object.assign(entree, { echec: true, raison: e.raison, fichiers: e.premier?.fichiers ?? {}, etat: res.etat ?? undefined });
                else Object.assign(entree, resultat(e.essais, e.premier, s, ref, api, repetitions));
                entree.octets = Object.values(entree.fichiers ?? {}).reduce((somme, nom) => somme + taille(resolve(dossier, nom)), 0);
                doc.scenarios[s.id] = entree;
                sauver();
                if (!e.raison && rep < repetitions - 1) { console.log(`   passage ${rep + 1} : ${s.id}, ${((Date.now() - debut) / 1000).toFixed(1)} s`); continue; }
                joues++;
                const etat = e.raison ? `ÉCHEC (${e.raison})` : entree.verdict?.ok ? 'sous les seuils' : `${entree.verdict?.depassements?.length ?? '?'} dépassement(s)`;
                console.log(`[${joues}/${aJouer.length}] ${s.id} : ${etat}, ${entree.duree.toFixed(1)} s, ${Math.round(entree.octets / 1000)} Ko`);
                if (opt.arretApres !== null && joues >= opt.arretApres) {
                    console.log(`[banc] arrêt brutal demandé après ${joues} scénarios (--arret-apres)`);
                    process.exit(130);
                }
            }
        }
    } finally {
        await fermerPage(courante);
        await banc?.fermer();
    }
    // Bilan : budget de taille, échecs
    const entrees = liste.map((s) => doc.scenarios[s.id]).filter(Boolean);
    // (images et séquences, plus la part de metriques.json : tout ce qui va dans docs/captures)
    sauver();
    const total = entrees.reduce((t, e) => t + (e.octets ?? 0), 0) + taille(fichierJson);
    const parScenario = entrees.length ? Math.round(total / entrees.length) : 0;
    doc.taille = { total, parScenario, budget: BUDGET_SERIE, scenariosSerie: SCENARIOS_SERIE, pourSerie: parScenario * SCENARIOS_SERIE };
    sauver();
    const echecs = entrees.filter((e) => e.echec), depasse = entrees.filter((e) => !e.echec && e.verdict && !e.verdict.ok);
    console.log(`[banc] ${entrees.length} scénarios en ${((Date.now() - t0) / 60000).toFixed(1)} min : ${entrees.length - echecs.length - depasse.length} sous les seuils, ${depasse.length} en dépassement, ${echecs.length} en échec`);
    console.log(`[banc] taille : ${mo(total)} (${Math.round(doc.taille.parScenario / 1000)} Ko par scénario, metriques.json compris ; série complète de ${SCENARIOS_SERIE} : ${mo(doc.taille.pourSerie)}) ; budget ${mo(BUDGET_SERIE)} par série${doc.taille.pourSerie > BUDGET_SERIE || total > BUDGET_SERIE ? ' : DÉPASSÉ' : ''}`);
    for (const e of echecs) console.log(`   échec ${e.scenario.id} : ${e.raison}`);
    console.log(`[banc] ${relative(ROOT, fichierJson)}`);
    return echecs.length ? 1 : 0;
}

// --- Coût GPU : deux copies par tours alternés (§3.8) ------------------------------------------------------------------

// Charge processeur du poste sur une durée (os.cpus : temps cumulés de chaque cœur)
export async function chargeProcesseur(ms = 5000) {
    const somme = () => cpus().reduce((a, c) => { const t = c.times; a.total += t.user + t.nice + t.sys + t.idle + t.irq; a.idle += t.idle; return a; }, { total: 0, idle: 0 });
    const a = somme();
    await attente(ms);
    const b = somme();
    return 1 - (b.idle - a.idle) / Math.max(1, b.total - a.total);
}

// Autres Chromium de mesure (Playwright, Direct3D 11, avec fenêtre) que les nôtres : processus principaux seulement
export function autresChromium() {
    try {
        const sortie = process.platform === 'win32'
            ? execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"], { encoding: 'utf8', maxBuffer: 64 << 20 })
            : execFileSync('ps', ['-eo', 'pid,args'], { encoding: 'utf8', maxBuffer: 64 << 20 });
        return sortie.split(/\r?\n/).filter((l) => /ms-playwright/i.test(l) && l.includes('--use-angle=d3d11') && !l.includes('--type=') && !l.includes(MARQUE))
            .map((l) => Number(l.trim().split(/\s+/)[0]));
    } catch { return []; }
}

// Attente d'une machine calme : charge < 15 % sur 5 s et aucun autre Chromium de mesure ; 10 min au plus, puis perturbe
export async function attendreCalme({ seuil = 0.15, maxMs = 600_000 } = {}) {
    const fin = Date.now() + maxMs;
    let charge = 1, autres = [];
    for (;;) {
        autres = autresChromium();
        charge = await chargeProcesseur(5000);
        if (charge < seuil && !autres.length) return { calme: true, charge, autres };
        if (Date.now() > fin) return { calme: false, charge, autres };
        console.log(`   machine occupée (charge ${(charge * 100).toFixed(0)} %, ${autres.length} autre(s) Chromium de mesure) : attente`);
        await attente(10_000);
    }
}

export async function cout(opt, api = null) {
    if (!opt.copies || opt.copies.length !== 2) throw Object.assign(new Error('--copies=<A>,<B> attendu'), { usage: true });
    // (verrou de la carte graphique avant la première attente de machine calme : sinon le calme se juge pendant qu'un autre
    // banc tient encore la carte)
    await verrouGpu();
    const lot = opt.lot ?? 'cout', tours = Math.max(1, opt.tours);
    api ??= await modules();
    let liste = api.matrice.lot(lot);
    if (opt.scenarios) liste = liste.filter((s) => opt.scenarios.includes(s.id));
    if (opt.profil) liste = liste.filter((s) => s.profil === opt.profil);
    const dossier = opt.sortie ?? resolve(CAPTURES, opt.serie ?? 'cout');
    const fichier = resolve(dossier, 'cout.json');
    const doc = {
        version: 1, lot, tours, date: new Date().toISOString(),
        copies: opt.copies.map((c, k) => ({ nom: 'AB'[k], dossier: c, commit: commitDe(c) })), cartesGraphiques: {}, passages: [],
    };
    console.log(`[coût] ${liste.length} scénarios × ${tours} tours, A = ${opt.copies[0]}, B = ${opt.copies[1]}`);
    // Alternance fine (§3.9, bruit du rapport) : pour chaque tour et chaque scénario, les deux copies l'une après l'autre,
    // A puis B aux tours impairs, B puis A aux tours pairs (une dérive lente du poste pèse autant sur les deux), chaque
    // passage dans son propre lancement du navigateur. Machine calme vérifiée avant chaque paire. (Avant : une copie
    // jouait tous les scénarios, puis l'autre ; 8 à 15 min entre les deux mesures d'un même scénario)
    for (let t = 0; t < tours; t++) {
        for (const s of liste) {
            const calme = await attendreCalme({ maxMs: opt.calmeMax * 1000 });
            const ordre = t % 2 === 0 ? [0, 1] : [1, 0];
            for (const k of ordre) {
                const copie = opt.copies[k], nom = 'AB'[k];
                const passage = { tour: t + 1, copie: nom, scenario: s.id, perturbe: !calme.calme, charge: calme.charge };
                let banc = null, courante = null;
                try {
                    banc = await ouvrir(s.profil, { copie });
                    courante = await ouvrirPage(banc, s, api);
                    const carte = await carteGraphique(courante.page);
                    if (carte) doc.cartesGraphiques[s.profil] = carte;
                    const releve = await avecDelai((async () => {
                        await api.pilote.preparer(courante.page, s, optionsPilote(api));
                        await api.sonde.demarrer(courante.page, { ...optionsSonde(s, true), imagesCout: opt.imagesCout, chauffe: opt.chauffe });
                        return api.sonde.arreter(courante.page, { delai: DELAI_SCENARIO - 15_000 });
                    })(), DELAI_SCENARIO, `coût ${s.id}`);
                    passage.gpu = releve?.gpu ?? null;
                    if (!passage.gpu) passage.raison = 'pas de segment de coût dans le relevé';
                    else {
                        // (somme des passes du composeur ≤ image entière ; passe volumique = ses trois dessins)
                        passage.coherence = api.metriques.resumeCout(passage.gpu).coherence;
                        if (passage.coherence.ok === false) console.log(`   ${s.id} : coût incohérent (${passage.coherence.notes.join(' ; ')})`);
                    }
                } catch (e) {
                    passage.raison = e.message.split('\n')[0];
                } finally {
                    await fermerPage(courante);
                    await banc?.fermer();
                }
                // (un autre Chromium de mesure apparu pendant le passage : marqué perturbé)
                if (autresChromium().length > 0) passage.perturbe = true;
                doc.passages.push(passage);
                ecrireJson(fichier, doc);
                console.log(`   tour ${t + 1} ${nom} ${s.id} : ${passage.gpu ? `nuages ${fmt(mediane(passage.gpu.nuages ?? []))} ms (${Object.entries(passage.gpu.passes ?? {}).map(([n, v]) => `${n} ${fmt(mediane(v))}`).join(', ')}), image ${fmt(mediane(passage.gpu.image ?? []))} ms, ${fmt(passage.gpu.ips)} i/s` : passage.raison}${passage.perturbe ? ' (perturbé)' : ''}`);
            }
        }
    }
    doc.resultats = resumeCout(doc, liste);
    ecrireJson(fichier, doc);
    console.log(`[coût] ${relative(ROOT, fichier)}`);
    for (const [id, r] of Object.entries(doc.resultats)) {
        for (const [passe, v] of Object.entries(r.passes)) {
            const u = passe === 'ips' ? 'i/s' : 'ms';
            console.log(`   ${id} ${passe.padEnd(10)} A ${fmt(v.A?.mediane)} ${u} (±${fmt(v.A?.dispersion * 100, 1)} %) B ${fmt(v.B?.mediane)} ${u} (±${fmt(v.B?.dispersion * 100, 1)} %) B/A ${fmt(v.rapport, 3)} bruit ${fmt(v.bruit * 100, 1)} %${v.jugeable ? '' : ' (bruit ≥ 3 % : non jugeable)'}`);
        }
    }
    return doc.passages.some((p) => !p.gpu) ? 1 : 0;
}
const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');

// Par scénario et par passe (passes du composeur, plus « image » : image entière, et « ips ») : médiane des tours de
// chaque copie (valeur d'un tour : médiane de ses 300 images), dispersion relative (écart plus haut - plus bas / médiane),
// rapport B / A (médiane des rapports tour par tour) et son bruit (demi-écart des rapports / rapport) ; passages perturbés
// écartés s'il reste au moins un passage calme de chaque copie
export function resumeCout(doc, liste) {
    const res = {};
    for (const s of liste) {
        const tous = doc.passages.filter((p) => p.scenario === s.id && p.gpu);
        const calmes = tous.filter((p) => !p.perturbe);
        const garder = ['A', 'B'].every((c) => calmes.some((p) => p.copie === c)) ? calmes : tous;
        // (gpuNuages : somme des passes des nuages image par image, comme la métrique ; vide : pas de nuages dessinés)
        const valeur = (p, passe) => (passe === 'image' ? mediane(p.gpu.image ?? []) : passe === 'ips' ? p.gpu.ips
            : passe === 'gpuNuages' ? (p.gpu.nuages?.length ? mediane(p.gpu.nuages) : NaN) : mediane(p.gpu.passes?.[passe] ?? []));
        const passes = [...new Set(garder.flatMap((p) => Object.keys(p.gpu.passes ?? {})))].concat('gpuNuages', 'image', 'ips');
        const r = { passes: {}, perturbes: tous.length - garder.length };
        for (const passe of passes) {
            const parCopie = {};
            for (const c of ['A', 'B']) {
                const v = garder.filter((p) => p.copie === c).map((p) => valeur(p, passe)).filter(Number.isFinite);
                const m = mediane(v);
                parCopie[c] = v.length ? { mediane: m, dispersion: m ? (Math.max(...v) - Math.min(...v)) / m : null, tours: v } : null;
            }
            const rapports = [];
            for (let t = 1; t <= doc.tours; t++) {
                const a = garder.find((p) => p.copie === 'A' && p.tour === t), b = garder.find((p) => p.copie === 'B' && p.tour === t);
                if (a && b) { const va = valeur(a, passe), vb = valeur(b, passe); if (va > 0 && Number.isFinite(vb)) rapports.push(vb / va); }
            }
            const rapport = mediane(rapports);
            const bruit = rapports.length > 1 ? (Math.max(...rapports) - Math.min(...rapports)) / 2 / rapport : null;
            r.passes[passe] = { ...parCopie, rapport, rapports, bruit, jugeable: bruit !== null && bruit < 0.03 };
        }
        res[s.id] = r;
    }
    return res;
}

// --- Ligne de commande -------------------------------------------------------------------------------------------------

// Programme principal, aussi appelé par tools/scintillement.mjs et tools/stabilite.mjs (--matrice=<lot> vaut --lot=<lot>)
export async function principal(argv = process.argv.slice(2)) {
    const opt = options(argv);
    try {
        return opt.cout ? await cout(opt) : opt.remesurer ? await remesurer(opt) : opt.planchers ? await tableauPlanchers(opt) : await serie(opt);
    } catch (e) {
        if (e.usage) {
            console.error(`banc : ${e.message}`);
            console.error('  node tools/nuages/banc.mjs --lot=<nom> --serie=<nom> [--copie=] [--scenario=] [--reprise] [--repetitions=] [--sans-captures] [--sortie=] [--simulation]');
            console.error('     [--garder] [--releves=<dossier>]');
            console.error('  node tools/nuages/banc.mjs --remesurer --lot=<nom> --serie=<nom> [--sortie=] [--releves=]');
            console.error('  node tools/nuages/banc.mjs --planchers --lot=repetabilite --serie=<nom> [--sortie=]');
            console.error('  node tools/nuages/banc.mjs --cout --copies=<A>,<B> [--tours=3]');
            return 2;
        }
        throw e;
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await principal());
