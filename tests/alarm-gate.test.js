// Alarmes affichées (js/AlarmGate.js) : seulement en vol, hystérésis 0,3 s / 1 s, jamais de bascule image par image,
// seuils par appareil, incidence filtrée à basse vitesse (rapport iPhone du 03/12/2026 : DÉCROCHAGE au sol à 7 kt, qui
// scintillait)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AlarmGate, StallAlarm, STALL_ALARMS, ON_DELAY, OFF_DELAY } from '../js/AlarmGate.js';

const DEG = Math.PI / 180;

// Fait tourner une alarme pendant `seconds` à `fps` images/s ; rend les transitions (temps, état)
function run(update, seconds, fps, t0 = 0) {
    const dt = 1 / fps, changes = [];
    let last = null;
    for (let i = 1; i <= Math.round(seconds * fps); i++) {
        const t = t0 + i * dt;
        const on = update(dt, t);
        if (on !== last) changes.push([+t.toFixed(4), on]);
        last = on;
    }
    return changes;
}

test('hystérésis : allumée après 0,3 s au-delà du seuil, éteinte après 1 s en dessous, à 60, 30 et 15 i/s', () => {
    assert.equal(ON_DELAY, 0.3);
    assert.equal(OFF_DELAY, 1);
    for (const fps of [60, 30, 15]) {
        const gate = new AlarmGate();
        // seuil franchi de 1 s à 3 s
        const changes = run((dt, t) => gate.update(dt, t > 1 && t <= 3), 6, fps);
        const on = changes.find(([, s]) => s)[0], off = changes.filter(([, s]) => !s).at(-1)[0];
        assert.ok(on >= 1.3 - 1e-6 && on <= 1.3 + 1 / fps + 1e-6, `${fps} i/s : allumée à ${on} s`);
        assert.ok(off >= 4 - 1e-6 && off <= 4 + 1 / fps + 1e-6, `${fps} i/s : éteinte à ${off} s`);
        assert.equal(changes.length, 3, `${fps} i/s : une seule apparition (${JSON.stringify(changes)})`);
    }
});

test('jamais de bascule image par image : seuil qui oscille à chaque image ou à 4 Hz', () => {
    const gate = new AlarmGate();
    let n = 0;
    const flicker = run(() => gate.update(1 / 60, n++ % 2 === 0), 5, 60);
    assert.deepEqual(flicker.map(([, s]) => s), [false], 'bascule à chaque image : jamais allumée');
    // 4 Hz (0,125 s dessus, 0,125 s dessous) : jamais 0,3 s d'affilée
    const g2 = new AlarmGate();
    assert.deepEqual(run((dt, t) => g2.update(dt, Math.floor(t * 8) % 2 === 0), 5, 60).map(([, s]) => s), [false]);
    // Allumée puis seuil qui oscille : reste allumée, aucune extinction de moins de 1 s
    const g3 = new AlarmGate();
    const changes = run((dt, t) => g3.update(dt, t < 1 || Math.floor(t * 8) % 2 === 0), 5, 60);
    assert.deepEqual(changes.map(([, s]) => s), [false, true]);
});

test('hors du vol (allowed faux) : éteinte aussitôt, et le compte repart de zéro', () => {
    const gate = new AlarmGate();
    run((dt) => gate.update(dt, true), 1, 60);
    assert.equal(gate.active, true);
    assert.equal(gate.update(1 / 60, true, false), false);
    // 0,2 s au-delà, puis hors du vol une image, puis 0,2 s : jamais allumée (pas de reste)
    const g2 = new AlarmGate();
    run((dt) => g2.update(dt, true), 0.2, 60);
    g2.update(1 / 60, true, false);
    run((dt) => g2.update(dt, true), 0.2, 60);
    assert.equal(g2.active, false);
});

// Décrochage
const flying = (extra = {}) => ({ allowed: true, onGround: false, crashed: false, kias: 60, margin: 1 * DEG, stalled: false, ...extra });

test('décrochage : jamais au sol, au roulage à 7 kt, hors du vol, sous la vitesse minimale ; R44 sans objet', () => {
    for (const type of ['c172', 'f15', 'r44']) {
        const cases = {
            'au sol, incidence au-delà': flying({ onGround: true, kias: 7, margin: 30 * DEG }),
            'hors du vol (accueil, hangar, départ, rejeu)': flying({ allowed: false, kias: 120 }),
            'en l\'air sous la vitesse minimale': flying({ kias: (STALL_ALARMS[type]?.minKias ?? 50) - 1 }),
            'écrasé': flying({ crashed: true }),
        };
        for (const [label, state] of Object.entries(cases)) {
            const alarm = new StallAlarm(type);
            assert.deepEqual(run((dt) => alarm.update(dt, state), 5, 60).map(([, s]) => s), [false], `${type} : ${label}`);
        }
    }
    const heli = new StallAlarm('r44');
    run((dt) => heli.update(dt, flying({ kias: 100, margin: 20 * DEG })), 5, 60);
    assert.equal(heli.active, false, 'R44 : jamais');
    assert.equal(STALL_ALARMS.r44, null);
    assert.equal(STALL_ALARMS.c172.banner, true);
    assert.equal(STALL_ALARMS.f15.banner, false, 'F-15 : tonalité d\'incidence, pas de bandeau de Cessna');
    assert.equal(STALL_ALARMS.f15.tone, true);
});

test('décrochage du Cessna en vol : une seule apparition, sans scintillement, à 60, 30 et 15 i/s', () => {
    for (const fps of [60, 30, 15]) {
        const alarm = new StallAlarm('c172');
        // 5 s en vol sous le seuil, puis incidence qui monte au-delà (avertisseur), décrochage de 2 s avec une incidence
        // qui saute de part et d'autre du seuil (buffet), ressource : sous le seuil
        const changes = run((dt, t) => {
            const noise = Math.sin(t * 40) * 1.5 * DEG;
            const margin = t < 5 ? -3 * DEG : t < 9 ? 0.5 * DEG + noise : -4 * DEG;
            return alarm.update(dt, flying({ kias: t < 9 ? 48 : 70, margin, stalled: t > 6 && t < 8 }));
        }, 14, fps);
        assert.deepEqual(changes.map(([, s]) => s), [false, true, false], `${fps} i/s : ${JSON.stringify(changes)}`);
        assert.ok(changes[1][0] >= 5.3 - 1e-6, 'allumée au plus tôt 0,3 s après le seuil');
    }
});

test('rebonds au toucher et rotation : pas d\'alarme (1 s en l\'air avant de compter)', () => {
    const alarm = new StallAlarm('c172');
    // Rebonds : 0,6 s en l'air, 0,2 s au sol, plusieurs fois, incidence au-delà du seuil et vitesse de toucher
    const changes = run((dt, t) => alarm.update(dt, flying({ kias: 45, margin: 2 * DEG, onGround: t % 0.8 > 0.6 })), 6, 60);
    assert.deepEqual(changes.map(([, s]) => s), [false]);
});

test('incidence filtrée à basse vitesse : un pic d\'incidence de 0,4 s près de la vitesse minimale ne déclenche rien', () => {
    const slow = new StallAlarm('c172');
    // 0,4 s au-delà (plus que ON_DELAY) à 27 kt : filtrée ; la même chose à 80 kt allume
    const gust = (kias) => (dt, t) => slow.update(dt, flying({ kias, margin: t > 2 && t < 2.4 ? 3 * DEG : -2 * DEG }));
    assert.deepEqual(run(gust(27), 5, 60).map(([, s]) => s), [false]);
    const fast = new StallAlarm('c172');
    const changes = run((dt, t) => fast.update(dt, flying({ kias: 80, margin: t > 2 && t < 2.4 ? 3 * DEG : -2 * DEG })), 5, 60);
    assert.deepEqual(changes.map(([, s]) => s), [false, true, false]);
});

test('F-15 : tonalité d\'incidence en vol au-delà du seuil, jamais au roulage', () => {
    const jet = new StallAlarm('f15');
    assert.deepEqual(run((dt) => jet.update(dt, flying({ kias: 150, margin: 2 * DEG })), 2, 60).map(([, s]) => s), [false, true]);
    const taxi = new StallAlarm('f15');
    assert.deepEqual(run((dt) => taxi.update(dt, flying({ onGround: true, kias: 7, margin: 40 * DEG })), 3, 60).map(([, s]) => s), [false]);
});
