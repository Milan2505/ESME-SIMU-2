// Banc commun des images en vol (03/12/2026, images figées du F-15 sur iPhone ; 04/12/2026, première minute de vol) :
// partie lancée par les vrais boutons (carte, aérodrome, hangar, appareil, départ), vol en TEMPS RÉEL (pas de
// setTimeScale : les durées d'image doivent être celles d'un joueur ; attentes en temps simulé, qui avance alors comme
// l'horloge), vue extérieure, passage par la cabine et retour, retour au hangar par le bouton du vol ; sonde des images
// (sonde-images.js) relevée d'un bout à l'autre. Une page par carte : les appareils se suivent par le hangar.
// Utilisé par tests/e2e/images-vol.spec.js.
import { LOADING, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';
import { frameProbeInit, longFrames, slowCallsIn, visibleFrames } from './sonde-images.js';
import { iphoneInit, IPHONE_UA } from './webkit-iphone.js';

export { frameProbeInit, longFrames, visibleFrames };

// Profil iPhone (réglages d'iPhone 13 à l'horizontale : user agent d'iOS, écran tactile, 844 × 390 en densité 3) : Device.js
// reconnaît un iPhone (memoryLimited, memoryLimitedPhone) dans Chromium comme dans WebKit (maxTouchPoints ramené à 5 par
// iphoneInit), le jeu prend les réglages de l'iPhone (comme tools/scintillement.mjs --iphone)
export const IPHONE_CONTEXT = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: IPHONE_UA };

// Page sans réseau (serveur local seulement), sonde des images posée avant les scripts du jeu ; iphone : banc iPhone
// (webkit-iphone.js : maxTouchPoints, Web Audio factice sous WebKit) posé aussi
export async function probePage(context, { parallel = true, iphone = false } = {}) {
    if (iphone) await context.addInitScript(iphoneInit);
    await context.addInitScript(frameProbeInit, { parallel });
    const page = await context.newPage();
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    return page;
}

const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
const mark = (page, name) => page.evaluate((n) => window.__images.mark(n), name);

// Préréglage que le jeu choisirait pour ce joueur (QualityAuto.pickPreset : carte graphique annoncée par WebGL, téléphone,
// tablette), lu sur une page vide du site (le mode test, lui, impose « Bas » sans ?qualite=) ; rend { preset, renderer }
export async function playerPreset(page) {
    await page.goto('/__page-vide');   // (404 : seule l'origine du site compte, pour importer ses modules)
    return page.evaluate(async () => {
        const { pickPreset } = await import('/js/QualityAuto.js');
        const { isPhone, isTablet } = await import('/js/Device.js');
        const gl = document.createElement('canvas').getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        const renderer = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '') : '';
        return { renderer, preset: pickPreset({ renderer, phone: isPhone(), tablet: isTablet(), memoryGB: navigator.deviceMemory }) };
    });
}

// Pilote de test dans la page, à chaque pas de physique (crochet beforeTick ; l'ancien crochet est appelé d'abord et
// remis en place par stopPilot) : avions, plein gaz, rotation à la vitesse de décollage, montée douce ailes à plat, puis
// virage (le décor défile : relief, ville, porte-avions) ; R44 : collectif levé, montée, cyclique un peu en avant
function startPilot(page, aircraft) {
    return page.evaluate((type) => {
        const sim = window.__sim, controls = sim.controls, before = controls.beforeTick;
        window.__piloteAvant = before;
        const clamp = (v, m) => Math.max(-m, Math.min(m, v));
        let t = 0;
        controls.beforeTick = (dt) => {
            before?.(dt);
            t += dt;
            const st = sim.state;
            if (type === 'r44') {
                sim.setThrottle(st.altitude - sim.heightAt(st.position.x, st.position.z) < 120 ? 0.68 : 0.55);
                sim.setInput({ roll: clamp(-st.roll * 1.5, 0.3), pitch: t > 8 ? -0.12 : 0 });
                return;
            }
            sim.setThrottle(1);
            const bank = t > 30 ? 0.45 : 0;   // (rad : virage après 30 s de vol)
            const pitch = st.onGround ? (st.speed > (type === 'f15' ? 75 : 30) ? 0.6 : 0) : clamp(0.15 - (st.verticalSpeed - 12) * 0.03, 0.5);
            sim.setInput({ roll: clamp((bank - st.roll) * 2, 0.6), pitch });
        };
    }, aircraft);
}
function stopPilot(page) {
    return page.evaluate(() => {
        window.__sim.controls.beforeTick = window.__piloteAvant ?? null;
        window.__sim.setInput({ roll: 0, pitch: 0 });
    });
}

// F-15 à haute vitesse (rapport v590 : Radeon RX 6900 XT, Ultra, Provence, image de 193 ms en cabine à 583 kt) : départ
// en vol, postcombustion à fond (allumée en vol), palier à `altitude` m, virage vers le centre de la carte (x, z) pour rester
// sur le relief ; vue extérieure jusqu'à `speedKt` kt indiqués (ou `maxWait` s), puis cabine, dehors, cabine, dehors
export function highSpeedScenario({ speedKt = 580, altitude = 1700, centre = { x: 5000, z: 0 }, maxWait = 150 } = {}) {
    return async (page, { log }) => {
        await page.evaluate(({ altitude, centre }) => {
            const sim = window.__sim, controls = sim.controls, before = controls.beforeTick;
            window.__piloteAvant = before;
            const clamp = (v, m) => Math.max(-m, Math.min(m, v));
            let integral = 0;
            controls.beforeTick = (dt) => {
                before?.(dt);
                const st = sim.state, p = st.position;
                sim.setThrottle(1);   // (postcombustion à fond)
                // cap vers le centre de la carte (cap h : x = sin h, z = -cos h), inclinaison au plus 50°
                const want = Math.atan2(centre.x - p.x, -(centre.z - p.z)) * 180 / Math.PI;
                const error = ((want - st.heading + 540) % 360) - 180;
                const bank = clamp(error * Math.PI / 180, 50 * Math.PI / 180);
                const vs = clamp((altitude - st.altitude) * 0.1, 20);
                integral = clamp(integral + (vs - st.verticalSpeed) * dt * 0.004, 0.3);
                sim.setInput({ roll: clamp((bank - st.roll) * 2, 0.6), pitch: clamp((vs - st.verticalSpeed) * 0.02 + integral, 0.5) });
            };
        }, { altitude, centre });
        const knots = () => page.evaluate(() => window.__sim.state.indicatedSpeed / 0.514444);
        const start = await page.evaluate(() => window.__sim.simTime);
        let kt = await knots();
        while (kt < speedKt && await page.evaluate(() => window.__sim.simTime) - start < maxWait) {
            await waitSimSeconds(page, 1);
            kt = await knots();
        }
        const st = await page.evaluate(() => { const s = window.__sim.state; return { alt: Math.round(s.altitude), mach: s.mach.toFixed(2), ab: window.esmeDebug?.jetSystems?.afterburner }; });
        log(`haute vitesse : ${Math.round(kt)} kt indiqués, Mach ${st.mach}, ${st.alt} m, postcombustion ${st.ab?.toFixed?.(2)}, après ${Math.round(await page.evaluate(() => window.__sim.simTime) - start)} s`);
        for (const [name, seconds] of [['cabine', 15], ['exterieure', 8], ['cabine', 10], ['exterieure', 5]]) {
            await page.evaluate((n) => { window.__images.mark(n); window.esmeDebug.toggleView(); }, name);
            await waitSimSeconds(page, seconds);
        }
        log(`haute vitesse : fin à ${Math.round(await knots())} kt`);
    };
}

// Page ouverte sur `map` (mode test, préréglage `preset`), menus jusqu'au hangar par les vrais boutons ; rend l'instant du
// choix de la carte (début du relevé du premier vol : chargement de la carte et arrivée au hangar compris)
export async function openMap(page, { map, preset, log = () => {} }) {
    await page.goto(`/?test=1&carte=${map}${preset ? `&qualite=${preset}` : ''}`);
    await waitStarted(page);
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    await mark(page, 'menu');
    log(`${map} : menu prêt (${await page.evaluate(() => window.__sim.preset)})`);
    await click(page, '#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click(page, `#carte-liste button[data-carte="${map}"]`);
    const since = await page.evaluate(() => { window.__images.mark('carte'); return performance.now(); });
    await click(page, '#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await mark(page, 'aerodrome');
    await click(page, '#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    return since;
}

// Depuis le hangar : `aircraft` choisi, départ (premier de la liste), `seconds` s de vol en temps réel (moitié en vue
// extérieure, un quart en cabine, le dernier quart de nouveau dehors), retour au hangar. Rend le relevé brut : images
// depuis l'arrivée au hangar, repères, appels lents nommés, anomalies du diagnostic et à-coups notés par le jeu pendant
// le vol (anomalies : notées pendant le vol, ou plus tôt et revenues pendant le vol, comptées dans fois ; dansLeVol :
// première fois pendant ce vol, ses valeurs sont alors celles de ce vol), état de fin de vol. since : début du relevé (instant rendu par openMap ; sans : l'arrivée au hangar) ; cpu :
// session CDP de Chromium (context.newCDPSession) : profil du processeur échantillonné toutes les 0,5 ms pendant le
// relevé (fonctions qui ont rempli chaque image longue, ramasse-miettes compris : cpuByFunction)
// spawn : bouton du départ (sélecteur ; le premier de la liste par défaut) ; scenario(page, { log }) : vol fait entre le
// début et la fin du relevé, à la place du vol ci-dessus (highSpeedScenario : F-15 en postcombustion à haute vitesse)
export async function flyFromHangar(page, { aircraft, seconds = 60, since = null, cpu = null, log = () => {}, spawn = '#depart-liste button', scenario = null }) {
    const hangarAt = await page.evaluate(() => { window.__images.mark('hangar'); return performance.now(); });
    const t0 = since ?? hangarAt;
    if (cpu) await startCpu(page, cpu);
    if (await page.evaluate(() => window.__sim.aircraftType) !== aircraft) {
        await click(page, `#hangar-avions [data-avion="${aircraft}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), aircraft, { timeout: LOADING, polling: 250 });
    }
    await mark(page, 'appareil');
    await click(page, '#hangar-partir');
    await waitPhase(page, 'depart');
    await mark(page, 'depart');
    await click(page, spawn);
    await waitPhase(page, 'vol');
    const flightStart = await page.evaluate(() => { window.__images.mark('vol'); return performance.now(); });
    log(`${aircraft} en vol`);
    if (scenario) await scenario(page, { log });
    else {
        await startPilot(page, aircraft);
        // (temps simulé : en temps réel, il avance comme l'horloge, 0,1 s au plus par image ; voir sim-time.js)
        await waitSimSeconds(page, seconds / 2);
        await page.evaluate(() => { window.__images.mark('cabine'); window.esmeDebug.toggleView(); });
        await waitSimSeconds(page, seconds / 4);
        await page.evaluate(() => { window.__images.mark('exterieure'); window.esmeDebug.toggleView(); });
        await waitSimSeconds(page, seconds / 4);
    }
    await mark(page, 'fin');
    const profile = cpu ? await stopCpu(cpu) : null;
    await stopPilot(page);
    const raw = await collectRaw(page, { t0, flightStart });
    raw.cpu = profile ? cpuSamples(profile) : null;
    await click(page, '#retour-hangar');
    await waitPhase(page, 'hangar');
    return raw;
}

// Relevé brut de la sonde depuis t0 : images, repères, appels lents nommés, clés des programmes, anomalies du diagnostic et
// à-coups notés pendant le vol commencé à flightStart, état de fin, préréglage, carte graphique (utilisé aussi par
// tools/mesure-f15-cabine.mjs)
export function collectRaw(page, { t0, flightStart }) {
    return page.evaluate(({ t0, flightStart }) => {
        const probe = window.__images;
        const lents = probe.lents.filter((c) => c.t !== null && c.t >= t0);
        const names = probe.nommer(lents.map((c) => c.ref));
        lents.forEach((c, i) => { c.nom = names[i]; });
        // (programmes compilés au premier usage, plus de 20 ms : leur clé de cache et ce qui la distingue d'un programme déjà fait)
        const cles = probe.cles(lents.filter((c) => c.ms > 20 && /programmes|premier-dessin/.test(c.cat)).map((c) => c.ref));
        for (const k of cles) k.objet = names[lents.findIndex((c) => c.ref === k.ref)];
        const gl = window.esmeDebug.renderer.getContext();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return {
            t0, flightStart, cles, marks: probe.marks.filter((m) => m.t >= t0), frames: probe.frames.filter((f) => f.t >= t0), lents,
            anomalies: window.__sim.anomalies.entries.filter((e) => e.derniere * 1000 >= flightStart)
                .map(({ type, valeurs, fois, t, derniere }) => ({ type, valeurs, fois, t, derniere, dansLeVol: t * 1000 >= flightStart })),
            aCoups: window.esmeFreezes().aCoups.filter((a) => a.at * 1000 >= t0 - 1000),
            tachesLongues: window.esmeFreezes().tachesLongues.filter((a) => a.at * 1000 >= t0 - 1000),
            state: { crashed: window.__sim.state.crashed, onGround: window.__sim.state.onGround, altitude: Math.round(window.__sim.state.altitude) },
            preset: window.__sim.preset, parallel: Boolean(gl.getExtension('KHR_parallel_shader_compile')),
            renderer: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ''),
            programs: window.esmeDebug.renderer.info.programs.length,
        };
    }, { t0, flightStart });
}

// Profil du processeur (Chromium, CDP) : échantillons toutes les 0,5 ms ; un repère (fonction __repereProfil, 3 ms de
// calcul au début du profil) cale l'horloge du profil sur performance.now() de la page
export async function startCpu(page, cpu) {
    await cpu.send('Profiler.enable');
    await cpu.send('Profiler.setSamplingInterval', { interval: 500 });
    await cpu.send('Profiler.start');
    cpu.repere = await page.evaluate(() => {
        // eslint-disable-next-line no-unused-vars
        const __repereProfil = () => { const t = performance.now(); let x = 0; while (performance.now() - t < 3) x++; return t; };
        return __repereProfil();
    });
}
export async function stopCpu(cpu) {
    const { profile } = await cpu.send('Profiler.stop');
    await cpu.send('Profiler.disable');
    profile.repere = cpu.repere;
    return profile;
}
// Profil -> échantillons { t (ms, horloge de la page), f (fonction : nom fichier:ligne, ou (garbage collector), (program),
// (idle)) }, en tableaux compacts
export function cpuSamples(profile) {
    const label = new Map();
    for (const n of profile.nodes) {
        const c = n.callFrame;
        const file = c.url ? c.url.split('/').pop().split('?')[0] : '';
        label.set(n.id, file ? `${c.functionName || '(anonyme)'} ${file}:${c.lineNumber + 1}` : c.functionName || '(?)');
    }
    const times = [], fns = [], names = [], index = new Map();
    let t = profile.startTime, mark = null;
    profile.samples.forEach((id, i) => {
        t += profile.timeDeltas[i];
        const name = label.get(id);
        if (mark === null && name.startsWith('__repereProfil')) mark = t / 1000;
        if (!index.has(name)) { index.set(name, names.length); names.push(name); }
        times.push(t / 1000);
        fns.push(index.get(name));
    });
    const offset = mark === null ? 0 : profile.repere - mark;
    return { t: times.map((x) => Math.round((x + offset) * 10) / 10), f: fns, names, cale: mark !== null };
}

// Temps du processeur par fonction (ms, temps propre) entre debut et fin (horloge de la page), les `n` premières
export function cpuByFunction(cpu, debut, fin, n = 6) {
    if (!cpu) return null;
    const total = new Map();
    for (let i = 1; i < cpu.t.length; i++) {
        if (cpu.t[i] <= debut || cpu.t[i] > fin) continue;
        const name = cpu.names[cpu.f[i]];
        total.set(name, (total.get(name) ?? 0) + cpu.t[i] - cpu.t[i - 1]);
    }
    return [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([f, ms]) => `${f} ${Math.round(ms)}`);
}

// Repère en cours à l'instant t (nom du dernier repère posé avant)
export function stageAt(marks, t) {
    let name = '';
    for (const m of marks) if (m.t <= t) name = m.nom;
    return name;
}

// Appels lents d'une image longue, regroupés par objet (programme, texture) : les `n` plus coûteux
function topCalls(lents, frame, n = 6) {
    const groups = new Map();
    for (const c of slowCallsIn(lents, frame)) {
        const key = `${c.cat} ${c.nom ?? c.info}`;
        const g = groups.get(key) ?? { cat: c.cat, objet: c.nom ?? c.info, appels: 0, ms: 0 };
        g.appels++;
        g.ms = Math.round((g.ms + c.ms) * 10) / 10;
        groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => b.ms - a.ms).slice(0, n);
}

// Relevé brut (flyFromHangar) -> mesures de la première minute de vol (images vues par le joueur : intervalle entre deux
// images dessinées) : pire image, nombre au-delà de 50 et de 100 ms, chaque image de plus de 50 ms avec sa cause (sorte de
// travail, appels lents nommés, phase, vue, instant depuis le début du vol), entrée en vol (première image du vol),
// trou le plus long du hangar au vol, anomalies du diagnostic
export function analyse(raw) {
    const { frames, marks, lents, flightStart } = raw;
    const departAt = marks.find((m) => m.nom === 'depart')?.t ?? flightStart;
    const endAt = marks.find((m) => m.nom === 'fin')?.t ?? Infinity;
    const firstFlight = frames.find((f) => f.t >= departAt && f.phase === 'vol');
    const visible = visibleFrames(frames);
    const at = (f) => (firstFlight ? Math.round((f.t - firstFlight.t) / 100) / 10 : null);
    const describe = (f) => ({
        ms: f.ms, vol: at(f), etape: stageAt(marks, f.debut), phase: f.phase, vue: f.vue, cause: f.cause, sautees: f.sautees,
        travail: f.travail, gl: f.gl, programmesNeufs: f.programmesNeufs, taille: f.taille, appels: topCalls(lents, f), cpu: cpuByFunction(raw.cpu, f.debut, f.t),
    });
    const inFlight = firstFlight ? visible.filter((f) => f.debut >= firstFlight.t && f.t <= endAt) : [];
    const entry = firstFlight ? visible.find((f) => f.t === firstFlight.t) ?? null : null;
    const beforeFlight = visible.filter((f) => !firstFlight || f.t <= firstFlight.t);
    const worstBefore = beforeFlight.reduce((w, f) => (f.ms > (w?.ms ?? 0) ? f : w), null);
    const rafInFlight = firstFlight ? frames.filter((f) => f.t > firstFlight.t && f.t <= endAt) : [];
    // (programmes dessinés pour la première fois pendant la minute de vol : instant depuis le début du vol et nombre ;
    // compilés ou non avant, leur premier usage coûte : jugé sans la durée des images, d'où le critère du profil WebKit)
    const newPrograms = rafInFlight.filter((f) => f.programmesNeufs).map((f) => ({
        vol: at(f), n: f.programmesNeufs, vue: f.vue,
        // (premiers dessins faits pendant cette image : appels de son rappel, instant de l'image)
        objets: lents.filter((c) => !c.hors && c.t === f.t && c.cat === 'premier-dessin').map((c) => c.nom ?? c.info),
    }));
    return {
        avion: frames.find((f) => f.phase === 'vol')?.avion ?? null,
        preset: raw.preset, renderer: raw.renderer, parallel: raw.parallel, programmes: raw.programs, etatFin: raw.state,
        images: inFlight.length, secondes: firstFlight ? Math.round((endAt - firstFlight.t) / 100) / 10 : 0,
        pire: Math.max(0, ...inFlight.map((f) => f.ms)),
        plus50: inFlight.filter((f) => f.ms > 50).length,
        plus100: inFlight.filter((f) => f.ms > 100).length,
        pireRaf: Math.max(0, ...rafInFlight.map((f) => f.ms)),
        programmesEnVol: newPrograms,
        longues: inFlight.filter((f) => f.ms > 50).map(describe),
        entree: entry ? describe(entry) : null,
        hangar: worstBefore ? describe(worstBefore) : null,
        hangarLongues: beforeFlight.filter((f) => f.ms > 100).map(describe),
        // (changements de taille de l'image rendue pendant le vol, résolution automatique : instant depuis le début du vol)
        tailles: inFlight.filter((f, i) => i > 0 && f.taille !== inFlight[i - 1].taille).map((f) => ({ vol: at(f), taille: f.taille })),
        anomalies: raw.anomalies, cles: raw.cles ?? [],
        aCoups: raw.aCoups, tachesLongues: raw.tachesLongues,
    };
}

// Ligne de résumé d'une image longue
export function describeLong(l) {
    const calls = l.appels.map((c) => `${c.cat} ${c.objet} ${c.appels}× ${Math.round(c.ms)} ms`).join(' ; ');
    const gl = Object.entries(l.gl).filter(([, ms]) => ms >= 5).map(([k, ms]) => `${k} ${Math.round(ms)}`).join(', ');
    const cpu = l.cpu ? ` ; processeur : ${l.cpu.join(', ')}` : '';
    return `${Math.round(l.ms)} ms [${l.vol !== null ? `vol +${l.vol} s` : l.etape}, ${l.phase}, ${l.vue}, ${l.cause}${l.taille ? `, ${l.taille}` : ''}] travail ${Math.round(l.travail)} ms`
        + `${l.sautees ? `, ${l.sautees} image(s) sans dessin` : ''} ; ${gl}${calls ? ` ; ${calls}` : ''}${cpu}`;
}
