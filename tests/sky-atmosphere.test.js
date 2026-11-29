// Atmosphère physique (js/SkyAtmosphere.js) : transmittance contre les épaisseurs optiques des constantes, table et son
// paramétrage, couleurs connues du ciel (zénith bleu de jour, soleil et horizon rougis au coucher)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EARTH, transmittanceToTop, transmittanceUV, transmittanceFromUV, transmittanceTable, sunTransmittance, skyRadiance } from '../js/SkyAtmosphere.js';

const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what} : ${a} (attendu ${b} ± ${tol})`);

test('transmittance verticale au niveau de la mer : exp(-épaisseur optique) des constantes', () => {
    const t = transmittanceToTop(0, 1);
    // Épaisseurs : Rayleigh β × H, Mie β × H, ozone : intégrale de la tente = β × largeur
    for (let c = 0; c < 3; c++) {
        const depth = EARTH.rayleigh[c] * EARTH.rayleighHeight + EARTH.mieExtinction * EARTH.mieHeight + EARTH.ozone[c] * EARTH.ozoneWidth;
        close(t[c], Math.exp(-depth), 0.005, `canal ${c}`);
    }
    assert.ok(t[0] > t[1] && t[1] > t[2], 'le bleu est le plus atténué');
});

test('soleil sous l\'horizon : transmittance nulle ; plus haut, moins atténué', () => {
    assert.deepEqual(transmittanceToTop(0, -0.1), [0, 0, 0]);
    assert.ok(transmittanceToTop(3000, 0.2)[2] > transmittanceToTop(0, 0.2)[2]);
});

test('paramétrage de la table : aller-retour', () => {
    for (const [h, mu] of [[0, 0.01], [500, 0.5], [12000, 0.9], [40000, -0.05]]) {
        const [u, v] = transmittanceUV(h, mu);
        assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1);
        const back = transmittanceFromUV(u, v);
        close(back.h, h, 1, 'altitude');
        close(back.mu, mu, 1e-6, 'mu');
    }
    const table = transmittanceTable(16, 8);
    assert.equal(table.data.length, 16 * 8 * 4);
});

test('soleil couchant rougi : rouge > vert > bleu, et bien moins lumineux qu\'à 40°', () => {
    const low = sunTransmittance(0, 2), high = sunTransmittance(0, 40);
    assert.ok(low[0] > low[1] && low[1] > low[2], `couleur ${low}`);
    assert.ok(low[1] < 0.5 * high[1]);
});

test('ciel de jour : zénith bleu ; au coucher, horizon côté soleil plus rouge que le zénith', () => {
    const sunDay = [0, Math.sin(Math.PI / 4), Math.cos(Math.PI / 4)];
    const zenith = skyRadiance(0, [0, 1, 0], sunDay);
    assert.ok(zenith[2] > zenith[1] && zenith[1] > zenith[0], `zénith ${zenith}`);
    const e = 3 * Math.PI / 180, sunset = [0, Math.sin(e), Math.cos(e)];
    const horizon = skyRadiance(0, [0, Math.sin(0.02), Math.cos(0.02)], sunset);
    const top = skyRadiance(0, [0, 1, 0], sunset);
    assert.ok(horizon[0] / horizon[2] > top[0] / top[2], `horizon ${horizon}, zénith ${top}`);
    // Plus haut en altitude, ciel plus sombre (moins d'air au-dessus)
    const high = skyRadiance(10000, [0, 1, 0], sunDay);
    assert.ok(high[2] < zenith[2]);
});
