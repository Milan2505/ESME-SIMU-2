// Multijoueur, chantier « rendu réaliste » : tout ce qui touche au jeu est identique quel que soit le réglage de qualité.
// Deux pages du simulateur, l'une en « Bas », l'autre en « Ultra » (?qualite=), même graine de nuages : mêmes nuages
// (positions, formes, épaisseurs, opacités), même densité au point, et même visibilité de jeu (window.__sim.visibility :
// nuages, nappe, brume ; celle qui décide des étiquettes des autres joueurs) pour une cible cachée derrière un cumulus,
// une cible dégagée et une cible au-dessus de la nappe de la météo Nuageux (nappe non dessinée en « Bas »).
// Même cadre que vol.spec.js (?test=1, sans réseau).
import { test, expect } from '@playwright/test';
import { waitStarted } from './sim-time.js';

const VISIBLE = 0.02;   // (CloudField.VISIBLE)

async function open(browser, quality) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto(`/?test=1&carte=campagne&qualite=${quality}`);
    await waitStarted(page);
    expect(await page.evaluate(() => window.__sim.preset)).toBe(quality);
    return { page, errors, close: () => context.close() };
}

test('mêmes nuages et même visibilité de jeu en « Bas » et en « Ultra »', async ({ browser }) => {
    const low = await open(browser, 'bas');
    const ultra = await open(browser, 'ultra');
    try {
        const both = (fn, arg) => Promise.all([low.page.evaluate(fn, arg), ultra.page.evaluate(fn, arg)]);

        // Mêmes nuages, tirés de la même graine
        const [fieldLow, fieldUltra] = await both(() => window.__sim.cloudField());
        expect(fieldLow.clouds.length).toBeGreaterThan(100);
        expect(fieldUltra).toEqual(fieldLow);

        // Cible derrière le plus gros nuage présent : ligne de visée qui traverse son cœur, 700 m de part et d'autre
        const cloud = fieldLow.clouds.filter((c) => c.rank < fieldLow.coverage).sort((a, b) => b.rx * b.rz - a.rx * a.rz)[0];
        expect(cloud, 'un nuage présent avec la couverture par défaut').toBeTruthy();
        const core = { x: cloud.x, y: cloud.y + cloud.ry * 0.4, z: cloud.z };
        const lines = {
            cachee: [{ ...core, x: core.x - 700 }, { ...core, x: core.x + 700 }],
            degagee: [{ x: core.x - 700, y: 2500, z: core.z }, { x: core.x + 700, y: 2500, z: core.z }],
        };
        const sight = (l) => window.__sim.visibility(l[0], l[1]);
        for (const [name, line] of Object.entries(lines)) {
            const [a, b] = await both(sight, line);
            expect(b, `${name} : même visibilité`).toBe(a);
            if (name === 'cachee') expect(a, 'cible derrière le nuage : cachée').toBeLessThan(VISIBLE);
            else expect(a, 'cible dégagée : visible').toBeGreaterThan(VISIBLE);
        }
        // Même densité au cœur du nuage (brouillard du « jour blanc »)
        const [dLow, dUltra] = await both((p) => window.__sim.cloudDensity(p), core);
        expect(dLow).toBeGreaterThan(0.5);
        expect(dUltra).toBe(dLow);

        // Météo Nuageux : nappe continue (non dessinée en « Bas »). Cible au-dessus de la nappe, vue d'en dessous
        // (horloge de la nappe : la même pour les deux, comme l'heure pour deux joueurs ; le temps simulé du mode test diffère)
        await both(() => { window.__sim.setCloudClock(1234); window.__sim.setWeather('nuageux'); });
        await both(() => new Promise(requestAnimationFrame));
        const [layerLow, layerUltra] = await both(() => {
            // Point où la nappe est pleine (densité au milieu de son épaisseur) près de l'origine
            for (let x = 0; x < 4000; x += 50) {
                if (window.__sim.cloudDensity({ x, y: 355, z: 0 }) > 0.9) {
                    return window.__sim.visibility({ x, y: 150, z: 0 }, { x: x + 100, y: 700, z: 0 });
                }
            }
            return null;
        });
        expect(layerLow, 'nappe pleine trouvée').not.toBeNull();
        expect(layerUltra).toBe(layerLow);
        expect(layerLow, 'cible au-dessus de la nappe : cachée').toBeLessThan(VISIBLE);

        expect(low.errors).toEqual([]);
        expect(ultra.errors).toEqual([]);
    } finally {
        await low.close();
        await ultra.close();
    }
});
