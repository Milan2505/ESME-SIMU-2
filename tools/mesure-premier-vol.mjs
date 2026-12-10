// Première minute de vol d'un JOUEUR ORDINAIRE sur la vraie carte graphique (10/12/2026, relevé F9 v653 : 114 images de
// plus de 50 ms et « pas-manques » dans la première minute, Cessna, Campagne, Ultra automatique, RTX 5070 Ti).
// Le banc `npm run test:images` vole en mode test (`?test=1` : pas d'arbres EZ-Tree, qualité imposée, résolution du
// préréglage sans passage par le menu d'un joueur) ; ici, tout est comme chez le joueur :
// - Chromium de Playwright AVEC fenêtre, carte graphique (mesure-commun.mjs, verrou commun de la carte graphique),
//   synchronisation verticale gardée (--sans-vsync : coupée), pas de ?test=1 ;
// - fenêtre du relevé : 851 × 985 à la densité 1,53 (--largeur, --hauteur, --densite) ;
// - profil neuf : préréglage choisi par le jeu (Ultra automatique sur ce poste), résolution automatique, images non
//   plafonnées ; --preset=nom : préréglage imposé (auto coupé), --set=clé:valeur,… : réglages forcés ;
// - arbres EZ-Tree servis en local à l'adresse du CDN (--arbres=0 : sans, comme le mode test) ;
// - attente au menu principal comme un joueur (--menu=20 s), puis vrais boutons : Vol libre, carte, aérodrome, hangar,
//   départ (--depart=N : N-ième bouton de la liste), 60 s de vol en temps réel (--secondes), pilote du banc des images
//   (plein gaz, rotation, montée, virage à 30 s ; vue extérieure, cabine à mi-vol, retour dehors aux trois quarts).
// Relevé (sonde tests/e2e/sonde-images.js, analyse tests/e2e/images-commun.js) : images de plus de 50 et de 100 ms vues
// par le joueur, secondes de physique perdues (somme des dépassements de 0,1 s, comme AnomalyMonitor.missed), taille de
// l'image rendue et rapport de pixels au fil du vol, anomalies du diagnostic, à-coups du jeu, causes des images longues ;
// --profil : profil du processeur (fonctions de chaque image longue).
// --cpu=N : processeur du fil principal ralenti N fois (CDP Emulation.setCPUThrottlingRate), pour retrouver sur secteur
// un poste bridé (portable sur batterie : la mesure du 10/12/2026 sur batterie donnait 28 ms de médiane par image).
//
//   node tools/mesure-premier-vol.mjs [--copie=dossier] [--nom=etiquette] [--carte=campagne] [--avion=c172] [--repeter=1] …
// Sortie : mesures/premier-vol/<nom>-<date>.json et résumé sur la console. À lancer seul sur le poste.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, ezTree, ROOT, LAUNCH, CONTEXT } from './mesure-commun.mjs';
import { frameProbeInit } from '../tests/e2e/sonde-images.js';
import { analyse, collectRaw, cpuByFunction, cpuSamples, describeLong, startCpu, stopCpu } from '../tests/e2e/images-commun.js';
import { PRESETS } from '../js/Settings.js';

const args = process.argv.slice(2);
const option = (name, fallback = undefined) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = (name) => args.includes(`--${name}`);
const COPY = resolve(option('copie') ?? ROOT);
const NAME = option('nom', 'mesure');
const MAP = option('carte', 'campagne');
const AIRCRAFT = option('avion', 'c172');
const SECONDS = Number(option('secondes', 60));
const MENU = Number(option('menu', 20));
const REPEAT = Number(option('repeter', 1));
const SPAWN = Number(option('depart', 1));
const TREES = option('arbres', '1') !== '0';
const CPU_RATE = Number(option('cpu', 1));
const WIDTH = Number(option('largeur', 851)), HEIGHT = Number(option('hauteur', 985)), DPR = Number(option('densite', 1.53));
const PRESET = option('preset');
if (PRESET && !PRESETS[PRESET]) throw new Error(`préréglage inconnu : ${PRESET} (${Object.keys(PRESETS).join(', ')})`);
const SET = {};
for (const pair of (option('set') ?? '').split(',').filter(Boolean)) {
    const [key, raw] = pair.split(':');
    SET[key] = raw === 'true' ? true : raw === 'false' ? false : Number.isNaN(Number(raw)) ? raw : Number(raw);
}

// Fenêtre du joueur ; synchronisation verticale gardée (comme chez lui) sauf --sans-vsync
CONTEXT.viewport = { width: WIDTH, height: HEIGHT };
CONTEXT.deviceScaleFactor = DPR;
LAUNCH.args = LAUNCH.args.filter((a) => !a.startsWith('--window-size') && (flag('sans-vsync') || !/disable-gpu-vsync|disable-frame-rate-limit/.test(a)));
LAUNCH.args.push(`--window-size=${WIDTH + 20},${HEIGHT + 140}`);

// Alimentation du poste (Windows) : « secteur » ou « batterie NN % ». Sur batterie, processeur et carte graphique d'un
// portable sont bridés : les durées d'image ne se comparent qu'entre mesures faites sous la même alimentation
function powerSupply() {
    if (process.platform !== 'win32') return 'inconnue';
    try {
        const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
            'Get-CimInstance Win32_Battery | ForEach-Object { "$($_.BatteryStatus) $($_.EstimatedChargeRemaining)" }'], { encoding: 'utf8', windowsHide: true }).trim();
        if (!out) return 'secteur (pas de batterie)';
        const [status, charge] = out.split(/\s+/).map(Number);
        return status === 1 ? `batterie ${charge} %` : `secteur (${charge} %)`;   // (1 : en décharge)
    } catch { return 'inconnue'; }
}

const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
const waitPhase = (page, name) => page.waitForFunction((p) => window.__sim?.phase === p, name, { timeout: 600_000, polling: 250 });

// Depuis le hangar : appareil, départ (SPAWN-ième bouton), SECONDS s de vol en TEMPS RÉEL (moitié en vue extérieure, un quart
// en cabine, le reste dehors), comme flyFromHangar du banc des images, avec un pilote plus doux : hors du mode test, le
// vent est tiré au hasard et les arbres sont là (le pilote du banc, réglé pour le mode test, s'est écrasé à +29 s à la
// première mesure). Plein gaz, rotation à 55 kt, palier jusqu'à 74 kt puis montée tenue à cette vitesse, ailes à plat, virage à 15° d'inclinaison après 30 s
// au-dessus de 80 m. Rend le relevé brut (collectRaw)
async function fly(page, { since, cpu }) {
    const mark = (name) => page.evaluate((n) => { window.__images.mark(n); return performance.now(); }, name);
    const hangarAt = await mark('hangar');
    if (cpu) await startCpu(page, cpu);
    if (await page.evaluate(() => window.__sim.aircraftType) !== AIRCRAFT) {
        await click(page, `#hangar-avions [data-avion="${AIRCRAFT}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), AIRCRAFT, { timeout: 600_000, polling: 250 });
    }
    await mark('appareil');
    await click(page, '#hangar-partir');
    await waitPhase(page, 'depart');
    await mark('depart');
    await page.evaluate((n) => document.querySelectorAll('#depart-liste button')[n - 1].click(), SPAWN);
    await waitPhase(page, 'vol');
    const flightStart = await mark('vol');
    console.log(`  ${AIRCRAFT} en vol`);
    await page.evaluate(() => {
        const sim = window.__sim, controls = sim.controls, before = controls.beforeTick;
        window.__piloteAvant = before;
        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        let t = 0;
        controls.beforeTick = (dt) => {
            before?.(dt);
            t += dt;
            const st = sim.state;
            sim.setThrottle(1);
            const height = st.altitude - sim.heightAt(st.position.x, st.position.z);
            const bank = t > 30 && height > 80 ? 0.26 : 0;
            // (jamais à piquer sous 40 m : l'avion accélère en palier, puis monte)
            const pitch = st.onGround ? (st.speed > 28 ? 0.35 : 0) : clamp((st.speed - 38) * 0.05, height < 40 ? 0.03 : -0.15, 0.35);
            sim.setInput({ roll: clamp((bank - st.roll) * 2, -0.5, 0.5), pitch });
        };
    });
    const wait = async (at) => {
        const left = flightStart + at * 1000 - await page.evaluate(() => performance.now());
        if (left > 0) await page.waitForTimeout(left);
    };
    await wait(SECONDS / 2);
    await page.evaluate(() => { window.__images.mark('cabine'); window.esmeDebug.toggleView(); });
    await wait(SECONDS * 3 / 4);
    await page.evaluate(() => { window.__images.mark('exterieure'); window.esmeDebug.toggleView(); });
    await wait(SECONDS);
    await mark('fin');
    const profile = cpu ? await stopCpu(cpu) : null;
    await page.evaluate(() => { window.__sim.controls.beforeTick = window.__piloteAvant ?? null; window.__sim.setInput({ roll: 0, pitch: 0 }); });
    const raw = await collectRaw(page, { t0: since ?? hangarAt, flightStart });
    raw.cpu = profile ? cpuSamples(profile) : null;
    raw.profil = profile;
    return raw;
}

// Profil CDP -> temps total (appelées comprises, ms) des fonctions du jeu (ni three.js ni le navigateur) entre debut et
// fin (horloge de la page, calée par le repère de startCpu comme cpuSamples), les `n` premières : « nom fichier:ligne »
function gameTotals(profile, cale, debut, fin, n = 40) {
    const byId = new Map(profile.nodes.map((node) => [node.id, node]));
    const parent = new Map();
    for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
    const name = (c) => `${c.functionName || '(anonyme)'} ${c.url.split('/').pop().split('?')[0]}:${c.lineNumber + 1}`;
    const game = (c) => c.url && /localhost/.test(c.url) && !/\/(lib|node_modules)\//.test(c.url) && !/three/.test(c.url);
    const total = new Map();
    let t = profile.startTime;
    profile.samples.forEach((id, i) => {
        t += profile.timeDeltas[i];
        const at = t / 1000 + cale;
        if (at <= debut || at > fin) return;
        const ms = (profile.timeDeltas[i + 1] ?? 0) / 1000;
        const seen = new Set();
        for (let node = id; node !== undefined; node = parent.get(node)) {
            const c = byId.get(node).callFrame;
            if (!game(c)) continue;
            const k = name(c);
            if (seen.has(k)) continue;
            seen.add(k);
            total.set(k, (total.get(k) ?? 0) + ms);
        }
    });
    return [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => `${k} ${Math.round(ms)}`);
}

async function measure(index) {
    const power = powerSupply();
    const server = await serve(COPY);
    const browser = await open();
    try {
        await browser.context.addInitScript(frameProbeInit, { parallel: true });
        const page = await gamePage(browser.context);
        if (!TREES) await page.route('**/ez-tree.es.js', (route) => route.abort());
        else await ezTree();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        // Réglages : profil neuf (le jeu choisit), ou préréglage et réglages imposés
        if (PRESET || Object.keys(SET).length) {
            const preset = PRESET ?? 'ultra';
            const values = { ...PRESETS[preset], ...SET };
            delete values.label;
            await page.addInitScript(({ values, preset, auto }) => {
                try { localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 5, preset, auto, values })); } catch { /* stockage indisponible */ }
            }, { values, preset, auto: !PRESET && !Object.keys(SET).length });
        }
        // Rapport de pixels relevé à chaque changement (résolution automatique), depuis le début de la page
        await page.addInitScript(() => {
            window.__rapports = [];
            const watch = () => {
                const g = window.esmeDebug?.graphics;
                if (!g || g.__suivi) return void setTimeout(watch, 200);
                g.__suivi = true;
                const set = g.setPixelRatio.bind(g);
                window.__rapports.push({ t: Math.round(performance.now()), rapport: g.renderer.getPixelRatio(), phase: window.__sim?.phase ?? null });
                g.setPixelRatio = (ratio) => {
                    if (ratio !== g.renderer.getPixelRatio()) window.__rapports.push({ t: Math.round(performance.now()), rapport: Math.round(ratio * 100) / 100, phase: window.__sim?.phase ?? null });
                    return set(ratio);
                };
            };
            watch();
        });
        if (CPU_RATE > 1) await (await browser.context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU_RATE });
        await page.goto(`${server.url}?carte=${MAP}`);
        await page.waitForFunction(() => window.esmeStarted === true && !document.getElementById('menu-principal')?.hidden && window.__sim?.phase === 'menu', null, { timeout: 600_000, polling: 250 });
        await page.evaluate(() => window.__images.mark('menu'));
        await page.waitForTimeout(MENU * 1000);
        const menuEnd = await page.evaluate(() => ({ t: performance.now(), rapport: window.esmeDebug.renderer.getPixelRatio(), preset: window.__sim.preset, pending: window.__sim.loadingPending().length }));
        await click(page, '#mp-vol-libre');
        await waitPhase(page, 'carte');
        await click(page, `#carte-liste button[data-carte="${MAP}"]`);
        const since = await page.evaluate(() => { window.__images.mark('carte'); return performance.now(); });
        await click(page, '#carte-continuer');
        await waitPhase(page, 'aerodrome');
        await page.evaluate(() => window.__images.mark('aerodrome'));
        await click(page, '#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        const cpu = flag('profil') ? await browser.context.newCDPSession(page) : null;
        const raw = await fly(page, { since, cpu });
        const m = analyse(raw);
        // Images du vol (rappels d'image, dessinées ou non) : physique perdue comme AnomalyMonitor.missed (au-delà de 0,1 s)
        const departAt = raw.marks.find((k) => k.nom === 'depart')?.t ?? raw.flightStart;
        const endAt = raw.marks.find((k) => k.nom === 'fin')?.t ?? Infinity;
        const first = raw.frames.find((f) => f.t >= departAt && f.phase === 'vol');
        const flight = first ? raw.frames.filter((f) => f.t > first.t && f.t <= endAt) : [];
        const lost = flight.reduce((a, f) => a + (f.ms > 100 && f.ms < 5000 ? (f.ms - 100) / 1000 : 0), 0);
        const sorted = flight.map((f) => f.ms).sort((a, b) => a - b);
        // Dessin : appels de dessin et triangles par image (renderer.info, toutes passes), rendus de la scène par image
        // (renderer.render), objets du graphe (visibles, à matrice recalculée d'office)
        const dessin = await page.evaluate(() => new Promise((done) => {
            const d = window.esmeDebug, renderer = d.renderer, info = renderer.info;
            let frames = 0, calls = 0, triangles = 0, renders = 0;
            const reset = info.reset.bind(info), render = renderer.render.bind(renderer);
            info.reset = () => { frames++; calls += info.render.calls; triangles += info.render.triangles; reset(); };
            renderer.render = (...a) => { renders++; return render(...a); };
            setTimeout(() => {
                info.reset = reset;
                renderer.render = render;
                let all = 0, visible = 0, auto = 0, meshes = 0;
                d.scene.traverse((o) => { all++; if (o.matrixAutoUpdate) auto++; });
                d.scene.traverseVisible((o) => { visible++; if (o.isMesh || o.isPoints || o.isLine || o.isSprite) meshes++; });
                const n = Math.max(1, frames);
                done({ images: frames, appels: Math.round(calls / n), triangles: Math.round(triangles / n), rendus: Math.round(renders / n * 10) / 10, objets: all, visibles: visible, maillagesVisibles: meshes, matricesAuto: auto });
            }, 3000);
        }));
        const extra = await page.evaluate(() => ({
            rapports: window.__rapports, rapportFin: window.esmeDebug.renderer.getPixelRatio(), presetFin: window.__sim.preset,
            fenetre: [innerWidth, innerHeight, devicePixelRatio], arbres: window.esmeDebug.scene.getObjectByName('decor-realiste')?.children.length ?? null,
            journal: window.esmeJournal?.() ?? null,
        }));
        // Travail du fil principal par image (rappels d'image : ms) : médiane, 95e et 99e centiles, pire ; images par durée
        const work = flight.map((f) => f.travail).sort((a, b) => a - b);
        const centile = (p) => work[Math.min(work.length - 1, Math.floor(work.length * p))] ?? null;
        const travail = { mediane: centile(0.5), c95: centile(0.95), c99: centile(0.99), pire: work.at(-1) ?? null,
            plus16: work.filter((w) => w > 16).length, plus33: work.filter((w) => w > 33).length, plus50: work.filter((w) => w > 50).length };
        const durees = Object.fromEntries([20, 25, 33, 50, 100].map((ms) => [`plus${ms}`, flight.filter((f) => f.ms > ms).length]));
        // (--profil : fonctions au plus fort temps propre sur tout le vol, ms)
        const cpuVol = raw.cpu && first ? cpuByFunction(raw.cpu, first.t, endAt, 40) : null;
        // (décalage de l'horloge du profil : premier échantillon du profil contre le premier de cpuSamples, déjà calé)
        const cale = raw.profil ? raw.cpu.t[0] - (raw.profil.startTime + raw.profil.timeDeltas[0]) / 1000 : 0;
        const cpuJeu = raw.profil && first ? gameTotals(raw.profil, cale, first.t, endAt) : null;
        const result = {
            nom: NAME, essai: index, copie: COPY, alimentation: [power, powerSupply()], carte: MAP, avion: AIRCRAFT, arbres: TREES, processeur: CPU_RATE, vsync: !flag('sans-vsync'), menu: MENU, preset: m.preset, renderer: m.renderer,
            menuFin: menuEnd, volDebut: first ? Math.round(first.t) : null,
            images: flight.length, secondes: m.secondes, mediane: sorted[sorted.length >> 1] ?? null,
            plus50: m.plus50, plus100: m.plus100, pire: m.pire,
            rafPlus50: flight.filter((f) => f.ms > 50).length, rafPlus100: flight.filter((f) => f.ms > 100).length, physiquePerdue: Math.round(lost * 100) / 100, durees, travail,
            tailles: m.tailles, ...extra, anomalies: m.anomalies, aCoups: m.aCoups, tachesLongues: m.tachesLongues, longues: m.longues,
            programmesEnVol: m.programmesEnVol, etatFin: m.etatFin, erreurs: errors, processeurVol: cpuVol, processeurJeu: cpuJeu, dessin,
        };
        console.log(`[${NAME} ${index + 1}/${REPEAT}] alimentation ${power} ; ${m.preset}, ${extra.fenetre.join(' × ')}, rapport de pixels : menu ${menuEnd.rapport.toFixed(2)} -> fin ${extra.rapportFin.toFixed(2)} ;`
            + ` ${flight.length} images en ${m.secondes} s (médiane ${result.mediane} ms) ; > 50 ms : ${result.plus50} ; > 100 ms : ${result.plus100} ; pire ${m.pire} ms ;`
            + ` physique perdue ${result.physiquePerdue} s${errors.length ? ` ; ${errors.length} erreurs` : ''}`);
        console.log(`  rapport de pixels : ${extra.rapports.map((r) => `${r.rapport} à ${(r.t / 1000).toFixed(1)} s (${r.phase})`).join(', ')} ; vol à ${(result.volDebut / 1000).toFixed(1)} s`);
        for (const a of m.anomalies) console.log(`  anomalie ${a.type} ${JSON.stringify(a.valeurs)} ×${a.fois}`);
        for (const l of m.longues.filter((x) => x.ms > 60).slice(0, 40)) console.log(`  ${describeLong(l)}`);
        for (const a of m.aCoups.filter((x) => x.at * 1000 >= raw.flightStart)) console.log(`  à-coup t=${a.at} : image ${a.image} ms, hors image ${a.horsImage} ms ; ${a.parts.join(', ')}`);
        console.log(`  travail du fil principal par image : médiane ${travail.mediane} ms, 95 % ${travail.c95}, 99 % ${travail.c99}, pire ${travail.pire} ; > 16 ms : ${travail.plus16}, > 33 ms : ${travail.plus33}, > 50 ms : ${travail.plus50} ; images > 20 ms : ${durees.plus20}, > 25 : ${durees.plus25}, > 33 : ${durees.plus33}`);
        console.log(`  dessin : ${JSON.stringify(dessin)}`);
        if (cpuJeu) console.log(`  processeur sur le vol, fonctions du jeu (temps total, ms) : ${cpuJeu.join(' ; ')}`);
        if (cpuVol) console.log(`  processeur sur le vol (temps propre, ms) : ${cpuVol.join(' ; ')}`);
        return result;
    } finally {
        await browser.close();
        server.close();
    }
}

const results = [];
const dir = resolve(ROOT, 'mesures/premier-vol');
mkdirSync(dir, { recursive: true });
const file = resolve(dir, `${NAME}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
for (let i = 0; i < REPEAT; i++) {
    results.push(await measure(i));
    writeFileSync(file, JSON.stringify(results, null, 1));
}
console.log(`Relevé : ${file}`);
process.exit(0);
