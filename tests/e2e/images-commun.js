// Banc commun des images en vol (03/12/2026, images figées du F-15 sur iPhone) : partie lancée par les vrais boutons
// (carte, aérodrome, hangar, appareil, départ), vol en TEMPS RÉEL (pas de setTimeScale : les durées d'image doivent être
// celles d'un joueur), vue extérieure, passage par la cabine et retour ; sonde des images (sonde-images.js) relevée
// étape par étape. Utilisé par tests/e2e/images-iphone.spec.js et tools/mesure-images-vol.mjs.
import { LOADING, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';
import { frameProbeInit, longFrames } from './sonde-images.js';

export { frameProbeInit, longFrames };

// Page sans réseau (serveur local seulement), sonde des images posée avant les scripts du jeu
export async function probePage(context, { parallel = true } = {}) {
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

// Pilote de test dans la page, à chaque pas de physique (crochet beforeTick) : F-15 et avions, plein gaz, rotation à la
// vitesse de décollage, montée douce ailes à plat, puis virage (le décor défile : relief, ville, porte-avions) ; R44 :
// collectif levé, montée, cyclique un peu en avant
function startPilot(page, aircraft) {
    return page.evaluate((type) => {
        const sim = window.__sim, controls = sim.controls, before = controls.beforeTick;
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

// Partie de `aircraft` sur `map` : page ouverte sur la carte, menus, hangar, appareil choisi, départ, `seconds` s de vol en
// temps réel (moitié en vue extérieure, un quart en cabine, le dernier quart de nouveau dehors). Rend le relevé :
// { marks, frames } (images depuis l'ouverture du hangar) et les à-coups notés par le jeu (esmeFreezes)
export async function flyCombination(page, { map, aircraft, seconds = 60, log = () => {} }) {
    await page.goto(`/?test=1&carte=${map}`);
    await waitStarted(page);
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    await mark(page, 'menu');
    log('menu prêt');
    await click(page, '#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click(page, `#carte-liste button[data-carte="${map}"]`);
    await mark(page, 'carte');
    await click(page, '#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await mark(page, 'aerodrome');
    await click(page, '#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await mark(page, 'hangar');
    log('hangar');
    if (await page.evaluate(() => window.__sim.aircraftType) !== aircraft) {
        await click(page, `#hangar-avions [data-avion="${aircraft}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), aircraft, { timeout: LOADING, polling: 250 });
    }
    await mark(page, 'appareil');
    log(`${aircraft} au hangar`);
    await click(page, '#hangar-partir');
    await waitPhase(page, 'depart');
    await mark(page, 'depart');
    await click(page, '#depart-liste button');
    await waitPhase(page, 'vol');
    const flightStart = await page.evaluate(() => { window.__images.mark('vol'); return performance.now(); });
    log('en vol');
    await startPilot(page, aircraft);
    // (temps simulé : en temps réel, il avance comme l'horloge, 0,1 s au plus par image ; voir sim-time.js)
    await waitSimSeconds(page, seconds / 2);
    await page.evaluate(() => { window.__images.mark('cabine'); window.esmeDebug.toggleView(); });
    await waitSimSeconds(page, seconds / 4);
    await page.evaluate(() => { window.__images.mark('exterieure'); window.esmeDebug.toggleView(); });
    await waitSimSeconds(page, seconds / 4);
    return page.evaluate((t0) => ({
        flightStart: t0, marks: window.__images.marks.slice(), frames: window.__images.frames.filter((f) => f.t >= window.__images.marks.find((m) => m.nom === 'hangar').t),
        freezes: window.esmeFreezes().aCoups, state: window.__sim.state, parallel: window.__images.parallel,
        extensions: (() => { const gl = window.esmeDebug.renderer.getContext(); return { parallel: Boolean(gl.getExtension('KHR_parallel_shader_compile')), renderer: gl.getParameter(gl.RENDERER) }; })(),
        programs: window.esmeDebug.renderer.info.programs.length,
    }), flightStart);
}

// Repère en cours à l'instant t (nom du dernier repère posé avant)
export function stageAt(marks, t) {
    let name = '';
    for (const m of marks) if (m.t <= t) name = m.nom;
    return name;
}

// Ligne de résumé d'une image longue
export function describe(frame, marks, flightStart) {
    const gl = Object.entries({ ...frame.avant }).map(([k, v]) => `avant ${k} ${v.n}× ${Math.round(v.ms)} ms`)
        .concat(Object.entries(frame.pendant ?? {}).map(([k, v]) => `${k} ${v.n}× ${Math.round(v.ms)} ms`));
    const at = frame.t >= flightStart ? `vol +${((frame.t - flightStart) / 1000).toFixed(1)} s` : `${stageAt(marks, frame.t)}`;
    return `${Math.round(frame.ms)} ms [${at}, ${frame.phase}, ${frame.vue}, ${frame.cause}] travail ${Math.round(frame.travail)} ms, programmes neufs ${frame.programmesNeufs ?? 0} ; ${gl.join(', ')}`;
}
