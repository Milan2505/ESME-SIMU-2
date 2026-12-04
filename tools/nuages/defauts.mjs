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
//   --garder : relevés bruts gardés (<scénario>.<passage>.releve.gz, v8.serialize puis gzip, ~10 Mo chacun) pour refaire les
//   métriques hors navigateur (v8.deserialize(gunzipSync(...)) puis metriques.mesurer)
//
// Sorties (test-results/nzd/defauts/ par défaut, hors dépôt) : defauts.json ou masques.json, tableau à l'écran.
// Les scénarios par défaut sont ceux du lot e2e : flanc en C172 Ultra et montée du F-15 à travers la couche.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serialize } from 'node:v8';
import { gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT } from '../mesure-commun.mjs';
import { ouvrir, ouvrirPage, fermerPage, modules, valable, controles, DELAI_SCENARIO } from './banc.mjs';
import { png } from './media.mjs';

// Défauts : ce que chacun fait dans la page, la ou les métriques qui DOIVENT monter (`attendues`), celles qui montent
// aussi parce que le défaut les touche vraiment (`admises`, avec la raison). Toute autre métrique qui bouge est un
// défaut du banc à instruire.
export const DEFAUTS = {
    'sans-historique': {
        description: 'historique des nuages coupé à chaque image (image brute de la marche à chaque image)',
        attendues: ['scintillementFixe', 'scintillementFixeP99', 'scintillementMouvement', 'scintillementMouvementP99'],
        admises: { remisesInattendues: 'une remise par image : c\'est le défaut lui-même', grain: 'le grain de la marche n\'est plus moyenné',
            trainees: 'plus d\'historique : plus rien ne traîne (peut baisser)', traineesImages: 'idem' },
    },
    remise: {
        description: 'remises à zéro forcées : nuages au milieu du mouvement et au milieu de la phase fixe, lissage temporel aux 3/4 du mouvement',
        attendues: ['remisesInattendues'],
        admises: { sautes: 'une remise montre une image brute : saute réelle', sautesNombre: 'idem' },
    },
    'lointain-cache': {
        description: 'nuages au-delà de 8 km absents de la marche une image sur 8 (portée ramenée à 8 km)',
        attendues: ['clignotementLointain'],
        admises: { sautes: 'les nuages lointains du cadrage sautent vraiment', sautesNombre: 'idem', scintillementFixe: 'idem, 1 image sur 8', scintillementFixeP99: 'idem',
            scintillementMouvement: 'idem', scintillementMouvementP99: 'idem' },
    },
    'nuages-absents': {
        description: 'nuages volumiques absents une seule image de la phase fixe (passe cachée, puis remise)',
        attendues: ['sautes', 'sautesNombre'],
        admises: { remisesInattendues: 'la passe cachée perd son historique : remise réelle (raison « cache »)', clignotementLointain: 'les nuages lointains disparaissent aussi une image' },
    },
    'saut-camera': {
        description: 'caméra tournée de 0,4° (lacet et tangage) pendant une seule image du mouvement',
        attendues: ['sautes', 'sautesNombre'],
        admises: { monteeIrregularite: 'à-coup vertical d\'une image : réel', scintillementMouvementP99: 'une image mal reprojetée' },
    },
    'image-figee': {
        description: 'caméra tenue à la pose de l\'image d\'avant pendant une image du mouvement, puis relâchée (vue extérieure)',
        attendues: ['sautes', 'monteeIrregularite'],
        admises: { sautesNombre: 'idem', scintillementMouvementP99: 'une image mal reprojetée' },
    },
    'historique-lent': {
        description: 'mélange de l\'historique des nuages ralenti (1/50 au lieu de 1/10)',
        attendues: ['trainees'],
        admises: { traineesImages: 'la trace dure plus longtemps', scintillementFixe: 'historique plus long : baisse', scintillementFixeP99: 'idem', grain: 'idem',
            scintillementMouvement: 'idem', scintillementMouvementP99: 'idem' },
    },
    'historique-lent-sans-boite': {
        description: 'le même, sans la limite du voisinage 3 × 3 : vrais fantômes après le mouvement',
        attendues: ['trainees', 'traineesImages'],
        admises: { scintillementFixe: 'historique plus long : baisse', scintillementFixeP99: 'idem', grain: 'idem', scintillementMouvement: 'fantômes en mouvement',
            scintillementMouvementP99: 'idem', monteeIrregularite: 'fantômes en mouvement : compensation gênée' },
    },
    'exposition-dents': {
        description: 'exposition de la passe finale en dents de scie (triangle ± 10 %, période 1 s)',
        attendues: ['pompage'],
        admises: {},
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
                if (i !== Math.round(s.mouvement * 0.6) || !D.memoire.avant) return;
                D.memoire.vraie = pose(d.camera);
                reposer(d.camera, D.memoire.avant);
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
    return { releve, valeurs, sansObjet, details, valable: v.ok, raison: v.raison ?? null, journal, remises, controles: controles(releve, scenario, pil, prepare?.repere), pilote: prepare };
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
    };
}

function garder(opt, scenario, nom, releve) {
    if (!opt.garder || !releve) return;
    mkdirSync(opt.sortie, { recursive: true });
    writeFileSync(resolve(opt.sortie, `${scenario.id}.${nom}.releve.gz`), gzipSync(serialize(releve), { level: 1 }));
}

// --- Défauts provoqués ---------------------------------------------------------------------------------------------------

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
            // Tableau : par défaut, les métriques qui ont bougé, avec leur statut
            const temoins = entree.temoins.map((t) => t.valeurs), noms = Object.keys(temoins[0]);
            console.log(`   témoins (${temoins.length}) : ${noms.filter((n) => temoins.some((t) => Number.isFinite(t[n]))).map((n) => `${n} ${temoins.map((t) => fmt(t[n])).join(' / ')}`).join(' ; ')}`);
            for (const [nom, r] of Object.entries(entree.defauts)) {
                const def = DEFAUTS[nom], lignes = [];
                r.bilan = { attendues: {}, admises: {}, inattendues: {} };
                for (const n of noms) {
                    const t = temoins.map((x) => x[n]), v = r.valeurs[n], bouge = aBouge(v, t);
                    const sorte = def.attendues.includes(n) ? 'attendues' : n in def.admises ? 'admises' : 'inattendues';
                    if (!bouge && sorte !== 'attendues') continue;
                    r.bilan[sorte][n] = { temoin: mediane(t), valeur: v ?? null, bouge };
                    lignes.push(`${sorte === 'attendues' ? (bouge ? 'OK ' : 'RATÉ ') : sorte === 'admises' ? '(admis) ' : 'INATTENDU '}${n} ${fmt(mediane(t))} -> ${fmt(v)}${v === null ? ` (${r.sansObjet?.[n] ?? 'sans objet'})` : ''}`);
                }
                console.log(`   ${nom.padEnd(28)} ${lignes.join(' ; ')}`);
            }
            mkdirSync(opt.sortie, { recursive: true });
            writeFileSync(fichier, JSON.stringify(doc, null, 1));
        }
    } finally {
        await banc?.fermer();
    }
    console.log(`\n[défauts] ${fichier}`);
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
            const s = { ...base, ...(cas.change ?? {}), id: `masque-${cas.nom}`, evenement: null, remisesAttendues: [] };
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
            const ok = cas.attendu === 'vide' ? Math.max(...parts) === 0 && maxi === 0 : Math.min(...parts) > 0.005;
            if (!ok) echecs++;
            const mesurees = Object.entries(r.valeurs).filter(([, v]) => v !== null).map(([k]) => k);
            doc.cas[cas.nom] = { scenario: s.id, attendu: cas.attendu, ok, partMin: Math.min(...parts), partMax: Math.max(...parts), opaciteMax: maxi, partDetail: [Math.min(...partsDetail), Math.max(...partsDetail)],
                volumiques: rel.etat.volumiques, notes: rel.etat.notes, valable: r.valable, raison: r.raison, mesurees, valeurs: r.valeurs, sansObjet: r.sansObjet, pilote: r.pilote?.description };
            writeFileSync(resolve(opt.sortie, `${s.id}.png`), planche(rel.plein.largeur, rel.plein.hauteur, image.plein, dernier.plein, seuil));
            writeFileSync(resolve(opt.sortie, `${s.id}.detail.png`), planche(rel.detail.largeur, rel.detail.hauteur, image.detail, dernier.detail, seuil));
            writeFileSync(fichier, JSON.stringify(doc, null, 1));
            console.log(`${ok ? 'OK  ' : 'RATÉ'} ${cas.nom.padEnd(22)} attendu ${cas.attendu} : part du masque ${(Math.min(...parts) * 100).toFixed(1)} à ${(Math.max(...parts) * 100).toFixed(1)} % de l'image (détail ${(Math.max(...partsDetail) * 100).toFixed(1)} %), opacité max ${maxi}, volumiques ${rel.etat.volumiques}, métriques mesurées : ${mesurees.join(', ') || 'aucune'}${r.valable ? '' : ` ; non valable (${r.raison})`}`);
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
    process.exit(opt.masques ? await masques(opt, api) : await defauts(opt, api));
}
export const FICHIER = fileURLToPath(import.meta.url);
