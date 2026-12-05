// Pilote du banc « nuages zéro défaut » (docs/nuages-zero-defaut.md §3.7) : met la partie dans l'état d'un scénario de la
// matrice (graine, météo, couverture, heure, caméra, avions distants), place l'appareil par rapport à un nuage CONNU du
// champ de la partie et lui fait suivre une trajectoire qui ne dépend que du temps simulé écoulé depuis le départ.
// Extérieur au jeu : tout passe par window.esmeDebug et window.__sim (présents en mode joueur comme en ?test=1), aucune
// ligne du jeu ne change ; marche donc aussi sur la copie de référence.
//
//   avantChargement(page)            avant page.goto : proposition d'envoi des rapports neutralisée
//   preparer(page, scenario, opt)    après le début du vol (startFlight de tools/captures.mjs) -> { description, compose, repere }
//   evenement(page, nom)             déclenche tout de suite un événement (hors trajectoire) -> ce qui a été fait
//   etat(page)                       où en est le pilote : temps, phase, pose, relevé au quart de seconde, événements, anomalies
//   window.__nzd.depart()            (dans la page) début du mouvement ; appelé par la sonde avant la physique de la
//                                    première image mesurée. Avant : appareil tenu au point de départ ; après
//                                    images.mouvement / cadence secondes : figé net sur place
//
// Comment la trajectoire est imposée : dans controls.afterTick, APRÈS le crochet d'origine (comme tools/stabilite.mjs). Le
// diagnostic continu compare l'état d'avant et d'après le pas de physique lui-même (beforeTick / afterTick du jeu), jamais
// le replacement fait ensuite : pas de « téléportation » par construction. L'image montre la pose interpolée entre les
// deux derniers replacements (PlaneControls._showInterpolated).
//
// Tenue (avant le départ et après l'arrêt) : position et assiette figées ; la vitesse du modèle reste celle de la trajectoire
// (options.tenue = 'vitesse', par défaut) : badin, HUD du F-15 et pluie ne changent pas à l'arrêt, alors qu'une vitesse nulle
// les ferait retomber pendant la phase fixe ; options.tenue = 'nulle' : vitesse de 0,01 m/s, comme tools/stabilite.mjs.
// L'image a un pas de physique de retard sur la pose imposée (affichage interpolé du jeu) : à cadence imposée, la dernière
// image du mouvement montre l'avant-dernier pas, la première image fixe la pose finale. La caméra est figée avec l'appareil :
// la pose que le jeu lui donne à la première image fixe est gardée pour les suivantes (en vue extérieure, après un virage,
// la caméra de poursuite du jeu finirait sinon de tourner : lissage du cap, constante 0,42 s).
//
// Ce qui est composé (compose: true : un joueur ne peut pas l'obtenir par les menus) : toute heure autre que « midi » (le
// jeu n'a pas de réglage de l'heure), donc soir, coucher, aube et nuit. « midi » est la météo telle que le menu la donne.

import { DATE_MESURE } from './sonde.mjs';

export const VERSION = 1;
export const G = 9.80665;
const KT = 0.514444, FT_MIN = 0.3048 / 60, DEG = Math.PI / 180;

// METAR fixe de la météo « réelle » (appliqué sans réseau par window.__sim.setMetar, le chemin du jeu : applyRealMetar).
// Couche la plus couvrante BKN : couverture 1,2 ; BKN045 sous 6 000 ft : nappe à 1 372 m, ciel gris de « nuageux » ;
// vent 310° 15 kt, rafales 25 kt
export const METAR_REEL = 'LFML 041200Z 31015G25KT 9999 SCT025 BKN045 16/08 Q1012';

// Météo du scénario -> nom réel dans WEATHERS (simulator.js) ; couverture : curseur de la météo Jour (%)
export const METEOS = {
    jour30: { nom: 'jour', couverture: 30 },
    jour60: { nom: 'jour', couverture: 60 },
    jour100: { nom: 'jour', couverture: 100 },
    nuageux: { nom: 'nuageux' },
    tempete: { nom: 'tempete' },
    reelle: { nom: 'reel', metar: METAR_REEL },
};

// Heures : hauteur du soleil (°) et cap vers lui (° de la boussole : 90 = est). midi : soleil de la météo, pas touché (jour
// et réelle sans plafond : 40° ; nuageux, tempête : 50°, lumière voilée). nuit : éclairage de la météo « nuit » (lune 35°)
export const HEURES = {
    midi: null,
    soir: { hauteur: 15, cap: 250 },
    coucher: { hauteur: 4, cap: 280 },
    aube: { hauteur: 2, cap: 90 },
    nuit: { nuit: true },
};

// Manœuvres : vitesse sur trajectoire V (m/s), vitesse verticale vz (m/s) ou pente gamma (rad), inclinaison phi (rad, sens
// donné par le côté du nuage), incidence alpha (rad : assiette = pente + incidence, dans le plan de symétrie de l'avion).
// Taux de virage = g tan(phi) / V (virage en palier coordonné)
export const MANOEUVRES = {
    c172: {
        montee: { V: 80 * KT, vz: 700 * FT_MIN, alpha: 5 * DEG },
        palier: { V: 100 * KT, alpha: 2 * DEG },
        virage30: { V: 90 * KT, phi: 30 * DEG, alpha: 4 * DEG },
        virage45: { V: 95 * KT, phi: 45 * DEG, alpha: 6 * DEG },
        descente: { V: 90 * KT, vz: -500 * FT_MIN, alpha: 2 * DEG },
        // Halo autour de l'avion (05/12/2026) : palier de 1,5 s (avion fixe à l'écran, nuage qui défile), mise en virage
        // à 20°/s jusqu'à 30° (1,5 s), virage tenu ; mouvement de 4 s (MOUVEMENT_PROPRE de matrice.mjs)
        'palier-virage': { V: 95 * KT, phi: 30 * DEG, alpha: 3 * DEG, palier: 1.5, roulis: 20 * DEG },
    },
    f15: {
        rapide: { V: 250, alpha: 2 * DEG },
        montee5000: { V: 250, vz: 5000 * FT_MIN, alpha: 3 * DEG },
        pique25: { V: 250, gamma: -25 * DEG, alpha: 1 * DEG },
        'virage-serre': { V: 250, phi: Math.acos(1 / 5), alpha: 9 * DEG },   // 5 g : cos(phi) = 1 / 5
    },
    r44: {
        stationnaire: { V: 0, alpha: 2 * DEG },
    },
};

export const GRAINE_EVENEMENT = 20261204;   // (même valeur que GRAINES.evenement de matrice.mjs)
export const EVENEMENTS = ['meteo', 'couverture', 'graine', 'prereglage', 'eclair', 'resolution', 'reglage'];

// --- Trajectoire : fonctions pures (aussi envoyées telles quelles dans la page, par leur texte) --------------------------

// État à t secondes après le départ (t borné à [0, T]) du plan { x0, y0, z0, cap0 (rad, 0 = nord = -Z, sens horaire),
// V, gamma, phi (rad, positif : à droite), alpha, omega (rad/s, positif : virage à droite), T }
// -> { t, x, y, z, q: [x, y, z, w], cap, vx, vy, vz }
export function etatTrajectoire(plan, t) {
    const s = Math.min(Math.max(t, 0), plan.T);
    const vh = plan.V * Math.cos(plan.gamma), vy = plan.V * Math.sin(plan.gamma);
    let cap = plan.cap0 + plan.omega * s, phi = plan.phi, x, z;
    if (plan.roulis) {
        // Palier puis mise en virage (plan.palier s, plan.roulis rad/s : inclinaison nulle, puis qui monte jusqu'à
        // plan.phi, puis tenue). Virage coordonné à chaque instant (taux g tan(phi) / V) : cap intégré exactement
        // (-ln cos de l'inclinaison pendant la mise en virage), position par la règle du point milieu au pas de 1/480 s au
        // plus (fonction pure du temps : les mêmes points à chaque appel)
        const sens = Math.sign(plan.phi), P = Math.abs(plan.phi), r = plan.roulis, u1 = plan.palier, u2 = u1 + P / r, k = G / plan.V;
        const capA = (u) => (u <= u1 ? plan.cap0
            : u <= u2 ? plan.cap0 - sens * k * Math.log(Math.cos(r * (u - u1))) / r
                : plan.cap0 - sens * k * Math.log(Math.cos(P)) / r + plan.omega * (u - u2));
        phi = s <= u1 ? 0 : sens * Math.min(P, r * (s - u1));
        cap = capA(s);
        const n = Math.ceil(s * 480), h = n ? s / n : 0;
        let ax = 0, az = 0;
        for (let i = 0; i < n; i++) { const c = capA((i + 0.5) * h); ax += Math.sin(c); az -= Math.cos(c); }
        x = plan.x0 + vh * ax * h;
        z = plan.z0 + vh * az * h;
    } else if (Math.abs(plan.omega) > 1e-9) {
        x = plan.x0 - vh / plan.omega * (Math.cos(cap) - Math.cos(plan.cap0));
        z = plan.z0 - vh / plan.omega * (Math.sin(cap) - Math.sin(plan.cap0));
    } else {
        x = plan.x0 + vh * Math.sin(cap) * s;
        z = plan.z0 - vh * Math.cos(cap) * s;
    }
    // Assiette : lacet (cap), pente, inclinaison autour de la vitesse, puis incidence (repère de three.js : avant = -Z,
    // aile droite = +X ; même ordre que rotation 'YXZ', l'incidence en plus)
    const axe = (i, a) => { const q = [0, 0, 0, Math.cos(a / 2)]; q[i] = Math.sin(a / 2); return q; };
    const fois = (a, b) => [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
    const q = fois(fois(fois(axe(1, -cap), axe(0, plan.gamma)), axe(2, -phi)), axe(0, plan.alpha));
    return { t: s, x, y: plan.y0 + vy * s, z, q, cap, vx: vh * Math.sin(cap), vy, vz: -vh * Math.cos(cap) };
}

// Plan d'une manœuvre qui passe au point milieu { x, y, z } avec le cap capMilieu (rad) à T / 2. cote : -1 virage à
// gauche, +1 à droite
export function planTrajectoire(m, milieu, capMilieu, T, cote = -1) {
    const gamma = m.gamma ?? (m.V > 0 ? Math.asin((m.vz ?? 0) / m.V) : 0);
    const phi = cote * Math.abs(m.phi ?? 0);
    const omega = m.V > 0 ? G * Math.tan(phi) / m.V : 0;
    const plan = { x0: 0, y0: 0, z0: 0, cap0: capMilieu - omega * T / 2, V: m.V, gamma, phi, alpha: m.alpha ?? 0, omega, T };
    // (palier puis virage : cap du milieu pris sur la trajectoire elle-même)
    if (m.roulis) {
        Object.assign(plan, { cap0: 0, palier: m.palier, roulis: m.roulis });
        plan.cap0 = capMilieu - etatTrajectoire(plan, T / 2).cap;
    }
    const e = etatTrajectoire(plan, T / 2);
    plan.x0 = milieu.x - e.x;
    plan.y0 = milieu.y - e.y;
    plan.z0 = milieu.z - e.z;
    return plan;
}

// --- Côté Node -----------------------------------------------------------------------------------------------------------

// Avant le chargement de la page : le diagnostic continu reste actif, mais sa proposition d'envoi (affichée à la première
// alerte, par-dessus l'image) est tenue pour déjà refusée
export async function avantChargement(page) {
    await page.addInitScript(() => { try { localStorage.setItem('esme-rapports-propose', 'non'); } catch { /* stockage indisponible */ } });
}

async function installer(page) {
    await page.evaluate(dansLaPage, {
        version: VERSION, G, sources: [etatTrajectoire.toString(), planTrajectoire.toString()],
        METEOS, HEURES, MANOEUVRES, GRAINE_EVENEMENT,
    });
}

// Met la page (déjà en vol) dans l'état du scénario. options : { tenue: 'vitesse' | 'nulle' (avion tenu avec la vitesse
// de sa trajectoire, ou presque nulle), attente (ms laissées au décor du lieu, 2 500), graineEvenement, date (ms : date
// du début de la stabilisation, DATE_MESURE de la sonde par défaut) }
// tournants : true laisse l'hélice et les rotors dans la scène (retirés par défaut : ils balaient les nuages)
// -> { description, compose, repere } ; repere : nuage de référence, points de la trajectoire, distance à l'origine,
// garde au sol, densité du jeu au début / milieu / fin, soleil, avions distants, ajustements
export async function preparer(page, scenario, options = {}) {
    await installer(page);
    // (date : celle que la sonde impose à la première image de la stabilisation ; la nappe est placée d'après elle)
    options = { date: DATE_MESURE, ...options };
    const resultat = await page.evaluate(({ scenario, options }) => window.__nzd.pilote.preparer(scenario, options), { scenario, options });
    // (hélice, rotors : retirés de la scène une fois par page ; options.tournants = true les laisse)
    if (!options.tournants) resultat.repere.piecesRetirees = await page.evaluate(() => window.__nzd.pilote.retirerTournants());
    // Relief et décor du lieu construits autour de l'appareil (il vient d'être déplacé, parfois de 30 km)
    await page.waitForTimeout(options.attente ?? 2500);
    await page.waitForFunction(() => window.__nzd.pilote.charge(), null, { timeout: 120_000, polling: 200 });
    await page.waitForTimeout(500);
    // Avions distants : choix refait avec la vue réelle, la caméra maintenant installée derrière l'appareil tenu au départ
    if (scenario.joueurs) {
        const r = await page.evaluate(() => window.__nzd.pilote.replacerDistants?.() ?? null);
        if (r) Object.assign(resultat.repere, r);
        await page.waitForTimeout(500);
    }
    return resultat;
}

export async function evenement(page, nom) {
    await installer(page);
    return page.evaluate((nom) => window.__nzd.pilote.evenement(nom), nom);
}

export async function etat(page) {
    return page.evaluate(() => window.__nzd?.pilote?.etat() ?? null);
}

// --- Dans la page --------------------------------------------------------------------------------------------------------

async function dansLaPage({ version, G, sources, METEOS, HEURES, MANOEUVRES, GRAINE_EVENEMENT }) {
    const nzd = window.__nzd = window.__nzd || {};
    if (nzd.pilote?.version === version) return;
    const d = window.esmeDebug, sim = window.__sim;
    if (!d || !sim) throw new Error('pilote : esmeDebug ou __sim absent (page pas encore chargée ?)');
    const { etatTrajectoire, planTrajectoire } = new Function(`const G = ${G};\n${sources.join('\n')}\nreturn { etatTrajectoire, planTrajectoire };`)();
    // (mêmes modules que le jeu : même adresse, donc même instance)
    const champ = await import('/js/CloudField.js');
    const chargement = await import('/js/Loading.js');
    const { Storm } = await import('/js/Storm.js');
    const reglagesJeu = await import('/js/Settings.js');
    const THREE = await import('three');   // (le three.js du jeu, par son import map : rayon de visée des avions distants)
    const g = d.graphics, controls = d.controls, DEG = Math.PI / 180;
    const arrondi = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
    const alea = (graine) => {
        let x = graine >>> 0;
        return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    };

    // st : scénario en cours. plan : trajectoire ; n : pas de physique depuis le départ ; fige : mouvement terminé
    const neuf = () => ({ scenario: null, plan: null, parti: false, fige: false, n: 0, t: 0, tenue: 'vitesse', vueFaite: false, evenementFait: false,
        evenements: [], releve: [], pasReleve: 0, distants: [], pasDistants: 0, imagesFigees: 0, heureImage: null, camera: null });
    const P = nzd.pilote = { version, st: neuf(), meteos: {}, originaux: {}, modifiees: new Set(), meteoNom: null, soleil: null, orage: null,
        orageTenu: false, eclairDemande: null, sauve: {}, resolutionArmee: null };

    // Objet de la météo en cours (entrée de WEATHERS, non exposée) : le contrôleur le reçoit à chaque setWeather
    const atc = sim.atc, atcMeteo = atc.setWeather;
    atc.setWeather = function (nom, meteo, ...reste) {
        if (meteo && typeof meteo === 'object') {
            P.meteos[nom] = meteo;
            P.originaux[nom] ??= structuredClone(meteo);
        }
        P.meteoNom = nom;
        return atcMeteo.call(this, nom, meteo, ...reste);
    };
    // Heure : hauteur et azimut de l'astre remplacés, aérosols de la météo gardés (mie, turbidité, rayleigh, brume) ; tient
    // aussi quand la météo change en vol (événement « meteo »)
    const atmosphere = g.setAtmosphere;
    g.setAtmosphere = function (atmo, lune, force) {
        const h = P.soleil;
        if (!h) return atmosphere.call(this, atmo, lune, force);
        return atmo ? atmosphere.call(this, { ...atmo, elevation: h.elevation, azimuth: h.azimuth }, lune, force)
            : atmosphere.call(this, null, { elevation: h.elevation, azimuth: h.azimuth }, force);
    };
    // Orage (non exposé) : instance relevée à son premier update. Éclairs retenus tant qu'un scénario est en place (un
    // éclair tiré au hasard fausserait sautes et pompage) ; l'événement « eclair » en déclenche un seul, par le chemin du
    // jeu (_nextStrike à zéro), Math.random remis à la graine juste avant : même éclair à chaque passage
    const orageUpdate = Storm.prototype.update;
    Storm.prototype.update = function (...a) {
        P.orage = this;
        if (P.eclairDemande !== null && this.lightning) {
            Math.random = alea(P.eclairDemande ^ 0x5eed);
            P.eclairDemande = null;
            this._nextStrike = 0;
        } else if (P.orageTenu && this._nextStrike < 1e8) this._nextStrike = 1e9;
        return orageUpdate.apply(this, a);
    };

    // --- Lecture de la partie ---
    const lireChamp = () => {
        const c = sim.cloudField();
        return { nuages: c.clouds, couverture: c.coverage, graine: c.seed, rayon: d.clouds.field.radius };
    };
    const densite = (p) => sim.cloudDensity(p);
    const sol = (x, z) => d.terrain.heightAt(x, z);
    const Euler = controls.model.object.rotation.constructor;
    const lirePose = () => {
        const o = controls.model.object, e = new Euler().setFromQuaternion(o.quaternion, 'YXZ'), v = controls.model.velocity;
        return { x: arrondi(o.position.x, 2), y: arrondi(o.position.y, 2), z: arrondi(o.position.z, 2),
            cap: arrondi((((-e.y / DEG) % 360) + 360) % 360, 2), tangage: arrondi(e.x / DEG, 2), inclinaison: arrondi(-e.z / DEG, 2),
            vitesse: arrondi(Math.hypot(v.x, v.y, v.z), 2), vz: arrondi(v.y, 2) };
    };

    // --- Appareil posé sur sa trajectoire (après chaque pas de physique) ---
    const poser = (e, tenu) => {
        const m = controls.model, nulle = tenu && P.st.tenue === 'nulle';
        m.object.position.set(e.x, e.y, e.z);
        m.object.quaternion.set(e.q[0], e.q[1], e.q[2], e.q[3]);
        m.onGround = false;
        if (nulle || P.st.plan.V === 0) m.velocity.set(Math.sin(e.cap) * 0.01, 0, -Math.cos(e.cap) * 0.01);
        else m.velocity.set(e.vx, e.vy, e.vz);
        m._angularVelocity?.set(0, 0, 0);
    };
    const pas = (dt) => {
        const st = P.st;
        if (!st.plan) return;
        if (st.parti && !st.fige) {
            st.n++;
            st.t = st.n * dt;
            const milieu = st.plan.T / 2;
            // (bascule de vue et événement : une seule fois, dans le pas qui franchit le milieu du mouvement)
            if (!st.vueFaite && st.scenario.camera === 'changement' && st.t >= milieu) {
                st.vueFaite = true;
                d.toggleView();
                st.evenements.push({ nom: 'vue', t: arrondi(st.t, 4), effet: d.chaseView() ? 'exterieure' : 'cabine' });
            }
            if (!st.evenementFait && st.scenario.evenement && st.t >= milieu) {
                st.evenementFait = true;
                P.evenement(st.scenario.evenement);
            }
            if (st.t >= st.plan.T - 1e-9) {
                st.t = st.plan.T;
                st.fige = true;
            }
        }
        poser(etatTrajectoire(st.plan, st.parti ? st.t : 0), !st.parti || st.fige);
        // Relevé au quart de seconde simulée, lu sur l'appareil (il continue après l'arrêt : preuve qu'il ne bouge plus)
        if (st.parti && ++st.pasReleve % Math.round(0.25 / dt) === 0 && st.releve.length < 40) st.releve.push({ t: arrondi(st.pasReleve * dt, 3), fige: st.fige, ...lirePose() });
        if (P.resolutionArmee && d.renderer.getPixelRatio() !== P.resolutionArmee.ratio) {
            // (cran fait : la résolution automatique retrouve ses i/s visées, pas de second cran)
            g.targetFps = P.sauve.resolution.cible;
            g.autoResolution = P.sauve.resolution.auto;
            st.evenements.push({ nom: 'resolution-faite', t: arrondi(st.t, 4), effet: `${P.resolutionArmee.ratio} -> ${d.renderer.getPixelRatio()}` });
            P.resolutionArmee = null;
        }
        if (st.distants.length && --st.pasDistants <= 0) {
            st.pasDistants = Math.round(0.1 / dt);
            rafraichirDistants();
        }
    };
    const apres = controls.afterTick;
    controls.afterTick = (dt) => { apres?.(dt); pas(dt); };

    // --- Caméra figée avec l'appareil (phase fixe) ---
    // L'appareil s'arrête net, mais la caméra de poursuite du jeu finit de tourner après un virage (axe lissé, constante
    // 0,42 s : 0,95 m en 0,5 s derrière un F-15 à 5 g) : la phase « fixe » ne l'était pas, et ce reste de mouvement passait
    // pour une traînée. La pose que le jeu donne à la caméra à la première image fixe (la première qui montre la pose
    // finale de l'appareil : l'affichage a un pas de retard) est gardée telle quelle pour les suivantes, posée juste avant
    // le rendu : aucun saut à l'arrêt, plus aucun mouvement ensuite. Images comptées par l'heure de l'image (le jeu
    // redessine parfois deux fois dans la même image : canvas redimensionné)
    const rendu = g.render;
    g.render = function (...a) {
        const st = P.st, c = d.camera;
        if (st.plan && st.fige) {
            const heure = performance.now();
            if (heure !== st.heureImage) { st.heureImage = heure; st.imagesFigees++; }
            if (st.imagesFigees === 2 && !st.camera) st.camera = { p: c.position.clone(), q: c.quaternion.clone() };
            else if (st.camera) {
                c.position.copy(st.camera.p);
                c.quaternion.copy(st.camera.q);
                c.updateMatrixWorld(true);
            }
        }
        return rendu.apply(this, a);
    };

    // Pièce opaque de l'appareil piloté (ou de sa cabine) entre la caméra et un point : son nom, null si la vue est libre.
    // Un avion distant « dans l'image » mais derrière le fuselage ou la planche de bord ne se voit pas (mj-001 : les
    // trois avions exactement derrière le Cessna en vue extérieure). Tout objet affiché à moins de 80 m de la caméra
    // sur la ligne de visée ; vitres, verrières et calques (transparents ou sans écriture de profondeur) laissés.
    const rayon = new THREE.Raycaster();
    rayon.layers.enableAll();
    const affiche = (o) => { for (let n = o; n; n = n.parent) if (!n.visible) return false; return true; };
    const masquePar = (point) => {
        // (position de la caméra dans le monde : en cabine elle peut être portée par l'appareil)
        const c = d.camera, oeil = c.getWorldPosition(new THREE.Vector3()), dir = point.clone().sub(oeil), loin = dir.length();
        rayon.camera = c;   // (les étiquettes sont des Sprite : leur test de visée lit la caméra)
        rayon.set(oeil, dir.normalize());
        rayon.near = 0.05; rayon.far = Math.min(loin, 80);
        for (const h of rayon.intersectObjects(d.scene.children, true)) {
            const o = h.object, m = Array.isArray(o.material) ? o.material[h.face?.materialIndex ?? 0] : o.material;
            if (!o.isMesh || !m || m.transparent || m.depthWrite === false || m.visible === false || m.colorWrite === false || !affiche(o)) continue;
            return o.name || o.parent?.name || o.type;
        }
        return null;
    };

    // Vue libre autour d'un point : le point et quatre voisins à `marge` mètres (haut, bas, gauche, droite). Les avions
    // distants traversent la ligne de visée (± 45 m) pendant que l'appareil avance : un montant de verrière ou une aile
    // qui frôle le point au départ les cache à l'arrivée (mj-003 : libres au départ, derrière un montant à la fin)
    const masqueAutour = (point, marge) => {
        const oeil = d.camera.getWorldPosition(new THREE.Vector3()), vers = point.clone().sub(oeil).normalize();
        const cote = new THREE.Vector3(-vers.z, 0, vers.x).normalize(), haut = new THREE.Vector3().crossVectors(cote, vers).normalize();
        for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const m = masquePar(point.clone().addScaledVector(cote, a * marge).addScaledVector(haut, b * marge));
            if (m) return m;
        }
        return null;
    };

    // --- Avions distants (comme tools/mesure-vol.mjs --distants) : devant, dans et derrière le nuage de référence ---
    const IDS = (n) => Array.from({ length: n }, (_, i) => `nzd${String(i).padStart(4, '0')}`);
    const rafraichirDistants = () => {
        const st = P.st, mp = d.multiplayer, T = st.plan.T;
        const t = st.parti ? st.t : 0, bouge = st.parti && !st.fige;
        let ajoute = false;
        st.distants.forEach((r, i) => {
            const s = t - T / 2, id = r.id, avant = mp.players.get(id);
            ajoute ||= !avant;
            mp.players.set(id, { ...(avant ?? { name: `Distant ${i + 1}`, t: 0.7, rpm: 2300, weather: 'jour', aircraft: 'c172', jet: null,
                livery: ['origine', 'bleu', 'vert', 'jaune', 'orange', 'violet', 'noir'][i % 7], registration: '', crashes: 0, crashed: false, spawns: 1,
                away: false, owner: false, lights: { land: false, nav: true, beacon: true, strobe: true }, firing: false, damage: 0, burning: false,
                lockOn: null, lockOnLocked: false, shield: 0, score: { kills: 0, deaths: 0 }, mode: 'libre', troll: false, map: mp.map,
                carrierRules: 'arcade', team: null, capture: null }),
            p: [r.x + r.dx * r.V * s, r.y, r.z + r.dz * r.V * s], q: r.q, v: bouge ? [r.dx * r.V, 0, r.dz * r.V] : [0, 0, 0], age: 0, receivedAt: performance.now() });
        });
        if (ajoute) mp.dispatchEvent(new CustomEvent('players', { detail: [...mp.players.keys()] }));
    };
    const retirerDistants = () => {
        const mp = d.multiplayer;
        let retire = false;
        for (const id of [...mp.players.keys()]) if (id.startsWith('nzd')) { mp.players.delete(id); retire = true; }
        if (retire) mp.dispatchEvent(new CustomEvent('players', { detail: [...mp.players.keys()] }));
    };

    // --- Météo, couverture, heure ---
    const curseur = (pourcent) => {
        const c = document.getElementById('couverture-curseur');
        c.value = String(pourcent);
        c.dispatchEvent(new Event('input', { bubbles: true }));
        c.dispatchEvent(new Event('change', { bubbles: true }));   // (curseur relâché : valeur finale appliquée tout de suite)
    };
    const restaurerMeteos = () => {
        for (const nom of P.modifiees) {
            const w = P.meteos[nom];
            for (const k of Object.keys(w)) delete w[k];
            Object.assign(w, structuredClone(P.originaux[nom]));
        }
        P.modifiees.clear();
        P.soleil = null;
    };
    // Défait ce que les événements du scénario précédent ont changé (préréglage, panneau P, résolution)
    const restaurer = () => {
        const s = P.sauve, reglages = sim.settings;
        if (s.reglages) {
            Object.assign(reglages.values, s.reglages.values);
            reglages.preset = s.reglages.preset;
            reglages.auto = s.reglages.auto;
            reglages._changed();
        }
        if (s.perf !== undefined && reglages.values.perf !== s.perf) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p' }));
        if (s.resolution) {
            g.targetFps = s.resolution.cible;
            g.autoResolution = s.resolution.auto;
            g.setPixelRatio(s.resolution.ratio);
        }
        P.sauve = {};
        P.resolutionArmee = null;
        P.eclairDemande = null;
        restaurerMeteos();
        retirerDistants();
    };

    // --- Nuage de référence et trajectoire ---
    // secours : ancres de repli (Provence : les rayons plus petits, relief le plus bas d'abord), essayées seulement quand
    // la trajectoire passe sous le sol à toutes les ancres préférées (voir choisir)
    const ancres = (secours = false) => {
        const b = d.terrain.bounds;
        if (sim.map === 'provence' && b) {
            // Provence : à 30 km de l'origine (LFMA) si la carte le permet (cause 13 : précision loin de l'origine), sinon
            // au plus loin ; le relief le plus bas d'abord (les bases sont vers 400 à 650 m, la Sainte-Victoire à 1 011 m)
            const repli = [];
            let preferees = null;
            for (const rayon of [30000, 25000, 20000, 15000, 10000, 5000]) {
                const liste = [];
                for (let k = 0; k < 12; k++) {
                    const x = rayon * Math.sin(k * 30 * DEG), z = -rayon * Math.cos(k * 30 * DEG);
                    if (x < b.minX + 3000 || x > b.maxX - 3000 || z < b.minZ + 3000 || z > b.maxZ - 3000) continue;
                    let haut = -Infinity;
                    for (const [ox, oz] of [[0, 0], [2000, 0], [-2000, 0], [0, 2000], [0, -2000]]) haut = Math.max(haut, sol(x + ox, z + oz));
                    liste.push({ x, z, haut });
                }
                if (!liste.length) continue;
                liste.sort((a, c) => a.haut - c.haut);
                if (!preferees) { preferees = liste.slice(0, 4); if (!secours) return preferees; } else repli.push(...liste.slice(0, 4));
            }
            if (secours) return repli.sort((a, c) => a.haut - c.haut);
        }
        if (secours) return [];
        const rw = d.airport.runways[0], t = rw.threshold;
        return [{ x: t.x, z: t.z }, { x: t.x + 3000, z: t.z }, { x: t.x - 3000, z: t.z }, { x: t.x, z: t.z + 3000 }, { x: t.x, z: t.z - 3000 }];
    };
    // Trajectoire du scénario autour du nuage c (centre ramené près de l'ancre), côté du nuage : -1 à gauche, +1 à droite
    const construire = (scenario, m, cap, T, c, cx, cz, cote, f) => {
        const ux = Math.sin(cap), uz = -Math.cos(cap), rx = Math.cos(cap), rz = Math.sin(cap);   // devant, à droite
        const a = 1 / Math.hypot(ux / c.rx, uz / c.rz), b = 1 / Math.hypot(rx / c.rx, rz / c.rz);
        const base = champ.cloudBase(c), epaisseur = champ.cloudThickness(c, f.couverture), sommet = base + epaisseur, coeur = base + epaisseur / 2;
        const vz = m.gamma !== undefined ? m.V * Math.sin(m.gamma) : m.vz ?? 0, dy = Math.abs(vz) * T / 2;
        const nappe = d.cloudLayer.config ? (x, z) => { const s = d.cloudLayer.surfacesAt(x, z); return s && s.c >= 0.02 ? s : null; } : () => null;
        let mx = cx, mz = cz, my = coeur, calage = null;   // calage : hauteur fixée après coup, d'après la nappe le long du trajet
        switch (scenario.position) {
            case 'sous': calage = 'sous'; break;
            case 'dans': break;
            case 'travers': {
                // En montée : la base est franchie au milieu du mouvement ; en descente : le sommet ; en palier : le flanc.
                // Montée et descente : la fin du mouvement est à la verticale du centre (l'ellipsoïde du jeu est bombé :
                // 250 m plus loin, un F-15 ressortait par le dessous) ; le milieu est donc en amont d'un demi-trajet
                const recul = Math.abs(vz) > 0.5 ? Math.sqrt(Math.max(0, m.V * m.V - vz * vz)) * T / 2 : a;
                mx = cx - ux * recul;
                mz = cz - uz * recul;
                if (vz > 0.5) my = Math.min(base, nappe(cx, cz)?.lower ?? Infinity);
                else if (vz < -0.5) my = Math.max(sommet, nappe(cx, cz)?.upper ?? -Infinity);
                break;
            }
            case 'dessus': calage = 'dessus'; break;
            case 'flanc': mx = cx - cote * rx * (b + 150) - ux * 0.8 * a; mz = cz - cote * rz * (b + 150) - uz * 0.8 * a; break;
            case 'dessus1500': calage = 'dessus1500'; break;
            case 'alt6km': my = 6000; break;
            case 'alt12km': my = 12000; break;
            default: throw new Error(`pilote : position inconnue « ${scenario.position} »`);
        }
        const plan = planTrajectoire(m, { x: mx, y: my, z: mz }, cap, T, cote);
        const points = [0, 0.25, 0.5, 0.75, 1].map((k) => etatTrajectoire(plan, k * T));
        if (calage) {
            let bas = base, haut = sommet;
            for (const p of points) {
                const s = nappe(p.x, p.z);
                if (s) { bas = Math.min(bas, s.lower); haut = Math.max(haut, s.upper); }
            }
            // sous : point le plus haut du trajet 50 m sous la base la plus basse ; dessus : point le plus bas 40 m (ou
            // 1 500 m) au-dessus du sommet le plus haut
            const milieu = calage === 'sous' ? bas - 50 - dy : haut + (calage === 'dessus' ? 40 : 1500) + dy;
            plan.y0 += milieu - my;
            for (const p of points) p.y += milieu - my;
            my = milieu;
        }
        const garde = Math.min(...points.map((p) => p.y - sol(p.x, p.z)));
        const dens = points.map((p) => densite(p));
        // Défauts de placement (0 : la position demandée est tenue du début à la fin)
        let defauts = garde < 60 ? (garde < 20 ? 100 : 10) : 0;
        const dehors = ['sous', 'flanc', 'dessus', 'dessus1500', 'alt6km', 'alt12km'].includes(scenario.position);
        if (dehors) defauts += dens.filter((v) => v > 0).length;
        if (scenario.position === 'dans') defauts += (dens[2] < 0.5 ? 2 : 0) + (dens[0] <= 0 ? 1 : 0) + (dens[4] <= 0 ? 1 : 0);
        if (scenario.position === 'travers' && !(dens[0] < 0.05 && dens[4] > 0)) defauts += 2;
        const repere = {
            nuage: { index: c.index ?? f.nuages.indexOf(c), x: arrondi(cx), z: arrondi(cz), base: arrondi(base), sommet: arrondi(sommet), coeur: arrondi(coeur),
                largeur: arrondi(2 * c.rx / 0.75), demiAxes: [arrondi(c.rx), arrondi(c.rz)], versAvant: arrondi(a), versCote: arrondi(b) },
            cote: cote < 0 ? 'gauche' : 'droite',
            depart: { x: arrondi(points[0].x), y: arrondi(points[0].y), z: arrondi(points[0].z) },
            milieu: { x: arrondi(mx), y: arrondi(my), z: arrondi(mz) },
            fin: { x: arrondi(points[4].x), y: arrondi(points[4].y), z: arrondi(points[4].z) },
            distanceOrigine: arrondi(Math.hypot(mx, mz)), garde: arrondi(garde),
            densite: { debut: arrondi(dens[0], 2), milieu: arrondi(dens[2], 2), fin: arrondi(dens[4], 2) },
            placementTenu: defauts === 0,
        };
        return { plan, repere, defauts };
    };
    const choisir = (scenario, m, cap, T) => {
        const f = lireChamp(), portee = 2 * f.rayon;
        let meilleur = null;
        const cotes = scenario.position === 'flanc' ? [-1, 1] : [-1];
        // Vrai dès qu'un placement tient sans défaut à l'une des ancres de la liste
        const parcourir = (liste, repli) => {
            for (const ancre of liste) {
                const candidats = f.nuages.filter((c) => c.rank <= f.couverture).map((c) => {
                    const cx = c.x + Math.round((ancre.x - c.x) / portee) * portee, cz = c.z + Math.round((ancre.z - c.z) / portee) * portee;
                    return { c, cx, cz, score: c.rx * c.rz / (1 + Math.hypot(cx - ancre.x, cz - ancre.z) / 2000) };
                }).sort((p, q) => q.score - p.score).slice(0, 5);
                for (const { c, cx, cz } of candidats) {
                    for (const cote of cotes) {
                        const essai = construire(scenario, m, cap, T, c, cx, cz, cote, f);
                        if (repli) essai.repere.ancreDeRepli = true;
                        if (!meilleur || essai.defauts < meilleur.defauts) meilleur = essai;
                        if (!essai.defauts) return true;
                    }
                }
            }
            return false;
        };
        if (parcourir(ancres(), false)) return meilleur;
        // Trajectoire sous le sol (ou à moins de 20 m) à toutes les ancres préférées : un piqué à 25° sous une base basse
        // au-dessus d'un relief haut (rtx-086, Provence à 30 km : -115 m). Ancres de repli, relief plus bas. Les
        // placements qui tenaient ne changent pas : le repli ne s'essaie que dans ce cas
        if (meilleur && meilleur.defauts >= 100) parcourir(ancres(true), true);
        if (!meilleur) throw new Error('pilote : aucun nuage dans le champ (couverture nulle ?)');
        return meilleur;
    };

    // --- Pièces tournantes de l'appareil piloté (hélice et son disque, rotors) retirées de la scène ---
    // Elles passent devant les nuages (en cabine du 172, l'hélice balaie le haut de l'image : scintillement de 13 niveaux
    // et 35 sautes relevés sur un ciel de bouffées sans défaut) et ne sont pas un défaut des nuages. Trouvées sans nom
    // de pièce : tout objet de la scène à moins de 60 m de l'appareil (le R44 dessiné n'est pas un enfant de l'objet du
    // modèle de vol) qui tourne de plus de 0,05 rad par image sur lui-même pendant que l'appareil est tenu (aiguilles et
    // gouvernes : immobiles ou bien plus lentes ; nuages : exclus). Détachées de leur parent plutôt que cachées : le jeu
    // réécrit visible, opacité et calques de ces pièces ; il continue de les faire tourner, hors de la scène
    P.tournants = [];
    P.retirerTournants = async () => {
        const racine = d.scene, ici = controls.model.object.position, suivis = [];
        const nuages = new Set([d.clouds?.mesh, d.cloudLayer?.mesh, controls.model.object].filter(Boolean));
        const parcourir = (n) => {
            if (nuages.has(n) && n !== controls.model.object) return;
            const e = n.matrixWorld.elements;
            if (n !== racine && n !== controls.model.object && Math.hypot(e[12] - ici.x, e[13] - ici.y, e[14] - ici.z) < 60) suivis.push({ n, m: n.matrix.elements.slice(0, 11), fois: 0 });
            for (const c of n.children) parcourir(c);
        };
        parcourir(racine);
        for (let k = 0; k < 6; k++) {
            await new Promise((r) => requestAnimationFrame(r));
            for (const s of suivis) {
                // (matrice locale et non quaternion : l'animateur du R44 écrit la matrice de ses rotors ; écart rapporté
                // à l'échelle de la pièce)
                const e = s.n.matrix.elements, taille = Math.hypot(e[0], e[1], e[2]) || 1;
                let ecart = 0;
                for (let i = 0; i < 11; i++) { ecart = Math.max(ecart, Math.abs(e[i] - s.m[i])); s.m[i] = e[i]; }
                if (ecart / taille > 0.05) s.fois++;
            }
        }
        const tourne = new Set(suivis.filter((s) => s.fois >= 3).map((s) => s.n));
        for (const n of tourne) {
            let dessous = false;
            for (let p = n.parent; p && p !== racine; p = p.parent) dessous ||= tourne.has(p);
            if (dessous || !n.parent) continue;
            P.tournants.push({ nom: n.name || `${n.type} sans nom (${n.children.slice(0, 3).map((c) => c.name || c.type).join(', ')})`, piece: n, parent: n.parent });
            n.parent.remove(n);
        }
        // Ce qui passe devant les nuages sans en être, et change à chaque image : symbologie du HUD du F-15 en cabine
        // (chiffres et échelles ; le verre teinté du collimateur, fixe, reste) et traits de pluie de l'orage (tirés au
        // hasard). Mesurés avec les nuages, ils comptaient pour du scintillement et des sautes. Détachés comme les
        // pièces tournantes (le jeu réécrit leur `visible` à chaque image) ; les éclairs (`bolt`, éclat du ciel) restent
        // Gouttes sur le pare-brise du Cessna (cabine non exposée : pièce « cabinOnly » dont le matériau porte uIntensity) :
        // la planche du masque de la tempête montrait encore des traits de pluie une fois ceux de l'orage retirés
        let gouttes = null;
        racine.traverse((n) => { if (n.userData?.cabinOnly && n.material?.uniforms?.uIntensity) gouttes = n; });
        for (const [nom, piece] of [['symbologie du HUD du F-15', d.jetCockpit?.hud?.mesh], ['pluie de l’orage', P.orage?.rainMesh], ['gouttes du pare-brise', gouttes]]) {
            if (!piece?.parent) continue;
            P.tournants.push({ nom, piece, parent: piece.parent });
            piece.parent.remove(piece);
        }
        return P.tournants.map((t) => t.nom);
    };

    // --- API ---
    P.charge = () => chargement.summary().pending.length === 0;

    P.preparer = (scenario, options = {}) => {
        const meteo = METEOS[scenario.meteo], heure = HEURES[scenario.heure], m = MANOEUVRES[scenario.appareil]?.[scenario.manoeuvre];
        if (!meteo) throw new Error(`pilote : météo inconnue « ${scenario.meteo} »`);
        if (heure === undefined) throw new Error(`pilote : heure inconnue « ${scenario.heure} »`);
        if (!m) throw new Error(`pilote : manœuvre inconnue « ${scenario.appareil} ${scenario.manoeuvre} »`);
        if (sim.phase !== 'vol') throw new Error(`pilote : le jeu n'est pas en vol (phase ${sim.phase})`);
        if (sim.aircraftType && sim.aircraftType !== scenario.appareil) throw new Error(`pilote : appareil ${sim.aircraftType} en vol, ${scenario.appareil} demandé`);
        const st = P.st = neuf();   // (plus de trajectoire imposée pendant la mise en place)
        restaurer();
        st.scenario = scenario;
        st.tenue = options.tenue ?? 'vitesse';
        st.graineEvenement = options.graineEvenement ?? GRAINE_EVENEMENT;
        P.orageTenu = true;

        // 1. Graine (vent, turbulence, nuages : les mêmes pour tous), météo, couverture
        d.newWind(scenario.graine);
        if (heure?.nuit && !P.meteos.nuit) d.setWeather('nuit');   // (modèle de l'éclairage de nuit)
        if (meteo.couverture !== undefined) curseur(meteo.couverture);
        if (meteo.metar) { if (!sim.setMetar(meteo.metar)) throw new Error(`pilote : METAR illisible « ${meteo.metar} »`); } else d.setWeather(meteo.nom);
        if (P.meteoNom !== meteo.nom) throw new Error(`pilote : météo ${P.meteoNom} au lieu de ${meteo.nom}`);

        // 2. Heure (composée : le jeu n'a pas de réglage de l'heure)
        let compose = false;
        if (heure?.nuit) {
            const w = P.meteos[meteo.nom], n = P.originaux.nuit;
            for (const k of ['sky', 'hemi', 'sun', 'night', 'stars', 'sunColor', 'moon']) w[k] = structuredClone(n[k]);
            delete w.atmosphere;   // (la nuit du jeu n'a pas de ciel physique)
            w.clouds = { ...w.clouds, light: n.clouds.light, dark: n.clouds.dark, opacity: n.clouds.opacity, brightness: n.clouds.brightness };
            P.modifiees.add(meteo.nom);
            d.setWeather(meteo.nom);
            compose = true;
        } else if (heure) {
            P.soleil = { elevation: heure.hauteur, azimuth: 180 - heure.cap };   // (azimut de three.js : depuis +Z vers +X)
            d.setWeather(meteo.nom);
            compose = true;
        }
        const astre = { cap: Math.atan2(g.sunDirection.x, -g.sunDirection.z), hauteur: Math.asin(g.sunDirection.y / g.sunDirection.length()) };

        // 3. Caméra (changement : extérieure d'abord, cabine à partir du milieu du mouvement)
        if (d.chaseView() !== (scenario.camera !== 'cabine')) d.toggleView();

        // 4. Nuage de référence, trajectoire (astre 30° à gauche du nez au milieu du mouvement), appareil posé
        const T = (scenario.images?.mouvement ?? 120) / (scenario.cadence ?? 60);
        // Nappe mise où elle sera au milieu du mouvement mesuré. Elle dérive avec le vent sur Date.now (CloudLayer.update)
        // et la sonde n'impose la date qu'à la première image de la stabilisation : sans cela le calage « sous » /
        // « dessus » lisait la nappe à l'heure réelle du lancement, et l'appareil n'était pas à la même hauteur d'un
        // lancement à l'autre (rep-004, R44 sous la nappe : caméra à 270,2 / 268,2 / 268,9 m, lignesH 3,25 / 3,98 / 3,16).
        // Par la formule du jeu (son update, horloge remplacée le temps de l'appel) ; le jeu la remet à l'heure à l'image
        // suivante, puis la sonde impose la date
        const couche = d.cloudLayer, vent = P.meteos[P.meteoNom]?.wind;
        let nappeCalee = null;
        if (couche?.config && Number.isFinite(options.date) && Number.isFinite(vent)) {
            const horloge = couche.clock, stabilisation = (scenario.images?.stabilisation ?? 120) / (scenario.cadence ?? 60);
            nappeCalee = options.date / 1000 + stabilisation + T / 2;
            couche.clock = () => nappeCalee;
            try { couche.update(0, d.camera, vent); } finally { couche.clock = horloge; }
        }
        const { plan, repere, defauts } = choisir(scenario, m, astre.cap + 30 * DEG, T);
        repere.nappeCalee = nappeCalee !== null;
        if (repere.garde < 20) throw new Error(`pilote : trajectoire à ${repere.garde} m du sol (${scenario.id ?? ''})`);
        const debut = etatTrajectoire(plan, 0);
        st.plan = plan;
        poser(debut, true);
        controls.model.restart(false);
        poser(debut, true);
        controls.model.throttle = 0.7;
        if (controls.isCrashed()) throw new Error('pilote : appareil accidenté, page à recharger');

        // 5. Avions distants : devant, dans et derrière un nuage qui est DANS LE CADRE (le nuage de référence est souvent
        // hors champ : sous l'appareil, au-dessus, ou par le travers) : un nuage présent à 400 à 3 000 m, à moins de 32° du
        // cap et de 18° de l'horizontale, le plus près de l'axe du nez SANS être derrière l'appareil lui-même : en vue
        // extérieure la caméra est derrière et au-dessus, l'appareil couvre le bas du centre de l'image (ce qui est sous
        // son horizon, à moins de ~22° du cap) ; en cabine la planche de bord couvre ce qui est sous l'horizon. Un nuage
        // dans cette zone n'est pris qu'à défaut (pénalité, plus forte que celle d'un nuage caché par un autre nuage : un
        // avion derrière le fuselage ne se voit jamais, un avion derrière un nuage se devine), puis le nuage de référence. Ils volent à 45 m/s en travers de
        // la ligne de visée, 60 m au moins à côté d'elle. Contrôle après la mesure : pilote.etat (distants : cadre, masque).
        // Deux temps : ici d'après cette règle d'angles (les avions existent pendant l'attente du décor : modèles chargés
        // et compilés) ; puis, caméra installée derrière l'appareil tenu au départ, P.replacerDistants refait le choix
        // avec la vue réelle : rayons de la caméra vers l'avion « devant » et l'avion « dans », l'appareil supposé au
        // début, au milieu et à la fin de sa trajectoire
        const n = scenario.joueurs ?? 0;
        P.replacerDistants = null;
        if (n) {
            const M = repere.milieu, cap = astre.cap + 30 * DEG, f = lireChamp(), portee = 2 * f.rayon;
            // Point vu de l'appareil à l'instant s de sa trajectoire, ramené à sa pose de départ (où la caméra est
            // installée) : même écart, tourné du changement de cap. Jugé au début, au milieu et à la fin : en virage le
            // point balaie l'image (mj-002 : 14° en 2 s, libre au milieu, derrière un montant à la fin)
            const instants = [0, T / 2, T].map((s) => { const e = etatTrajectoire(plan, s), a = debut.cap - e.cap; return { e, cos: Math.cos(a), sin: Math.sin(a) }; });
            const vuDuDepart = (p, { e, cos, sin }) => { const x = p.x - e.x, z = p.z - e.z; return new THREE.Vector3(debut.x + x * cos - z * sin, debut.y + p.y - e.y, debut.z + z * cos + x * sin); };
            const cacheEnRoute = (p, marge) => instants.some((i) => masqueAutour(vuDuDepart(p, i), marge));
            // Ligne de visée : du milieu de la trajectoire au cœur du nuage c, en trois dimensions ; appareil dans le cœur : son cap
            const viser = (c) => {
                let wx = c.x - M.x, wy = c.coeur - M.y, wz = c.z - M.z;
                const loin = Math.hypot(wx, wy, wz);
                if (loin < 50) { wx = Math.sin(cap); wy = 0; wz = -Math.cos(cap); } else { wx /= loin; wy /= loin; wz /= loin; }
                // (sortie de l'ellipsoïde du jeu le long de la ligne de visée, depuis le cœur)
                const rayon = 1 / Math.hypot(wx / c.demiAxes[0], wy / ((c.sommet - c.base) / 2), wz / c.demiAxes[1]), marge = loin - rayon;
                const plat = Math.hypot(wx, wz), rx = plat > 0.05 ? -wz / plat : Math.cos(cap), rz = plat > 0.05 ? wx / plat : Math.sin(cap);
                // devant : 150 m avant le nuage, à mi-chemin si l'appareil en est plus près, 60 m devant lui s'il est dedans
                const point = (place, rang) => {
                    const avance = place === 'dans' ? 0 : place === 'derriere' ? rayon + 150 : marge > 120 ? -(rayon + Math.min(150, marge / 2)) : 60 - loin;
                    const ecart = 60 + 40 * rang;
                    return { x: c.x + wx * avance + rx * ecart, y: c.coeur + wy * avance + 20 * rang, z: c.z + wz * avance + rz * ecart };
                };
                return { c, loin, marge, rx, rz, point };
            };
            const placer = (reel) => {
            let cible = null, note = Infinity, candidats = 0, libres = 0;
            f.nuages.forEach((k, index) => {
                if (k.rank > f.couverture) return;
                const x = k.x + Math.round((M.x - k.x) / portee) * portee, z = k.z + Math.round((M.z - k.z) / portee) * portee;
                const base = champ.cloudBase(k), epaisseur = champ.cloudThickness(k, f.couverture);
                const c = { index, x, z, base, sommet: base + epaisseur, coeur: base + epaisseur / 2, demiAxes: [k.rx, k.rz] };
                const h = Math.hypot(x - M.x, z - M.z), site = Math.atan2(c.coeur - M.y, h);
                const gisement = Math.atan2(Math.sin(Math.atan2(x - M.x, -(z - M.z)) - cap), Math.cos(Math.atan2(x - M.x, -(z - M.z)) - cap));
                // (vue vérifiée : fenêtre élargie, le rayon dit ce qui se voit ; règle d'angles : fenêtre prudente)
                if (h < 400 || h > (reel ? 3500 : 3000) || Math.abs(gisement) > (reel ? 40 : 32) * DEG || site > 18 * DEG || site < -(reel ? 25 : 18) * DEG) return;
                const v = viser(c);
                if (v.marge < 200) return;
                const derriereAppareil = reel ? cacheEnRoute(v.point('devant', 0), 0.05 * h) || cacheEnRoute(v.point('dans', 0), 0.05 * h)
                    : site < 1 * DEG && (scenario.camera === 'cabine' || Math.abs(gisement) < 22 * DEG);
                // (un nuage dont le devant est lui-même caché par un autre ne vaut rien : l'avion « devant » doit se voir)
                const s = Math.abs(gisement) / (32 * DEG) + Math.abs(site) / (18 * DEG) + Math.abs(h - 1200) / 1500 + (sim.visibility(M, v.point('devant', 0)) < 0.5 ? 3 : 0) + (derriereAppareil ? 6 : 0);
                candidats++;
                if (!derriereAppareil) libres++;
                if (s < note) { note = s; cible = { ...v, distance: h, gisement, site, derriereAppareil }; }
            });
            const dansLeCadre = Boolean(cible);
            cible ??= viser(repere.nuage);
            const q = etatTrajectoire({ x0: 0, y0: 0, z0: 0, cap0: Math.atan2(cible.rx, -cible.rz), V: 0, gamma: 0, phi: 0, alpha: 0, omega: 0, T: 1 }, 0).q;
            st.distants = IDS(n).map((id, i) => {
                const place = ['devant', 'dans', 'derriere'][i % 3];
                return { id, place, ...cible.point(place, Math.floor(i / 3)), dx: cible.rx, dz: cible.rz, V: 45, q };
            });
            rafraichirDistants();
            repere.nuageDistants = { index: cible.c.index, x: arrondi(cible.c.x), z: arrondi(cible.c.z), base: arrondi(cible.c.base), sommet: arrondi(cible.c.sommet),
                dansLeCadre, distance: dansLeCadre ? arrondi(cible.distance) : null, gisement: dansLeCadre ? arrondi(cible.gisement / DEG) : null,
                site: dansLeCadre ? arrondi(cible.site / DEG) : null,
                choix: reel ? 'vue vérifiée depuis la caméra' : 'règle d’angles', derriereAppareil: dansLeCadre ? cible.derriereAppareil : null,
                candidats, libres };
            repere.distants = st.distants.map((r) => ({ id: r.id, place: r.place, x: arrondi(r.x), y: arrondi(r.y), z: arrondi(r.z),
                transmittance: arrondi(sim.visibility(M, r), 3) }));
            };
            placer(false);
            P.replacerDistants = () => { placer(true); return { nuageDistants: repere.nuageDistants, distants: repere.distants }; };
        }

        const f = lireChamp(), nappe = d.cloudLayer.config;
        Object.assign(repere, {
            graine: f.graine, couverture: arrondi(f.couverture, 3), meteo: meteo.nom, metar: meteo.metar ?? null,
            nappe: nappe ? { base: arrondi(nappe.base), sommet: arrondi(nappe.top), couverture: nappe.coverage } : null,
            astre: { nom: heure?.nuit ? 'lune' : 'soleil', hauteur: arrondi(astre.hauteur / DEG), cap: arrondi((((astre.cap / DEG) % 360) + 360) % 360) },
            capMilieu: arrondi((((astre.cap / DEG + 30) % 360) + 360) % 360),
            manoeuvre: { vitesse: arrondi(plan.V, 2), vz: arrondi(plan.V * Math.sin(plan.gamma), 2), pente: arrondi(plan.gamma / DEG, 2),
                inclinaison: arrondi(plan.phi / DEG, 2), taux: arrondi(plan.omega / DEG, 2), incidence: arrondi(plan.alpha / DEG, 2),
                facteurDeCharge: arrondi(1 / Math.cos(plan.phi), 2) },
            duree: T, tenue: st.tenue, defauts, vue: d.chaseView() ? 'exterieure' : 'cabine',
            eclairs: P.orage?.lightning ? 'retenus (un seul, par l’événement eclair)' : null,
        });
        const description = `${scenario.appareil} ${scenario.manoeuvre} (${repere.manoeuvre.vitesse} m/s, ${repere.manoeuvre.vz} m/s vertical, `
            + `inclinaison ${repere.manoeuvre.inclinaison}°), position ${scenario.position} du nuage n° ${repere.nuage.index} `
            + `(largeur ${repere.nuage.largeur} m, base ${repere.nuage.base} m, sommet ${repere.nuage.sommet} m) à ${arrondi(repere.distanceOrigine / 1000)} km de l'origine, `
            + `altitude ${repere.milieu.y} m, garde au sol ${repere.garde} m ; météo ${meteo.nom}${meteo.couverture !== undefined ? ` ${meteo.couverture} %` : ''}`
            + `${nappe ? `, nappe ${repere.nappe.base}-${repere.nappe.sommet} m` : ''}, couverture ${repere.couverture}, graine ${f.graine} ; `
            + `${scenario.heure} (${repere.astre.nom} à ${repere.astre.hauteur}°, cap ${repere.astre.cap}°), cap de l'appareil ${repere.capMilieu}° ; `
            + `vue ${scenario.camera}${n ? ` ; ${n} avions distants` : ''}${scenario.evenement ? ` ; événement ${scenario.evenement} à mi-mouvement` : ''}`
            + `${compose ? ' ; heure composée' : ''}${defauts ? ' ; PLACEMENT NON TENU (voir repere.densite, repere.garde)' : ''}`;
        return { description, compose, repere };
    };

    // Début du mouvement : appelé par la sonde avant la physique de la première image mesurée
    P.depart = () => {
        const st = P.st;
        if (!st.plan) return false;
        st.parti = true;
        st.fige = false;
        st.n = 0;
        st.t = 0;
        st.pasReleve = 0;
        st.imagesFigees = 0;
        st.camera = null;
        st.releve = [{ t: 0, fige: false, ...lirePose() }];
        // (écart exact au point de départ : le compte rendu arrondit les positions à 0,1 m)
        const o = controls.model.object.position, e = etatTrajectoire(st.plan, 0);
        st.ecartDepart = Math.hypot(o.x - e.x, o.y - e.y, o.z - e.z);
        Math.random = alea(st.scenario.graine);   // (tirages du jeu pendant la mesure : les mêmes à chaque passage)
        return true;
    };
    nzd.depart = () => P.depart();
    // Première image de la stabilisation (appelé par la sonde) : tirages du jeu à graine dès maintenant, sinon ce qui se
    // tire pendant la stabilisation (pluie, turbulence) laisse un état différent à chaque passage
    nzd.stabilisation = () => { if (P.st.scenario) Math.random = alea((P.st.scenario.graine ^ 0x57ab) >>> 0); };

    // Événements, par le chemin du jeu. Dans une trajectoire : appelés une fois par le pas qui franchit le milieu
    P.evenement = (nom) => {
        const st = P.st, reglages = sim.settings, avant = lireChamp();
        const fiche = { nom, t: arrondi(st.t, 4), effet: null };
        switch (nom) {
            case 'meteo': {   // jour vers nuageux : bouton du menu Météo
                const bouton = document.querySelector('#météo .menu-boutons [data-meteo="nuageux"]');
                if (bouton) bouton.click(); else d.setWeather('nuageux');
                fiche.effet = `météo ${P.meteoNom}, couverture ${avant.couverture} -> ${lireChamp().couverture}`;
                break;
            }
            case 'couverture':   // curseur de la météo Jour à 80 %
                curseur(80);
                fiche.effet = `couverture ${arrondi(avant.couverture, 3)} -> ${arrondi(lireChamp().couverture, 3)}`;
                break;
            case 'graine':
                d.newWind(st.graineEvenement ?? GRAINE_EVENEMENT);
                fiche.effet = `graine ${avant.graine} -> ${lireChamp().graine}`;
                break;
            case 'prereglage': {   // liste « Qualité » des réglages : vers Bas (vers Moyen si on y est déjà)
                P.sauve.reglages ??= { preset: reglages.preset, auto: reglages.auto, values: { ...reglages.values } };
                const cible = (st.scenario?.prereglage ?? reglages.preset) === 'bas' ? 'moyen' : 'bas', liste = document.querySelector('#reglages-liste select[name="preset"]');
                // (limite d'i/s du préréglage d'arrivée tenue à celle en cours le temps du changement : Bas limite à 30 i/s,
                // le jeu sauterait une image sur deux de la cadence imposée à 60 et la mesure ne serait plus valable)
                const table = reglagesJeu.PRESETS?.[cible], limite = table?.fps;
                if (table) table.fps = reglages.values.fps;
                try {
                    if (liste) { liste.value = JSON.stringify(cible); liste.dispatchEvent(new Event('change', { bubbles: true })); } else reglages.applyPreset(cible, { auto: false });
                } finally { if (table) table.fps = limite; }
                fiche.effet = `préréglage ${P.sauve.reglages.preset} -> ${reglages.preset}, limite d'i/s ${P.sauve.reglages.values.fps} -> ${reglages.values.fps}`;
                break;
            }
            case 'eclair':
                if (!P.orage?.lightning) { fiche.effet = 'aucun : la météo en cours n’a pas d’éclairs'; break; }
                P.eclairDemande = st.scenario?.graine ?? 1;
                fiche.effet = 'éclair demandé (tiré au prochain update de l’orage, même image)';
                break;
            case 'resolution': {   // un cran par Graphics.adaptResolution : baisse si possible, sinon hausse
                const q = g._quality, ratio = d.renderer.getPixelRatio(), baisse = ratio > g._autoMinRatio() + 0.01;
                if (!baisse && !(ratio < g._autoMaxRatio() - 0.01)) { fiche.effet = `aucun : rapport ${ratio} sans marge (ni baisse ni hausse)`; break; }
                P.sauve.resolution ??= { auto: g.autoResolution, cible: g.targetFps, ratio };
                g.autoResolution = true;
                g.targetFps = baisse ? 1e5 : 1e-3;
                q[baisse ? 'badSeconds' : 'goodSeconds'] = 1000;
                q.changedAt = -Infinity;
                q.holdUntil = 0;
                q.noRaiseUntil = 0;
                q.start = performance.now() - 1001;   // (seconde de mesure close à la prochaine image)
                P.resolutionArmee = { ratio };
                fiche.effet = `cran de résolution armé (${baisse ? 'baisse' : 'hausse'} depuis ${ratio}), fait à la prochaine image`;
                break;
            }
            case 'reglage':   // touche P (panneau des performances) : settings.set par le clavier
                P.sauve.perf ??= reglages.values.perf;
                window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p' }));
                fiche.effet = `réglage perf ${P.sauve.perf} -> ${reglages.values.perf}`;
                break;
            default:
                throw new Error(`pilote : événement inconnu « ${nom} »`);
        }
        st.evenements.push(fiche);
        return fiche;
    };

    P.etat = () => {
        const st = P.st;
        return {
            t: arrondi(st.t, 4), parti: st.parti, fige: st.fige, ecartDepart: st.ecartDepart ?? null, phase: sim.phase, vue: d.chaseView() ? 'exterieure' : 'cabine',
            pose: lirePose(), releve: st.releve.slice(), evenements: st.evenements.slice(), meteo: P.meteoNom,
            couverture: lireChamp().couverture, graine: lireChamp().graine, prereglage: sim.settings.preset, rapport: d.renderer.getPixelRatio(),
            modele: { decroche: Boolean(controls.model.stalled), alarme: Boolean(controls.model.stallWarning), buffet: controls.model.buffet ?? 0,
                accidente: controls.isCrashed(), facteurDeCharge: arrondi(controls.model.loadFactor ?? 1, 2) },
            eclair: P.orage ? { actif: Boolean(P.orage.lightning), eclat: P.orage.flash } : null,
            // (present : connu du réseau ; modele : son avion est dans la scène et affiché ; ecran : où il tombe dans l'image
            // à cet instant, de 0 à 1 depuis le coin haut gauche ; cadre : devant la caméra et dans l'image ; masque : pièce
            // de l'appareil piloté qui le cache. Sans cela, un
            // scénario « multijoueur » dont les avions sont hors champ mesurerait la même chose qu'un scénario seul)
            distants: st.distants.map((r) => {
                const avion = d.remotePlayers?.planes?.get(r.id), groupe = avion?.group;
                const fiche = { id: r.id, place: r.place, present: d.multiplayer.players.has(r.id), modele: Boolean(groupe?.parent && groupe.visible), ecran: null, distance: null, cadre: false, masque: null };
                if (groupe) {
                    const p = groupe.getWorldPosition(groupe.position.clone());
                    fiche.distance = arrondi(p.distanceTo(d.camera.getWorldPosition(new THREE.Vector3())));
                    fiche.masque = masquePar(p);   // (pièce de l'appareil piloté devant lui, null : vue libre)
                    const n = p.project(d.camera);
                    fiche.ecran = [arrondi((n.x + 1) / 2, 3), arrondi((1 - n.y) / 2, 3)];
                    fiche.cadre = n.z > -1 && n.z < 1 && Math.abs(n.x) < 1 && Math.abs(n.y) < 1;
                }
                return fiche;
            }),
            anomalies: (sim.anomalies?.entries ?? []).map((e) => ({ type: e.type, famille: e.famille, gravite: e.gravite, fois: e.fois, t: e.t, valeurs: e.valeurs })),
        };
    };
}
