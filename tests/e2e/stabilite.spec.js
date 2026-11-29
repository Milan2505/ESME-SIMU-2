// Stabilité de l'image (pas de clignotement, chantier « rendu réaliste ») : par préréglage et par carte, avion en vol
// tenu à 600 ft au-dessus de la piste principale, caméra fixe 10 s puis vol en ligne droite à 100 kt 10 s (temps simulé).
// Chaque image dessinée est relevée en petit (tests/e2e/stabilite-sonde.js) : écart moyen entre images successives sous un
// seuil, aucune image isolée (A-B-A : une image différente de ses deux voisines, qui se ressemblent), aucun saut isolé
// (écart d'une image à la suivante plus de 4 fois celui des images autour). Causes déjà vues : exposition remise à zéro,
// table du ciel redessinée par paliers, IBL recalculé sur des valeurs de l'instant, préréglage changé en vol, et surtout
// les deux cibles du composeur échangées à chaque image (vérifié directement).
// Même cadre que vol.spec.js (?test=1, sans réseau ; ?qualite= : préréglage).
import { test, expect } from '@playwright/test';
import { waitStarted, waitPhase, waitSimSeconds } from './sim-time.js';
import { installStabilityProbe, startProbe, stopProbe, analyse } from './stabilite-sonde.js';

const CASES = [
    ...['tresbas', 'bas', 'moyen', 'haut', 'ultra'].map((qualite) => ({ carte: 'campagne', qualite })),
    ...['provence', 'ville', 'mer'].flatMap((carte) => ['bas', 'moyen', 'ultra'].map((qualite) => ({ carte, qualite }))),
];
// Seuils (luminance 0-255 sur l'image réduite) : caméra fixe presque immobile (hélice, eau, feux), vol régulier
const FIXED_MEAN = 1.5, FLIGHT_MEAN = 12;

test.use({ viewport: { width: 640, height: 360 } });

for (const { carte, qualite } of CASES) {
    test(`stabilité de l'image · ${carte} · ${qualite}`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
        await installStabilityProbe(page);
        await page.goto(`/?test=1&carte=${carte}&qualite=${qualite}`);
        await waitStarted(page);
        await page.click('#mp-vol-libre');
        await page.click(`#carte-liste button[data-carte="${carte}"]`);
        await page.click('#carte-continuer');
        await waitPhase(page, 'aerodrome');
        await page.click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await page.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.click('#depart-liste button');
        await waitPhase(page, 'vol');
        expect(await page.evaluate(() => window.__sim.preset)).toBe(qualite);
        // Cause du clignotement du 29/11/2026 : le composeur échangeait ses deux cibles à chaque image (scène dessinée une
        // image sur deux sans multi-échantillonnage ni profondeur). La scène doit être lue dans la même cible à chaque image
        const targets = await page.evaluate(() => new Promise((done) => {
            const c = window.esmeDebug.graphics.composer, seen = [];
            const step = () => { seen.push(c.readBuffer === c.renderTarget1); if (seen.length < 8) requestAnimationFrame(step); else done(seen); };
            requestAnimationFrame(step);
        }));
        expect(targets, 'scène toujours dans la cible 1 du composeur').toEqual(Array(8).fill(true));
        // Avion tenu en l'air (repère de la piste principale), immobile puis à 100 kt en ligne droite
        await page.evaluate(() => {
            const s = window.__sim, controls = s.controls, d = window.esmeDebug;
            const rw = d.airport.runways[0], ground = d.terrain.heightAt(rw.threshold.x, rw.threshold.z);
            const mid = { x: rw.threshold.x + rw.direction.x * rw.length / 2, z: rw.threshold.z + rw.direction.z * rw.length / 2 };
            const state = window.__stab = { moving: false, s: 0 };
            const after = controls.afterTick;
            controls.afterTick = (dt) => {
                after?.(dt);
                if (state.moving) state.s += 51.4 * dt;
                const m = controls.model, v = state.moving ? 51.4 : 0.01;
                m.object.position.set(mid.x - rw.direction.x * (2500 - state.s), ground + 183, mid.z - rw.direction.z * (2500 - state.s));
                m.object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, -rw.heading * Math.PI / 180);
                m.onGround = false;
                m.velocity.set(rw.direction.x * v, 0, rw.direction.z * v);
                m._angularVelocity?.set(0, 0, 0);
            };
        });
        await waitSimSeconds(page, 3);   // (caméra posée, décor du lieu construit)
        await startProbe(page);
        await waitSimSeconds(page, 10);
        const fixed = analyse(await stopProbe(page));
        await page.evaluate(() => { window.__stab.moving = true; });
        await waitSimSeconds(page, 1);
        await startProbe(page);
        await waitSimSeconds(page, 10);
        const flight = analyse(await stopProbe(page));
        test.info().annotations.push({ type: 'stabilité', description: JSON.stringify({ fixe: fixed, vol: flight }) });
        expect(fixed.images, 'images relevées, caméra fixe').toBeGreaterThan(10);
        expect(flight.images, 'images relevées, vol').toBeGreaterThan(10);
        expect(fixed.mean, 'caméra fixe : écart moyen entre images').toBeLessThan(FIXED_MEAN);
        expect(flight.mean, 'vol : écart moyen entre images').toBeLessThan(FLIGHT_MEAN);
        expect(fixed.flickers, 'caméra fixe : images isolées (clignotement)').toEqual([]);
        expect(fixed.jumps, 'caméra fixe : sauts isolés').toEqual([]);
        expect(flight.flickers, 'vol : images isolées (clignotement)').toEqual([]);
        expect(flight.jumps, 'vol : sauts isolés').toEqual([]);
        expect(errors).toEqual([]);
    });
}
