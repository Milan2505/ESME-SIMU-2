// Captures de référence du rendu (chantier « rendu réaliste ») : 8 points de vue fixes, mêmes positions, même heure et
// même météo à chaque lancement, pour comparer avant / après chaque effet. Chromium de Playwright AVEC fenêtre sur la
// vraie carte graphique (mesure-commun.mjs : ANGLE / Direct3D 11, réseau coupé sauf le serveur local, Math.random à
// graine), joueur ordinaire (pas de ?test=1), préréglage imposé, résolution 100 %.
//
// Points de vue : lfma-sol (Provence, avion au départ de LFMA, vue extérieure), survol-aix (Provence, 2 000 ft vers
// Aix-en-Provence), sainte-victoire (Provence, 3 500 ft, face à la montagne), campagne (ESME vu en finale, 600 ft),
// cabine (même point, vue cabine), coucher (même point, soleil à 4° au-dessus de l'horizon, devant), ville (carte Ville,
// 1 000 ft au-dessus de la ville), mer (carte Mer, avion sur le pont du porte-avions).
//
//   node tools/captures.mjs --nom=avant [--preset=moyen,ultra] [--gpu=intel] [vue...]
// Sortie : docs/captures/<nom>/<préréglage>/<vue>.jpg (1280 × 720, JPEG qualité 82). Seul sur la machine (pas d'autre
// Playwright en même temps : les i/s et l'ordre de chargement en dépendent).
import { mkdirSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve, open, gamePage, waitLoaded, ROOT, LAUNCH, CONTEXT } from './mesure-commun.mjs';
import { PRESETS } from '../js/Settings.js';
import { worldOf, LANDMARKS } from '../js/Provence.js';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const NAME = option('nom') ?? 'apres';
// --set=clé:valeur,… : réglages imposés par-dessus le préréglage (ex. --set=cloudRender:coupe : anciens nuages)
const SET = {};
for (const pair of (option('set') ?? '').split(',').filter(Boolean)) {
    const [key, raw] = pair.split(':');
    SET[key] = raw === 'true' ? true : raw === 'false' ? false : Number.isNaN(Number(raw)) ? raw : Number(raw);
}
const PRESET_LIST = (option('preset') ?? 'moyen,ultra').split(',');
if (option('gpu') === 'intel') LAUNCH.args.push('--force_low_power_gpu');
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const FT = 0.3048;
// --copie=dossier : site photographié pris ailleurs (ex. worktree du commit de référence)
const COPY = resolve(option('copie') ?? ROOT);

const aix = worldOf(LANDMARKS.aix.lat, LANDMARKS.aix.lon);
const croix = worldOf(LANDMARKS.croixDeProvence.lat, LANDMARKS.croixDeProvence.lon);
// Point de vue : { map, place?: { x, z, height (m au-dessus du sol ou du terrain, field: au-dessus de la piste), heading (°) },
// cabin, sun?: élévation du soleil (°), devant l'avion }
export const VIEWS = {
    'lfma-sol': { map: 'provence', cabin: false },
    'survol-aix': { map: 'provence', cabin: false, place: { x: aix.x - 3500, z: aix.z + 2500, height: 2000 * FT, absolute: true, toward: aix } },
    'sainte-victoire': { map: 'provence', cabin: false, place: { x: croix.x - 7000, z: croix.z + 1200, height: 3500 * FT, absolute: true, toward: croix } },
    campagne: { map: 'campagne', cabin: false, place: { runway: 2500, height: 600 * FT } },
    cabine: { map: 'campagne', cabin: true, place: { runway: 2500, height: 600 * FT } },
    coucher: { map: 'campagne', cabin: false, place: { runway: 2500, height: 600 * FT }, sun: 4 },
    ville: { map: 'ville', cabin: false, place: { city: 1800, height: 1000 * FT } },
    mer: { map: 'mer', cabin: false },
    // Nuages (comparaison anciens / nouveaux, ciel plus nuageux : 60 %) : sous les nuages, dans un nuage, au-dessus, coucher
    'nuages-sous': { map: 'campagne', cabin: false, place: { runway: 2500, height: 150 }, cover: 60, pitch: 0.25 },
    'nuages-dans': { map: 'campagne', cabin: false, place: { cloud: 'dans' }, cover: 60 },
    'nuages-dessus': { map: 'campagne', cabin: false, place: { cloud: 'dessus' }, cover: 60 },
    'nuages-cote': { map: 'campagne', cabin: false, place: { cloud: 'cote' }, cover: 60 },
    'nuages-coucher': { map: 'campagne', cabin: false, place: { runway: 2500, height: 200 }, sun: 5, cover: 60, pitch: 0.15 },
    // Ciel très nuageux (curseur à 100 % : nuages épais, contraste et bandes du 30/11/2026)
    'nuages-max-dessus': { map: 'campagne', cabin: false, place: { cloud: 'dessus' }, cover: 100 },
    'nuages-max-cote': { map: 'campagne', cabin: false, place: { cloud: 'cote' }, cover: 100 },
    'nuages-max-sous': { map: 'campagne', cabin: false, place: { runway: 2500, height: 150 }, cover: 100, pitch: 0.25 },
};


// overrides : réglages imposés en plus (ex. résolution automatique) ; auto : préréglage laissé au jeu (FpsGovernor)
// aircraft : appareil choisi au hangar (c172 par défaut, f15, r44)
export async function startFlight(page, server, map, preset, overrides = {}, auto = false, cover = 35, aircraft = 'c172') {
    const values = { ...PRESETS[preset], resolution: 1, ...overrides };
    delete values.label;
    await page.addInitScript(({ values, preset, auto, cover }) => {
        try {
            localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 5, preset, auto, values }));
            localStorage.setItem('nuages-jour', String(cover));
        } catch { /* */ }
    }, { values, preset, auto, cover });
    await page.goto(`${server.url}?carte=${map}`);
    await page.waitForFunction(() => window.esmeStarted === true && !document.getElementById('menu-principal')?.hidden, null, { timeout: 300_000, polling: 250 });
    await waitLoaded(page);
    const click = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
    await click('#mp-vol-libre');
    await click(`#carte-liste button[data-carte="${map}"]`);
    await click('#carte-continuer');
    await page.waitForSelector('#aerodrome-liste button', { state: 'visible', timeout: 300_000 });
    await click('#aerodrome-liste button');
    await page.waitForSelector('#hangar-avions', { state: 'visible', timeout: 120_000 });
    await page.waitForFunction(() => !document.querySelector('#hangar-avions button:disabled'), null, { timeout: 120_000, polling: 250 });
    if (aircraft !== 'c172') {
        await click(`#hangar-avions [data-avion="${aircraft}"]`);
        await page.waitForFunction((a) => document.querySelector(`#hangar-avions [data-avion="${a}"]`)?.classList.contains('actif') && !document.querySelector('#hangar-avions button:disabled'), aircraft, { timeout: 300_000, polling: 250 });
    }
    await click('#hangar-partir');
    await page.waitForSelector('#depart-liste button', { state: 'visible', timeout: 120_000 });
    await click('#depart-liste button');
    await page.waitForTimeout(3000);
    await waitLoaded(page);
}

export async function shoot(page, name, view, file) {
    await page.evaluate(({ place, sun }) => {
        const d = window.esmeDebug, controls = d.controls;
        // (graine fixe : mêmes nuages et même vent d'un lancement à l'autre, captures comparables)
        d.newWind?.(20261130);   // (absent des versions d'avant le 30/11/2026)
        d.setWeather('jour');
        if (!place) return;
        let x, z, heading, ground;
        if (place.cloud) {
            // Plus gros nuage présent près de la piste : dans son cœur, ou 300 m au-dessus de son sommet à 900 m à l'ouest
            const rw = d.airport.runways[0], clouds = d.clouds, span = 2 * clouds.radius;
            const coverage = clouds.material.uniforms.uCoverage.value;
            let best = null;
            for (const c of clouds.field.clouds) {
                if (c.rank > coverage) continue;
                const cx = c.x + Math.round((rw.threshold.x - c.x) / span) * span, cz = c.z + Math.round((rw.threshold.z - c.z) / span) * span;
                const score = c.rx * c.rz / (1 + Math.hypot(cx - rw.threshold.x, cz - rw.threshold.z) / 2000);
                if (!best || score > best.score) best = { x: cx, z: cz, c, score };
            }
            heading = 90;
            ground = 0;
            if (place.cloud === 'dans') {
                x = best.x - best.c.rx * 0.3;
                z = best.z;
                place.height = best.c.y + best.c.ry * 0.4;
            } else if (place.cloud === 'cote') {
                // De profil, à mi-hauteur du nuage, 900 à 1 500 m avant son centre : forme du nuage (flancs, sommet). Point
                // choisi hors de tout autre nuage, ligne de visée comprise (empreinte du rendu volumique : agrandie de 1,4,
                // déformée de ±90 m ; tranche de hauteur du nuage), sinon la caméra se retrouve dans un voisin
                place.height = best.c.y + best.c.ry * 0.2;
                const present = clouds.field.clouds.filter((c) => c.rank <= coverage && c !== best.c);
                const blocked = (px, pz) => present.some((c) => {
                    if (place.height < c.y - c.ry * 0.3 - 40 || place.height > c.y + c.ry * 1.1 + 40) return false;
                    const cx = c.x + Math.round((px - c.x) / span) * span, cz = c.z + Math.round((pz - c.z) / span) * span;
                    return ((px - cx) / (c.rx * 1.4 + 120)) ** 2 + ((pz - cz) / (c.rz * 1.4 + 120)) ** 2 < 1;
                });
                const clear = (cx0, cz0) => {
                    for (let s = 0; s <= 0.8; s += 0.02) if (blocked(cx0 + (best.x - cx0) * s, cz0 + (best.z - cz0) * s)) return false;
                    return true;
                };
                x = best.x - 1200;
                z = best.z;
                search: for (const dz of [0, 150, -150, 300, -300, 450, -450]) {
                    for (const dist of [1200, 1000, 1400, 900, 1500]) {
                        if (clear(best.x - dist, best.z + dz)) { x = best.x - dist; z = best.z + dz; break search; }
                    }
                }
            } else {
                x = best.x - 900;
                z = best.z;
                place.height = best.c.y + best.c.ry * 1.1 + 300;
            }
        } else if (place.runway || place.city) {
            const rw = d.airport.runways[0];
            const mid = { x: rw.threshold.x + rw.direction.x * rw.length / 2, z: rw.threshold.z + rw.direction.z * rw.length / 2 };
            const target = place.city ? d.city.center : mid;
            const back = place.runway ?? place.city;
            x = target.x - rw.direction.x * back;
            z = target.z - rw.direction.z * back;
            heading = rw.heading;
            ground = d.terrain.heightAt(rw.threshold.x, rw.threshold.z);
        } else {
            ({ x, z } = place);
            heading = Math.atan2(place.toward.x - x, -(place.toward.z - z)) * 180 / Math.PI;
            ground = 0;
        }
        const yaw = -heading * Math.PI / 180;
        const fx = Math.sin(heading * Math.PI / 180), fz = -Math.cos(heading * Math.PI / 180);
        const put = (m) => {
            m.object.position.set(x, ground + place.height, z);
            m.object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
            m.onGround = false;
            m.velocity.set(fx * 0.01, 0, fz * 0.01);
            m._angularVelocity?.set(0, 0, 0);
            m.throttle = 0.6;
        };
        put(controls.model);
        controls.model.restart(false);
        put(controls.model);
        const after = controls.__captureAfter ??= controls.afterTick;
        controls.afterTick = (dt) => { after?.(dt); put(controls.model); };
        if (sun !== undefined) {
            const atmosphere = { elevation: sun, azimuth: Math.atan2(fx, fz) * 180 / Math.PI + 25, turbidity: 1.8, rayleigh: 1 };
            d.graphics.setAtmosphere(atmosphere);
        }
    }, { place: view.place ?? null, sun: view.sun });
    const inCabin = () => page.evaluate(() => !window.esmeDebug.chaseView());
    if ((await inCabin()) !== view.cabin) await page.evaluate(() => window.esmeDebug.toggleView());
    await page.waitForTimeout(6000);   // caméra posée, relief et décor du lieu construits
    await waitLoaded(page);
    await page.waitForTimeout(1500);
    await page.addStyleTag({ content: 'html,body{background:#f0f !important} body *{visibility:hidden !important} #ecran{visibility:visible !important}' }).catch(() => {});
    await page.locator('#ecran').screenshot({ path: file, type: 'jpeg', quality: 82 });
    await page.evaluate(() => { for (const s of document.querySelectorAll('style')) if (s.textContent.startsWith('html,body{background:#f0f')) s.remove(); });
    console.log(`  ${name} -> ${file}`);
}

// (programme principal seulement quand ce fichier est lancé, pas quand tools/sonde-rendu.mjs l'importe)
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();

async function main() {
    const chosen = args.filter((a) => !a.startsWith('--'));
    const list = chosen.length ? chosen : Object.keys(VIEWS);
    for (const v of list) if (!VIEWS[v]) throw new Error(`vue inconnue : ${v} (${Object.keys(VIEWS).join(', ')})`);
    for (const preset of PRESET_LIST) {
        if (!PRESETS[preset]) throw new Error(`préréglage inconnu : ${preset}`);
        const dir = resolve(ROOT, 'docs/captures', NAME, preset);
        mkdirSync(dir, { recursive: true });
        // (une page par carte et par couverture nuageuse)
        const groups = [...new Set(list.map((v) => `${VIEWS[v].map}|${VIEWS[v].cover ?? 35}`))];
        for (const group of groups) {
            const [map, cover] = group.split('|');
            const server = await serve(COPY);
            const browser = await open();
            try {
                const page = await gamePage(browser.context);
                const errors = [];
                page.on('pageerror', (e) => errors.push(e.message));
                await startFlight(page, server, map, preset, SET, false, Number(cover));
                for (const name of list.filter((v) => `${VIEWS[v].map}|${VIEWS[v].cover ?? 35}` === group)) await shoot(page, name, VIEWS[name], resolve(dir, `${name}.jpg`));
                if (errors.length) console.log(`  erreurs (${map}) : ${errors.join(' | ')}`);
            } finally {
                await browser.close();
                server.close();
            }
        }
    }

    // Page de comparaison docs/captures/README.md : pour chaque point de vue et chaque préréglage, toutes les séries
    // présentes (« avant » d'abord), côte à côte
    const LEGENDS = {
        'lfma-sol': 'LFMA au sol (Provence)', 'survol-aix': 'Survol d’Aix-en-Provence', 'sainte-victoire': 'Sainte-Victoire',
        campagne: 'Campagne (ESME en finale)', cabine: 'Cabine de jour', coucher: 'Coucher de soleil', ville: 'Ville', mer: 'Mer (porte-avions)',
    };
    const root = resolve(ROOT, 'docs/captures');
    const series = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
        .sort((a, b) => (a === 'avant' ? -1 : b === 'avant' ? 1 : a.localeCompare(b)));
    const lines = ['# Captures du chantier « rendu réaliste »', '',
        'Points de vue fixes (`node tools/captures.mjs`), mêmes positions, météo Jour, même graine de nuages. « avant » : version de',
        'référence (commit 3186b04) ; les autres séries : après les effets du chantier. Préréglages Moyen et Ultra, RTX 5070 Ti, 1280 × 720.', ''];
    for (const view of Object.keys(VIEWS)) {
        lines.push(`## ${LEGENDS[view]}`, '');
        for (const preset of ['moyen', 'ultra']) {
            const cells = series.filter((s) => existsSync(resolve(root, s, preset, `${view}.jpg`)));
            if (!cells.length) continue;
            lines.push(`**${PRESETS[preset].label}**`, '', `| ${cells.join(' | ')} |`, `|${cells.map(() => '---').join('|')}|`,
                `| ${cells.map((s) => `![${s}](${s}/${preset}/${view}.jpg)`).join(' | ')} |`, '');
        }
    }
    writeFileSync(resolve(root, 'README.md'), lines.join('\n'));
    console.log(`Comparaison : ${resolve(root, 'README.md')}`);
}
