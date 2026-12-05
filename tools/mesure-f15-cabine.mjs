// Images du F-15 en cabine à grande vitesse sur la carte Provence (05/12/2026, rapport v590 : Radeon RX 6900 XT, Ultra,
// Provence, image de 193 ms en cabine du F-15 à 583 kt). Question : la correction H (15b228e, flammes de la
// postcombustion en un seul programme) supprime-t-elle cette image ? Le banc rejoue le cas sur la copie donnée
// (--copie=dossier : un worktree détaché d'un autre commit ; le banc et la sonde, eux, viennent de cette copie-ci : même
// relevé pour toutes les versions comparées).
//
// Scénario : Chromium AVEC fenêtre sur la vraie carte graphique (mesure-commun.mjs open(), qui prend le verrou commun de la
// carte graphique, tools/verrou-gpu.mjs ; images au rythme de l'écran, comme chez le joueur : MESURE_VSYNC=1 imposé),
// profil neuf à chaque essai (caches des programmes froids), mode test (?test=1 : pilote de test, temps simulé lisible ;
// multijoueur et arbres EZ-Tree coupés), préréglage que le jeu choisit pour ce poste (QualityAuto.pickPreset : Ultra sur
// ordinateur, celui du joueur). Partie par les vrais boutons : carte Provence, aérodrome, hangar, F-15 choisi au hangar,
// départ en vol « Sainte-Victoire » ; dès l'arrivée en vol : placeInFlight à 4 500 ft, 583 kt, cap 260 (vers Aix et LFMA,
// dans l'emprise du relief réel), vue cabine aussitôt, pilote de test au pas de la physique (ailes à plat, altitude
// tenue) ; plein gaz sec (MIL, 0,85) pendant PC_AT s, puis plein gaz (postcombustion allumée comme le ferait le joueur ;
// repère « pc » à la première image où elle dépasse 0,02, seuil d'apparition des flammes de F15Model.js) ; vue extérieure
// à VIEW_OUT s (flammes vues de dehors), fin à SECONDS s. Temps réel (×1).
// Relevé : sonde tests/e2e/sonde-images.js (durée de chaque image, travail WebGL par sorte d'appel, appels lents nommés,
// programmes dessinés pour la première fois), banc tests/e2e/images-commun.js (analyse : pire image de la minute de vol,
// images > 50 et > 100 ms avec leur cause, anomalies du diagnostic) ; --cpu : profil du processeur (CDP, 0,5 ms).
// Poste libre exigé avant chaque essai (tests/e2e/poste-libre.js, en plus du verrou) et relevé pendant ; essai marqué
// « poste partagé » sinon.
//
//   node tools/mesure-f15-cabine.mjs --copie=C:/…/copie --nom=d40d305 [--essais=3] [--numero=1] [--secondes=60] [--cpu]
//
// Sortie : test-results/mesure-f15-cabine/<nom>-<essai>.json et résumé sur la console. Mesures : docs/images-premier-vol.md
// (« F-15 en cabine à 583 kt sur Provence »).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyse, collectRaw, cpuSamples, describeLong, openMap, playerPreset, probePage, startCpu, stopCpu } from '../tests/e2e/images-commun.js';
import { LOADING, waitPhase, waitSimSeconds } from '../tests/e2e/sim-time.js';
import { otherBenches, waitFreeStation, watchBenches } from '../tests/e2e/poste-libre.js';

process.env.MESURE_VSYNC ??= '1';   // (images au rythme de l'écran ; lu par mesure-commun.mjs à son chargement)
const { ROOT, open, serve } = await import('./mesure-commun.mjs');

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const COPY = resolve(option('copie') ?? ROOT);
const NAME = option('nom') ?? 'copie';
const TRIALS = Number(option('essais') ?? 3);
const FIRST = Number(option('numero') ?? 1);   // (numéro du premier essai : essais d'une série entrelacée entre versions)
const SECONDS = Number(option('secondes') ?? 60);
const CPU = args.includes('--cpu');
const PC_AT = 10, VIEW_OUT = 45;   // s de vol : postcombustion allumée, puis vue extérieure
const FLIGHT = { altitudeFt: 4500, speedKt: 583, headingDeg: 260 };
const OUT = resolve(ROOT, 'test-results/mesure-f15-cabine');
const log = (text) => console.log(`[f15-cabine ${NAME}] ${text}`);

const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);

async function trial(n) {
    const server = await serve(COPY);
    const browser = await open();
    try {
        const page = await probePage(browser.context);
        await page.addInitScript(() => { try { localStorage.setItem('atc-voix-type', 'system'); } catch { /* stockage indisponible */ } });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        // (adresses relatives de openMap / playerPreset : origine du serveur de la copie mesurée)
        const goto = page.goto.bind(page);
        page.goto = (url, o) => goto(new URL(url, server.url).href, o);
        const { preset, renderer } = await playerPreset(page);
        log(`essai ${n} : préréglage du joueur ${preset} (${renderer})`);
        await openMap(page, { map: 'provence', preset, log });
        const busyBefore = await waitFreeStation({ log });
        const watch = watchBenches();
        const cpu = CPU ? await browser.context.newCDPSession(page) : null;
        const t0 = await page.evaluate(() => { window.__images.mark('hangar'); return performance.now(); });
        if (cpu) await startCpu(page, cpu);
        let profile = null, busyDuring = [];
        try {
            if (await page.evaluate(() => window.__sim.aircraftType) !== 'f15') {
                await click(page, '#hangar-avions [data-avion="f15"]');
                await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
            }
            await page.evaluate(() => window.__images.mark('appareil'));
            await click(page, '#hangar-partir');
            await waitPhase(page, 'depart');
            await page.evaluate(() => window.__images.mark('depart'));
            await page.evaluate(() => (document.querySelector('#depart-liste button[data-spawn="sainte-victoire"]') ?? document.querySelector('#depart-liste button')).click());
            await waitPhase(page, 'vol');
            // Arrivée en vol : 583 kt, cabine, pilote de test (ailes à plat, altitude tenue), MIL puis postcombustion
            const flightStart = await page.evaluate(({ flight, pcAt }) => {
                const sim = window.__sim, d = window.esmeDebug, probe = window.__images;
                probe.mark('vol');
                sim.placeInFlight(flight);
                if (d.chaseView()) d.toggleView();
                probe.mark('cabine');
                const target = sim.state.altitude, before = sim.controls.beforeTick;
                const clamp = (v, m) => Math.max(-m, Math.min(m, v));
                let t = 0, lit = false, next = 0;
                window.__f15 = { log: [], pc: null };
                window.__piloteAvant = before;
                sim.controls.beforeTick = (dt) => {
                    before?.(dt);
                    t += dt;
                    const st = sim.state;
                    sim.setThrottle(t < pcAt ? 0.85 : 1);
                    sim.setInput({ roll: clamp(-st.roll * 2, 0.5), pitch: clamp((target - st.altitude) * 0.004 - st.verticalSpeed * 0.02, 0.3) });
                    const ab = d.jetSystems.afterburner;
                    if (!lit && ab > 0.02) { lit = true; probe.mark('pc'); window.__f15.pc = Math.round(t * 10) / 10; }
                    if (t >= next) {
                        next += 1;
                        window.__f15.log.push({ t: Math.round(t), kt: Math.round(st.indicatedSpeed / 0.514444), ktv: Math.round(st.speed / 0.514444),
                            ft: Math.round(st.altitude / 0.3048), ab: Math.round(ab * 100) / 100, vue: d.chaseView() ? 'ext' : 'cab' });
                    }
                };
                return performance.now();
            }, { flight: FLIGHT, pcAt: PC_AT });
            await waitSimSeconds(page, VIEW_OUT);
            await page.evaluate(() => { window.__images.mark('exterieure'); window.esmeDebug.toggleView(); });
            await waitSimSeconds(page, SECONDS - VIEW_OUT);
            await page.evaluate(() => window.__images.mark('fin'));
            if (cpu) profile = await stopCpu(cpu);
            await page.evaluate(() => { window.__sim.controls.beforeTick = window.__piloteAvant ?? null; });
            const raw = await collectRaw(page, { t0, flightStart });
            raw.cpu = profile ? cpuSamples(profile) : null;
            const f15 = await page.evaluate(() => window.__f15);
            busyDuring = watch.stop();
            const m = { nom: NAME, essai: n, copie: COPY, ...analyse(raw), f15, erreurs: errors };
            m.postePartage = [...new Set([...busyBefore, ...busyDuring, ...otherBenches()])];
            // (vitesse et vue à l'instant de chaque image longue)
            for (const l of m.longues) { const s = f15.log.find((e) => e.t >= l.vol) ?? f15.log.at(-1); l.kt = s?.kt; l.ab = s?.ab; }
            mkdirSync(OUT, { recursive: true });
            writeFileSync(resolve(OUT, `${NAME}-${n}.json`), JSON.stringify(m, null, 1));
            return m;
        } finally {
            watch.stop();
        }
    } finally {
        await browser.close();
        server.close();
    }
}

const results = [];
for (let n = FIRST; n < FIRST + TRIALS; n++) {
    const m = await trial(n);
    results.push(m);
    const kt = m.f15.log.map((e) => e.kt);
    log(`essai ${n} : ${m.images} images en ${m.secondes} s, pire ${m.pire} ms, > 50 ms : ${m.plus50}, > 100 ms : ${m.plus100} ;`
        + ` postcombustion à +${m.f15.pc} s ; vitesse ${Math.min(...kt)} à ${Math.max(...kt)} kt ; entrée en vol ${m.entree?.ms ?? '?'} ms ;`
        + ` hangar -> vol : pire ${m.hangar?.ms ?? '?'} ms (${m.hangar?.etape}, ${m.hangar?.cause}) ; fin : ${JSON.stringify(m.etatFin)}`);
    for (const l of m.longues) log(`  ${describeLong(l)} (${l.kt} kt, pc ${l.ab})`);
    if (m.programmesEnVol.length) log(`  programmes au premier usage en vol : ${m.programmesEnVol.map((p) => `${p.n} à +${p.vol} s (${p.vue}${p.objets?.length ? ` : ${p.objets.join(' ; ')}` : ''})`).join(', ')}`);
    for (const a of m.anomalies) log(`  anomalie ${a.type} ${JSON.stringify(a.valeurs)} ×${a.fois}`);
    if (m.postePartage.length) log(`  POSTE PARTAGÉ, essai non valable : ${m.postePartage.join(' | ')}`);
    if (m.erreurs.length) log(`  erreurs de page : ${m.erreurs.join(' | ')}`);
}
log(`résumé : pires ${results.map((m) => m.pire).join(', ')} ms ; > 100 ms : ${results.map((m) => m.plus100).join(', ')}`);
process.exit(0);
