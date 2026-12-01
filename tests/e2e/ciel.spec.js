// Ciel vu en vol (audit du 01/12/2026, relevés de la sonde en direct), même cadre que vol.spec.js (?test=1, sans réseau,
// menus par les vrais boutons) :
// - sol vu d'en haut : à 3, 6 et 12 km au-dessus du sol, avion figé nez bas, le relief se voit, à chaque préréglage. Avant :
//   limite de la caméra fixe (3 km en Bas, 6 km de Moyen à Ultra) et bord du décor fondu à 55 % de cette limite ; au-dessus,
//   plus de sol du tout, une brume uniforme. Mesure : la même image, relief affiché puis caché ; la part des pixels qui
//   changent est celle du sol visible ;
// - dans un nuage (« jour blanc » du jeu), le ciel au-dessus de l'horizon est fondu dans le brouillard, sans nuages
//   volumiques aussi (Très bas, Bas). Avant : ciel bleu au-dessus de l'horizon et bouffées blanches par-dessus (écart-type
//   de l'image de 30 à 81 en Bas, contre 6 à 18 en Ultra).
import { test, expect } from '@playwright/test';
import { waitPhase, waitStarted } from './sim-time.js';

const PRESETS = ['tresbas', 'bas', 'moyen', 'haut', 'ultra'];
const HEIGHTS = [3000, 6000, 12000];
const MIN_GROUND = 0.05;   // part de l'image où le sol se voit, au moins
const MAX_CLOUD_STD = 20;  // écart-type de la luminance du haut de l'image dans un nuage (Ultra : 6 à 18)
const MAX_CLOUD_BLUE = 20; // bleu moins rouge moyen du haut de l'image dans un nuage : gris, pas un ciel bleu

const frames = (page, n) => page.evaluate((n) => new Promise((done) => {
    let i = 0;
    const next = () => (++i >= n ? done() : requestAnimationFrame(next));
    requestAnimationFrame(next);
}), n);

async function enterFlight(page, preset) {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto(`/?test=1&carte=campagne&qualite=${preset}`);
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    await page.evaluate(() => { window.__sim.setCloudClock(1234); window.__sim.setWeather('jour'); });
    // (image du simulateur seule : ni tableau de bord ni fenêtres)
    await page.addStyleTag({ content: 'body *{visibility:hidden !important} #ecran{visibility:visible !important}' });
    return errors;
}

// Avion figé à (x, y, z), assiette pitch (degrés, négatif : nez bas), cap au nord, à chaque pas de la physique
function freeze(page, place) {
    return page.evaluate(({ x, y, z, pitch }) => {
        const s = window.__sim, m = s.controls.model;
        const put = () => {
            m.object.position.set(x, y, z);
            m.object.rotation.set(pitch * Math.PI / 180, 0, 0, 'YXZ');
            m.onGround = false;
            m.velocity.set(0, 0, -0.01);
            m._angularVelocity?.set(0, 0, 0);
        };
        put();
        const after = s.controls.__cielAfter ??= s.controls.afterTick;
        s.controls.afterTick = (dt) => { after?.(dt); put(); };
    }, place);
}

// Pixels RGBA d'une capture PNG, décodée dans la page, rendus en base64 (pas en tableau JSON : des millions de nombres,
// plusieurs minutes par image quand les simulateurs tournent en parallèle)
const pixelsOf = async (page, png) => {
    const { width, height, raw } = await page.evaluate(async (data) => {
        const img = await new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = `data:image/png;base64,${data}`; });
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const bytes = g.getImageData(0, 0, img.width, img.height).data;
        let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return { width: img.width, height: img.height, raw: btoa(text) };
    }, png.toString('base64'));
    return { width, height, data: Buffer.from(raw, 'base64') };
};

for (const preset of PRESETS) {
    test(`sol visible à 3, 6 et 12 km en « ${preset} »`, async ({ page }) => {
        const errors = await enterFlight(page, preset);
        const shot = () => page.locator('#ecran').screenshot({ type: 'png' });
        for (const height of HEIGHTS) {
            const ground = await page.evaluate(() => window.esmeDebug.terrain.heightAt(0, 0));
            await freeze(page, { x: 0, y: ground + height, z: 0, pitch: -35 });
            await frames(page, 40);
            const withGround = await shot();
            await page.evaluate(() => { window.esmeDebug.terrain.mesh.visible = false; });
            await frames(page, 3);
            const without = await shot();
            await page.evaluate(() => { window.esmeDebug.terrain.mesh.visible = true; });
            const [a, b] = [await pixelsOf(page, withGround), await pixelsOf(page, without)];
            let changed = 0;
            for (let i = 0; i < a.data.length; i += 4) {
                const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
                if (d > 12) changed++;
            }
            const part = changed / (a.data.length / 4);
            await test.info().attach(`${preset}-${height}m.png`, { body: withGround, contentType: 'image/png' });
            expect(part, `${preset}, ${height} m : part de l'image où le sol se voit`).toBeGreaterThan(MIN_GROUND);
        }
        expect(errors).toEqual([]);
    });
}

for (const preset of ['tresbas', 'bas', 'ultra']) {
    test(`dans un nuage, ciel fondu dans le brouillard en « ${preset} »`, async ({ page }) => {
        const errors = await enterFlight(page, preset);
        // Cœur du plus gros nuage présent (densité du jeu au moins 0,9 : « jour blanc »)
        const core = await page.evaluate(() => {
            const s = window.__sim, f = s.cloudField();
            const big = f.clouds.filter((c) => c.rank < f.coverage).sort((a, b) => b.rx * b.rz - a.rx * a.rz)[0];
            let best = null;
            for (let h = big.y - big.ry; h < big.y + 3 * big.ry; h += 10) {
                const p = { x: big.x, y: h, z: big.z }, d = s.cloudDensity(p);
                if (!best || d > best.d) best = { ...p, d };
            }
            return best;
        });
        expect(core.d, 'densité au cœur du nuage').toBeGreaterThan(0.9);
        await freeze(page, { x: core.x, y: core.y, z: core.z, pitch: 0 });
        await frames(page, 60);
        const png = await page.locator('#ecran').screenshot({ type: 'png' });
        await test.info().attach(`${preset}-nuage.png`, { body: png, contentType: 'image/png' });
        // Haut de l'image (le tiers supérieur : ciel au-dessus de l'horizon, loin de l'avion)
        const { width, height, data } = await pixelsOf(page, png);
        let n = 0, sum = 0, sum2 = 0, blue = 0;
        for (let y = 0; y < Math.floor(height / 3); y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4, l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
                n++; sum += l; sum2 += l * l; blue += data[i + 2] - data[i];
            }
        }
        const mean = sum / n, std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
        expect(std, `${preset} : ciel uniforme dans le nuage (luminance moyenne ${mean.toFixed(0)})`).toBeLessThan(MAX_CLOUD_STD);
        expect(blue / n, `${preset} : ciel gris dans le nuage, pas bleu`).toBeLessThan(MAX_CLOUD_BLUE);
        expect(errors).toEqual([]);
    });
}

// Visibilité de jeu au-dessus de la nappe (tempête : nappe de 240 à 330 m, brume de 450 m au sol) : ciel dégagé à
// l'image, donc deux avions à 500 m l'un de l'autre au-dessus se voient (étiquettes, combat). Avant le 01/12/2026 :
// brume du sol même là-haut, 0,013 (caché). Sous la nappe, à 1 km : toujours caché
test('tempête : au-dessus de la nappe, deux avions à 500 m se voient ; dessous, la brume les cache', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.evaluate(() => { window.__sim.setCloudClock(1234); window.__sim.setWeather('tempete'); });
    await frames(page, 3);
    const result = await page.evaluate(() => {
        const s = window.__sim;
        // Une colonne où la nappe est pleine, près de l'origine, et son dessus
        for (let x = 0; x < 4000; x += 100) {
            let top = null, full = false;
            for (let h = 100; h < 1000; h += 5) {
                const d = s.cloudDensity({ x, y: h, z: 0 });
                if (d > 0.9) full = true;
                if (d > 0.05) top = h;
            }
            if (!full) continue;
            const y = top + 300;
            return { top, above: s.visibility({ x, y, z: 0 }, { x: x + 500, y, z: 0 }), below: s.visibility({ x, y: 120, z: 0 }, { x: x + 1000, y: 120, z: 0 }) };
        }
        return { top: null };
    });
    expect(result.top, 'nappe trouvée').not.toBeNull();
    expect(result.above, 'au-dessus de la nappe : visibles').toBeGreaterThan(0.3);
    expect(result.below, 'sous la nappe, à 1 km : cachés').toBeLessThan(0.02);
});

// Choix du départ (vue d'ensemble, caméra à ~600 m) sous une nappe : pas de « jour blanc » ni de nappe devant
// l'aérodrome (avant le 01/12/2026 : nappe à 86 % entre la caméra et le sol, écran blanc avec une nappe réelle à
// l'altitude de la caméra)
test('choix du départ sous une nappe : pas de jour blanc, nappe cachée', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    // Nappe réelle à l'altitude de la caméra du choix du départ (OVC020 : 610 à 690 m)
    await page.evaluate(() => { window.__sim.setCloudClock(1234); window.__sim.setMetar('LFML 011200Z 18008KT 9999 OVC020 12/08 Q1015'); });
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await frames(page, 10);
    const view = await page.evaluate(() => {
        const s = window.__sim, cam = window.esmeDebug.camera.position;
        return { density: s.cloudDensity({ x: cam.x, y: cam.y, z: cam.z }), fogFar: window.esmeDebug.scene.fog.far, camY: cam.y,
            layerShown: window.esmeDebug.cloudLayer.mesh.visible };
    });
    // (données de la partie inchangées : la caméra est bien dans la nappe, mais elle n'en voit ni le blanc ni la nappe)
    expect(view.density, `caméra dans la nappe (${view.camY.toFixed(0)} m)`).toBeGreaterThan(0.5);
    expect(view.fogFar, 'pas de jour blanc : brouillard de la scène, pas celui d\'un nuage (30 m)').toBeGreaterThan(500);
    expect(view.layerShown, 'nappe cachée').toBe(false);
});
