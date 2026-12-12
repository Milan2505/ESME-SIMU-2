// Changement d'appareil au hangar (11/12/2026, rapport du joueur : « chargement des avions dans le hangar très lent et il
// rentre parfois dans le sol »). Mesure, dans le vrai simulateur sur la vraie carte graphique, chaque changement d'appareil
// fait par les vrais boutons du hangar : durée totale du clic jusqu'aux boutons réactivés, découpage par étape, plus longue
// image, plus long écran figé (aucun dessin), et à chaque image dessinée : appareil visible, hauteur de son point le plus
// bas au-dessus du sol du hangar (enfoncement : sous le sol).
//
// Scénario : Chromium AVEC fenêtre, carte graphique (mesure-commun.mjs open() : verrou commun de la carte graphique),
// images au rythme de l'écran (MESURE_VSYNC=1), JOUEUR ORDINAIRE (pas de ?test=1 : préréglage choisi par le jeu,
// multijoueur hors ligne faute de réseau, arbres EZ-Tree servis en local), profil neuf par carte (caches froids : premier
// chargement du F-15 et du R44 vrai). Vrais boutons : Vol libre, carte, Continuer, premier aérodrome, hangar ; puis au
// hangar, dans l'ordre : c172 -> f15 (premier chargement), f15 -> r44 (premier chargement), r44 -> c172, c172 -> f15 (déjà
// chargé), f15 -> c172, c172 -> r44 (déjà chargé), r44 -> f15. --pause s entre deux changements (le joueur regarde).
// Poste libre exigé avant chaque carte (tests/e2e/poste-libre.js) et relevé pendant : carte marquée « POSTE PARTAGÉ »
// sinon (durées non valables ; hauteurs et enfoncements, géométriques, restent justes).
//
// Découpage sans modifier le jeu : les modules simulator.js, js/sim/WorldLoading.js et js/sim/SpawnChoice.js sont servis
// à la page avec des repères ajoutés au vol (page.route : texte du fichier + appels à globalThis.__hm(nom, détail) aux
// étapes ; chaque remplacement doit trouver son texte exactement une fois, sinon le banc s'arrête : le code a changé, le
// banc est à remettre à jour). Rien d'autre ne change dans le code servi. Repères :
//   clic -> setType-debut -> (jet-telecharge | heli-telecharge : fichiers lus, modèle pas encore construit) -> setup-fin
//   -> visible (nouvel appareil montré, AVANT sa préparation) -> setType-fin -> pa-debut -> pa-prepareForDisplay
//   (compileAsync lancé, textures envoyées) -> pa-compilation (programmes prêts) -> pa-premier-usage -> drawOnce de
//   l'appareil -> drawOnce de la scène -> pa-nuit-fin (variantes de nuit) -> bouclier-fin -> openHangar -> boutons-reactives.
//   Depuis le 12/12/2026 : pose (appareil posé au sol juste après setType-fin) ; variantes de nuit en tâche de fond après
//   openHangar (nuit-fond-debut -> nuit-fond-fin : le départ les attend) ; le relevé d'un changement va jusqu'à leur fin
//   (+ 1,5 s), « départ » = clic -> boutons réactivés et variantes de nuit finies (comparable à l'ancien total).
//   drawOnce : durée de chaque appel (prepareHidden du F-15 et du R44, lancé en arrière-plan par setupJet / setupHeli,
//   compris). Téléchargements : Resource Timing de la page (serveur local : la durée n'est pas celle d'un joueur en ligne,
//   les octets oui).
// Images : requestAnimationFrame (intervalle = durée de l'image) ; dessins : graphics.render enrobé (au hangar, le dessin
// est suspendu jusqu'à 8 s pendant une compilation, js/sim/Warmup.js checkNewShaders : écran figé) ; à chaque dessin,
// avant lui : matrices de l'avion recalculées, point le plus bas des maillages visibles de l'appareil visible (boîtes
// englobantes des géométries passées dans le repère du monde ; exact pour un avion à plat, tourné en cap seulement),
// position de l'avion. Sol du hangar : lancer de rayon vertical au point de présentation (hangars[0].spot), premier
// maillage touché hors de l'avion (le sol intérieur, 5 cm au-dessus du terrain : js/Airport.js).
//
//   node tools/mesure-hangar.mjs [--cartes=campagne,provence] [--menu=10] [--pause=3] [--copie=dossier] [--sans-vsync]
//
// Sortie : mesures/hangar/<date>.json (relevé complet : repères, images, dessins) et tableau sur la console.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { otherBenches, waitFreeStation, watchBenches } from '../tests/e2e/poste-libre.js';

const args = process.argv.slice(2);
const option = (name, fallback = undefined) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
if (!args.includes('--sans-vsync')) process.env.MESURE_VSYNC ??= '1';   // (lu par mesure-commun.mjs à son chargement)
const { ROOT, open, serve, gamePage, waitLoaded } = await import('./mesure-commun.mjs');

const COPY = resolve(option('copie') ?? ROOT);
const MAPS = option('cartes', 'campagne,provence').split(',').filter(Boolean);
const MENU = Number(option('menu', 10));
const PAUSE = Number(option('pause', 3));
const AFTER = 1500;   // ms relevés après la réactivation des boutons (appareil posé par openHangar, travail de fond)
const SINK = 0.01;    // m : en dessous, enfoncé ; au-dessus de +SINK, en l'air
const SEQUENCE = [['c172', 'f15'], ['f15', 'r44'], ['r44', 'c172'], ['c172', 'f15'], ['f15', 'c172'], ['c172', 'r44'], ['r44', 'f15']];

// Repères ajoutés aux modules servis : [fichier, [[texte cherché, texte mis à la place], …]]
const M = (name, detail = 'undefined') => `globalThis.__hm?.(${JSON.stringify(name)}, ${detail});`;
const PATCHES = {
    '/simulator.js': [
        ["    type = type === 'f15' || type === 'r44' ? type : 'c172';\n",
            `    type = type === 'f15' || type === 'r44' ? type : 'c172';\n    ${M('setType-debut', 'type')}\n`],
        ["    if (type === 'r44') await setupHeli();\n    if (request !== setAircraftType.requests) return;\n",
            `    if (type === 'r44') await setupHeli();\n    ${M('setup-fin', 'type')}\n    if (request !== setAircraftType.requests) return;\n`],
        ['    heliFrame.visible = heli;\n', `    heliFrame.visible = heli;\n    ${M('visible', 'type')}\n`],
        ["    document.dispatchEvent(new CustomEvent('aircraft-change', { detail: type }));\n}\n",
            `    document.dispatchEvent(new CustomEvent('aircraft-change', { detail: type }));\n    ${M('setType-fin', 'type')}\n}\n`],
        ['    jetLoading ??= Promise.all([loadF15(), jetCockpit.load()]).then(async ([{ model }]) => {\n',
            `    jetLoading ??= Promise.all([loadF15(), jetCockpit.load()]).then(async ([{ model }]) => {\n        ${M('jet-telecharge')}\n`],
        ['    heliLoading ??= heliCockpit.load().then(() => {\n', `    heliLoading ??= heliCockpit.load().then(() => {\n        ${M('heli-telecharge')}\n`],
        ["cockpit.group], 8000, { night });\n    await worldLoading.prepareHidden(combat.shieldMesh);\n}\n",
            `cockpit.group], 8000, { night });\n    ${M('prepare-fin')}\n    await worldLoading.prepareHidden(combat.shieldMesh);\n    ${M('bouclier-fin')}\n}\n`],
    ],
    '/js/sim/WorldLoading.js': [
        ['    async function prepareAircraft(roots, maxWait = 8000, { night = true } = {}) {\n        const start = performance.now();\n',
            `    async function prepareAircraft(roots, maxWait = 8000, { night = true } = {}) {\n        const start = performance.now();\n        ${M('pa-debut', 'roots')}\n`],
        ['        await Promise.all(roots.map((root) => prepareForDisplay(root).catch(() => {})));\n',
            `        await Promise.all(roots.map((root) => prepareForDisplay(root).catch(() => {})));\n        ${M('pa-prepareForDisplay')}\n`],
        ['        while ([...programs].some((program) => !program.isReady()) && performance.now() - start < maxWait) {\n            await new Promise((resolve) => setTimeout(resolve, 10));\n        }\n',
            '        while ([...programs].some((program) => !program.isReady()) && performance.now() - start < maxWait) {\n            await new Promise((resolve) => setTimeout(resolve, 10));\n        }\n'
            + `        ${M('pa-compilation', '{ programmes: programs.size, pasPrets: [...programs].filter((p) => !p.isReady()).length }')}\n`],
        ['            usedPrograms.add(program);\n        }\n        // (premier dessin de chaque programme',
            `            usedPrograms.add(program);\n        }\n        ${M('pa-premier-usage')}\n        // (premier dessin de chaque programme`],
        ['        await frameBudget.nextSlice();\n        drawOnce(roots, { hidden: true });\n',
            `        await frameBudget.nextSlice();\n        ${M('pa-drawOnce-avion-debut')}\n        drawOnce(roots, { hidden: true });\n        ${M('pa-drawOnce-avion-fin')}\n`],
        ['        await frameBudget.nextSlice();\n        drawOnce([S.scene], { extra: hiddenByDistance() });\n        if (night) await precompileNightLightsNow(Math.max(0, maxWait - (performance.now() - start)));\n',
            `        await frameBudget.nextSlice();\n        ${M('pa-drawOnce-scene-debut')}\n        drawOnce([S.scene], { extra: hiddenByDistance() });\n        ${M('pa-drawOnce-scene-fin')}\n`
            + `        if (night) await precompileNightLightsNow(Math.max(0, maxWait - (performance.now() - start)));\n        ${M('pa-nuit-fin')}\n`],
        // (variantes de nuit en tâche de fond après la remise des boutons, 12/12/2026 : début et fin)
        ['        nightJob = job;\n', `        nightJob = job;\n        ${M('nuit-fond-debut', 'job.type')}\n`],
        ['            .finally(() => { if (nightJob === job) nightJob = null; });\n',
            `            .finally(() => { if (nightJob === job) nightJob = null; ${M('nuit-fond-fin', 'job.type')} });\n`],
        ['    async function prepareHidden(object, attach = (fn) => fn(), { painted = false, maxWait = 8000 } = {}) {\n',
            `    async function prepareHidden(object, attach = (fn) => fn(), { painted = false, maxWait = 8000 } = {}) {\n        ${M('ph-debut', 'object')}\n`],
        ['            attach(() => drawOnce([mesh], { hidden: true, ancestors: true }));\n        }\n    }\n',
            `            attach(() => drawOnce([mesh], { hidden: true, ancestors: true }));\n        }\n        ${M('ph-fin', '[object, fresh.length]')}\n    }\n`],
        // (chaque drawOnce chronométré : la fonction d'origine renommée, enrobée)
        ['    function drawOnce(roots, {', '    function drawOnce(...a) { const t = performance.now(); try { return drawOnceOrigine(...a); } finally { globalThis.__hm?.(\'drawOnce\', a[0]?.length === 1 ? a[0][0] : a[0], performance.now() - t); } }\n    function drawOnceOrigine(roots, {'],
    ],
    '/js/sim/SpawnChoice.js': [
        ['    function openHangar() {\n', `    function openHangar() {\n        ${M('openHangar-debut')}\n`],
        ['        S.nightLightsInBackground();\n    }\n    function leaveHangar() {\n', `        ${M('openHangar-fin')}\n        S.nightLightsInBackground();\n    }\n    function leaveHangar() {\n`],
        ['                if (S.game.inHangar) placeInHangar();\n', `                if (S.game.inHangar) placeInHangar();\n                ${M('pose')}\n`],
        ['            if (type === S.aircraftType) return;\n            const label = button.textContent;\n',
            `            if (type === S.aircraftType) return;\n            ${M('clic', 'type')}\n            const label = button.textContent;\n`],
        ['                updateAircraftChoice();   // (Wardog : Cessna toujours grisé)\n',
            `                updateAircraftChoice();   // (Wardog : Cessna toujours grisé)\n                ${M('boutons-reactives')}\n`],
    ],
};
function patch(path, text) {
    for (const [from, to] of PATCHES[path]) {
        const count = text.split(from).length - 1;
        if (count !== 1) throw new Error(`mesure-hangar : repère introuvable ou ambigu dans ${path} (${count} fois) : ${JSON.stringify(from.slice(0, 80))}`);
        text = text.replace(from, () => to);
    }
    return text;
}
// (textes vérifiés avant de lancer quoi que ce soit : banc périmé = arrêt tout de suite, pas au milieu d'une mesure)
{
    const { readFileSync } = await import('node:fs');
    for (const path of Object.keys(PATCHES)) patch(path, readFileSync(resolve(COPY, `.${path}`), 'utf8'));
}

// Dans la page, avant tout script : repères, images, dessins
function pageInit() {
    performance.setResourceTimingBufferSize?.(100000);
    const marks = window.__hangarMarks = [];
    const frames = window.__hangarFrames = [];
    const draws = window.__hangarDraws = [];
    window.__hangarRec = false;
    const TYPES = ['c172', 'f15', 'r44'];
    // (extérieurs des trois appareils : airframe, jetFrame, heliFrame, ajoutés à l'avion juste après le cockpit du F-15,
    // dans cet ordre, simulator.js ; chacun porte ses deux phares. Le cockpit du Cessna porte lui aussi un projecteur
    // (lot 15) : un tri par les phares seuls décalait les appareils)
    const aircraftFrames = () => {
        const d = window.esmeDebug, ac = d?.controls?.object, i = ac?.children.indexOf(d.jetCockpit?.group) ?? -1;
        if (i < 0) return [];
        const frames = ac.children.slice(i + 1, i + 4);
        return frames.length === 3 && frames.every((f) => f.children.filter((x) => x.isSpotLight).length >= 2) ? frames : [];
    };
    const label = (o) => {
        if (Array.isArray(o)) return o.map(label);
        if (!o?.isObject3D) return o;
        const i = aircraftFrames().indexOf(o);
        if (i >= 0) return TYPES[i];
        if (o === window.esmeDebug?.scene) return 'scene';
        if (o === window.esmeDebug?.jetCockpit?.group) return 'cockpit-f15';
        return o.name || o.type;
    };
    window.__hm = (name, detail, ms) => { marks.push({ t: performance.now(), name, detail: label(detail), ms }); };
    // Point le plus bas (y monde) des maillages visibles sous root : boîte de la géométrie passée par la matrice du monde
    const lowest = (root, limit = Infinity) => {
        let min = Infinity, name = null;
        root.traverseVisible((o) => {
            if (!o.isMesh || !o.geometry) return;
            if ([o.material].flat().every((m) => !m || m.visible === false)) return;
            const g = o.geometry;
            if (!g.boundingBox) g.computeBoundingBox();
            const b = g.boundingBox;
            if (!b || b.isEmpty()) return;
            const e = o.matrixWorld.elements;
            let y = e[13] + Math.min(e[1] * b.min.x, e[1] * b.max.x) + Math.min(e[5] * b.min.y, e[5] * b.max.y) + Math.min(e[9] * b.min.z, e[9] * b.max.z);
            // (boîte d'une pièce tournée hors du cap, hélice du Cessna arrêtée en biais : 6 cm plus bas que la pièce, relevé
            // du 12/12/2026 ; boîte sous limit, les roues de la fiche moins 1 cm, et plus basse que la plus basse trouvée :
            // revue sommet par sommet)
            if (y < min && y < limit && o.geometry.attributes.position && !o.isSkinnedMesh) {
                const p = o.geometry.attributes.position;
                let exact = Infinity;
                for (let k = 0; k < p.count; k++) exact = Math.min(exact, e[1] * p.getX(k) + e[5] * p.getY(k) + e[9] * p.getZ(k) + e[13]);
                y = Math.max(y, exact);
            }
            if (y < min) { min = y; name = o.name || o.parent?.name || o.type; }
        });
        return { min: Number.isFinite(min) ? min : null, name };
    };
    const sample = () => {
        const d = window.esmeDebug, ac = d.controls.object;
        ac.updateMatrixWorld(true);
        const fr = aircraftFrames();
        if (fr.length !== 3) throw new Error('extérieurs des appareils introuvables');
        const vis = TYPES.filter((_, i) => fr[i]?.visible);
        const all = ac.visible ? lowest(ac, ac.position.y - d.controls.minAltitude - 0.01) : { min: null, name: null };
        const own = ac.visible && vis.length === 1 ? lowest(fr[TYPES.indexOf(vis[0])], ac.position.y - d.controls.minAltitude - 0.01) : { min: null, name: null };
        draws.push({ t: performance.now(), vis: vis.join('+'), ac: ac.visible, y: ac.position.y, minAll: all.min, lowAll: all.name,
            min: own.min, low: own.name, type: window.__sim?.aircraftType, minAlt: d.controls.minAltitude });
    };
    const install = () => {
        const g = window.esmeDebug?.graphics;
        if (!g || !window.esmeDebug.controls) return void setTimeout(install, 100);
        const render = g.render;
        g.render = function (...a) {
            if (window.__hangarRec) {
                try { sample(); } catch (error) { marks.push({ t: performance.now(), name: 'erreur-sonde', detail: String(error) }); }
            }
            return render.apply(this, a);
        };
    };
    install();
    const tick = (t) => {
        if (window.__hangarRec) frames.push(t);
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
const waitPhase = (page, name) => page.waitForFunction((p) => window.__sim?.phase === p, name, { timeout: 600_000, polling: 250 });
const log = (text) => console.log(`[hangar] ${text}`);

// Sol du hangar au point de présentation : rayon vertical, premier maillage touché hors de l'avion
const floorProbe = (page) => page.evaluate(async () => {
    const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
    const THREE = await import(new URL(map.three, location.href).href);
    const d = window.esmeDebug, ac = d.controls.object;
    const spot = d.airport.hangars[0].spot;
    const ground = d.controls.groundHeight(spot.x, spot.z);
    const ray = new THREE.Raycaster(new THREE.Vector3(spot.x, ground + 3, spot.z), new THREE.Vector3(0, -1, 0), 0, 10);
    ray.camera = d.camera;
    const inAircraft = (o) => { for (let p = o; p; p = p.parent) if (p === ac) return true; return false; };
    const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
    const hits = [];
    d.scene.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || inAircraft(o)) return;
        try { ray.intersectObject(o, false, hits); } catch { /* objet sans lancer de rayon */ }
    });
    hits.sort((a, b) => a.distance - b.distance);
    const list = hits.slice(0, 4).map((h) => {
        const material = [h.object.material].flat()[h.face?.materialIndex ?? 0] ?? [h.object.material].flat()[0];
        return { y: h.point.y, objet: h.object.name || h.object.type, visible: shown(h.object), couleur: material?.color?.getHexString?.() ?? null, face: material?.side };
    });
    const floor = list.find((h) => h.visible) ?? null;
    return { spot: { x: spot.x, z: spot.z }, terrain: ground, sol: floor?.y ?? ground + 0.05, touche: list };
});

// Un changement d'appareil par le vrai bouton : repères, images et dessins de la fenêtre clic -> boutons réactivés + AFTER
async function change(page, to) {
    const t0 = await page.evaluate((type) => {
        window.__hangarMarks.length = window.__hangarFrames.length = window.__hangarDraws.length = 0;
        window.__programsBefore = window.esmeDebug.renderer.info.programs.length;
        window.__hangarRec = true;
        const t = performance.now();
        document.querySelector(`#hangar-avions [data-avion="${type}"]`).click();
        return t;
    }, to);
    await page.waitForFunction(() => window.__hangarMarks.some((m) => m.name === 'boutons-reactives'), null, { timeout: 180_000, polling: 100 });
    // (variantes de nuit en tâche de fond : finies avant de passer au changement suivant, comme avant elles l'étaient avant
    // la remise des boutons)
    await page.waitForFunction(() => !window.esmeDebug.nightLights().running, null, { timeout: 180_000, polling: 50 });
    await page.waitForTimeout(AFTER);
    return page.evaluate(async (t0) => {
        window.__hangarRec = false;
        // Appareil posé (après openHangar) : point le plus bas EXACT, sommet par sommet (pièces tournées comprises : la
        // boîte d'une roue qui a tourné sur son axe descend plus bas que la roue elle-même)
        const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
        const THREE = await import(new URL(map.three, location.href).href);
        const d = window.esmeDebug, ac = d.controls.object, v = new THREE.Vector3();
        ac.updateMatrixWorld(true);
        const i = ac.children.indexOf(d.jetCockpit.group), frame = ac.children.slice(i + 1, i + 4)[['c172', 'f15', 'r44'].indexOf(window.__sim.aircraftType)];
        let exact = Infinity, exactName = null;
        frame.traverseVisible((o) => {
            if (!o.isMesh || !o.geometry?.attributes.position || [o.material].flat().every((m) => !m || m.visible === false)) return;
            const n = o.geometry.attributes.position.count;
            for (let k = 0; k < n; k++) {
                if (o.getVertexPosition) o.getVertexPosition(k, v); else v.fromBufferAttribute(o.geometry.attributes.position, k);
                v.applyMatrix4(o.matrixWorld);
                if (v.y < exact) { exact = v.y; exactName = o.name || o.parent?.name || o.type; }
            }
        });
        const resources = performance.getEntriesByType('resource').filter((e) => e.startTime >= t0 - 1 && /\/asset\//.test(e.name))
            .map((e) => ({ url: new URL(e.name).pathname, debut: e.startTime - t0, fin: e.responseEnd - t0, octets: e.encodedBodySize || e.transferSize || 0 }));
        return {
            t0, marks: window.__hangarMarks.map((m) => ({ ...m, t: m.t - t0 })), frames: window.__hangarFrames.map((t) => t - t0),
            draws: window.__hangarDraws.map((d) => ({ ...d, t: d.t - t0 })), resources,
            programmes: window.esmeDebug.renderer.info.programs.length - window.__programsBefore,
            type: window.__sim.aircraftType, minAlt: window.esmeDebug.controls.minAltitude, exact: { y: exact, piece: exactName, avion: ac.position.y },
            boutons: [...document.querySelectorAll('#hangar-panneau button')].filter((b) => b.disabled && !b.hidden).length,
        };
    }, t0);
}

const round = (v, d = 0) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
// Relevé brut d'un changement -> étapes, images, enfoncement
function analyse(raw, { floor, wheels, from, to }) {
    const at = (name, after = -Infinity) => raw.marks.find((m) => m.name === name && m.t >= after)?.t ?? null;
    const span = (a, b) => (a != null && b != null ? round(b - a) : null);
    const end = at('boutons-reactives');
    const nightEnd = at('nuit-fond-fin', end ?? -Infinity);
    const tDownloaded = at(to === 'f15' ? 'jet-telecharge' : 'heli-telecharge');
    const sync = (name) => round(raw.marks.filter((m) => m.name === name && m.t <= end).reduce((a, m) => a + (m.ms ?? 0), 0), 1);
    const draws = raw.marks.filter((m) => m.name === 'drawOnce');
    const steps = {
        total: span(0, end),
        telechargement: tDownloaded != null ? span(0, tDownloaded) : null,
        construction: span(tDownloaded ?? at('setType-debut'), at('setup-fin')),
        setType: span(at('setup-fin'), at('setType-fin')),
        prepareForDisplay: span(at('pa-debut'), at('pa-prepareForDisplay')),
        compilation: span(at('pa-prepareForDisplay'), at('pa-compilation')),
        premierUsage: span(at('pa-compilation'), at('pa-premier-usage')),
        drawOnceAvion: span(at('pa-premier-usage'), at('pa-drawOnce-avion-fin')),
        drawOnceAvionSync: span(at('pa-drawOnce-avion-debut'), at('pa-drawOnce-avion-fin')),
        drawOnceScene: span(at('pa-drawOnce-avion-fin'), at('pa-drawOnce-scene-fin')),
        drawOnceSceneSync: span(at('pa-drawOnce-scene-debut'), at('pa-drawOnce-scene-fin')),
        nuit: span(at('pa-drawOnce-scene-fin'), at('pa-nuit-fin')),
        bouclier: span(at('pa-nuit-fin'), at('bouclier-fin')),
        openHangar: span(at('openHangar-debut'), at('openHangar-fin')),
        avantPrepare: span(at('setType-fin'), at('pa-debut')),
        nuitFond: span(at('nuit-fond-debut'), nightEnd),
        depart: span(0, nightEnd ?? end),
    };
    const compil = raw.marks.find((m) => m.name === 'pa-compilation')?.detail;
    // Images (rAF) et dessins dans la fenêtre clic -> fin
    const until = Math.max(end, nightEnd ?? end) + AFTER;
    const frames = raw.frames.filter((t) => t >= 0 && t <= until);
    let worst = 0, worstAt = null;
    for (let i = 1; i < frames.length; i++) if (frames[i] - frames[i - 1] > worst) { worst = frames[i] - frames[i - 1]; worstAt = frames[i - 1]; }
    const drawn = raw.draws.filter((d) => d.t >= 0 && d.t <= until);
    let frozen = 0, frozenAt = null;
    const points = [0, ...drawn.map((d) => d.t), until];
    for (let i = 1; i < points.length; i++) if (points[i] - points[i - 1] > frozen) { frozen = points[i] - points[i - 1]; frozenAt = points[i - 1]; }
    // Hauteur du point le plus bas de l'appareil visible au-dessus du sol du hangar ; écart aux roues de sa fiche
    const heights = drawn.map((d, i) => ({ t: d.t, vis: d.vis, ac: d.ac, bas: d.min != null ? d.min - floor : null,
        roues: wheels[d.vis] != null ? d.y - floor - wheels[d.vis] : null, low: d.low, next: drawn[i + 1]?.t ?? until }));
    const sunk = heights.filter((h) => h.ac && h.bas != null && h.bas < -SINK);
    const floating = heights.filter((h) => h.ac && h.bas != null && h.bas > SINK);
    const deepest = sunk.reduce((a, h) => (!a || h.bas < a.bas ? h : a), null);
    const highest = floating.reduce((a, h) => (!a || h.bas > a.bas ? h : a), null);
    const shownFor = (list) => round(list.reduce((a, h) => a + (h.next - h.t), 0));
    const last = heights.at(-1);
    const visibleAt = at('visible');
    const bytes = raw.resources.reduce((a, r) => a + r.octets, 0);
    return {
        de: from, vers: to, ...steps, compil, programmesNeufs: raw.programmes,
        fichiers: raw.resources.length, mo: round(bytes / 1048576, 1), finTelechargement: round(Math.max(0, ...raw.resources.map((r) => r.fin))),
        images: frames.length, pireImage: round(worst), pireImageA: round(worstAt), dessins: drawn.length, ecranFige: round(frozen), ecranFigeA: round(frozenAt),
        drawOnce: { n: draws.filter((m) => m.t <= end).length, ms: sync('drawOnce'), pire: round(Math.max(0, ...draws.map((m) => m.ms ?? 0)), 1),
            parObjet: Object.entries(draws.reduce((a, m) => { const k = Array.isArray(m.detail) ? 'liste' : String(m.detail); a[k] = (a[k] ?? 0) + 1; return a; }, {})) },
        visibleA: round(visibleAt),
        dessinsNouveauAvantOpenHangar: heights.filter((h) => h.t >= (visibleAt ?? Infinity) && h.t < (at('openHangar-debut') ?? Infinity) && h.ac).length,
        enfoncementMax: deepest ? round(-deepest.bas * 100) : 0, enfonceVisible: deepest?.vis ?? null, enfonceA: round(deepest?.t),
        enfonceDuree: shownFor(sunk), enfonceDessins: sunk.length, piecePlusBasse: deepest?.low ?? null,
        enfonceRouesMax: round(-Math.min(0, ...heights.filter((h) => h.ac && h.roues != null).map((h) => h.roues)) * 100),
        enLAirMax: highest ? round(highest.bas * 100) : 0, enLAirDuree: shownFor(floating),
        finalBas: last?.bas != null ? round(last.bas * 100, 1) : null, finalVisible: last?.vis ?? null,
        finalExact: round((raw.exact.y - floor) * 100, 1), finalExactPiece: raw.exact.piece,
        boutonsGrisesApres: raw.boutons,
        erreursSonde: [...new Set(raw.marks.filter((m) => m.name === 'erreur-sonde').map((m) => m.detail))],
        arrierePlan: raw.marks.filter((m) => m.t > end && m.name !== 'drawOnce').map((m) => `${m.name}${m.detail != null ? `(${JSON.stringify(m.detail)})` : ''}@${round(m.t)}`),
    };
}

async function measureMap(map, server) {
    const browser = await open();
    let watch = null;
    try {
        await browser.context.addInitScript(pageInit);
        const page = await gamePage(browser.context);
        // Modules servis avec leurs repères (enregistrés après la route de gamePage : passent avant elle)
        await page.route((url) => Object.hasOwn(PATCHES, url.pathname) && url.hostname === 'localhost', async (route) => {
            const response = await route.fetch();
            const path = new URL(route.request().url()).pathname;
            const headers = Object.fromEntries(Object.entries(response.headers()).filter(([k]) => !/^(content-length|content-encoding|etag|last-modified)$/i.test(k)));
            await route.fulfill({ status: response.status(), body: patch(path, await response.text()), headers: { ...headers, 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' } });
        });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(`console : ${m.text()}`); });
        // Poste libre exigé (en plus du verrou de la carte graphique : un banc qui ne le prend pas, ou une vérification sans
        // navigateur, charge quand même le processeur ; durées multipliées par 2 à 25 au deuxième essai du 11/12/2026)
        const busyBefore = await waitFreeStation({ log });
        watch = watchBenches();
        await page.goto(`${server.url}?carte=${map}`);
        await page.waitForFunction(() => window.esmeStarted === true && window.__sim?.phase === 'menu', null, { timeout: 600_000, polling: 250 });
        await waitLoaded(page);
        await page.waitForTimeout(MENU * 1000);
        const info = await page.evaluate(() => ({ preset: window.__sim.preset, renderer: (() => {
            const gl = window.esmeDebug.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
            return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
        })(), pixelRatio: window.esmeDebug.renderer.getPixelRatio(), version: window.__sim.version }));
        log(`${map} : préréglage ${info.preset}, ${info.renderer}, rapport de pixels ${info.pixelRatio}, version ${info.version}`);
        await click(page, '#mp-vol-libre');
        await waitPhase(page, 'carte');
        await click(page, `#carte-liste button[data-carte="${map}"]`);
        await click(page, '#carte-continuer');
        await waitPhase(page, 'aerodrome');
        await click(page, '#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await page.waitForFunction(() => !document.querySelector('#hangar-avions button:disabled'), null, { timeout: 120_000, polling: 100 });
        await page.waitForTimeout(PAUSE * 1000);
        const floor = await floorProbe(page);
        const wheels = { c172: await page.evaluate(() => window.esmeDebug.controls.minAltitude) };
        const placed = await page.evaluate(() => window.esmeDebug.controls.object.position.y);
        log(`${map} : sol du hangar ${floor.sol.toFixed(3)} m (terrain ${floor.terrain.toFixed(3)} m ; touchés : ${floor.touche.map((h) => `${h.objet} ${h.y.toFixed(3)}${h.visible ? '' : ' caché'} #${h.couleur}`).join(', ')}) ;`
            + ` Cessna posé à ${placed.toFixed(3)} m (roues ${wheels.c172.toFixed(3)} m)`);
        const results = [];
        for (const [from, to] of SEQUENCE) {
            const current = await page.evaluate(() => window.__sim.aircraftType);
            if (current !== from) throw new Error(`appareil ${current}, attendu ${from}`);
            const raw = await change(page, to);
            wheels[raw.type] = raw.minAlt;
            const m = analyse(raw, { floor: floor.sol, wheels, from, to });
            results.push({ ...m, brut: raw });
            log(`${map} ${from} -> ${to} : ${m.total} ms ; pire image ${m.pireImage} ms (à +${m.pireImageA}) ; écran figé ${m.ecranFige} ms (à +${m.ecranFigeA}) ;`
                + ` enfoncé ${m.enfoncementMax} cm (${m.enfonceVisible ?? '-'}, ${m.enfonceDuree} ms, ${m.enfonceDessins} dessins) ; en l'air ${m.enLAirMax} cm (${m.enLAirDuree} ms) ; final ${m.finalBas} cm (exact ${m.finalExact} cm, ${m.finalExactPiece})`);
            if (m.erreursSonde.length) throw new Error(`sonde des dessins : ${m.erreursSonde.join(' | ')}`);
            await page.waitForTimeout(PAUSE * 1000);
        }
        const postePartage = [...new Set([...busyBefore, ...watch.stop(), ...otherBenches()])];
        if (postePartage.length) log(`${map} : POSTE PARTAGÉ, durées non valables : ${postePartage.join(' | ')}`);
        return { carte: map, ...info, postePartage, sol: floor, roues: wheels, erreurs: errors, changements: results };
    } finally {
        watch?.stop();
        await browser.close();
    }
}

const server = await serve(COPY);
const all = [];
try {
    for (const map of MAPS) all.push(await measureMap(map, server));
} finally {
    server.close();
}

// Tableau : une ligne par changement
const COLUMNS = [['carte', 9], ['de', 5], ['vers', 5], ['total', 7], ['telechargement', 7], ['mo', 5], ['construction', 7], ['setType', 6], ['avantPrepare', 6],
    ['prepareForDisplay', 7], ['compilation', 7], ['premierUsage', 6], ['drawOnceAvion', 7], ['drawOnceScene', 7], ['nuit', 6], ['bouclier', 6], ['openHangar', 5],
    ['nuitFond', 6], ['depart', 6], ['pireImage', 6], ['ecranFige', 6], ['enfoncementMax', 6], ['enfonceDuree', 6], ['enLAirMax', 6], ['finalBas', 6], ['finalExact', 6]];
const HEAD = { carte: 'carte', de: 'de', vers: 'vers', total: 'total', telechargement: 'téléch', mo: 'Mo', construction: 'constr', setType: 'setTyp',
    avantPrepare: 'attente', prepareForDisplay: 'prepFD', compilation: 'compil', premierUsage: '1usage', drawOnceAvion: 'dOavion', drawOnceScene: 'dOscene',
    nuit: 'nuit', bouclier: 'boucl', openHangar: 'openH', nuitFond: 'nuitFd', depart: 'départ', pireImage: 'pireIm', ecranFige: 'figé', enfoncementMax: 'enfcm', enfonceDuree: 'enfms', enLAirMax: 'airCm', finalBas: 'final', finalExact: 'exact' };
console.log('\nDurées en ms (total : clic -> boutons réactivés ; téléch : clic -> fichiers lus ; constr : modèle construit ; attente : setType-fin -> prepareAircraft ; dOavion / dOscene : tranche + drawOnce ;'
    + ' nuitFd : variantes de nuit en tâche de fond ; départ : clic -> boutons réactivés et variantes de nuit finies ;'
    + ' pireIm : plus longue image ; figé : plus long écart entre deux dessins ; enfcm / enfms : enfoncement max (cm) et durée affichée ; airCm : au-dessus du sol (cm) ; final : cm après openHangar, boîtes ; exact : sommet le plus bas)');
console.log(COLUMNS.map(([k, w]) => HEAD[k].padEnd(w)).join(' '));
for (const map of all) {
    for (const c of map.changements) console.log(COLUMNS.map(([k, w]) => String(k === 'carte' ? map.carte : c[k] ?? '-').padEnd(w)).join(' '));
}
for (const map of all) {
    console.log(`\n${map.carte} : roues ${JSON.stringify(map.roues)} ; sol ${map.sol.sol.toFixed(3)} m ; erreurs : ${map.erreurs.length ? map.erreurs.join(' | ') : 'aucune'}`);
    for (const c of map.changements) {
        console.log(`  ${c.de} -> ${c.vers} : compilation ${JSON.stringify(c.compil)}, ${c.programmesNeufs} programmes neufs ; drawOnce ${c.drawOnce.n} appels, ${c.drawOnce.ms} ms, pire ${c.drawOnce.pire} ms`
            + ` (${c.drawOnce.parObjet.map(([k, n]) => `${k}×${n}`).join(', ')}) ; sync : avion ${c.drawOnceAvionSync} ms, scène ${c.drawOnceSceneSync} ms ;`
            + ` nouvel appareil visible à +${c.visibleA} ms, ${c.dessinsNouveauAvantOpenHangar} dessins avant openHangar ; pièce la plus basse : ${c.piecePlusBasse ?? '-'} ;`
            + ` enfoncement d'après les roues de la fiche : ${c.enfonceRouesMax} cm ; ${c.images} images, ${c.dessins} dessins ; fichiers ${c.fichiers} (fin +${c.finTelechargement} ms)`
            + `${c.boutonsGrisesApres ? ` ; ${c.boutonsGrisesApres} boutons encore grisés` : ''}${c.arrierePlan.length ? ` ; après : ${c.arrierePlan.join(', ')}` : ''}`);
    }
}
const dir = resolve(ROOT, 'mesures/hangar');
mkdirSync(dir, { recursive: true });
const file = resolve(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ copie: COPY, cartes: all }, null, 1));
console.log(`\nRelevé : ${file}`);
process.exit(0);
