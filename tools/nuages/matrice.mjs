// Matrice des scénarios du banc « nuages zéro défaut » (docs/nuages-zero-defaut.md, §3.2 et §3.3).
//
// Pur : aucun import, aucune date, aucun tirage. Deux appels donnent les mêmes scénarios, dans le même ordre, avec les
// mêmes identifiants : la série « avant » et la série « après » se comparent scénario par scénario.
//
// Le produit complet des dimensions (10 manœuvres × 8 positions × 6 météos × 5 heures × 2 cartes × 4 préréglages ×
// 3 profils × 3 caméras = 172 800 cas) n'est pas jouable. Le lot `rtx` est une matrice couvrante : chaque manœuvre jouée
// à chaque position possible (deux fois), toutes les paires météo × heure et préréglage × caméra, cartes et caméras à
// parts égales. Les autres dimensions sont remplies par une construction gloutonne SANS tirage : pour chaque ligne,
// la combinaison la moins représentée jusque-là (valeurs et paires déjà jouées), les égalités tranchées par l'ordre de
// `VALEURS`. Les lots ciblés (causes, coût, e2e…) sont écrits à la main, une ligne par scénario, pour qu'on lise ce
// qu'ils montrent.
//
// Stabilité des identifiants : le numéro d'un scénario est son rang de construction dans son lot, pas son rang de
// jeu (`lot()` trie pour limiter les rechargements sans renuméroter). Ajouter une ligne à la fin d'un lot écrit à la
// main ne touche aucun identifiant ; ajouter une valeur à une dimension change de façon prévisible la suite du lot
// `rtx` (même construction, rien au hasard).

// ---------------------------------------------------------------------------------------------------------------
// Dimensions

/** Manœuvres de chaque appareil (§3.2). Les noms sont uniques : la manœuvre désigne l'appareil. */
export const MANOEUVRES = gele({
    // montée 700 ft/min, virages à 30° et 45° ; palier-virage : palier puis mise en virage à 30° (halo autour de l'avion,
    // 05/12/2026 : avion fixe à l'écran pendant que le nuage défile, puis qui tourne), lots écrits seulement
    c172: ['montee', 'palier', 'virage30', 'virage45', 'descente', 'palier-virage'],
    f15: ['rapide', 'montee5000', 'pique25', 'virage-serre'],         // 250 m/s en palier, montée 5 000 ft/min, piqué 25°
    r44: ['stationnaire'],
});

/** Valeurs de chaque dimension, dans l'ordre canonique (celui qui tranche les égalités de la construction). */
export const VALEURS = gele({
    appareil: ['c172', 'f15', 'r44'],
    manoeuvre: [...MANOEUVRES.c172, ...MANOEUVRES.f15, ...MANOEUVRES.r44],
    position: ['sous', 'dans', 'travers', 'dessus', 'flanc', 'dessus1500', 'alt6km', 'alt12km'],
    meteo: ['jour30', 'jour60', 'jour100', 'nuageux', 'tempete', 'reelle'],
    heure: ['midi', 'soir', 'coucher', 'aube', 'nuit'],
    carte: ['campagne', 'provence'],
    // « Très bas » n'a pas de nuages : hors matrice.
    prereglage: ['bas', 'moyen', 'haut', 'ultra'],
    profil: ['rtx', 'intel', 'iphone'],
    camera: ['cabine', 'exterieure', 'changement'],
    evenement: [null, 'meteo', 'couverture', 'graine', 'prereglage', 'eclair', 'resolution', 'reglage'],
});

/** Images par seconde imposées (§3.3) : l'accumulation est réglée par image, le banc joue à la cadence d'un joueur. */
export const CADENCES = gele({ rtx: 60, intel: 30, iphone: 30 });

/** Durée de chaque phase en secondes de jeu (§3.2) ; `images` les convertit à la cadence du scénario. */
export const SECONDES = gele({ stabilisation: 2, mouvement: 2, fixe: 1.5 });

/**
 * Manœuvres jouées seulement dans les lots écrits à la main : la construction gloutonne (lots rtx, intel, iphone) ne les
 * choisit jamais, sinon ajouter l'une d'elles changerait tous les scénarios de ces lots (et la série « avant »). Les lots
 * rtx, intel et iphone les reçoivent par les lignes écrites qui les nomment (lot halo).
 */
export const MANOEUVRES_ECRITES = gele(['palier-virage']);

/**
 * Mouvement d'une autre durée que SECONDES.mouvement (s). palier-virage : 1,5 s de palier, mise en virage de 1,5 s
 * (20°/s jusqu'à 30°), 1 s de virage tenu (même découpage que MANOEUVRES.c172['palier-virage'] de pilote.mjs) : deux
 * secondes ne tenaient pas une mise en virage plausible pour un 172.
 */
export const MOUVEMENT_PROPRE = gele({ 'palier-virage': 4 });

/**
 * Graines : `base` pour tous les scénarios (mêmes nuages partout, positions retrouvées dans le même champ) ;
 * `evenement` est celle que le pilote pose pour l'événement « graine ».
 */
export const GRAINES = gele({ base: 20261203, evenement: 20261204 });

/** Avions distants des scénarios multijoueurs : un devant, un dans, un derrière un nuage (cause 9). */
export const JOUEURS_MULTI = 3;

/** Estimation de durée (§3.1 de la mission) : rechargement de page et préparation d'un scénario, en secondes. */
export const DUREES = gele({ rechargement: 25, preparation: 8 });

/** Paires à couvrir entièrement dans le lot `rtx` (hors exclusions). */
export const PAIRES = gele([['manoeuvre', 'position'], ['meteo', 'heure'], ['prereglage', 'camera']]);

/** Dimensions dont `couverture()` exige chaque valeur. Le profil n'y est pas : un lot de profil n'en a qu'un. */
export const DIMENSIONS_COUVERTURE = gele(['appareil', 'manoeuvre', 'position', 'meteo', 'heure', 'carte', 'prereglage',
    'camera', 'evenement']);

// Manœuvres qui traversent la couche : il faut une vitesse verticale.
const VERTICALES = ['montee', 'descente', 'montee5000', 'pique25'];

// ---------------------------------------------------------------------------------------------------------------
// Exclusions

/**
 * Combinaisons écartées. Une exclusion s'applique à un scénario (ou à une combinaison partielle) quand toutes ses
 * dimensions y sont fixées et que chaque valeur est dans sa liste.
 */
export const EXCLUSIONS = gele([
    {
        nom: 'plafond-c172',
        si: { appareil: ['c172'], position: ['alt6km', 'alt12km'] },
        raison: 'plafond pratique du 172P vers 13 000 ft (4 km) : 6 et 12 km hors d\'atteinte',
    },
    {
        nom: 'r44-positions',
        si: { appareil: ['r44'], position: ['travers', 'dessus1500', 'alt6km', 'alt12km'] },
        raison: 'le R44 est joué en stationnaire : il ne traverse pas la couche ; plafond vers 14 000 ft (non relu), '
            + 'donc ni 1 500 m au-dessus des sommets ni 6 et 12 km',
    },
    {
        nom: 'travers-sans-vitesse-verticale',
        si: { manoeuvre: VALEURS.manoeuvre.filter((m) => !VERTICALES.includes(m)), position: ['travers'] },
        raison: 'traverser la couche pendant le mouvement demande une vitesse verticale : montée, descente, montée '
            + '5 000 ft/min ou piqué ; un palier ou un virage à altitude constante reste d\'un côté',
    },
    {
        nom: 'palier-virage-hors-couche',
        si: { manoeuvre: ['palier-virage'], position: VALEURS.position.filter((p) => p !== 'dans') },
        raison: 'palier puis virage : mesure du halo autour de l\'avion vu de l\'extérieur dans la couche, où le nuage '
            + 'remplit le champ autour de lui ; hors du nuage, il n\'y a pas de nuage contre la silhouette',
    },
    {
        nom: 'eclair-hors-tempete',
        si: { evenement: ['eclair'], meteo: VALEURS.meteo.filter((m) => m !== 'tempete') },
        raison: 'les éclairs ne naissent que dans la météo « tempête »',
    },
    {
        nom: 'evenement-et-changement-de-vue',
        si: { evenement: VALEURS.evenement.filter((e) => e !== null), camera: ['changement'] },
        raison: 'une seule coupure par mesure : la remise à zéro permise au changement de vue masquerait celle, '
            + 'peut-être fautive, de l\'événement',
    },
]);

/** Raison de l'exclusion d'un scénario ou d'une combinaison partielle, null s'il est jouable. */
export function exclusion(s) {
    const c = s.manoeuvre && !s.appareil ? { ...s, appareil: appareilDe(s.manoeuvre) } : s;
    for (const e of EXCLUSIONS) {
        const dims = Object.keys(e.si);
        if (dims.every((d) => d in c && e.si[d].includes(c[d]))) return `${e.nom} : ${e.raison}`;
    }
    return null;
}

/** Appareil qui vole une manœuvre. */
export function appareilDe(manoeuvre) {
    for (const a of VALEURS.appareil) if (MANOEUVRES[a].includes(manoeuvre)) return a;
    throw new Error(`manœuvre inconnue : ${manoeuvre}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Fabrication d'un scénario

const CAMERA_COURTE = { cabine: 'cab', exterieure: 'ext', changement: 'chg' };

// Remises à zéro permises pendant la mesure (une liste blanche, pas une obligation : en Bas la passe volumique ne
// tourne pas et ne remet rien à zéro). Une remise absente de la liste compte dans `remisesInattendues`.
function remisesAttendues(profil, camera, evenement) {
    const taa = profil !== 'iphone';   // profil iPhone : lissage temporel coupé, pas d'historique TAA (§3.3)
    const r = [];
    const ajouter = (raison) => {
        r.push({ cible: 'nuages', raison });
        if (taa) r.push({ cible: 'taa', raison });
    };
    // Coupure de vue légitime : l'image d'avant ne dit rien de la nouvelle.
    if (camera === 'changement') ajouter('changement de vue : coupure franche de l\'image');
    // Préréglage changé : niveau des nuages, résolution et passes reconfigurés ; la transition se juge aux sautes.
    if (evenement === 'prereglage') ajouter('changement de préréglage : rendu reconfiguré');
    // Cran de résolution sur PC : la taille des cibles change. Sur iPhone la marche garde sa taille et son
    // historique (`_updateCloudResolution`) : aucune remise permise.
    if (evenement === 'resolution' && taa) ajouter('cran de résolution : taille des cibles changée');
    // Météo, couverture, graine : la consigne exige l'historique conservé (fondu) ; une remise y est un défaut.
    // Touche P sans changement du rendu, éclair : rien ne justifie une remise.
    return r;
}

function images(cadence, manoeuvre = null) {
    return {
        stabilisation: Math.round(SECONDES.stabilisation * cadence),
        mouvement: Math.round((MOUVEMENT_PROPRE[manoeuvre] ?? SECONDES.mouvement) * cadence),
        fixe: Math.round(SECONDES.fixe * cadence),
    };
}

// Scénario complet, au format du §3.2 (ordre des clés compris).
function fabriquer(d, { prefixe, numero, lots, lotDeProfil }) {
    const appareil = appareilDe(d.manoeuvre);
    const evenement = d.evenement ?? null;
    const joueurs = d.joueurs ?? 0;
    const morceaux = [prefixe, String(numero).padStart(3, '0')];
    if (!lotDeProfil) morceaux.push(d.profil);
    morceaux.push(appareil, d.manoeuvre, d.position, d.meteo, d.heure, d.carte, d.prereglage, CAMERA_COURTE[d.camera]);
    if (evenement) morceaux.push(`ev-${evenement}`);
    if (joueurs) morceaux.push(`j${joueurs}`);
    const cadence = CADENCES[d.profil];
    return {
        id: morceaux.join('-'),
        lots: [...lots],
        appareil,
        manoeuvre: d.manoeuvre,
        position: d.position,
        meteo: d.meteo,
        heure: d.heure,
        carte: d.carte,
        prereglage: d.prereglage,
        profil: d.profil,
        camera: d.camera,
        joueurs,
        evenement,
        cadence,
        graine: GRAINES.base,
        images: images(cadence, d.manoeuvre),
        remisesAttendues: remisesAttendues(d.profil, d.camera, evenement),
    };
}

/** Écarts d'un scénario au format du §3.2 ; liste vide s'il est conforme. */
export function verifier(s) {
    const e = [];
    const cles = ['id', 'lots', 'appareil', 'manoeuvre', 'position', 'meteo', 'heure', 'carte', 'prereglage', 'profil',
        'camera', 'joueurs', 'evenement', 'cadence', 'graine', 'images', 'remisesAttendues'];
    if (JSON.stringify(Object.keys(s)) !== JSON.stringify(cles)) e.push(`clés : ${Object.keys(s).join(', ')}`);
    if (typeof s.id !== 'string' || !/^[a-z0-9]+-\d{3}(-[a-z0-9-]+)+$/.test(s.id)) e.push(`identifiant : ${s.id}`);
    if (!Array.isArray(s.lots) || !s.lots.length || s.lots.some((l) => !(l in LOTS))) e.push(`lots : ${s.lots}`);
    for (const d of ['appareil', 'manoeuvre', 'position', 'meteo', 'heure', 'carte', 'prereglage', 'profil', 'camera',
        'evenement']) {
        if (!VALEURS[d].includes(s[d])) e.push(`${d} : ${s[d]}`);
    }
    if (VALEURS.manoeuvre.includes(s.manoeuvre) && appareilDe(s.manoeuvre) !== s.appareil) {
        e.push(`manœuvre ${s.manoeuvre} pour ${s.appareil}`);
    }
    if (!Number.isInteger(s.joueurs) || s.joueurs < 0) e.push(`joueurs : ${s.joueurs}`);
    if ((s.joueurs > 0) !== (Array.isArray(s.lots) && s.lots.includes('multijoueur'))) {
        e.push('avions distants seulement (et toujours) dans la famille multijoueur');
    }
    if (s.cadence !== CADENCES[s.profil]) e.push(`cadence : ${s.cadence}`);
    if (!Number.isInteger(s.graine)) e.push(`graine : ${s.graine}`);
    if (JSON.stringify(s.images) !== JSON.stringify(images(CADENCES[s.profil] ?? 0, s.manoeuvre))) e.push('images');
    if (!Array.isArray(s.remisesAttendues)
        || s.remisesAttendues.some((r) => !['nuages', 'taa'].includes(r.cible) || typeof r.raison !== 'string' || !r.raison)) {
        e.push('remisesAttendues');
    }
    const raison = exclusion(s);
    if (raison) e.push(`exclu : ${raison}`);
    return e;
}

// ---------------------------------------------------------------------------------------------------------------
// Lots

const NOMS_CAUSES = Array.from({ length: 13 }, (_, i) => `cause-${i + 1}`);

/**
 * Lots : taille permise [min, max], durée estimée maximale (s, null : sans borne écrite), dossier des sorties sous
 * docs/captures/nuages-zero-defaut/ (null : celui de la série), passages par le banc.
 */
export const LOTS = gele({
    rtx: { description: 'matrice couvrante, PC carte NVIDIA', taille: [110, 150], dureeMax: 3600, dossier: null, passages: 1 },
    intel: { description: 'PC carte Intel : préréglages, positions, météos, F-15 rapide', taille: [20, 30], dureeMax: 1200,
        dossier: null, passages: 1 },
    iphone: { description: 'réglages d\'iPhone sur la carte du PC, sans TAA', taille: [20, 30], dureeMax: 1200, dossier: null,
        passages: 1 },
    multijoueur: { description: 'avions distants devant, dans et derrière un nuage (cause 9)', taille: [4, 6],
        dureeMax: null, dossier: null, passages: 1 },
    repetabilite: { description: 'scénarios représentatifs joués 3 fois : plancher de bruit des métriques',
        taille: [6, 6], dureeMax: null, dossier: null, passages: 3 },
    cout: { description: 'relevé du coût GPU (§3.8), trois profils', taille: [6, 8], dureeMax: null, dossier: null, passages: 1 },
    e2e: { description: 'test de bout en bout nuages-zero-defaut', taille: [5, 6], dureeMax: 240, dossier: null, passages: 1 },
    halo: { description: 'halo autour de l\'avion vu de l\'extérieur dans la couche (05/12/2026)', taille: [4, 4], dureeMax: 300,
        dossier: 'causes/halo', passages: 1 },
    ...Object.fromEntries(NOMS_CAUSES.map((n, i) => [n, {
        description: `cause ${i + 1} de la consigne`, taille: [3, 6], dureeMax: 300,
        dossier: `causes/cause-${String(i + 1).padStart(2, '0')}`, passages: 1,
    }])),
});

// Lots écrits à la main : une ligne « manœuvre position météo heure carte préréglage caméra », options à côté
// (profil s'il diffère de celui du lot, événement, joueurs, autres lots qui partagent le scénario).
const ECRITS = {
    multijoueur: { prefixe: 'mj', profil: 'rtx', lignes: [
        ['palier flanc jour60 midi campagne ultra exterieure', { lots: ['cause-9'] }],
        ['virage30 flanc jour100 soir provence haut cabine'],
        ['rapide dessus nuageux midi campagne ultra cabine', { lots: ['cause-9'] }],
        ['palier sous jour60 coucher campagne moyen exterieure'],
        ['palier flanc jour60 midi campagne ultra exterieure', { profil: 'iphone', lots: ['cause-9'] }],
    ] },
    repetabilite: { prefixe: 'rep', profil: 'rtx', lignes: [
        ['montee5000 travers jour60 midi campagne ultra exterieure'],
        ['palier dans jour60 midi campagne ultra cabine'],
        ['virage30 flanc jour100 coucher provence haut exterieure'],
        ['stationnaire sous nuageux soir campagne moyen exterieure'],
        ['rapide dessus jour60 midi campagne ultra exterieure', { profil: 'intel' }],
        ['palier flanc jour60 midi campagne ultra exterieure', { profil: 'iphone' }],
    ] },
    cout: { prefixe: 'cout', profil: 'rtx', lignes: [
        ['palier dessus jour60 midi campagne ultra exterieure'],   // situation du relevé du §2 (Ultra, C172, Campagne)
        ['palier dans jour60 midi campagne ultra exterieure'],
        ['rapide sous jour60 midi campagne ultra exterieure'],
        ['rapide dessus jour100 midi provence haut cabine'],
        ['palier dans jour60 midi campagne ultra exterieure', { profil: 'intel' }],
        ['rapide sous jour60 midi campagne moyen exterieure', { profil: 'intel' }],
        ['rapide sous jour60 midi campagne ultra exterieure', { profil: 'iphone' }],   // 30 i/s exigés (§3.6)
        ['palier dans jour60 midi campagne ultra exterieure', { profil: 'iphone' }],
    ] },
    e2e: { prefixe: 'e2e', profil: 'rtx', lignes: [
        ['montee5000 travers jour60 midi campagne ultra exterieure'],             // F-15 à travers la couche
        ['virage30 flanc jour60 midi campagne ultra exterieure'],                 // flanc en C172
        ['rapide dessus jour60 midi campagne ultra exterieure', { profil: 'iphone' }],
        ['palier sous jour60 midi campagne ultra exterieure', { evenement: 'meteo' }],
        ['palier flanc jour60 coucher campagne ultra exterieure'],                // coucher
    ] },
    // 1. Double accumulation (nuages puis TAA), marche avec la projection décalée : scintillement et traînées en
    // montée F-15.
    'cause-1': { prefixe: 'cause01', profil: 'rtx', lignes: [
        ['montee5000 travers jour60 midi campagne ultra exterieure'],
        ['montee5000 travers jour60 midi campagne ultra cabine'],
        ['montee5000 dessus jour100 midi campagne haut exterieure'],
        ['virage-serre flanc jour60 midi campagne ultra exterieure'],
        ['montee travers jour60 midi campagne ultra exterieure'],
    ] },
    // 2. Reprojection : bords des nuages, rejet, boîte du voisinage, mélange selon le déplacement ; remise sans rapport
    // avec le rendu (touche P).
    'cause-2': { prefixe: 'cause02', profil: 'rtx', lignes: [
        ['rapide flanc jour60 midi campagne ultra exterieure'],
        ['virage-serre sous jour100 midi campagne ultra cabine'],
        ['virage45 flanc jour60 midi campagne ultra exterieure'],
        ['pique25 dessus jour60 midi campagne ultra changement'],
        ['palier flanc jour60 midi campagne ultra exterieure', { evenement: 'reglage' }],
    ] },
    // 3. Bruit 3D : grain sous-métrique vu de près.
    'cause-3': { prefixe: 'cause03', profil: 'rtx', lignes: [
        ['palier dans jour100 midi campagne ultra exterieure'],
        ['stationnaire flanc jour60 midi campagne ultra exterieure'],
        ['stationnaire dans jour60 midi campagne haut cabine'],
        ['palier flanc jour60 midi campagne ultra cabine'],
        ['palier flanc jour60 midi campagne ultra exterieure', { profil: 'iphone' }],
    ] },
    // 4. Répétition du pavage (11,2 km) et de la carte : vue de haut et de loin.
    'cause-4': { prefixe: 'cause04', profil: 'rtx', lignes: [
        ['rapide alt12km jour60 midi campagne ultra exterieure'],
        ['rapide alt6km jour100 midi campagne ultra cabine'],
        ['montee dessus1500 jour60 midi provence ultra exterieure'],
        ['virage-serre alt6km jour30 soir campagne haut exterieure'],
    ] },
    // 5. Marche : nuages lointains sautés ou qui clignotent, pas dans le vide.
    'cause-5': { prefixe: 'cause05', profil: 'rtx', lignes: [
        ['rapide alt6km jour30 midi campagne ultra exterieure'],
        ['palier sous jour30 midi campagne ultra cabine'],
        ['rapide dessus1500 jour60 midi provence ultra exterieure'],
        ['montee5000 dessus jour30 midi campagne haut exterieure'],
    ] },
    // 6. Lumière : soleil bas, bandes sombres qui glissent sur les flancs.
    'cause-6': { prefixe: 'cause06', profil: 'rtx', lignes: [
        ['virage30 flanc jour60 coucher campagne ultra exterieure'],
        ['palier flanc jour60 soir campagne ultra exterieure'],
        ['stationnaire flanc jour100 aube campagne ultra exterieure'],
        ['rapide dessus jour60 coucher provence ultra cabine'],
    ] },
    // 7. Changement de météo, de couverture, de graine : fondu attendu, historique gardé.
    'cause-7': { prefixe: 'cause07', profil: 'rtx', lignes: [
        ['palier sous jour60 midi campagne ultra exterieure', { evenement: 'meteo' }],
        ['palier dessus jour60 midi campagne ultra exterieure', { evenement: 'couverture' }],
        ['rapide dessus jour60 midi campagne ultra exterieure', { evenement: 'graine' }],
        ['palier sous jour30 midi campagne ultra cabine', { evenement: 'couverture' }],
        ['palier flanc jour60 midi campagne ultra exterieure', { profil: 'iphone', evenement: 'meteo' }],
    ] },
    // 8. Vent : dérive des cumulus, vue d'un point fixe.
    'cause-8': { prefixe: 'cause08', profil: 'rtx', lignes: [
        ['stationnaire flanc jour60 midi campagne ultra exterieure'],
        ['stationnaire sous jour60 midi campagne ultra cabine'],
        ['palier flanc jour60 midi campagne haut exterieure'],
    ] },
    // 9. Cohérence vu / jeu : trois scénarios partagés avec le lot multijoueur (ci-dessus), plus la traversée solo.
    'cause-9': { prefixe: 'cause09', profil: 'rtx', lignes: [
        ['montee travers jour60 midi campagne ultra cabine'],
    ] },
    // 10. Nappe, bouffées « Léger » et volumiques : bord de trouée, passage nappe / cumulus, préréglage changé en vol.
    'cause-10': { prefixe: 'cause10', profil: 'rtx', lignes: [
        ['palier flanc jour60 midi campagne haut exterieure', { evenement: 'prereglage' }],
        ['montee travers nuageux midi campagne moyen exterieure'],
        ['montee5000 travers nuageux midi campagne ultra exterieure'],
        ['palier dessus nuageux soir campagne bas exterieure'],
        ['palier sous jour60 midi campagne moyen exterieure', { evenement: 'prereglage' }],
    ] },
    // 11. Exposition automatique : entrée dans un nuage, grand nuage dans le champ, coucher, nuit, éclair.
    'cause-11': { prefixe: 'cause11', profil: 'rtx', lignes: [
        ['montee travers jour100 midi campagne ultra cabine'],
        ['virage-serre flanc jour100 midi campagne ultra exterieure'],
        ['palier dessus jour60 coucher campagne ultra exterieure'],
        ['palier sous tempete nuit campagne ultra cabine', { evenement: 'eclair' }],
        ['palier sous jour60 nuit campagne ultra exterieure'],
    ] },
    // 12. iPhone et iPad (sans TAA) : historique propre aux nuages, grain, 30 i/s en F-15 rapide.
    'cause-12': { prefixe: 'cause12', profil: 'iphone', lignes: [
        ['rapide sous jour60 midi campagne ultra exterieure'],
        ['palier dans jour60 midi campagne ultra cabine'],
        ['virage30 flanc jour60 midi campagne ultra cabine'],
        ['montee5000 travers jour60 midi campagne haut exterieure'],
        ['palier flanc jour60 midi campagne ultra exterieure', { evenement: 'resolution' }],
    ] },
    // 13. Précision : loin de l'origine du monde (Provence), avion lent ou immobile où la gigue se voit.
    'cause-13': { prefixe: 'cause13', profil: 'rtx', lignes: [
        ['rapide dessus jour60 midi provence ultra exterieure'],
        ['palier flanc jour60 midi provence ultra cabine'],
        ['stationnaire flanc jour60 midi provence ultra exterieure'],
        ['rapide alt12km jour60 midi provence ultra exterieure'],
        ['stationnaire flanc jour60 midi provence ultra exterieure', { profil: 'iphone' }],
    ] },
    // Halo autour de l'avion (signalé le 05/12/2026, capture sur la puce Intel d'un portable) : C172 en vue extérieure
    // dans la couche, palier (avion fixe à l'écran, nuage qui défile) puis virage à 30°, puis phase fixe (rien ne défile).
    // Profils : RTX en Ultra et en Haut, Intel en Ultra, iPhone (sans TAA : seul l'historique des nuages). Aussi dans les
    // lots de la matrice complète de leur profil.
    halo: { prefixe: 'halo', profil: 'rtx', lignes: [
        ['palier-virage dans jour100 midi campagne ultra exterieure', { lots: ['rtx'] }],
        ['palier-virage dans jour100 midi campagne haut exterieure', { lots: ['rtx'] }],
        ['palier-virage dans jour100 midi campagne ultra exterieure', { profil: 'intel', lots: ['intel'] }],
        ['palier-virage dans jour100 midi campagne ultra exterieure', { profil: 'iphone', lots: ['iphone'] }],
    ] },
};

/** Vrai si la sonde relève la silhouette de l'appareil piloté (pleine résolution) et que la métrique du halo se mesure. */
export function avecSilhouette(s) {
    return s?.manoeuvre === 'palier-virage';
}

const CHAMPS_LIGNE = ['manoeuvre', 'position', 'meteo', 'heure', 'carte', 'prereglage', 'camera'];

function lireLigne(texte) {
    const mots = texte.trim().split(/\s+/);
    if (mots.length !== CHAMPS_LIGNE.length) throw new Error(`ligne de scénario mal formée : « ${texte} »`);
    const d = {};
    CHAMPS_LIGNE.forEach((champ, i) => {
        if (!VALEURS[champ].includes(mots[i])) throw new Error(`${champ} inconnu « ${mots[i]} » dans « ${texte} »`);
        d[champ] = mots[i];
    });
    return d;
}

// ---------------------------------------------------------------------------------------------------------------
// Construction gloutonne (lots rtx, intel, iphone)

// Dimensions comptées par le score ; poids : paire à couvrir, dimension à parts égales, autre valeur, autre paire.
const DIMS_SCORE = ['appareil', 'manoeuvre', 'position', 'meteo', 'heure', 'carte', 'prereglage', 'camera'];
const POIDS = { principale: 40, equilibre: 8, valeur: 3, paire: 1 };
const A_PARTS_EGALES = ['carte', 'camera'];

function compteurs() {
    const index = {};
    for (const d of DIMS_SCORE) index[d] = new Map(VALEURS[d].map((v, i) => [v, i]));
    const valeurs = DIMS_SCORE.map((d) => new Float64Array(VALEURS[d].length));
    const paires = [];
    for (let a = 0; a < DIMS_SCORE.length; a++) {
        for (let b = a + 1; b < DIMS_SCORE.length; b++) {
            const da = DIMS_SCORE[a], db = DIMS_SCORE[b];
            const principale = PAIRES.some(([x, y]) => (x === da && y === db) || (x === db && y === da));
            paires.push({ a, b, nb: VALEURS[db].length, poids: principale ? POIDS.principale : POIDS.paire,
                n: new Float64Array(VALEURS[da].length * VALEURS[db].length) });
        }
    }
    const poidsValeur = DIMS_SCORE.map((d) => (A_PARTS_EGALES.includes(d) ? POIDS.equilibre : POIDS.valeur));
    const rangs = (s) => DIMS_SCORE.map((d) => index[d].get(s[d]));
    return {
        score(s) {
            const r = rangs(s);
            let total = 0;
            for (let i = 0; i < r.length; i++) total += poidsValeur[i] * valeurs[i][r[i]];
            for (const p of paires) total += p.poids * p.n[r[p.a] * p.nb + r[p.b]];
            return total;
        },
        compter(s) {
            const r = rangs(s);
            for (let i = 0; i < r.length; i++) valeurs[i][r[i]]++;
            for (const p of paires) p.n[r[p.a] * p.nb + r[p.b]]++;
        },
    };
}

// Complète chaque base (champs fixés) par la combinaison jouable la moins représentée ; égalités : ordre canonique.
function glouton(bases) {
    const c = compteurs();
    return bases.map((base) => {
        const libres = CHAMPS_LIGNE.filter((d) => !(d in base));
        let meilleur = null, meilleurScore = Infinity;
        const essai = { ...base };
        const parcourir = (k) => {
            if (k === libres.length) {
                const s = { ...essai, appareil: appareilDe(essai.manoeuvre) };
                if (base.appareil && base.appareil !== s.appareil) return;
                if (exclusion(s)) return;
                const v = c.score(s);
                if (v < meilleurScore) { meilleurScore = v; meilleur = s; }
                return;
            }
            for (const v of VALEURS[libres[k]]) {
                if (MANOEUVRES_ECRITES.includes(v)) continue;
                essai[libres[k]] = v; parcourir(k + 1);
            }
        };
        parcourir(0);
        if (!meilleur) throw new Error(`aucune combinaison jouable pour ${JSON.stringify(base)}`);
        c.compter(meilleur);
        return meilleur;
    });
}

// rtx : chaque paire manœuvre × position jouable, deux passages, puis un scénario par événement.
function basesRtx() {
    const bases = [];
    for (const manoeuvre of VALEURS.manoeuvre) {
        if (MANOEUVRES_ECRITES.includes(manoeuvre)) continue;
        for (const position of VALEURS.position) {
            if (exclusion({ manoeuvre, position })) continue;
            for (let passage = 0; passage < 2; passage++) bases.push({ manoeuvre, position });
        }
    }
    bases.push(
        { manoeuvre: 'palier', position: 'sous', evenement: 'meteo' },
        { manoeuvre: 'rapide', position: 'dessus', evenement: 'couverture' },
        { manoeuvre: 'virage30', position: 'flanc', evenement: 'graine' },
        { manoeuvre: 'montee', position: 'travers', evenement: 'prereglage' },
        { manoeuvre: 'palier', position: 'sous', meteo: 'tempete', evenement: 'eclair' },
        { manoeuvre: 'virage-serre', position: 'flanc', evenement: 'resolution' },
        { manoeuvre: 'stationnaire', position: 'sous', evenement: 'reglage' },
    );
    return bases;
}

// intel, iphone : chaque position trois fois (manœuvre au choix de la construction), F-15 rapide imposé, un cran de
// résolution (profils où la résolution automatique joue le plus).
function basesProfil() {
    const bases = [];
    for (let passage = 0; passage < 3; passage++) for (const position of VALEURS.position) bases.push({ position });
    bases.push({ manoeuvre: 'rapide' }, { manoeuvre: 'palier', position: 'flanc', evenement: 'resolution' });
    return bases;
}

// ---------------------------------------------------------------------------------------------------------------
// Assemblage

const ORDRE_JEU = ['profil', 'carte', 'prereglage', 'appareil'];

function cleJeu(s) {
    return ORDRE_JEU.map((d) => VALEURS[d].indexOf(s[d]));
}

/**
 * Construit toute la matrice, sans cache : { lots: { nom: [scénarios dans l'ordre de construction] }, parId }.
 * Exporté pour le test de déterminisme ; les autres appelants passent par lot(), scenario(), tous().
 */
export function construire() {
    const parLot = Object.fromEntries(Object.keys(LOTS).map((n) => [n, []]));
    const parId = new Map();
    const ajouter = (s) => {
        if (parId.has(s.id)) throw new Error(`identifiant en double : ${s.id}`);
        parId.set(s.id, s);
        for (const l of s.lots) parLot[l].push(s);
    };
    for (const profil of ['rtx', 'intel', 'iphone']) {
        const bases = profil === 'rtx' ? basesRtx() : basesProfil();
        glouton(bases).forEach((d, i) => ajouter(gele(fabriquer({ ...d, profil },
            { prefixe: profil, numero: i + 1, lots: [profil], lotDeProfil: true }))));
    }
    for (const [nom, { prefixe, profil, lignes }] of Object.entries(ECRITS)) {
        lignes.forEach(([texte, options = {}], i) => {
            const d = { ...lireLigne(texte), profil: options.profil ?? profil, evenement: options.evenement ?? null };
            const lots = [nom, ...(options.lots ?? [])];
            if (lots.includes('multijoueur')) d.joueurs = JOUEURS_MULTI;
            ajouter(gele(fabriquer(d, { prefixe, numero: i + 1, lots, lotDeProfil: false })));
        });
    }
    for (const s of parId.values()) {
        const ecarts = verifier(s);
        if (ecarts.length) throw new Error(`scénario ${s.id} : ${ecarts.join(' ; ')}`);
    }
    return { lots: parLot, parId };
}

let matrice = null;
function m() {
    matrice ??= construire();
    return matrice;
}

/** Scénarios d'un lot dans l'ordre de jeu : profil, carte, préréglage, appareil (moins de rechargements), tri stable. */
export function lot(nom) {
    if (!(nom in LOTS)) throw new Error(`lot inconnu : ${nom} (lots : ${Object.keys(LOTS).join(', ')})`);
    return m().lots[nom].map((s, i) => ({ s, i, k: cleJeu(s) }))
        .sort((a, b) => {
            for (let j = 0; j < a.k.length; j++) if (a.k[j] !== b.k[j]) return a.k[j] - b.k[j];
            return a.i - b.i;
        })
        .map(({ s }) => s);
}

/** Scénario par identifiant ; erreur s'il n'existe pas. */
export function scenario(id) {
    const s = m().parId.get(id);
    if (!s) throw new Error(`scénario inconnu : ${id}`);
    return s;
}

/** Tous les scénarios, chacun une fois, dans l'ordre de construction (lots rtx, intel, iphone, puis lots écrits). */
export function tous() {
    return [...m().parId.values()];
}

/**
 * Ce qui manque à une liste : valeurs de chaque dimension de `dimensions` et paires de `PAIRES`, hors combinaisons
 * exclues. { valeurs: { dim: [valeurs] }, paires: { 'a×b': [[va, vb]] }, complete }.
 */
export function couverture(liste, { dimensions = DIMENSIONS_COUVERTURE } = {}) {
    const valeurs = {};
    for (const d of dimensions) {
        const vues = new Set(liste.map((s) => s[d]));
        valeurs[d] = VALEURS[d].filter((v) => !vues.has(v) && !exclusion({ [d]: v }));
    }
    const paires = {};
    for (const [a, b] of PAIRES) {
        const vues = new Set(liste.map((s) => `${s[a]}|${s[b]}`));
        paires[`${a}×${b}`] = [];
        for (const va of VALEURS[a]) {
            for (const vb of VALEURS[b]) {
                if (!vues.has(`${va}|${vb}`) && !exclusion({ [a]: va, [b]: vb })) paires[`${a}×${b}`].push([va, vb]);
            }
        }
    }
    const complete = Object.values(valeurs).every((l) => !l.length) && Object.values(paires).every((l) => !l.length);
    return { valeurs, paires, complete };
}

/**
 * Durée estimée d'une liste jouée dans son ordre, en secondes : un rechargement de page au premier scénario et à
 * chaque changement de profil, carte, préréglage ou appareil, la préparation de chaque scénario, puis ses images à
 * sa cadence. Les passages répétés (lot repetabilite) ne sont pas comptés : le banc multiplie.
 */
export function duree(liste) {
    let total = 0, avant = null;
    for (const s of liste) {
        if (!avant || ORDRE_JEU.some((d) => avant[d] !== s[d])) total += DUREES.rechargement;
        const { stabilisation, mouvement, fixe } = s.images;
        total += DUREES.preparation + (stabilisation + mouvement + fixe) / s.cadence;
        avant = s;
    }
    return total;
}

// ---------------------------------------------------------------------------------------------------------------

function gele(o) {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
        Object.freeze(o);
        for (const v of Object.values(o)) gele(v);
    }
    return o;
}
