// Écrans du cockpit du F-15 (js/F15Displays.js) et HUD sans courant (js/F15Cockpit.js), lot 12 : redessinés et
// renvoyés à la carte graphique seulement quand ce qu'ils affichent change (clé du contenu). Écran éteint : noir dessiné
// une fois ; TEWS et MPCD : clé des radars affichés (place exacte) et de la page armement ; VSD : clé en attente
// (STBY), aucune quand le radar balaie. HUD sans courant : effacé une fois.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';

let draws;   // appels de dessin relevés (fillRect, fillText…)
beforeEach(() => {
    draws = 0;
    const ctx = new Proxy({}, {
        get: (target, key) => {
            if (key in target) return target[key];
            if (key === 'measureText') return () => ({ width: 10 });
            return () => { draws++; };
        },
        set: (target, key, value) => { target[key] = value; return true; },
    });
    globalThis.document = { createElement: () => { const canvas = { width: 0, height: 0, getContext: () => ctx }; ctx.canvas = canvas; return canvas; } };
});
afterEach(() => { delete globalThis.document; });

const surface = { center: new Vector3(), width: 0.1, height: 0.1 };
async function displays() {
    const { F15Displays } = await import('../js/F15Displays.js');
    const d = new F15Displays();
    d.build(new Group(), { vsd: surface, tews: surface, mpcd: surface });
    return d;
}
// Envois à la carte graphique (texture.version monte à chaque needsUpdate ; 1 à la création de la CanvasTexture)
const sent = (texture) => texture.version - 1;
const uploads = (d) => [sent(d.vsd.texture), sent(d.tews.texture), sent(d.mpcd.texture)];

const own = { position: new Vector3(0, 0, 0), heading: 0, pitchDeg: 2, rollDeg: 0, altitudeFt: 5000 };
const data = (time, extra = {}) => ({ time, delta: 1 / 15, powered: true, radarPower: true, onGround: true, own, targets: [], sites: [],
    gun: 940, masterArm: false, stores: { aa: [true, true], ag: [false, false] }, fuelLb: 12345, ...extra });

test('écrans éteints : noir dessiné et envoyé une fois, puis plus rien', async () => {
    const d = await displays();
    d.update(data(0, { powered: false }));
    assert.deepEqual(uploads(d), [1, 1, 1]);
    const drawn = draws;
    for (let i = 1; i < 30; i++) d.update(data(i / 10, { powered: false }));
    assert.deepEqual(uploads(d), [1, 1, 1]);
    assert.equal(draws, drawn, 'aucun dessin');
    d.update(data(4, { powered: true }));   // courant revenu : redessinés
    assert.deepEqual(uploads(d), [2, 2, 2]);
    d.update(data(5, { powered: false }));  // de nouveau éteints : noir une fois
    assert.deepEqual(uploads(d), [3, 3, 3]);
});

test('au sol, sans émetteur ni changement : chaque écran dessiné une fois', async () => {
    const d = await displays();
    for (let i = 0; i < 20; i++) d.update(data(i / 10));
    assert.deepEqual(uploads(d), [1, 1, 1]);
});

test('MPCD : redessiné quand un chiffre ou un pylône affiché change, pas pour un carburant sous la centaine', async () => {
    const d = await displays();
    d.update(data(0));
    d.update(data(1, { fuelLb: 12340 }));          // FUEL 12300 dans les deux cas
    assert.equal(sent(d.mpcd.texture), 1);
    d.update(data(2, { fuelLb: 12360 }));          // FUEL 12400
    assert.equal(sent(d.mpcd.texture), 2);
    d.update(data(3, { fuelLb: 12360, masterArm: true }));
    assert.equal(sent(d.mpcd.texture), 3);
    d.update(data(4, { fuelLb: 12360, masterArm: true, stores: { aa: [true, false], ag: [false, false] } }));
    assert.equal(sent(d.mpcd.texture), 4);
});

test('VSD : en attente, redessiné à l\'échelle ou à l\'assiette changée ; radar actif : à chaque passage', async () => {
    const d = await displays();
    d.update(data(0));
    d.update(data(1));
    assert.equal(sent(d.vsd.texture), 1);
    d.stepRange(1);
    d.update(data(2));
    assert.equal(sent(d.vsd.texture), 2);
    d.update(data(3, { own: { ...own, rollDeg: 0.5 } }));
    assert.equal(sent(d.vsd.texture), 3);
    for (let i = 0; i < 5; i++) d.update(data(4 + i, { onGround: false }));   // en vol : barre de balayage
    assert.equal(sent(d.vsd.texture), 8);
});

test('TEWS : redessiné quand un radar affiché bouge d\'un rien, pas sinon', async () => {
    const d = await displays();
    const site = { x: 0, z: -20000 };
    d.update(data(0, { sites: [site] }));
    d.update(data(1, { sites: [site] }));
    assert.equal(sent(d.tews.texture), 1);
    d.update(data(2, { sites: [site], own: { ...own, heading: 1e-9 } }));   // cap à peine changé : relèvement changé
    assert.equal(sent(d.tews.texture), 2);
    d.update(data(3, { sites: [site], radarPower: false }));                // STBY
    d.update(data(4, { sites: [site], radarPower: false }));
    assert.equal(sent(d.tews.texture), 3);
});

test('HUD du F-15 sans courant : effacé et envoyé une fois ; redessiné au retour du courant', async () => {
    const { F15Cockpit } = await import('../js/F15Cockpit.js');
    const hud = new F15Cockpit().hud;
    hud.mesh.visible = true;
    const off = { powered: false, weapons: null };
    for (let i = 0; i < 10; i++) hud.update(i / 10, off);
    assert.equal(sent(hud.texture), 1);
    hud._cleared = false;   // (comme après un passage avec courant : effacé de nouveau à la coupure)
    hud.update(2, off);
    hud.update(3, off);
    assert.equal(sent(hud.texture), 2);
});
