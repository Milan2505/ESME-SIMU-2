// Vol réaliste du F-15 pour les mesures en vol (22/12/2026, demande de Milan : « le F-15 ne doit pas rester en ligne
// droite : mets la puissance au max et fais des figures pour relever le plus de la réalité d'une partie »). Les rapports
// GitHub n° 5 à 9 venaient de parties réelles en F-15 sur la carte Provence (313 kt à 1 550 ft, vol bas, mémoire haute) :
// une mesure faite en ligne droite au-dessus d'un seul coin du décor ne dit rien de ces parties-là.
//
// Pilote de test qui vole comme un joueur : décollage (ou départ en vol), plein gaz avec postcombustion presque tout le
// temps, enchaînement de figures (virages serrés à fort facteur de charge des deux côtés, montée forte, piqué et
// ressource, tonneau, boucle, demi-boucle), passages bas au-dessus des points de la carte (Aix, LFMA…), trajectoire qui
// balaie le décor et revient vers des zones déjà vues, jamais plus de ~15 s en ligne droite, sans crash (altitude minimale
// gardée, récupération). L'avion vole vraiment : manche et gaz par l'interface de test (window.__sim.setInput,
// setThrottle), train par la touche Y du clavier, jamais en écrivant sa position.
//
// Trois parties :
// - creerPilote(options) : le pilote lui-même, PUR et autonome (aucune importation, aucune variable du module : sa source
//   est envoyée telle quelle dans la page) ; même code dans le navigateur (crochet beforeTick, à chaque pas de physique)
//   et au banc Node (tests/vol-realiste.test.js : FlightModel + JetSystems, sans navigateur).
// - ouvrirPartieF15(page, options) : partie lancée par les vrais boutons du menu, F-15, départ en piste ou en vol.
// - volRealiste(page, options) : pose le pilote dans la page, fait voler `duree` secondes de temps simulé, rend le résumé,
//   le journal (où et comment chaque mesure a été prise) et les relevés demandés.
// Utilisé par tests/e2e/vol-realiste.spec.js ; importable par les outils (tools/mesure-*.mjs) :
//   import { ouvrirPartieF15, volRealiste } from '../tests/helpers/vol-realiste.js';
import { waitPhase, waitSimSeconds, waitStarted, LOADING } from '../e2e/sim-time.js';

// Points visités, par carte : passage bas au-dessus de chacun (agl : hauteur du passage, m), allers-retours entre eux.
// Provence : WGS 84 (convertis dans la page par window.__sim.provence.worldOf) ; autres cartes : monde (m). Obstacles :
// sol relevé de `hauteur` dans un rayon (tours de la carte Ville, jusqu'à ~265 m : js/City.js), vu par le pilote seulement.
// Hauteurs de passage choisies pour le jeu (« non relu » : aucune source, ordre de grandeur des rapports n° 5 à 9).
export const POINTS = {
    provence: [
        { nom: 'aix-centre', lat: 43.52984, lon: 5.44747, agl: 150 },      // (js/Provence.js, LANDMARKS.aix)
        { nom: 'lfma', lat: 43.50537, lon: 5.36733, agl: 80 },             // (milieu de la piste, RUNWAY_ENDS)
        { nom: 'sainte-victoire', lat: 43.5318, lon: 5.5886, agl: 250 },  // (Croix de Provence, LANDMARKS)
        { nom: 'gardanne', lat: 43.4547, lon: 5.4694, agl: 150 },
        { nom: 'venelles', lat: 43.5960, lon: 5.4800, agl: 150 },
        { nom: 'vitrolles', lat: 43.4600, lon: 5.2486, agl: 150 },
        { nom: 'etang-de-berre', lat: 43.4800, lon: 5.1600, agl: 100 },
        { nom: 'rognes', lat: 43.6627, lon: 5.3473, agl: 150 },
    ],
    // (Campagne, Ville, Mer : terrain ESME en (0, 0), terrain AIX en (5200, -4520) ; js/Carrier.js, js/City.js)
    campagne: [
        { nom: 'esme', x: 0, z: 0, agl: 80 }, { nom: 'aix', x: 5200, z: -4520, agl: 80 },
        { nom: 'nord-ouest', x: -6000, z: -7000, agl: 150 }, { nom: 'est', x: 11000, z: 2000, agl: 150 },
        { nom: 'sud', x: 1000, z: 8000, agl: 150 }, { nom: 'nord-est', x: 10000, z: -10000, agl: 150 },
    ],
    ville: [
        { nom: 'ville-centre', x: 2600, z: -2260, agl: 330, obstacle: { rayon: 3000, hauteur: 280 } },
        { nom: 'esme', x: 0, z: 0, agl: 100 }, { nom: 'aix', x: 5200, z: -4520, agl: 100 },
        { nom: 'nord-ouest', x: -6000, z: -7000, agl: 150 }, { nom: 'est', x: 11000, z: 2000, agl: 150 },
        { nom: 'sud', x: 1000, z: 8000, agl: 150 },
    ],
    mer: [
        { nom: 'pa-bleu', x: 0, z: 0, agl: 100 }, { nom: 'pa-rouge', x: 5200, z: -4520, agl: 100 },
        { nom: 'nord-ouest', x: -6000, z: -7000, agl: 100 }, { nom: 'est', x: 11000, z: 2000, agl: 100 },
        { nom: 'sud', x: 1000, z: 8000, agl: 100 }, { nom: 'nord-est', x: 10000, z: -10000, agl: 100 },
    ],
};

// Le pilote (pur, autonome : voir l'en-tête). options : { graine (rejeu à l'identique), points (monde : { nom, x, z, agl,
// obstacle? }), altitudeMin (m sol, garde), gMax (facteur de charge visé au plus), pasJournal (s) }.
// pilote.pas(etat, sol, dt) -> { pitch, roll, throttle, train } ; etat : { position, quaternion, velocity (repère three.js
// du jeu), airspeed (m/s), loadFactor (g), onGround, crashed, ab (postcombustion 0 -> 1) } ; sol(x, z) : hauteur du sol (m).
// pilote.resume(), pilote.journal, pilote.phases, pilote.phase
export function creerPilote(options = {}) {
    const G = 9.81, DEG = Math.PI / 180, KT = 0.514444;
    const o = { graine: 1, altitudeMin: 60, gMax: 7.5, pasJournal: 0.5, points: [], kp: 0.1, ki: 1, kd: 0.03, ...options };
    // Hasard à graine (mulberry32) : même graine, même vol
    let graine = (o.graine >>> 0) || 1;
    const alea = () => {
        graine = (graine + 0x6D2B79F5) | 0;
        let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const entre = (a, b) => a + (b - a) * alea();
    const borne = (v, a, b) => Math.max(a, Math.min(b, v));
    const angle = (a) => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };
    const melanger = (liste) => { const l = [...liste]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    // Vecteur (x, y, z) tourné par le quaternion q (même calcul que Vector3.applyQuaternion de three.js)
    const tourner = (q, x, y, z) => {
        const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
        return [ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x];
    };
    const points = o.points.map((p) => ({ ...p }));
    if (points.length < 2) throw new Error('vol réaliste : au moins deux points à visiter');
    // Sol vu par le pilote : relief, plus les obstacles des points (tours de la Ville)
    const solPilote = (sol, x, z) => {
        let h = sol(x, z);
        for (const p of points) if (p.obstacle && Math.hypot(x - p.x, z - p.z) < p.obstacle.rayon) h += p.obstacle.hauteur;
        return h;
    };

    // --- Figures : un sac mélangé à graine ; le premier commence par un virage serré et une figure sur le dos (dépasser
    // 5 g et 90° d'inclinaison dès la première minute, même pour une mesure courte), dans un ordre tiré
    const FIGURES = ['virage-serre', 'montee', 'pique', 'tonneau', 'boucle', 'demi-boucle', 'virage-serre'];
    let sac = (() => {
        const dos = alea() < 0.5 ? 'tonneau' : 'demi-boucle';
        const reste = [...FIGURES];
        reste.splice(reste.indexOf('virage-serre'), 1);
        reste.splice(reste.indexOf(dos), 1);
        return [...melanger(['virage-serre', dos]), ...melanger(reste)];
    })();

    // --- État
    const l = {};                       // lecture du pas en cours
    let t = 0, mode = null, f = null;   // temps du pilote, mode, figure en cours ({ nom, etape, t0, … })
    let iTang = 0, phiPrec = null, psiPrec = null, gPrec = null;
    let cible = null, distPrec = Infinity, debutCible = 0, enPassage = false;
    let debutNav = 0, prochaineFigure = 0, aglCroisiere = 400, signeTissage = 1, prochainTissage = 0, ampTissage = 25;
    let trainDemande = false, trainRentre = false;
    const vus = [], passages = [], phases = [], journal = [];
    const stats = { temps: 0, tempsAB: 0, tempsVol: 0, gMax: 1, gMin: 1, inclinaisonMax: 0, ligneDroiteMax: 0, recuperations: 0, crash: false, figures: {} };
    let seg = null, prochainJournal = 0;
    const blocs = new Map();            // bloc de 2 km -> { entrees, dernier }

    const changerMode = (nom) => {
        if (mode === nom) return;
        mode = nom;
        const fin = phases[phases.length - 1];
        if (fin) fin.fin = Math.round(t * 10) / 10;
        phases.push({ nom, debut: Math.round(t * 10) / 10, fin: null, cible: cible?.nom ?? null });
    };
    const choisirCible = () => {
        const neufs = points.filter((p) => !vus.includes(p) && p !== cible);
        const deja = vus.filter((p) => p !== cible);
        // (allers-retours : 40 % de retours vers un point déjà vu, et dès que tous l'ont été)
        cible = !cible ? points[0] : deja.length && (alea() < 0.4 || !neufs.length) ? deja[Math.floor(alea() * deja.length)] : neufs[Math.floor(alea() * neufs.length)];
        distPrec = Infinity; debutCible = t; enPassage = false;
    };
    const versNavigation = () => {
        f = null;
        debutNav = t; prochaineFigure = entre(4, 9); aglCroisiere = entre(250, 1200);
        changerMode('navigation');
    };

    // --- Lois de pilotage
    // Facteur de charge visé (g), au manche : proportionnel, intégral (qui ne grossit pas en butée) et amorti par la
    // variation du facteur de charge (gains réglés au banc, tests/vol-realiste.test.js)
    const tirer = (n, dt) => {
        const e = n - l.g;
        const sortie = iTang + o.kp * e - o.kd * l.dg;
        if (!((sortie >= 1 && e > 0) || (sortie <= -1 && e < 0))) iTang = borne(iTang + o.ki * e * dt, -1, 1);
        return borne(sortie, -1, 1);
    };
    // Inclinaison visée (rad, + = à gauche) aux ailerons, amortie par la vitesse de roulis
    const inclinerVers = (phiCible) => borne(2.5 * angle(phiCible - l.phi) - 0.25 * l.p, -1, 1);
    // Pente visée (rad) : facteur de charge de la trajectoire (inclinaison réelle comprise ; correction bornée à -2 / +gMax,
    // et jamais moins de 1,2 g incliné à plus de 50° : sinon, en virage, la descente poussait l'avion à -1 g et il ne
    // tournait plus)
    const nPente = (pente, gain = 0.6) => {
        const n = (Math.cos(l.gamma) + borne(l.V / G * gain * (pente - l.gamma), -2, o.gMax)) / Math.max(Math.cos(l.phi), 0.25);
        return Math.abs(l.phi) > 50 * DEG ? Math.max(n, 1.2) : n;
    };
    // Vol à une inclinaison et une altitude visées
    // (trajectoire loin de la pente visée : inclinaison bornée à 25° le temps de la rattraper ; sur le dos : manche relâché
    // pendant la remise à l'endroit, sinon tirer rapprocherait le nez du sol)
    const voler = (phiCible, hCible, dt) => {
        const pente = borne((hCible - l.y) * 0.004, -0.35, 0.45);
        const lim = Math.abs(pente - l.gamma) > 0.25 ? 25 * DEG : 70 * DEG;
        const roll = inclinerVers(borne(phiCible, -lim, lim));
        return { roll, pitch: tirer(Math.abs(l.phi) > 100 * DEG ? 0 : borne(nPente(pente), -1, o.gMax), dt) };
    };
    // Hauteur au-dessus du sol devant (la plus basse des prochaines secondes, trajectoire prolongée) et sol le plus haut
    // devant (huit secondes de vol)
    const lireSolDevant = (sol) => {
        let marge = Infinity, haut = l.sol;
        for (const k of [1, 2, 3, 5, 8]) {
            const h = solPilote(sol, l.x + l.vx * k, l.z + l.vz * k);
            haut = Math.max(haut, h);
            if (k <= 3) marge = Math.min(marge, l.y + l.vy * k - h);
        }
        return { marge, haut };
    };

    // --- Figures : chaque fonction rend les commandes, et termine la figure par versNavigation()
    // Figures au service du trajet (le décor est balayé et les points visités, au lieu de partir au loin) : point visé
    // derrière (à plus de 120°) : demi-boucle ou virage serré ; devant (à moins de 45°) : montée, piqué, tonneau, boucle ou
    // virage serré complet ; de côté : virage serré vers lui. Altitudes bornées (pas de montée sans fin, l'avion reste près
    // du décor)
    const ecartCible = () => (cible ? angle(Math.atan2(cible.x - l.x, -(cible.z - l.z)) - l.psi) : 0);
    const faisable = (nom) => {
        const e = Math.abs(ecartCible()), devant = e < 45 * DEG, derriere = e > 120 * DEG;
        return ({
            'virage-serre': l.V > 120,
            montee: devant && l.V > 160 && l.y - l.sol < 2500 && l.y < 4000,
            pique: devant && l.y - l.solHaut > 1000 && l.V > 120,
            tonneau: devant && l.V > 120 && l.agl > 250,
            boucle: devant && l.V > 190 && l.agl > 350 && l.y < 4000,
            'demi-boucle': derriere && l.V > 170 && l.agl > 300 && l.y < 4500,
        })[nom];
    };
    const commencerFigure = (nom) => {
        // (côté : vers le point visé ; + = à gauche)
        f = { nom, etape: 1, t0: t, te: t, cote: -Math.sign(ecartCible()) || (alea() < 0.5 ? 1 : -1) };
        stats.figures[nom] = (stats.figures[nom] ?? 0) + 1;
        changerMode(nom);
    };
    const prochaine = () => {
        if (!sac.length) sac = melanger(FIGURES);
        const i = sac.findIndex(faisable);
        if (i < 0) return Math.abs(ecartCible()) > 45 * DEG && faisable('virage-serre') ? 'virage-serre' : null;
        return sac.splice(i, 1)[0];
    };
    const etape = (n) => { f.etape = n; f.te = t; };
    const FIG = {
        // Virage serré : facteur de charge tenu (6 à 7,5 g), inclinaison qui garde l'altitude ; vers le point visé, fini
        // quand il est devant (après 60° de cap au moins), ou après un tour complet
        'virage-serre': (dt) => {
            if (f.etape === 1) { f.n = entre(6, Math.min(7.5, o.gMax)); f.cumul = 0; f.h = Math.max(l.y, l.solHaut + 2 * o.altitudeMin); etape(2); }
            f.cumul += Math.abs(angle(l.psi - psiPrec));
            const pente = borne((f.h - l.y) * 0.004, -0.3, 0.3);
            const c = (Math.cos(l.gamma) + l.V / G * 1.2 * (pente - l.gamma)) / f.n;
            const roll = inclinerVers(f.cote * Math.acos(borne(c, 0.1, 1)));
            const pitch = tirer(Math.abs(l.phi) > 45 * DEG ? f.n : Math.max(1, Math.min(f.n, nPente(pente))), dt);
            if ((f.cumul >= 60 * DEG && Math.abs(ecartCible()) < 15 * DEG) || f.cumul >= 380 * DEG || t - f.t0 > 20) versNavigation();
            return { roll, pitch };
        },
        // Montée forte : ressource ailes à plat jusqu'à 35-60° d'assiette, tenue 3 à 6 s, puis mise en palier
        montee: (dt) => {
            if (f.etape === 1) { f.assiette = entre(30, 50) * DEG; f.tenue = entre(2, 5); etape(2); }
            if (f.etape === 2) {
                if (l.theta >= f.assiette || t - f.te > 6) etape(3);
                return { roll: inclinerVers(0), pitch: tirer(5, dt) };
            }
            if (f.etape === 3) {
                if (t - f.te > f.tenue || l.V < 150 || l.y - l.sol > 3500) etape(4);
                return { roll: inclinerVers(0), pitch: tirer(borne(nPente(f.assiette, 1.5), -1, o.gMax), dt) };
            }
            if (l.gamma < 0.1 || t - f.te > 8) versNavigation();
            return { roll: inclinerVers(0), pitch: tirer(borne(nPente(0, 0.8), -1, 3), dt) };
        },
        // Piqué : sur le dos, nez tiré vers le sol (30 à 50°), remise à l'endroit, descente sans postcombustion, puis
        // ressource (6 à 7 g) assez tôt pour garder l'altitude minimale
        pique: (dt) => {
            if (f.etape === 1) { f.pente = -entre(30, 50) * DEG; etape(2); }
            if (f.etape === 2) {   // (mise sur le dos)
                if (Math.abs(l.phi) > 150 * DEG || t - f.te > 3) etape(3);
                return { roll: inclinerVers(f.cote * Math.PI), pitch: tirer(0.5, dt) };
            }
            if (f.etape === 3) {   // (nez tiré vers le sol, sur le dos)
                if (l.theta <= f.pente || t - f.te > 6) etape(4);
                return { roll: inclinerVers(f.cote * Math.PI), pitch: tirer(3.5, dt) };
            }
            if (f.etape === 4) {   // (remise à l'endroit)
                if (Math.abs(l.phi) < 20 * DEG || t - f.te > 3) etape(5);
                return { roll: inclinerVers(0), pitch: tirer(0, dt), throttle: 0.85 };
            }
            if (f.etape === 5) {   // (descente, gaz secs)
                const n = Math.min(7, o.gMax), R = l.V * l.V / (G * (n - 1));
                const hRessource = 2 * o.altitudeMin + 1.3 * R * (1 - Math.cos(l.gamma)) + 0.8 * l.V * Math.abs(Math.sin(l.gamma));
                if (l.y - l.solHaut < hRessource || t - f.te > 8) { etape(6); changerMode('ressource'); f.n = n; f.fin = entre(5, 25) * DEG; }
                return { roll: inclinerVers(0), pitch: tirer(borne(nPente(f.pente, 1.5), -1, o.gMax), dt), throttle: 0.85 };
            }
            // Ressource
            const ressource = { roll: inclinerVers(0), pitch: tirer(f.n, dt) };
            if (l.gamma >= f.fin || t - f.te > 10) versNavigation();
            return ressource;
        },
        // Tonneau (un ou deux tours) : nez levé de quelques degrés, ailerons en butée, manche presque relâché
        tonneau: (dt) => {
            if (f.etape === 1) {
                if (l.gamma > 5 * DEG || t - f.te > 2) { etape(2); f.cumul = 0; f.tours = alea() < 0.3 ? 2 : 1; }
                return { roll: inclinerVers(0), pitch: tirer(borne(nPente(10 * DEG), 0, 4), dt) };
            }
            if (f.etape === 2) {
                f.cumul += Math.abs(angle(l.phi - phiPrec));
                if (f.cumul >= f.tours * 2 * Math.PI - 0.35 || t - f.te > 8) etape(3);
                return { roll: f.cote, pitch: tirer(0.6, dt) };
            }
            if (Math.abs(l.phi) < 8 * DEG || t - f.te > 3) versNavigation();
            return { roll: inclinerVers(0), pitch: tirer(1, dt) };
        },
        // Boucle (ou demi-boucle, puis demi-tonneau à l'endroit : Immelmann) : ailes à plat, 5,5 à 7 g tenus dans le plan
        // vertical ; moins tiré au sommet si la vitesse tombe
        boucle: (dt) => {
            if (f.etape === 1) {
                if (Math.abs(l.phi) < 5 * DEG || t - f.te > 3) {
                    etape(2);
                    const h = Math.hypot(l.fx, l.fz) || 1;
                    f.hx = l.fx / h; f.hz = l.fz / h; f.cumul = 0; f.n = entre(5.5, Math.min(7, o.gMax));
                    f.lam = Math.atan2(l.fy, l.fx * f.hx + l.fz * f.hz);
                }
                return voler(0, l.y, dt);
            }
            if (f.etape === 2) {
                const lam = Math.atan2(l.fy, l.fx * f.hx + l.fz * f.hz);
                f.cumul += angle(lam - f.lam);
                f.lam = lam;
                const fin = f.nom === 'boucle' ? 2 * Math.PI - 0.3 : Math.PI - 0.15;
                const lent = l.V < 100 && f.cumul > 1 && f.cumul < 3.6;
                // (ailes dans le plan de la boucle : aile droite ramenée à l'horizontale, sens du roulis selon le dos)
                const roll = Math.abs(l.uy) > 0.25 ? borne(-3 * l.ry * Math.sign(l.uy), -1, 1) : 0;
                const boucle = { roll, pitch: tirer(lent ? 2.5 : f.n, dt) };
                if (f.cumul >= fin || t - f.te > 35) {
                    if (f.nom === 'boucle') versNavigation(); else etape(3);
                }
                return boucle;
            }
            // (demi-boucle : demi-tonneau, du dos à l'endroit, palier gardé)
            if (Math.abs(l.phi) < 10 * DEG || t - f.te > 4) versNavigation();
            return { roll: inclinerVers(0), pitch: tirer(Math.cos(l.phi), dt) };
        },
    };
    FIG['demi-boucle'] = FIG.boucle;

    // --- Un pas
    const pas = (etat, sol, dt) => {
        t += dt;
        const q = etat.quaternion, p = etat.position, v = etat.velocity;
        const fw = tourner(q, 0, 0, -1), up = tourner(q, 0, 1, 0), ri = tourner(q, 1, 0, 0);
        const Vs = Math.hypot(v.x, v.y, v.z);
        Object.assign(l, {
            x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, V: etat.airspeed, g: etat.loadFactor,
            fx: fw[0], fy: fw[1], fz: fw[2], uy: up[1], ry: ri[1],
            phi: Math.atan2(ri[1], up[1]), theta: Math.asin(borne(fw[1], -1, 1)), psi: Math.atan2(fw[0], -fw[2]),
            gamma: Vs > 1 ? Math.asin(borne(v.y / Vs, -1, 1)) : 0, sol: solPilote(sol, p.x, p.z),
        });
        l.agl = l.y - l.sol;
        l.p = phiPrec === null ? 0 : angle(l.phi - phiPrec) / dt;
        l.dg = gPrec === null ? 0 : (l.g - gPrec) / dt;
        gPrec = l.g;
        if (phiPrec === null) { phiPrec = l.phi; psiPrec = l.psi; }
        const devant = lireSolDevant(sol);
        l.solHaut = devant.haut;
        if (etat.crashed) stats.crash = true;
        if (mode === null) {
            choisirCible();
            if (etat.onGround) changerMode('decollage'); else versNavigation();
        }

        let c;
        // Garde : sol trop près (trajectoire prolongée de 3 s, ou hauteur qu'il faut pour sortir du piqué à gMax - 1, avec
        // une demi-seconde de réaction) ou vitesse trop basse -> récupération, quelle que soit la figure
        const sortie = l.gamma < 0 ? l.V * l.V / (G * (o.gMax - 1)) * (1 - Math.cos(l.gamma)) * 1.2 + 0.5 * l.V * Math.sin(-l.gamma) : 0;
        const danger = !etat.onGround && mode !== 'decollage' && mode !== 'ressource'
            && (devant.marge < o.altitudeMin || l.agl < 0.7 * o.altitudeMin || l.y - l.solHaut < o.altitudeMin + sortie || l.V < 80);
        if (danger && mode !== 'recuperation') { f = null; stats.recuperations++; changerMode('recuperation'); }
        if (mode === 'decollage') {
            if (etat.onGround) c = { roll: 0, pitch: etat.ias > 75 ? 0.6 : 0 };
            else {
                if (l.agl > 15 && !trainRentre) { trainDemande = true; trainRentre = true; }
                c = { roll: inclinerVers(0), pitch: tirer(borne(nPente(12 * DEG, 1.5), 0, 3), dt) };
                if (l.agl > 150) versNavigation();
            }
        } else if (mode === 'recuperation') {
            // (sur le dos : remise à l'endroit en poussant un peu ; à l'endroit : ailes à plat, tiré fort ; trop lent : délesté)
            const dos = Math.abs(l.phi) > 100 * DEG;
            c = { roll: inclinerVers(0), pitch: tirer(dos ? -0.5 : l.V < 80 ? 0.5 : o.gMax, dt) };
            if (!danger && l.gamma > 5 * DEG && devant.marge > 2 * o.altitudeMin && l.V > 110) versNavigation();
        } else if (f) {
            c = FIG[f.nom](dt);
        } else {
            // Navigation vers le point visé : en S (cap décalé de 15 à 35°, changé toutes les 4 à 7 s), puis passage bas
            const dx = cible.x - l.x, dz = cible.z - l.z, dist = Math.hypot(dx, dz);
            if (!enPassage && dist < 3500) { enPassage = true; changerMode('passage-bas'); }
            if (t >= prochainTissage) { signeTissage = -signeTissage; prochainTissage = t + entre(4, 7); ampTissage = entre(15, 35); }
            const decalage = enPassage ? 0 : signeTissage * ampTissage * DEG;
            const h = (enPassage ? cible.agl : aglCroisiere) + Math.max(devant.haut, l.sol);
            const e = angle(Math.atan2(dx, -dz) + decalage - l.psi);
            c = voler(-borne(2.2 * e, -70 * DEG, 70 * DEG), h, dt);
            // Point passé (à moins de 600 m, au plus près, ou passé par le travers : sinon l'avion, qui tourne large à cette
            // vitesse, tournait autour) ou manqué (90 s) : point suivant ; souvent, montée après le passage
            if ((enPassage && (dist < 600 || (dist < 2500 && dist > distPrec + 0.5) || Math.abs(e) > 90 * DEG)) || t - debutCible > 90) {
                if (!vus.includes(cible)) vus.push(cible);
                passages.push({ nom: cible.nom, t: Math.round(t * 10) / 10, distance: Math.round(dist), manque: !enPassage });
                choisirCible();
                if (faisable('montee') && alea() < 0.4) commencerFigure('montee');
                else versNavigation();
            } else {
                distPrec = dist;
                if (!enPassage && t - debutNav >= prochaineFigure && Math.abs(l.gamma) < 20 * DEG && Math.abs(l.phi) < 90 * DEG) {
                    const nom = prochaine();
                    if (nom) commencerFigure(nom); else prochaineFigure += 2;
                }
            }
        }
        const throttle = c.throttle ?? 1;

        // Relevés
        stats.temps += dt;
        if (etat.ab >= 0.5) stats.tempsAB += dt;
        if (!etat.onGround) {
            stats.tempsVol += dt;
            stats.gMax = Math.max(stats.gMax, l.g);
            stats.gMin = Math.min(stats.gMin, l.g);
            stats.inclinaisonMax = Math.max(stats.inclinaisonMax, Math.abs(l.phi) / DEG);
            // (ligne droite : vecteur vitesse à moins de 5° de celui du début du segment)
            const u = [v.x / Vs, v.y / Vs, v.z / Vs];
            if (!seg || u[0] * seg.u[0] + u[1] * seg.u[1] + u[2] * seg.u[2] < Math.cos(5 * DEG)) seg = { u, t0: t };
            stats.ligneDroiteMax = Math.max(stats.ligneDroiteMax, t - seg.t0);
        }
        if (t >= prochainJournal) {
            prochainJournal = t + o.pasJournal;
            const r1 = (x) => Math.round(x * 10) / 10;
            journal.push({ t: r1(t), phase: mode, x: Math.round(l.x), z: Math.round(l.z), alt: Math.round(l.y), agl: Math.round(l.agl),
                kt: Math.round(etat.ias ?? l.V / KT), g: r1(l.g), inclinaison: Math.round(l.phi / DEG), assiette: Math.round(l.theta / DEG),
                cap: Math.round(((l.psi / DEG) + 360) % 360), ab: r1(etat.ab), gaz: throttle, cible: cible?.nom ?? null });
            const cle = `${Math.floor(l.x / 2000)},${Math.floor(l.z / 2000)}`;
            const b = blocs.get(cle);
            if (!b) blocs.set(cle, { entrees: 1, dernier: t });
            else { if (t - b.dernier > 20) b.entrees++; b.dernier = t; }
        }
        phiPrec = l.phi; psiPrec = l.psi;
        const train = trainDemande;
        trainDemande = false;
        return { pitch: c.pitch, roll: c.roll, throttle, train };
    };

    const resume = () => {
        const r = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
        return {
            duree: r(stats.temps, 1), tempsVol: r(stats.tempsVol, 1), partPostcombustion: r(stats.tempsAB / Math.max(stats.temps, 1e-9), 3),
            gMax: r(stats.gMax), gMin: r(stats.gMin), inclinaisonMax: r(stats.inclinaisonMax, 1), ligneDroiteMax: r(stats.ligneDroiteMax, 1),
            blocs: blocs.size, retoursBlocs: [...blocs.values()].reduce((s, b) => s + b.entrees - 1, 0), listeBlocs: [...blocs.keys()],
            figures: { ...stats.figures }, passages: passages.map((p) => ({ ...p })), recuperations: stats.recuperations, crash: stats.crash,
        };
    };
    return {
        pas, resume, journal, phases,
        get phase() { return mode; },
        noterCrash() { stats.crash = true; },
    };
}

// Partie lancée par les vrais boutons du menu (comme tests/e2e/f15-postcombustion.spec.js : clics par le DOM, valables
// aussi sur l'écran tactile émulé de l'iPhone), F-15 au hangar, départ :
// - 'piste' : en bout de piste (Provence : LFMA), réacteurs au ralenti ; le pilote décolle ;
// - 'vol' : Provence : départ « En vol · Sainte-Victoire » du menu ; autres cartes : premier départ, puis
//   window.__sim.placeInFlight (mode test seulement) à 3 000 ft, 350 kt, cap 090.
// options : { carte ('provence', 'campagne', 'ville', 'mer'), depart (par défaut 'piste', 'vol' sur la carte Mer : pas de
// catapulte), test (?test=1, par défaut vrai), qualite (?qualite=), parametres (texte ajouté à l'adresse, ex. '&relais=…') }.
// Le réseau n'est pas touché : à l'appelant de couper ce qui doit l'être (page.route, voir vol-realiste.spec.js).
export async function ouvrirPartieF15(page, { carte = 'provence', depart, test = true, qualite = null, parametres = '' } = {}) {
    depart ??= carte === 'mer' ? 'vol' : 'piste';
    const query = [test ? 'test=1' : null, `carte=${carte}`, qualite ? `qualite=${qualite}` : null].filter(Boolean).join('&');
    await page.goto(`/?${query}${parametres}`);
    await waitStarted(page);
    const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click(`#carte-liste button[data-carte="${carte}"]`);
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    const enVolMenu = await page.evaluate((d) => {
        const boutons = [...document.querySelectorAll('#depart-liste button')];
        const vol = boutons.find((b) => /En vol/.test(b.textContent));
        const choix = d === 'vol' && vol ? vol : boutons.find((b) => /Piste/.test(b.textContent)) ?? boutons[0];
        choix.click();
        return choix === vol;
    }, depart);
    await waitPhase(page, 'vol');
    if (depart === 'vol' && !enVolMenu) {
        if (!test) throw new Error('vol réaliste : départ en vol hors du menu seulement en mode test (placeInFlight)');
        await page.evaluate(() => window.__sim.placeInFlight({ altitudeFt: 3000, speedKt: 350, headingDeg: 90 }));
    }
}

// Vol réaliste du F-15 (partie en vol, phase 'vol' : voir ouvrirPartieF15). options :
// { duree (s de temps simulé, 120), vitesseTemps (1 : temps réel, pour les mesures de cadence ; 2 à 32 : accéléré, mode test
//   seulement, permis pour la mémoire et les géométries), graine (1), carte (par défaut celle de la page), points (par
//   défaut POINTS[carte]), altitudeMin (m sol, 60), gMax (7,5), pasJournal (s, 0,5),
//   releve (async (page, ligne) => valeur : appelé toutes les `intervalleReleve` s de temps simulé, 10 ; ligne : dernière
//   ligne du journal, pour dire où la mesure a été prise), log (texte -> rien) }.
// Rend { resume, journal, phases, releves } :
// - resume : { duree, tempsVol (s), partPostcombustion (0 -> 1), gMax, gMin, inclinaisonMax (°), ligneDroiteMax (s), blocs
//   (blocs de 2 km distincts survolés), retoursBlocs, listeBlocs, figures ({ nom: fois }), passages ([{ nom, t, distance,
//   manque }]), recuperations, crash, raisonCrash } ;
// - journal : [{ t, phase, x, z, alt, agl (m), kt (vitesse indiquée), g, inclinaison, assiette, cap (°), ab, gaz }] toutes
//   les `pasJournal` s ; phases : [{ nom, debut, fin, cible }] ; releves : [{ t, phase, x, z, alt, agl, valeur }].
// Le pilote est retiré à la fin (crochet beforeTick d'avant remis, manche au neutre) ; le temps reste à vitesseTemps.
export async function volRealiste(page, { duree = 120, vitesseTemps = 1, graine = 1, carte, points, altitudeMin = 60, gMax = 7.5, pasJournal = 0.5,
    releve = null, intervalleReleve = 10, log = () => {} } = {}) {
    carte ??= await page.evaluate(() => window.__sim.map);
    points ??= POINTS[carte];
    if (!points) throw new Error(`vol réaliste : pas de points pour la carte ${carte}`);
    await page.evaluate(({ source, options }) => {
        const sim = window.__sim, controls = sim.controls, jet = window.esmeDebug.jetSystems;
        window.__volRealiste?.arreter();
        // (Provence : points WGS 84 -> monde)
        options.points = options.points.map((p) => (p.lat === undefined ? p : { ...p, ...sim.provence.worldOf(p.lat, p.lon) }));
        const pilote = (0, eval)(`(${source})`)(options);
        const avant = controls.beforeTick;
        const sol = (x, z) => sim.heightAt(x, z);
        const etat = {
            get position() { return controls.object.position; }, get quaternion() { return controls.object.quaternion; },
            get velocity() { return sim.model.velocity; }, get airspeed() { return sim.model.airspeed; }, get ias() { return sim.model.indicatedSpeed; },
            get loadFactor() { return sim.model.loadFactor; }, get onGround() { return sim.model.onGround; }, get crashed() { return sim.model.crashed; },
            get ab() { return jet.afterburner; },
        };
        const etatPage = { pilote, avant, train: false, raisonCrash: null };
        const modele = sim.model, surCrash = (e) => { etatPage.raisonCrash = e.reason ?? null; };
        modele.addEventListener('crash', surCrash);
        controls.beforeTick = (dt) => {
            avant?.(dt);
            if (sim.model.crashed) { pilote.noterCrash(); return; }
            const c = pilote.pas(etat, sol, dt);
            sim.setThrottle(c.throttle);
            sim.setInput({ pitch: c.pitch, roll: c.roll, yaw: 0 });
            if (c.train) etatPage.train = true;
        };
        etatPage.arreter = () => {
            if (controls.beforeTick !== avant) controls.beforeTick = avant ?? null;
            modele.removeEventListener('crash', surCrash);
            sim.setInput({ pitch: 0, roll: 0, yaw: 0 });
        };
        window.__volRealiste = etatPage;
    }, { source: creerPilote.toString(), options: { graine, points, altitudeMin, gMax, pasJournal } });
    if (vitesseTemps !== 1) await page.evaluate((s) => window.__sim.setTimeScale(s), vitesseTemps);
    log(`vol réaliste : ${carte}, ${duree} s, temps ×${vitesseTemps}, graine ${graine}`);

    const lire = () => page.evaluate(() => {
        const v = window.__volRealiste, j = v.pilote.journal;
        return { t: window.__sim.simTime, train: v.train, crash: window.__sim.model.crashed || window.__sim.phase === 'crash', ligne: j[j.length - 1] ?? null, phase: v.pilote.phase };
    });
    const debut = await page.evaluate(() => window.__sim.simTime);
    const releves = [];
    let prochainReleve = 0, etat = await lire();
    while (etat.t - debut < duree && !etat.crash) {
        // (train : rentré à la touche Y dès que le pilote le demande, comme un joueur)
        if (etat.train) {
            await page.evaluate(() => { window.__volRealiste.train = false; });
            await page.keyboard.press('KeyY');
            log(`vol réaliste : train rentré (touche Y) à ${(etat.t - debut).toFixed(1)} s`);
        }
        if (releve && etat.t - debut >= prochainReleve && etat.ligne) {
            prochainReleve = etat.t - debut + intervalleReleve;
            const { t, phase, x, z, alt, agl } = etat.ligne;
            releves.push({ t, phase, x, z, alt, agl, valeur: await releve(page, etat.ligne) });
        }
        await waitSimSeconds(page, Math.min(etat.phase === 'decollage' ? 0.5 : 2, duree - (etat.t - debut)));
        etat = await lire();
    }
    const fin = await page.evaluate(() => {
        const v = window.__volRealiste;
        v.arreter();
        return { resume: v.pilote.resume(), journal: v.pilote.journal, phases: v.pilote.phases, crash: window.__sim.model.crashed || window.__sim.phase === 'crash',
            raison: v.raisonCrash };
    });
    fin.resume.crash ||= fin.crash;
    fin.resume.raisonCrash = fin.crash ? fin.raison : null;
    log(`vol réaliste : ${texteResume(fin.resume)}`);
    return { resume: fin.resume, journal: fin.journal, phases: fin.phases, releves };
}

// Résumé en une ligne (sorties des tests et des outils)
export function texteResume(r) {
    const figures = Object.entries(r.figures).map(([n, k]) => `${n} ×${k}`).join(', ');
    return `${r.duree} s, postcombustion ${(100 * r.partPostcombustion).toFixed(0)} %, g ${r.gMin} à ${r.gMax}, inclinaison max ${r.inclinaisonMax}°, `
        + `ligne droite max ${r.ligneDroiteMax} s, ${r.blocs} blocs de 2 km (${r.retoursBlocs} retours), figures : ${figures || 'aucune'}, `
        + `passages : ${r.passages.map((p) => p.nom).join(', ') || 'aucun'}, récupérations ${r.recuperations}${r.crash ? `, CRASH (${r.raisonCrash ?? '?'})` : ''}`;
}
