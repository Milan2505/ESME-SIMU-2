// Captures rapprochées de la cabine du F-15, élément par élément (US-164, phase 1 : inventaire ; 20/12/2026).
// Chromium AVEC fenêtre sur la vraie carte graphique (mesure-commun.mjs open() : verrou commun de la carte graphique,
// tools/verrou-gpu.mjs), mode test (?test=1 : multijoueur coupé, graines fixes, window.__sim), préréglage --qualite (Haut
// par défaut). Partie par les vrais boutons : carte --carte (Campagne), premier aérodrome, F-15 au hangar, départ.
//
// Scénarios (--scenarios=parking,vol,gaz,radar ; tous par défaut) :
// - parking : départ « Parking » (avion éteint, verrière ouverte) : drapeaux OFF, écrans éteints ;
// - vol : systèmes remis prêts à voler (jetSystems.reset), placeInFlight à 12 000 ft, 350 kt, cap 060, puis pose tenue à
//   chaque pas de la physique (cabré de 5°, incliné de 20° à droite, ligne droite à vitesse constante, train rentré) :
//   valeurs connues, lisibles sur chaque instrument ;
// - gaz : manettes au ralenti, au plein sec (MIL) et en postcombustion, vues de profil et de dessus (pièces qui suivent ou
//   restent sur place) ;
// - radar : quatre avions factices autour de l'avion (liste des joueurs distants remplacée), écran radar (VSD) aux
//   échelles 10, 40 et 160 NM, TEWS.
// Moments (--moments=jour,nuit) et profils (--profils=pc,telephone) : chaque combinaison dans son sous-dossier. Profil
// téléphone : iPhone 16 Pro en paysage dans Chromium (agent utilisateur d'iPhone : le jeu prend ses chemins de
// téléphone, cabine en textures réduites f15-cockpit-mobile.glb), comme tools/mesure-vol.mjs --telephone.
//
// Caméra : posée par l'outil sur chaque élément (repère de l'avion = repère de la cabine, échelle 1) : la mise à jour de
// la matrice de la caméra est enveloppée (window.__pose : œil, point visé, champ), le jeu continue de tourner dessous.
// Éléments : centres et tailles lus dans asset/f15/f15-cockpit.glb (boîtes des nœuds nommés), vus depuis le côté du
// pilote. --elements=a,b : seulement ceux-là. Contrôles de l'interface HTML masqués pour les gros plans (gardés pour
// les vues larges : ce que voit le joueur).
//
// Relevés (releve-<scenario>.json, à côté des images) : état vrai du vol (__sim.state, systèmes du F-15) et ce que la
// cabine affiche (angle de chaque pivot animé et ses pièces, voyants allumés, drapeaux, décalage des tambours) ;
// hiérarchie de la scène de la cabine (hierarchie.json : pivots et leurs pièces).
//
//   node tools/captures-cockpit-f15.mjs [--sortie=dossier] [--profils=pc,telephone] [--moments=jour,nuit]
//        [--scenarios=parking,vol,gaz,radar] [--elements=hud,adi] [--carte=campagne] [--qualite=haut]
// Sortie : --sortie (par défaut test-results/captures-cockpit-f15)/<profil>-<moment>/<scenario>-<element>.png
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { IPHONE_UA } from '../tests/e2e/webkit-iphone.js';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const list = (name, all) => (option(name) ? option(name).split(',') : all);
const OUT = resolve(option('sortie') ?? resolve(ROOT, 'test-results/captures-cockpit-f15'));
const MAP = option('carte') ?? 'campagne', QUALITY = option('qualite') ?? 'haut';
const PROFILES = list('profils', ['pc', 'telephone']), MOMENTS = list('moments', ['jour', 'nuit']);
const SCENARIOS = list('scenarios', ['parking', 'vol', 'gaz', 'radar']);
const ONLY = option('elements')?.split(',') ?? null;
const SETTLE_MS = 1100;   // (lissage temporel et écrans à 15 i/s : image posée)

// --- Boîtes des nœuds du GLB (repère de l'avion : x droite, y haut, z arrière) ---
const glb = readFileSync(resolve(ROOT, 'asset/f15/f15-cockpit.glb'));
const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const sanitize = (n) => n.replace(/\s/g, '_').replace(/[[\].:/]/g, '');
const BOXES = new Map();
for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue;
    const t = node.translation ?? [0, 0, 0];
    let min = null, max = null;
    for (const p of gltf.meshes[node.mesh].primitives) {
        const a = gltf.accessors[p.attributes.POSITION];
        const lo = a.min.map((v, k) => v + t[k]), hi = a.max.map((v, k) => v + t[k]);
        min = min ? min.map((v, k) => Math.min(v, lo[k])) : lo;
        max = max ? max.map((v, k) => Math.max(v, hi[k])) : hi;
    }
    BOXES.set(sanitize(node.name), { min, max });
}
const PILOT_EYE = [0, 1.40, -5.0];

// Éléments : id, nœuds (boîte commune), libellé ; eye / target / fov : vue imposée
const ELEMENTS = [
    { id: 'hud', nodes: ['HUDImage1', 'HUDImage2', 'hud-glass-mount'], label: 'HUD (collimateur et symbologie)' },
    { id: 'hud-commandes', nodes: ['panels'], label: 'Panneau de commande sous le HUD (UHF, IFF, HUD)' },
    { id: 'alarme-principale', nodes: ['master-caution-button', 'hc_master-caution-button'], pad: 0.03, label: 'MASTER CAUTION' },
    { id: 'vsd', nodes: ['VSDImage', 'vsd-mount001'], label: 'VSD (écran radar)' },
    { id: 'tews', nodes: ['TEWSImage'], pad: 0.02, label: 'TEWS (alerte radar)' },
    { id: 'mpcd', nodes: ['MPCDImage', 'mpcd-mount'], label: 'MPCD (armement)' },
    { id: 'armement', nodes: ['master-arm-switch', 'jett-knob', 'jett-button-casing'], label: 'MASTER ARM, largages' },
    { id: 'feu', nodes: ['fire-button-left', 'bezels', 'discharge-test-panel'], label: 'Boutons FIRE et AMAD' },
    { id: 'badin', nodes: ['face', 'a_mount'], label: 'Badin et Mach' },
    { id: 'incidence', nodes: ['Ig_face'], pad: 0.01, label: 'Incidence (AOA)' },
    { id: 'accelerometre', nodes: ['ag_mount'], label: 'Accéléromètre' },
    { id: 'adi', nodes: ['I_mount'], label: 'ADI (horizon)' },
    { id: 'hsi', nodes: ['HSI-compass-card', 'lubber-line'], pad: 0.02, label: 'HSI' },
    { id: 'altimetre', nodes: ['box'], label: 'Altimètre' },
    { id: 'vario', nodes: ['vsi-face'], pad: 0.01, label: 'Variomètre' },
    { id: 'pendule', nodes: ['disk'], pad: 0.035, label: 'Pendule' },
    { id: 'arm-modes', nodes: ['arm-models-panel', 'rud-ped-adj'], label: 'Modes ADI / A-G / VI, palonniers' },
    { id: 'moteurs', nodes: ['faces'], label: 'Instruments moteurs (N2, FTIT, débit, tuyères, huile, hydraulique)' },
    { id: 'carburant', nodes: ['fg_mount'], label: 'Carburant' },
    { id: 'alarmes', nodes: ['caution-panel'], label: 'Panneau d\'alarmes (CAUTION LIGHTS)' },
    { id: 'secours', nodes: ['AI_case', 'balt-face', 'ba_face'], label: 'Instruments de secours (horizon, altimètre, badin)' },
    { id: 'adi-secours', nodes: ['AI_case'], pad: 0.01, label: 'Horizon de secours' },
    { id: 'jfs-cabine', nodes: ['jfs-start-handle', 'cabin-pressure-face'], label: 'Poignée JFS, altitude cabine' },
    { id: 'verriere-voyant', nodes: ['canopy-unlocked-light'], pad: 0.03, label: 'Voyant verrière' },
    { id: 'train', nodes: ['landing-gear-handle-unlit', 'flaps-light', 'emerg-lg-handle', 'hook-switch'], label: 'Train, volets, crosse, secours' },
    { id: 'pitch-ratio', nodes: ['pitch-ratio-panel'], pad: 0.015, label: 'Pitch ratio' },
    { id: 'gaz', nodes: ['throttle-base', 'left-throttle-grip', 'throttle-right-grip'], label: 'Manettes des gaz' },
    { id: 'gaz-profil', eye: [-0.12, 0.93, -5.30], target: [-0.34, 0.75, -5.49], fov: 34, label: 'Manettes des gaz, de profil (côté pilote)' },
    { id: 'gaz-dessus', eye: [-0.33, 1.02, -5.38], target: [-0.34, 0.74, -5.49], fov: 40, label: 'Manettes des gaz, de dessus' },
    { id: 'gaz-cote', eye: [-0.52, 0.86, -5.47], target: [-0.33, 0.75, -5.48], fov: 40, label: 'Manettes des gaz, côté extérieur (paroi gauche)' },
    { id: 'gaz-avant', eye: [-0.30, 0.90, -5.72], target: [-0.34, 0.74, -5.47], fov: 40, label: 'Manettes des gaz, de face (depuis le tableau)' },
    { id: 'manche', eye: [0.22, 1.08, -5.22], target: [0, 0.75, -5.52], fov: 45, label: 'Manche' },
    { id: 'palonniers', eye: [0, 1.15, -5.45], target: [0, 0.58, -6.05], fov: 55, label: 'Palonniers, plancher' },
    { id: 'siege', eye: [0, 1.50, -5.62], target: [0, 1.05, -4.9], fov: 72, label: 'Siège ACES II (vu du tableau)' },
    { id: 'console-gauche', eye: [-0.2, 1.25, -5.15], target: [-0.42, 0.66, -5.42], fov: 62, label: 'Console gauche' },
    { id: 'console-gauche-avant', nodes: ['misc-panel-top', 'fuel-panel-top', 'cas-panel-top', 'ils-tacan-panel-top'], label: 'Console gauche avant (divers, carburant, CAS, ILS / TACAN)' },
    { id: 'console-gauche-arriere', nodes: ['radar-panel', 'iff-panel-top', 'ext-lt-panel-top', 'radio2-panel', 'ky58-panel-top'], label: 'Console gauche arrière (radar, IFF, feux, radio 2, KY-58)' },
    { id: 'console-droite', eye: [0.2, 1.25, -5.15], target: [0.42, 0.66, -5.48], fov: 62, label: 'Console droite' },
    { id: 'console-droite-moteurs', nodes: ['engine-panel-top', 'oxygen-panel-top'], label: 'Console droite : moteurs (master, génératrices, JFS), oxygène' },
    { id: 'console-droite-arriere', nodes: ['nav-control-panel-top', 'tews-panel-top', 'compass-panel-top', 'interior-lighting-panel-top', 'temp-panel-top', 'ecs-panel-top'], label: 'Console droite arrière (nav, TEWS, compas, éclairage, ECS)' },
    { id: 'auvent', eye: [0, 1.36, -5.1], target: [0, 1.27, -5.7], fov: 55, label: 'Auvent et haut du tableau' },
    // Vues larges (ce que voit le joueur)
    { id: 'vue-pilote', eye: PILOT_EYE, target: [0, 1.40 - Math.tan(9 * Math.PI / 180), -6.0], fov: 62, wide: true, label: 'Vue pilote (touche 1)' },
    { id: 'vue-tableau', eye: [0, 1.30, -5.1], target: [0, 0.93, -5.7], fov: 62, wide: true, label: 'Tableau entier' },
    { id: 'vue-gauche', eye: PILOT_EYE, target: [-0.5, 0.8, -5.35], fov: 75, wide: true, label: 'Regard à gauche' },
    { id: 'vue-droite', eye: PILOT_EYE, target: [0.5, 0.8, -5.35], fov: 75, wide: true, label: 'Regard à droite' },
    { id: 'vue-haut', eye: PILOT_EYE, target: [0, 2.4, -5.2], fov: 80, wide: true, label: 'Verrière (en haut)' },
    { id: 'vue-arriere-gauche', eye: PILOT_EYE, target: [-0.8, 1.35, -4.2], fov: 80, wide: true, label: 'Arrière gauche' },
    { id: 'vue-arriere-droite', eye: PILOT_EYE, target: [0.8, 1.35, -4.2], fov: 80, wide: true, label: 'Arrière droite' },
];
// Vue d'un élément : centre de sa boîte, vu depuis l'œil du pilote, à une distance qui le cadre (≥ 16 cm : plan proche
// de la caméra à 10 cm)
function pose(element) {
    if (element.eye) return { eye: element.eye, target: element.target, fov: element.fov };
    let min = null, max = null;
    for (const name of element.nodes) {
        const b = BOXES.get(name);
        if (!b) throw new Error(`nœud absent du GLB : ${name}`);
        min = min ? min.map((v, k) => Math.min(v, b.min[k])) : [...b.min];
        max = max ? max.map((v, k) => Math.max(v, b.max[k])) : [...b.max];
    }
    const center = min.map((v, k) => (v + max[k]) / 2);
    const radius = Math.hypot(...max.map((v, k) => v - min[k])) / 2 + (element.pad ?? 0);
    const dir = PILOT_EYE.map((v, k) => v - center[k]);
    const length = Math.hypot(...dir);
    const distance = Math.max(0.16, radius * 2.6);
    const eye = center.map((v, k) => v + dir[k] / length * distance);
    const fov = Math.min(60, Math.max(10, 2 * Math.atan(radius * 1.15 / distance) * 180 / Math.PI));
    return { eye, target: center, fov };
}

// --- Page ---
const PHONE = { viewport: { width: 874, height: 402 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, serviceWorkers: 'block' };
const PC = { ...CONTEXT, viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 };

async function startF15(page, url, spawn) {
    await page.goto(`${url}?test=1&qualite=${QUALITY}`);
    const phase = (name) => page.waitForFunction((p) => window.__sim?.phase === p, name, { timeout: 300_000, polling: 250 });
    const click = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
    await page.waitForFunction(() => window.esmeStarted === true && window.__sim?.phase === 'menu', null, { timeout: 300_000, polling: 250 });
    await click('#mp-vol-libre');
    await phase('carte');
    await click(`#carte-liste button[data-carte="${MAP}"]`);
    await click('#carte-continuer');
    await phase('aerodrome');
    await click('#aerodrome-liste button');
    await phase('hangar');
    await click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: 300_000, polling: 250 });
    await click('#hangar-partir');
    await phase('depart');
    await page.evaluate((re) => [...document.querySelectorAll('#depart-liste button')].find((b) => new RegExp(re).test(b.textContent)).click(), spawn);
    await phase('vol');
    await page.waitForFunction(() => window.esmeDebug.jetCockpit.ready, null, { timeout: 300_000, polling: 250 });
    // Caméra posée par l'outil (voir l'en-tête), vue cabine, panneau P masqué
    await page.evaluate(() => {
        const d = window.esmeDebug, cam = d.camera;
        if (d.chaseView()) d.toggleView();
        const V = cam.position.constructor, Q = cam.quaternion.constructor, M = cam.matrix.constructor;
        const m = new M(), q = new Q(), e = new V(), t = new V(), up = new V(0, 1, 0);
        const original = cam.updateMatrixWorld.bind(cam);
        cam.updateMatrixWorld = (force) => {
            const p = window.__pose;
            if (p) {
                const a = d.controls.model.object;
                a.updateMatrixWorld();
                e.fromArray(p.eye);
                t.fromArray(p.target);
                m.lookAt(e, t, up);
                q.setFromRotationMatrix(m);
                cam.position.copy(e).applyMatrix4(a.matrixWorld);
                cam.quaternion.copy(a.quaternion).multiply(q);
                if (cam.fov !== p.fov) {
                    cam.fov = p.fov;
                    cam.updateProjectionMatrix();
                }
            }
            original(force);
        };
    });
    await page.addStyleTag({ content: '#perf { display: none !important; } .__cache { visibility: hidden !important; }' });
}

// Pose tenue à chaque pas : ligne droite à vitesse constante, assiette et inclinaison données (cap en degrés)
async function holdFlight(page, { altitudeFt, speedKt, headingDeg, pitchDeg, bankDeg }) {
    await page.evaluate((f) => {
        const d = window.esmeDebug, controls = d.controls, m = controls.model;
        d.jetSystems.reset();
        window.__sim.placeInFlight({ altitudeFt: f.altitudeFt, speedKt: f.speedKt, headingDeg: f.headingDeg });
        m.gearDown = false;
        m.gearPosition = 0;
        const st = { x: m.object.position.x, y: m.object.position.y, z: m.object.position.z, heading: f.headingDeg * Math.PI / 180 };
        const speed = m.airspeed;
        const after = controls.__afterOriginal ?? controls.afterTick;
        controls.__afterOriginal = after;
        controls.afterTick = (dt) => {
            after?.(dt);
            const fx = Math.sin(st.heading), fz = -Math.cos(st.heading);
            st.x += fx * speed * dt;
            st.z += fz * speed * dt;
            m.object.position.set(st.x, st.y, st.z);
            m.object.rotation.set(f.pitchDeg * Math.PI / 180, -st.heading, -f.bankDeg * Math.PI / 180, 'YXZ');
            m.velocity.set(fx * speed, 0, fz * speed);
            m.airspeed = speed;
            m.onGround = false;
            m.gearDown = false;
            m.gearPosition = 0;
        };
    }, { altitudeFt, speedKt, headingDeg, pitchDeg, bankDeg });
}

// Ce que la cabine affiche et ce qui est vrai
async function reading(page) {
    return page.evaluate(() => {
        const d = window.esmeDebug, c = d.jetCockpit, sys = d.jetSystems;
        const angle = (pivot) => {
            const q = pivot.quaternion, axis = pivot.userData.axis;
            const s = Math.hypot(q.x, q.y, q.z);
            const a = 2 * Math.atan2(s, q.w) * 180 / Math.PI;
            const sign = s > 1e-9 ? Math.sign(q.x * axis.x + q.y * axis.y + q.z * axis.z) : 1;
            return Math.round(a * sign * 100) / 100;
        };
        const pieces = (pivot) => pivot.children.filter((o) => !o.userData.axis).map((o) => o.name);
        return {
            vrai: { ...window.__sim.state, position: undefined, autopilot: undefined, adf: undefined,
                pitchDeg: Math.atan(d.controls.getPitchRate()) * 180 / Math.PI, rollDeg: d.controls.getRoll() * 180 / Math.PI,
                loadFactor: d.controls.model.loadFactor, gear: d.controls.model.gearPosition, speedbrake: d.controls.model.speedbrake,
                jet: { n2: sys.engines.map((e) => e.n2), running: sys.engines.map((e) => e.running), ab: sys.engines.map((e) => e.ab), fuelKg: sys.fuelKg,
                    busPowered: sys.busPowered, generatorOn: sys.generatorOn, switches: { ...sys.switches }, jfsRunning: sys.jfsRunning, panelLights: sys.panelLights },
                armed: d.weapons?.armed ?? null },
            cabine: {
                pivots: c._rotations.map((r) => ({ pieces: pieces(r.pivot), angle: angle(r.pivot) })),
                voyants: c._lamps.filter((l) => l.lit.visible).map((l) => l.lit.name),
                drapeaux: c._flags.filter((f) => f.visible).map((f) => f.name),
                tambours: c._drums.map((t) => Math.round(t.map.offset.y * 10000) / 10000),
                radar: { echelleNm: [10, 20, 40, 80, 160][c.displays.range] },
            },
        };
    });
}

async function shoot(page, dir, prefix, element) {
    const p = pose(element);
    await page.evaluate(({ p, wide }) => {
        window.__pose = p;
        // Gros plans : contrôles HTML masqués (canvas du jeu seul)
        const canvas = document.getElementById('ecran');
        for (const el of document.querySelectorAll('body *')) {
            if (wide || el === canvas || el.contains(canvas) || el.tagName === 'STYLE' || el.tagName === 'SCRIPT') el.classList.remove('__cache');
            else el.classList.add('__cache');
        }
    }, { p, wide: Boolean(element.wide) });
    await page.waitForTimeout(SETTLE_MS);
    const file = resolve(dir, `${prefix}-${element.id}.png`);
    await page.screenshot({ path: file });
    return { element: element.id, label: element.label, file, pose: p };
}

function selected(ids) {
    return ELEMENTS.filter((e) => (!ONLY || ONLY.includes(e.id)) && (!ids || ids.includes(e.id)));
}

const server = await serve(ROOT);
const index = [];
try {
    for (const profile of PROFILES) {
        for (const moment of MOMENTS) {
            const dir = resolve(OUT, `${profile}-${moment}`);
            mkdirSync(dir, { recursive: true });
            const browser = await open(undefined, profile === 'telephone' ? PHONE : PC);
            try {
                const page = await gamePage(browser.context);
                const errors = [];
                page.on('pageerror', (e) => errors.push(e.message));
                const weather = () => page.evaluate((m) => window.esmeDebug.setWeather(m), moment);
                const shots = [];
                const save = (name, data) => writeFileSync(resolve(dir, name), JSON.stringify(data, null, 1));
                // Parking : avion éteint
                await startF15(page, server.url, 'Parking');
                await weather();
                // Hiérarchie de la scène de la cabine (pivots et pièces portées)
                save('hierarchie.json', await page.evaluate(() => {
                    const walk = (o) => ({ name: o.name || o.type, type: o.type, visible: o.visible, axis: o.userData.axis ? [o.userData.axis.x, o.userData.axis.y, o.userData.axis.z].map((v) => Math.round(v * 1000) / 1000) : undefined,
                        children: o.children.length ? o.children.map(walk) : undefined });
                    return walk(window.esmeDebug.jetCockpit.group);
                }));
                if (SCENARIOS.includes('parking')) {
                    await page.waitForTimeout(1500);
                    save('releve-parking.json', await reading(page));
                    for (const e of selected()) shots.push({ scenario: 'parking', ...await shoot(page, dir, 'parking', e) });
                }
                if (SCENARIOS.some((s) => s !== 'parking')) {
                    await holdFlight(page, { altitudeFt: 12000, speedKt: 350, headingDeg: 60, pitchDeg: 5, bankDeg: 20 });
                    await page.evaluate(() => window.__sim.setThrottle(0.6));
                    await page.waitForTimeout(6500);   // (verrière du parking refermée en 5 s)
                    await weather();
                }
                if (SCENARIOS.includes('vol')) {
                    save('releve-vol.json', await reading(page));
                    for (const e of selected()) shots.push({ scenario: 'vol', ...await shoot(page, dir, 'vol', e) });
                }
                if (SCENARIOS.includes('gaz')) {
                    const mil = await page.evaluate(async () => (await import('/js/JetSystems.js')).JET_MIL);
                    for (const [name, value] of [['ralenti', 0], ['mil', mil], ['pc', 1]]) {
                        await page.evaluate((v) => window.__sim.setThrottle(v), value);
                        await page.waitForTimeout(1500);
                        save(`releve-gaz-${name}.json`, await reading(page));
                        for (const e of selected(['gaz', 'gaz-profil', 'gaz-dessus', 'gaz-avant', 'gaz-cote'])) shots.push({ scenario: `gaz-${name}`, ...await shoot(page, dir, `gaz-${name}`, e) });
                    }
                    await page.evaluate(() => window.__sim.setThrottle(0.6));
                }
                if (SCENARIOS.includes('radar')) {
                    // Avions factices (relèvement °, distance NM, altitude ft, cap relatif : 180 = face à nous)
                    await page.evaluate(() => {
                        const d = window.esmeDebug, a = d.controls.model.object, V = a.position.constructor;
                        const heading = d.controls.getHeading();
                        const fakes = [
                            { name: 'ALICE', bearing: 15, nm: 5, altFt: 14000, rel: 180, type: 'f15' },
                            { name: 'BOB', bearing: -30, nm: 18, altFt: 9000, rel: 90, type: 'c172' },
                            { name: 'CHARLIE', bearing: 2, nm: 34, altFt: 25000, rel: 170, type: 'f15' },
                            { name: 'DAVE', bearing: 50, nm: 3, altFt: 12500, rel: 0, type: 'r44' },
                        ];
                        const players = fakes.map((f, i) => {
                            const b = (heading + f.bearing) * Math.PI / 180, dist = f.nm * 1852;
                            const position = new V(a.position.x + Math.sin(b) * dist, f.altFt * 0.3048, a.position.z - Math.cos(b) * dist);
                            return { id: `fake${i}`, name: f.name, type: f.type, position, heading: (heading + f.bearing + f.rel + 360) % 360, altitude: f.altFt, crashed: false, offline: false, shielded: false };
                        });
                        window.__fakePlayers = players;
                        d.remotePlayers.list = () => players;
                    });
                    for (const range of [0, 2, 4]) {
                        await page.evaluate((r) => { const disp = window.esmeDebug.jetCockpit.displays; disp.stepRange(r - disp.range); }, range);
                        await page.waitForTimeout(4700);   // (un aller-retour du balayage : échos posés)
                        for (const e of selected(['vsd'])) shots.push({ scenario: `radar-${[10, 20, 40, 80, 160][range]}nm`, ...await shoot(page, dir, `radar-${[10, 20, 40, 80, 160][range]}nm`, e) });
                    }
                    for (const e of selected(['tews', 'vue-pilote', 'vue-tableau'])) shots.push({ scenario: 'radar', ...await shoot(page, dir, 'radar', e) });
                    save('releve-radar.json', { ...(await reading(page)), cibles: await page.evaluate(() => window.__fakePlayers.map((p) => ({ name: p.name, type: p.type, altitude: p.altitude, heading: p.heading }))) });
                }
                save('captures.json', { profil: profile, moment, carte: MAP, qualite: QUALITY, erreurs: [...new Set(errors)], shots });
                index.push({ profil: profile, moment, dossier: dir, captures: shots.length, erreurs: errors.length });
                console.log(`${profile} ${moment} : ${shots.length} captures -> ${dir}${errors.length ? ` ; erreurs : ${[...new Set(errors)].slice(0, 3).join(' | ')}` : ''}`);
            } finally {
                await browser.close();
            }
        }
    }
} finally {
    server.close();
}
writeFileSync(resolve(OUT, 'index.json'), JSON.stringify(index, null, 1));
