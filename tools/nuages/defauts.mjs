// Validation du banc DANS LE MOTEUR (docs/nuages-zero-defaut.md §3.9, point 2). Deux contrôles, sur la vraie carte
// graphique, sans changer une ligne du jeu (tout est posé dans la page, puis retiré) :
//
//  1. Défauts provoqués un par un : le même scénario est rejoué sans défaut (témoins), puis avec chaque défaut. La
//     métrique du défaut doit monter nettement, les autres rester où elles étaient (sauf effet réel du défaut, dit dans
//     DEFAUTS). Un banc qui ne voit pas un défaut qu'on lui montre ne peut pas certifier « zéro défaut ».
//  2. Masque des nuages : ciel clair (couverture 0) : vide ; nuit, bouffées de « Bas », nappe de « nuageux » : non vide.
//     Une image par cas (image du jeu, masque, masque en rouge sur l'image) pour le regarder.
//
//   node tools/nuages/defauts.mjs [--scenario=<id>,<id>] [--defauts=<nom>,<nom>] [--temoins=2] [--sortie=<dossier>]
//   node tools/nuages/defauts.mjs --masques [--sortie=<dossier>]
//   node tools/nuages/defauts.mjs --determinisme [--scenario=<id>,<id>] [--passages=3] [--lancements=3] [--sortie=<dossier>]
//   node tools/nuages/defauts.mjs --refaire=<dossier>     métriques refaites hors navigateur sur les relevés gardés
//   --garder : relevés bruts gardés (<scénario>.<passage>.releve.gz, v8.serialize puis gzip, ~10 Mo chacun) pour refaire les
//   métriques hors navigateur (v8.deserialize(gunzipSync(...)) puis metriques.mesurer)
//
// Sorties (test-results/nzd/defauts/ par défaut, hors dépôt) : defauts.json ou masques.json, tableau à l'écran.
// Les scénarios par défaut sont ceux du lot e2e : flanc en C172 Ultra et montée du F-15 à travers la couche.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT } from '../mesure-commun.mjs';
import { ouvrir, ouvrirPage, fermerPage, modules, valable, controles, DELAI_SCENARIO } from './banc.mjs';
import { png } from './media.mjs';

// Défauts : ce que chacun fait dans la page, la ou les métriques qui DOIVENT monter (`attendues`), celles qui montent
// aussi parce que le défaut les touche vraiment (`admises`, avec la raison). Toute autre métrique qui bouge est un
// défaut du banc à instruire.
const RECONVERGENCE = 'la remise rend une image brute, puis l\'historique se refait en ~20 images : réel';
const PLANCHER = 'la reconvergence (ou le clignotement) relève le plancher des traînées, pris en fin de phase fixe : la traînée de l\'arrêt est sous-estimée';
const TRAMAGE = 'chaque point balaie plusieurs niveaux : le tramage fixe de la passe finale, entier dans la moyenne d\'une image stable, se moyenne';
const PLUS_LONG = 'historique plus long : moins de bruit (baisse)';
const HORS_MASQUE = 'absents d\'une prise du masque sur 4, les nuages lointains sortent du masque fixe (points dans le nuage sur 3 prises sur 4) : structure mesurée sur les seuls nuages proches';
const PLUS_JEUNE = 'remise 72 images avant l\'arrêt : l\'historique qui traîne à l\'arrêt est plus jeune, son reste un peu plus petit (la durée, lue au passage sous 2 fois le plancher d\'une courbe presque plate, bouge de quelques images)';
export const DEFAUTS = {
    'sans-historique': {
        description: 'historique des nuages coupé à chaque image (image brute de la marche à chaque image)',
        attendues: ['scintillementFixe', 'scintillementFixeP99', 'scintillementMouvement', 'scintillementMouvementP99'],
        admises: { remisesInattendues: 'une remise par image : c\'est le défaut lui-même', grain: 'le grain de la marche n\'est plus moyenné', grainFige: 'idem',
            trainees: 'plus d\'historique : plus rien ne traîne (baisse)', traineesImages: 'idem',
            monteeIrregularite: 'image brute redessinée à chaque image : les blocs de la compensation suivent le bruit (désaccord de 0,2 à 0,5 point contre 0,0 à 0,1)',
            sautes: 'image brute : une image peut s\'écarter seule de ses voisines', sautesNombre: 'idem', bandes: 'le bruit brut masque les marches', lignesH: 'idem', lignesV: 'idem' },
    },
    remise: {
        description: 'remises à zéro forcées : nuages au milieu du mouvement et au milieu de la phase fixe, lissage temporel aux 3/4 du mouvement',
        attendues: ['remisesInattendues'],
        admises: { sautes: 'une remise montre une image brute : saute réelle', sautesNombre: 'idem', monteeIrregularite: 'image brute à la remise : compensation gênée',
            scintillementFixe: RECONVERGENCE, scintillementFixeP99: RECONVERGENCE, scintillementMouvement: RECONVERGENCE, scintillementMouvementP99: RECONVERGENCE,
            trainees: PLANCHER, traineesImages: PLANCHER, grainFige: TRAMAGE },
    },
    'lointain-cache': {
        description: 'nuages au-delà de 8 km absents de la marche une image sur 8 (portée ramenée à 8 km)',
        attendues: ['clignotementLointain'],
        admises: { sautes: 'les nuages lointains du cadrage sautent vraiment', sautesNombre: 'idem', scintillementFixe: 'idem, 1 image sur 8', scintillementFixeP99: 'idem',
            scintillementMouvement: 'idem', scintillementMouvementP99: 'idem', trainees: PLANCHER, traineesImages: PLANCHER, grainFige: TRAMAGE, monteeIrregularite: 'nuages lointains absents une image : compensation gênée',
            grain: HORS_MASQUE, bandes: HORS_MASQUE, lignesH: HORS_MASQUE, lignesV: HORS_MASQUE },
    },
    'nuages-absents': {
        description: 'nuages volumiques absents une seule image de la phase fixe (passe cachée, puis remise ; l\'image tombe sur une prise du masque)',
        attendues: ['sautes', 'sautesNombre'],
        admises: { remisesInattendues: 'la passe cachée perd son historique : remise réelle (raison « cache »)', clignotementLointain: 'les nuages lointains disparaissent aussi une image',
            scintillementFixe: RECONVERGENCE, scintillementFixeP99: RECONVERGENCE, trainees: PLANCHER, traineesImages: PLANCHER, grainFige: TRAMAGE, grain: RECONVERGENCE },
    },
    'nuages-absents-mouvement': {
        description: 'nuages volumiques absents une seule image du mouvement (image 48, une prise du masque)',
        attendues: ['sautes', 'sautesNombre'],
        admises: { remisesInattendues: 'la passe cachée perd son historique : remise réelle (raison « cache »)', clignotementLointain: 'les nuages lointains disparaissent aussi une image',
            scintillementMouvement: RECONVERGENCE, scintillementMouvementP99: RECONVERGENCE, monteeIrregularite: 'image sans nuage puis image brute : compensation gênée',
            trainees: PLUS_JEUNE, traineesImages: PLUS_JEUNE },
    },
    'saut-camera': {
        description: 'caméra tournée de 0,4° (lacet et tangage) pendant une seule image du mouvement',
        attendues: ['monteeIrregularite'],
        admises: { sautes: 'la compensation suit la rotation d\'ensemble : il ne reste que l\'image mal reprojetée par les historiques', sautesNombre: 'idem',
            scintillementMouvement: 'idem', scintillementMouvementP99: 'idem' },
    },
    'image-figee': {
        description: 'caméra tenue à la pose de l\'image d\'avant pendant 3 images du mouvement (50 ms), puis relâchée',
        attendues: ['monteeIrregularite'],
        // (mesuré sur rtx-080 : écart brut d'image à image de 0,5 à 17 niveaux pendant la tenue, sautes 14,8, cellules
        // lointaines cachées par la cellule de l'avion : ce n'est plus une image figée)
        sansObjet: (scenario) => (scenario.camera !== 'exterieure' ? 'vue cabine (ou changement de vue) : la caméra tenue dans le monde sort de la cabine (l\'appareil avance de 1 à 4 m par image), l\'image n\'est pas figée' : null),
        admises: { sautes: 'images mal reprojetées au relâchement', sautesNombre: 'idem', scintillementMouvement: 'idem', scintillementMouvementP99: 'idem' },
    },
    'historique-lent': {
        description: 'mélange de l\'historique des nuages ralenti (1/50 au lieu de 1/10)',
        // (la durée, pas la somme : la boîte du voisinage 3 × 3 borne l'écart de l'historique à l'image courante, un
        // mélange 5 fois plus lent allonge la trace sans la creuser d'autant ; la somme est l'attendue du défaut suivant)
        attendues: ['traineesImages'],
        admises: { trainees: 'la trace dure plus longtemps, bornée par la boîte du voisinage : la somme monte de 2,2 à 3,9 fois', lignesH: PLUS_LONG, lignesV: PLUS_LONG, scintillementFixe: PLUS_LONG, scintillementFixeP99: PLUS_LONG, grain: PLUS_LONG, grainFige: PLUS_LONG,
            scintillementMouvement: PLUS_LONG, scintillementMouvementP99: PLUS_LONG, sautes: PLUS_LONG, monteeIrregularite: PLUS_LONG, bandes: 'moins de bruit : les marches du dégradé ressortent' },
    },
    'historique-lent-sans-boite': {
        description: 'le même, sans la limite du voisinage 3 × 3 : vrais fantômes après le mouvement',
        attendues: ['trainees', 'traineesImages'],
        admises: { scintillementFixe: PLUS_LONG, scintillementFixeP99: PLUS_LONG, grain: 'fantômes : relief en plus', grainFige: 'idem', scintillementMouvement: 'fantômes en mouvement',
            scintillementMouvementP99: 'idem', monteeIrregularite: 'fantômes en mouvement : compensation gênée (ou historique plus long : baisse)', sautes: PLUS_LONG, bandes: 'idem' },
    },
    'exposition-dents': {
        description: 'exposition de la passe finale en dents de scie (triangle ± 10 %, période 1 s)',
        attendues: ['pompage'],
        admises: (() => {
            const q = 'pas de quantification à 8 bits : pendant la rampe, chaque point change de niveau à son image ; il en reste 0,1 à 0,3 niveau une fois la variation lente retirée, sous les seuils';
            const t = 'la comparaison à l\'image convergée se fait à travers une exposition qui change : traînées mesurées au pas de quantification près';
            return { scintillementFixe: q, scintillementFixeP99: q, scintillementMouvement: q, scintillementMouvementP99: q, trainees: t, traineesImages: t, grainFige: TRAMAGE,
                monteeIrregularite: 'luminance qui change d\'une image à l\'autre : blocs de la compensation en désaccord', sautes: q, bandes: TRAMAGE };
        })(),
    },
};

// Scénarios du contrôle du masque : pris dans la matrice, ou dérivés d'un scénario du même groupe de page (même profil,
// carte, préréglage, appareil) ; `attendu` : 'vide' | 'plein' (non vide)
const MASQUES = [
    { base: 'e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext', nom: 'ciel-clair', defaut: 'ciel-clair', attendu: 'vide' },
    { base: 'e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext', nom: 'jour60-ultra', attendu: 'plein' },
    { base: 'rtx-018-c172-palier-dessus-reelle-nuit-campagne-ultra-ext', nom: 'nuit-ultra', attendu: 'plein' },
    { base: 'e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext', nom: 'nuit-jour60-ultra', change: { heure: 'nuit', manoeuvre: 'palier' }, attendu: 'plein' },
    { base: 'e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext', nom: 'nuageux-sous-ultra', change: { meteo: 'nuageux', position: 'sous', manoeuvre: 'palier' }, attendu: 'plein' },
    { base: 'e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext', nom: 'nuageux-dessus-ultra', change: { meteo: 'nuageux', position: 'dessus', manoeuvre: 'palier' }, attendu: 'plein' },
    { base: 'rtx-010-c172-montee-flanc-nuageux-soir-campagne-bas-ext', nom: 'nuageux-bas', attendu: 'plein' },
    { base: 'rtx-010-c172-montee-flanc-nuageux-soir-campagne-bas-ext', nom: 'bouffees-bas', change: { meteo: 'jour60', heure: 'midi', manoeuvre: 'palier' }, attendu: 'plein' },
    { base: 'rtx-010-c172-montee-flanc-nuageux-soir-campagne-bas-ext', nom: 'bouffees-bas-nuit', change: { meteo: 'jour60', heure: 'nuit', manoeuvre: 'palier' }, attendu: 'plein' },
    { base: 'rtx-010-c172-montee-flanc-nuageux-soir-campagne-bas-ext', nom: 'ciel-clair-bas', change: { meteo: 'jour60', heure: 'midi', manoeuvre: 'palier' }, defaut: 'ciel-clair', attendu: 'vide' },
    // Ce qui passe devant les nuages sans en être (retiré par le pilote) : pluie de la tempête, symbologie du HUD du F-15
    // en cabine ; `retire` : nom de la pièce attendue dans le compte rendu du pilote. `eclair` : l'événement du scénario
    // est gardé, l'éclair doit se voir dans la luminance de l'image entière (il reste mesuré)
    { base: 'rtx-033-c172-virage45-sous-tempete-midi-campagne-moyen-cab', nom: 'tempete-sous-moyen', change: { manoeuvre: 'palier' }, attendu: 'plein', retire: ['pluie', 'gouttes'] },
    { base: 'rtx-127-c172-palier-sous-tempete-coucher-campagne-bas-ext-ev-eclair', nom: 'eclair-bas', attendu: 'plein', retire: 'pluie', eclair: true },
    { base: 'rtx-056-f15-rapide-sous-reelle-aube-campagne-ultra-cab', nom: 'f15-cabine-ultra', attendu: 'plein', retire: 'HUD' },
];

// --- Dans la page --------------------------------------------------------------------------------------------------------

// Pose le contrôleur des défauts (une fois par page, après le premier preparer du pilote : son enveloppe du rendu est
// ainsi la plus extérieure, autour de celle du pilote et de celle de la sonde). `rang` : rang de l'image que le jeu va
// dessiner dans la mesure (0 : première image du mouvement), -1 hors mesure.
function pageDefauts() {
    const nzd = window.__nzd, d = window.esmeDebug, g = d.graphics, p = g.clouds3d, s = nzd.sonde;
    if (nzd.defauts) return;
    const D = nzd.defauts = { nom: null, journal: [], memoire: {} };
    const noter = (texte) => D.journal.push(texte);
    const DEG = Math.PI / 180;
    const pose = (c) => ({ p: c.position.clone(), q: c.quaternion.clone() });
    const reposer = (c, v) => { c.position.copy(v.p); c.quaternion.copy(v.q); c.updateMatrixWorld(true); };
    // Mélange de l'historique des nuages : render() l'écrit à chaque image (0,1 ou 1), d'où l'accesseur
    const ralentir = (valeur) => {
        const u = p.resolve.material.uniforms.uBlend;
        let v = u.value;
        Object.defineProperty(u, 'value', { configurable: true, get: () => (v >= 1 ? 1 : valeur), set: (x) => { v = x; } });
        D.memoire.rendreMelange = () => { delete u.value; u.value = v; };
    };
    const LISTE = {
        'sans-historique': { avant(i) { if (i >= 0) p._historyValid = false; } },
        remise: {
            avant(i) {
                if (i < 0) return;
                if (i === Math.round(s.mouvement / 2) || i === s.mouvement + Math.round(s.fixe / 2)) { p.reset(); noter(`nuages : image ${i}`); }
                if (i === Math.round(s.mouvement * 3 / 4) && g.taa?.enabled) { g.taa.reset(); noter(`taa : image ${i}`); }
            },
        },
        'lointain-cache': {
            poser() {
                const m = p.march.material, portee = /t1 = min\(min\(t1, sceneDist\), ([0-9.]+)\);/.exec(m.fragmentShader);
                if (!portee) throw new Error('portée de la marche introuvable dans son shader');
                D.memoire.shader = m.fragmentShader;
                D.memoire.portee = Number(portee[1]);
                m.uniforms.uNzdPortee = { value: D.memoire.portee };
                m.fragmentShader = m.fragmentShader.replace(portee[0], 't1 = min(min(t1, sceneDist), uNzdPortee);').replace('uniform float uFrame;', 'uniform float uFrame; uniform float uNzdPortee;');
                m.needsUpdate = true;
            },
            avant(i) {
                const cache = i >= 0 && i % 8 === 4;
                p.march.material.uniforms.uNzdPortee.value = cache ? 8000 : D.memoire.portee;
                if (cache) D.memoire.n = (D.memoire.n ?? 0) + 1;
            },
            retirer() {
                const m = p.march.material;
                m.fragmentShader = D.memoire.shader;
                delete m.uniforms.uNzdPortee;
                m.needsUpdate = true;
                noter(`images sans nuages lointains : ${D.memoire.n ?? 0}`);
            },
        },
        'nuages-absents': {
            avant(i) {
                const k = s.mouvement + Math.round(s.fixe * 0.6);
                if (i === k) { p.hidden = true; noter(`nuages cachés : image ${i}`); } else if (i === k + 1) p.hidden = false;
            },
            retirer() { p.hidden = false; },
        },
        'nuages-absents-mouvement': {
            avant(i) {
                const k = 6 * Math.round(s.mouvement * 0.4 / 6);   // (une prise du masque : le cas le plus dur pour la mesure)
                if (i === k) { p.hidden = true; noter(`nuages cachés : image ${i}`); } else if (i === k + 1) p.hidden = false;
            },
            retirer() { p.hidden = false; },
        },
        'saut-camera': {
            avant(i) {
                if (i !== Math.round(s.mouvement * 0.6)) return;
                const c = d.camera;
                D.memoire.vraie = pose(c);
                c.quaternion.multiply(c.quaternion.clone().setFromEuler(c.rotation.clone().set(0.4 * DEG, 0.4 * DEG, 0, 'YXZ')));
                c.updateMatrixWorld(true);
                noter(`caméra tournée : image ${i}`);
            },
            apres() { if (D.memoire.vraie) { reposer(d.camera, D.memoire.vraie); D.memoire.vraie = null; } },
        },
        'image-figee': {
            avant(i) {
                const k = Math.round(s.mouvement * 0.6);
                if (i < k || i >= k + 3 || !D.memoire.avant) return;
                D.memoire.tenue ??= D.memoire.avant;   // (pose de l'image d'avant la première image tenue)
                D.memoire.vraie = pose(d.camera);
                reposer(d.camera, D.memoire.tenue);
                noter(`caméra tenue : image ${i}`);
            },
            apres() {
                if (D.memoire.vraie) { reposer(d.camera, D.memoire.vraie); D.memoire.vraie = null; }
                D.memoire.avant = pose(d.camera);
            },
        },
        'historique-lent': { poser() { ralentir(0.02); }, retirer() { D.memoire.rendreMelange?.(); } },
        'historique-lent-sans-boite': {
            poser() {
                const m = p.resolve.material, boite = 'clamp(texture2D(tHistory, puv), lo, hi)';
                if (!m.fragmentShader.includes(boite)) throw new Error('limite du voisinage introuvable dans le shader de résolution');
                D.memoire.shader = m.fragmentShader;
                m.fragmentShader = m.fragmentShader.replace(boite, 'texture2D(tHistory, puv)');
                m.needsUpdate = true;
                ralentir(0.02);
            },
            retirer() {
                D.memoire.rendreMelange?.();
                p.resolve.material.fragmentShader = D.memoire.shader;
                p.resolve.material.needsUpdate = true;
            },
        },
        'exposition-dents': {
            poser() { D.memoire.exposition = d.renderer.toneMappingExposure; },
            avant(i) {
                // (triangle de -1 à 1, période 1 s, continu : aucune image isolée, seulement une variation lente)
                const t = i / nzd.horloge.cadence, triangle = 1 - 4 * Math.abs((t % 1) - 0.5);
                d.renderer.toneMappingExposure = D.memoire.exposition * (i < 0 ? 1 : 1 + 0.1 * triangle);
            },
            retirer() { d.renderer.toneMappingExposure = D.memoire.exposition; },
        },
        // (contrôle du masque : curseur de couverture de la météo Jour à 0, par le vrai chemin du jeu ; le preparer du
        // scénario suivant remet la couverture)
        'ciel-clair': {
            poser() {
                const c = document.getElementById('couverture-curseur');
                c.value = '0';
                c.dispatchEvent(new Event('input', { bubbles: true }));
                c.dispatchEvent(new Event('change', { bubbles: true }));
            },
        },
    };
    const rendu = g.render;
    g.render = function (...a) {
        const f = LISTE[D.nom], i = s.phase === 'mesure' ? s.images.length : -1;
        try { f?.avant?.(i); } catch (e) { noter(`avant : ${e.message}`); }
        try { return rendu.apply(this, a); } finally {
            try { f?.apres?.(i); } catch (e) { noter(`après : ${e.message}`); }
        }
    };
    D.noms = Object.keys(LISTE);
    D.poser = (nom) => {
        if (!LISTE[nom]) throw new Error(`défaut inconnu : ${nom}`);
        D.journal = [];
        D.memoire = {};
        LISTE[nom].poser?.();
        D.nom = nom;
        return true;
    };
    D.retirer = () => {
        const f = LISTE[D.nom];
        D.nom = null;
        try { f?.retirer?.(); } catch (e) { noter(`retirer : ${e.message}`); }
        return D.journal;
    };
}

// --- Un passage ----------------------------------------------------------------------------------------------------------

// Joue un scénario avec un défaut (null : témoin). Comme banc.jouer, mais un relevé « non valable » à cause du défaut
// (caméra déplacée exprès) est mesuré quand même : `valable` n'est gardé que pour information.
async function passage(page, scenario, api, defaut = null) {
    const prepare = await api.pilote.preparer(page, scenario, { graineEvenement: api.matrice.GRAINES?.evenement });
    await page.evaluate(pageDefauts);
    if (defaut) {
        await page.evaluate((nom) => window.__nzd.defauts.poser(nom), defaut);
        await page.waitForTimeout(1500);   // (shader refait, carte des nuages refaite : hors mesure)
    }
    let releve = null, journal = [];
    try {
        await api.sonde.demarrer(page, { stabilisation: scenario.images.stabilisation, mouvement: scenario.images.mouvement, fixe: scenario.images.fixe, scenario: scenario.id, cadence: scenario.cadence });
        releve = await api.sonde.arreter(page, { delai: DELAI_SCENARIO - 15_000 });
    } finally {
        journal = await page.evaluate(() => window.__nzd.defauts.retirer()).catch(() => []);
    }
    const pil = await api.pilote.etat(page).catch(() => null);
    const v = valable(releve, scenario, [], pil, prepare?.repere);
    const { valeurs, sansObjet, details } = api.metriques.mesurer(releve, scenario);
    const remises = {};
    for (const r of releve.remises ?? []) remises[`${r.cible}:${r.raison}`] = (remises[`${r.cible}:${r.raison}`] ?? 0) + 1;
    return { releve, valeurs, sansObjet, details, valable: v.ok, raison: v.raison ?? null, journal, remises, controles: controles(releve, scenario, pil, prepare?.repere), pilote: prepare, evenements: pil?.evenements ?? [] };
}

const mediane = (v) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const fmt = (v) => (typeof v === 'number' && Number.isFinite(v) ? (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3)) : '-');

// Une métrique « a bougé » si elle sort de l'étendue des témoins élargie de 2 fois cette étendue et de 25 % de leur
// médiane (au moins 0,05 dans son unité : les compteurs entiers bougent d'une unité)
export function aBouge(valeur, temoins) {
    const t = temoins.filter(Number.isFinite);
    if (!Number.isFinite(valeur)) return t.length > 0;
    if (!t.length) return true;
    const min = Math.min(...t), max = Math.max(...t), marge = Math.max(2 * (max - min), 0.25 * Math.abs(mediane(t)), 0.05);
    return valeur > max + marge || valeur < min - marge;
}

function options(argv) {
    const o = (nom) => argv.find((a) => a.startsWith(`--${nom}=`))?.slice(nom.length + 3);
    return {
        scenarios: o('scenario')?.split(',').filter(Boolean) ?? ['e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext', 'e2e-001-rtx-f15-montee5000-travers-jour60-midi-campagne-ultra-ext'],
        defauts: o('defauts')?.split(',').filter(Boolean) ?? Object.keys(DEFAUTS),
        garder: argv.includes('--garder'), temoins: Number(o('temoins') ?? 2), sortie: resolve(o('sortie') ?? resolve(ROOT, 'test-results/nzd/defauts')), masques: argv.includes('--masques'),
        refaire: o('refaire') ? resolve(o('refaire')) : null, defautsDemandes: Boolean(o('defauts')),
        determinisme: argv.includes('--determinisme'), passages: Number(o('passages') ?? 3), lancements: Number(o('lancements') ?? 3),
    };
}

function garder(opt, scenario, nom, releve) {
    if (!opt.garder || !releve) return;
    mkdirSync(opt.sortie, { recursive: true });
    writeFileSync(resolve(opt.sortie, `${scenario.id}.${nom}.releve.gz`), gzipSync(serialize(releve), { level: 1 }));
}

// --- Défauts provoqués ---------------------------------------------------------------------------------------------------

// Verdict d'une métrique attendue (critère de sortie du §3.9) : elle monte d'au moins 3 fois la médiane des témoins et
// passe son seuil. Témoins nuls (compteurs) : il suffit de passer le seuil. Sans seuil applicable au scénario (hors
// portée) : 3 fois la médiane seulement.
export function attendueVue(valeur, temoins, limite) {
    if (!Number.isFinite(valeur)) return false;
    const med = mediane(temoins);
    if (Number.isFinite(med) && med > 0 && valeur < 3 * med) return false;
    return limite ? (limite.sens === 'min' ? valeur < limite.limite : valeur > limite.limite) : aBouge(valeur, temoins);
}

// Tableau d'un scénario : par défaut, les métriques qui ont bougé, avec leur statut (OK, RATÉ, admis, INATTENDU) ; le
// bilan est rangé dans chaque entrée. Rend le nombre de RATÉ et d'INATTENDU.
function tableau(entree, scenario, api) {
    const temoins = entree.temoins.map((t) => t.valeurs), noms = Object.keys(temoins[0]);
    let rates = 0, inattendus = 0;
    console.log(`   témoins (${temoins.length}) : ${noms.filter((n) => temoins.some((t) => Number.isFinite(t[n]))).map((n) => `${n} ${temoins.map((t) => fmt(t[n])).join(' / ')}`).join(' ; ')}`);
    for (const [nom, r] of Object.entries(entree.defauts)) {
        const def = DEFAUTS[nom], lignes = [];
        r.bilan = { attendues: {}, admises: {}, inattendues: {} };
        for (const n of noms) {
            const t = temoins.map((x) => x[n]), v = r.valeurs[n], bouge = aBouge(v, t);
            const sorte = def.attendues.includes(n) ? 'attendues' : n in def.admises ? 'admises' : 'inattendues';
            if (!bouge && sorte !== 'attendues') continue;
            // (attendue sans objet dans ce scénario pour les témoins comme pour le défaut : rien à voir ici)
            if (sorte === 'attendues' && v === null && t.every((x) => x === null)) { lignes.push(`(sans objet) ${n} : ${r.sansObjet?.[n] ?? '-'}`); continue; }
            const limite = api.seuils.limite(n, scenario), vue = sorte === 'attendues' ? attendueVue(v, t, limite) : null;
            // (attendue que ce scénario ne juge pas, montée irrégulière hors montée ou descente, et qui n'a pas bougé : dite)
            if (vue === false && !limite && !bouge) { lignes.push(`(hors portée) ${n} ${fmt(mediane(t))} -> ${fmt(v)}`); continue; }
            r.bilan[sorte][n] = { temoin: mediane(t), valeur: v ?? null, bouge, ...(vue === null ? {} : { vue }) };
            if (vue === false) rates++;
            if (sorte === 'inattendues') inattendus++;
            lignes.push(`${sorte === 'attendues' ? (vue ? 'OK ' : 'RATÉ ') : sorte === 'admises' ? '(admis) ' : 'INATTENDU '}${n} ${fmt(mediane(t))} -> ${fmt(v)}${v === null ? ` (${r.sansObjet?.[n] ?? 'sans objet'})` : ''}`);
        }
        console.log(`   ${nom.padEnd(28)} ${lignes.join(' ; ')}`);
    }
    return { rates, inattendus };
}

// Métriques refaites hors navigateur sur les relevés gardés d'un dossier (--garder) : même tableau, sans rejouer
async function refaire(opt, api) {
    const fichiers = readdirSync(opt.refaire).filter((f) => f.endsWith('.releve.gz')), doc = { date: new Date().toISOString(), refait: opt.refaire, scenarios: {} };
    let rates = 0, inattendus = 0;
    for (const id of [...new Set(fichiers.map((f) => f.split('.')[0]))]) {
        const s = api.matrice.scenario(id);
        if (!s) continue;
        const entree = doc.scenarios[id] = { temoins: [], defauts: {} };
        console.log(`\n== ${id}`);
        for (const f of fichiers.filter((x) => x.startsWith(`${id}.`)).sort()) {
            const nom = f.slice(id.length + 1, -'.releve.gz'.length), releve = deserialize(gunzipSync(readFileSync(resolve(opt.refaire, f))));
            const { valeurs, sansObjet, details } = api.metriques.mesurer(releve, s);
            if (/^(temoin|passage)-/.test(nom)) entree.temoins.push({ quand: nom, valeurs });
            else if (DEFAUTS[nom]?.sansObjet?.(s)) console.log(`   ${nom} : non jugé (${DEFAUTS[nom].sansObjet(s)})`);
            else if (DEFAUTS[nom] && (!opt.defautsDemandes || opt.defauts.includes(nom))) entree.defauts[nom] = { valeurs, sansObjet, sautes: details?.sautes, lointain: details?.lointain };
        }
        if (!entree.temoins.length) { console.log('   aucun témoin gardé'); continue; }
        const t = tableau(entree, s, api);
        rates += t.rates; inattendus += t.inattendus;
    }
    writeFileSync(resolve(opt.refaire, 'defauts-refaits.json'), JSON.stringify(doc, null, 1));
    console.log(`\n[défauts refaits] ${rates} RATÉ, ${inattendus} INATTENDU ; ${resolve(opt.refaire, 'defauts-refaits.json')}`);
    return rates || inattendus ? 1 : 0;
}

async function defauts(opt, api) {
    const fichier = resolve(opt.sortie, 'defauts.json'), doc = { date: new Date().toISOString(), scenarios: {} };
    let banc = null;
    try {
        for (const id of opt.scenarios) {
            const s = api.matrice.scenario(id);
            if (!s) throw new Error(`scénario inconnu : ${id}`);
            if (!banc || banc.profil !== s.profil) { await banc?.fermer(); banc = await ouvrir(s.profil); }
            const courante = await ouvrirPage(banc, s, api);
            const entree = doc.scenarios[id] = { temoins: [], defauts: {} };
            try {
                console.log(`\n== ${id}`);
                const temoin = async (quand) => {
                    const r = await passage(courante.page, s, api);
                    garder(opt, s, `temoin-${entree.temoins.length + 1}`, r.releve);
                    entree.temoins.push({ quand, valeurs: r.valeurs, valable: r.valable, raison: r.raison, remises: r.remises });
                    console.log(`   témoin (${quand}) : ${r.valable ? 'valable' : `NON VALABLE (${r.raison})`}`);
                };
                for (let k = 0; k < opt.temoins; k++) await temoin('avant');
                for (const nom of opt.defauts) {
                    const refus = DEFAUTS[nom].sansObjet?.(s);
                    if (refus) { console.log(`   ${nom} : non joué (${refus})`); continue; }
                    const r = await passage(courante.page, s, api, nom);
                    garder(opt, s, nom, r.releve);
                    entree.defauts[nom] = { valeurs: r.valeurs, sansObjet: r.sansObjet, valable: r.valable, raison: r.raison, journal: r.journal, remises: r.remises, sautes: r.details?.sautes, lointain: r.details?.lointain };
                    console.log(`   ${nom} : ${r.valable ? 'valable' : `non valable (${r.raison})`} ; journal : ${r.journal.join(' | ') || '-'} ; remises : ${JSON.stringify(r.remises)}`);
                    mkdirSync(opt.sortie, { recursive: true });
                    writeFileSync(fichier, JSON.stringify(doc, null, 1));
                }
                await temoin('après');
            } finally {
                await fermerPage(courante);
            }
            tableau(entree, api.matrice.scenario(id), api);
            mkdirSync(opt.sortie, { recursive: true });
            writeFileSync(fichier, JSON.stringify(doc, null, 1));
        }
    } finally {
        await banc?.fermer();
    }
    console.log(`\n[défauts] ${fichier}`);
    return 0;
}

// --- Déterminisme (§3.3) -------------------------------------------------------------------------------------------------

// Écart point à point de deux images du cadrage detail (niveaux) : moyenne et maximum
export function ecartImages(a, b) {
    if (!a || !b || a.length !== b.length) return null;
    let somme = 0, maxi = 0;
    for (let i = 0; i < a.length; i++) { const e = Math.abs(a[i] - b[i]); somme += e; if (e > maxi) maxi = e; }
    return { moyen: somme / a.length, max: maxi };
}

// Dispersion d'une métrique sur plusieurs passages : étendue, et étendue rapportée à la médiane
export function dispersion(valeurs) {
    const v = valeurs.filter(Number.isFinite);
    if (!v.length) return null;
    const min = Math.min(...v), max = Math.max(...v), med = mediane(v);
    return { min, max, mediane: med, etendue: max - min, relatif: Math.abs(med) > 1e-9 ? (max - min) / Math.abs(med) : (max - min > 0 ? Infinity : 0) };
}

// Le même scénario rejoué sans défaut : `passages` fois dans la même page, puis une fois dans chacun de `lancements` - 1
// autres lancements du navigateur. Tableau : dispersion de chaque métrique (même page ; premiers passages des lancements)
// et écart point à point du cadrage detail à la première et à la dernière image mesurée, contre le premier passage.
async function determinisme(opt, api) {
    const fichier = resolve(opt.sortie, 'determinisme.json'), doc = { date: new Date().toISOString(), scenarios: {} };
    mkdirSync(opt.sortie, { recursive: true });
    for (const id of opt.scenarios) {
        const s = api.matrice.scenario(id);
        if (!s) throw new Error(`scénario inconnu : ${id}`);
        const entree = doc.scenarios[id] = { passages: [] }, images = [];
        console.log(`
== ${id}`);
        for (let lancement = 0; lancement < opt.lancements; lancement++) {
            const banc = await ouvrir(s.profil);
            let courante = null;
            try {
                courante = await ouvrirPage(banc, s, api);
                for (let rang = 0; rang < (lancement === 0 ? opt.passages : 1); rang++) {
                    const r = await passage(courante.page, s, api), rel = r.releve, n = rel.images.length;
                    garder(opt, s, `passage-${lancement + 1}-${rang + 1}`, rel);
                    images.push({ premiere: rel.images[0].detail, derniere: rel.images[n - 1].detail });
                    entree.passages.push({ lancement: lancement + 1, rang: rang + 1, valable: r.valable, raison: r.raison, valeurs: r.valeurs, cadre: rel.detail,
                        exposition: [rel.images[0].exposition, rel.images[n - 1].exposition], camera: [rel.images[0].camera, rel.images[n - 1].camera],
                        notes: rel.etat.notes, ecartDepart: r.controles?.pilote?.ecartDepart ?? null });
                    const e0 = ecartImages(images[0].premiere, rel.images[0].detail), e1 = ecartImages(images[0].derniere, rel.images[n - 1].detail);
                    entree.passages[entree.passages.length - 1].ecart = { premiere: e0, derniere: e1 };
                    console.log(`   lancement ${lancement + 1}, passage ${rang + 1} : ${r.valable ? 'valable' : `NON VALABLE (${r.raison})`} ; cadrage (${rel.detail.x}, ${rel.detail.y}) ; exposition ${fmt(rel.images[0].exposition)} -> ${fmt(rel.images[n - 1].exposition)}`
                        + ` ; écart au 1er passage : première image ${fmt(e0?.moyen)} (max ${e0?.max ?? '-'}), dernière ${fmt(e1?.moyen)} (max ${e1?.max ?? '-'})`);
                    writeFileSync(fichier, JSON.stringify(doc, null, 1));
                }
            } finally {
                await fermerPage(courante);
                await banc.fermer();
            }
        }
        const noms = Object.keys(entree.passages[0].valeurs), page = entree.passages.filter((p) => p.lancement === 1), lancements = entree.passages.filter((p) => p.rang === 1);
        entree.dispersion = {};
        for (const n of noms) {
            const a = dispersion(page.map((p) => p.valeurs[n])), b = dispersion(lancements.map((p) => p.valeurs[n]));
            if (!a && !b) continue;
            entree.dispersion[n] = { memePage: a, lancements: b };
            console.log(`   ${n.padEnd(26)} même page : ${page.map((p) => fmt(p.valeurs[n])).join(' / ')} (étendue ${fmt(a?.etendue)}, ${a ? Math.round(a.relatif * 100) : '-'} %) ; lancements : ${lancements.map((p) => fmt(p.valeurs[n])).join(' / ')} (étendue ${fmt(b?.etendue)}, ${b ? Math.round(b.relatif * 100) : '-'} %)`);
        }
        writeFileSync(fichier, JSON.stringify(doc, null, 1));
    }
    console.log(`
[déterminisme] ${fichier}`);
    return 0;
}

// --- Masque --------------------------------------------------------------------------------------------------------------

// Image à regarder : image du jeu (grise), masque, et masque en rouge sur l'image ; trois vues côte à côte, agrandies 2 fois
function planche(l, h, image, masque, seuil) {
    const z = 2, L = l * z * 3, H = h * z, rvb = new Uint8Array(L * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < l * z; x++) {
        const i = Math.floor(y / z) * l + Math.floor(x / z), g = image[i], m = masque[i];
        const poser = (vue, r, v, b) => { const k = (y * L + vue * l * z + x) * 3; rvb[k] = r; rvb[k + 1] = v; rvb[k + 2] = b; };
        poser(0, g, g, g);
        poser(1, m, m, m);
        if (m >= seuil) poser(2, Math.min(255, g + 90), Math.round(g * 0.6), Math.round(g * 0.6)); else poser(2, g, g, g);
    }
    return png(L, H, rvb, 3);
}

async function masques(opt, api) {
    const fichier = resolve(opt.sortie, 'masques.json'), doc = { date: new Date().toISOString(), cas: {} };
    const seuil = Math.round(api.metriques.OPACITE_MASQUE * 255);
    mkdirSync(opt.sortie, { recursive: true });
    let banc = null, courante = null, echecs = 0;
    try {
        for (const cas of MASQUES) {
            const base = api.matrice.scenario(cas.base);
            if (!base) throw new Error(`scénario inconnu : ${cas.base}`);
            const s = { ...base, ...(cas.change ?? {}), id: `masque-${cas.nom}`, evenement: cas.eclair ? base.evenement : null, remisesAttendues: [] };
            if (!banc) banc = await ouvrir(s.profil);
            const cle = [s.profil, s.carte, s.prereglage, s.appareil].join('|');
            if (!courante || courante.cleMasque !== cle) { await fermerPage(courante); courante = await ouvrirPage(banc, s, api); courante.cleMasque = cle; }
            const r = await passage(courante.page, s, api, cas.defaut ?? null);
            const rel = r.releve, n = rel.plein.largeur * rel.plein.hauteur, nd = rel.detail.largeur * rel.detail.hauteur;
            const part = (m, t) => { let c = 0; for (let i = 0; i < t; i++) if (m[i] >= seuil) c++; return c / t; };
            const parts = rel.masques.map((m) => part(m.plein, n)), partsDetail = rel.masques.map((m) => part(m.detail, nd));
            const dernier = rel.masques[rel.masques.length - 1], image = rel.images[rel.images.length - 1];
            let maxi = 0;
            for (const m of rel.masques) for (let i = 0; i < n; i++) if (m.plein[i] > maxi) maxi = m.plein[i];
            // Pièces retirées par le pilote, et éclair : plus grand saut de la luminance moyenne de l'image d'une image à la suivante
            const retirees = r.pilote?.repere?.piecesRetirees ?? [], moyennes = rel.images.map((im) => { let t = 0; for (let i = 0; i < n; i++) t += im.plein[i]; return t / n; });
            let eclat = 0;
            for (let k = 1; k < moyennes.length; k++) eclat = Math.max(eclat, moyennes[k] - moyennes[k - 1]);
            const retireOk = [cas.retire ?? []].flat().every((x) => retirees.some((p) => p.includes(x))), eclairOk = !cas.eclair || eclat > 2;
            const ok = (cas.attendu === 'vide' ? Math.max(...parts) === 0 && maxi === 0 : Math.min(...parts) > 0.005) && retireOk && eclairOk;
            if (!ok) echecs++;
            const mesurees = Object.entries(r.valeurs).filter(([, v]) => v !== null).map(([k]) => k);
            doc.cas[cas.nom] = { scenario: s.id, attendu: cas.attendu, ok, partMin: Math.min(...parts), partMax: Math.max(...parts), opaciteMax: maxi, partDetail: [Math.min(...partsDetail), Math.max(...partsDetail)],
                volumiques: rel.etat.volumiques, piecesRetirees: retirees, sautLuminance: eclat, evenements: r.evenements ?? null, notes: rel.etat.notes, valable: r.valable, raison: r.raison, mesurees, valeurs: r.valeurs, sansObjet: r.sansObjet, pilote: r.pilote?.description };
            writeFileSync(resolve(opt.sortie, `${s.id}.png`), planche(rel.plein.largeur, rel.plein.hauteur, image.plein, dernier.plein, seuil));
            writeFileSync(resolve(opt.sortie, `${s.id}.detail.png`), planche(rel.detail.largeur, rel.detail.hauteur, image.detail, dernier.detail, seuil));
            writeFileSync(fichier, JSON.stringify(doc, null, 1));
            console.log(`${ok ? 'OK  ' : 'RATÉ'} ${cas.nom.padEnd(22)} attendu ${cas.attendu} : part du masque ${(Math.min(...parts) * 100).toFixed(1)} à ${(Math.max(...parts) * 100).toFixed(1)} % de l'image (détail ${(Math.max(...partsDetail) * 100).toFixed(1)} %), opacité max ${maxi}, volumiques ${rel.etat.volumiques}, métriques mesurées : ${mesurees.join(', ') || 'aucune'}${cas.retire ? ` ; retiré : ${retirees.join(', ') || 'rien'}` : ''}${cas.eclair ? ` ; éclair : saut de luminance de ${eclat.toFixed(1)} niveaux` : ''}${r.valable ? '' : ` ; non valable (${r.raison})`}`);
        }
    } finally {
        await fermerPage(courante);
        await banc?.fermer();
    }
    console.log(`[masques] ${fichier}`);
    return echecs ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const opt = options(process.argv.slice(2));
    const api = await modules();
    process.exit(opt.refaire ? await refaire(opt, api) : opt.masques ? await masques(opt, api) : opt.determinisme ? await determinisme(opt, api) : await defauts(opt, api));
}
export const FICHIER = fileURLToPath(import.meta.url);
