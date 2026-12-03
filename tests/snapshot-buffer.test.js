// Tampon des avions distants (lot 10, js/SnapshotBuffer.js) : un F-15 vire en cercle (300 m/s, rayon 2 000 m) ; il
// envoie son état toutes les 0,15 s (Multiplayer.js, MIN_INTERVAL) à travers un relais simulé : latence 80 ms plus une
// gigue de 0 à 120 ms, 5 % de messages perdus, horloges des deux pages décalées de 12 345 s. Affichage à 60 images/s.
// Attendu : l'avion montré reste sur le cercle (écart au rayon), avance sans à-coup (écart de vitesse d'une image à
// l'autre) ; la même trajectoire, prédite comme avant le 03/12/2026 (vitesse × ancienneté, recalage exponentiel),
// donne des écarts bien plus grands (relevés dans le message).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { SnapshotBuffer, MAX_EXTRAPOLATION } from '../js/SnapshotBuffer.js';
import { seededRandom } from '../js/Random.js';

const R = 2000, SPEED = 300, W = SPEED / R;
const truth = (t) => ({ p: [R * Math.cos(W * t), 1000, R * Math.sin(W * t)], v: [-SPEED * Math.sin(W * t), 0, SPEED * Math.cos(W * t)], q: [0, 0, 0, 1] });
const CLOCK = 12345e3;   // ms : horloge du récepteur - horloge de l'expéditeur

// Messages reçus : [instant de réception (ms, récepteur), envoi (ms, expéditeur), état]
function relay({ seconds = 30, drop = 0.05, latency = 80, jitter = 120, seed = 3 } = {}) {
    const random = seededRandom(seed), out = [];
    for (let sent = 1000; sent < seconds * 1000; sent += 150) {
        if (random() < drop) continue;
        out.push([sent + CLOCK + latency + random() * jitter, sent, truth(sent / 1000)]);
    }
    return out.sort((a, b) => a[0] - b[0]);
}

// Affichage à 60 images/s ; rend les écarts : au rayon (m), de vitesse d'une image à l'autre (m/s)
function play(messages, show) {
    let k = 0, radial = 0, jerk = 0, last = null, lastSpeed = null;
    const frame = 1000 / 60, start = messages[0][0] + 1000, end = messages[messages.length - 1][0];
    for (let now = start; now < end; now += frame) {
        while (k < messages.length && messages[k][0] <= now) show.receive(messages[k++], now);
        const p = show.position(now, frame / 1000);
        radial = Math.max(radial, Math.abs(Math.hypot(p.x, p.z) - R));
        if (last) {
            const speed = p.distanceTo(last) / (frame / 1000);
            if (lastSpeed !== null) jerk = Math.max(jerk, Math.abs(speed - lastSpeed));
            lastSpeed = speed;
        }
        last = p.clone();
    }
    return { radial, jerk };
}

const buffered = () => {
    const buffer = new SnapshotBuffer(), p = new Vector3(), q = new Quaternion();
    return {
        receive: ([at, sent, s]) => buffer.push(sent, at, s.p, s.v, s.q),
        position: (now) => { buffer.sample(now, p, q); return p; },
    };
};
// Prédiction d'avant le 03/12/2026 (RemotePlayers : position reçue + vitesse × âge, recalage POSITION_CORRECTION = 3)
const predicted = () => {
    let state = null, receivedAt = 0;
    const p = new Vector3(), target = new Vector3(), v = new Vector3();
    return {
        receive: ([at, , s]) => { state = s; receivedAt = at; if (p.lengthSq() === 0) p.fromArray(s.p); },
        position: (now, delta) => {
            const age = Math.min(1, (now - receivedAt) / 1000 + 0.1);
            v.fromArray(state.v);
            target.fromArray(state.p).addScaledVector(v, age);
            p.addScaledVector(v, delta).lerp(target, 1 - Math.exp(-3 * delta));
            return p;
        },
    };
};

test('F-15 en virage, relais avec gigue et pertes : sur sa trajectoire et sans à-coup', (t) => {
    const messages = relay();
    const now = play(messages, buffered()), before = play(messages, predicted());
    const report = `tampon : ${now.radial.toFixed(2)} m, ${now.jerk.toFixed(2)} m/s ; prédiction d'avant : ${before.radial.toFixed(2)} m, ${before.jerk.toFixed(2)} m/s`;
    t.diagnostic(report);
    assert.ok(now.radial < 1, `écart au cercle (${report})`);
    assert.ok(now.jerk < 10, `à-coups de vitesse d'une image à l'autre (${report})`);
    assert.ok(now.radial < before.radial / 3 && now.jerk < before.jerk, `mieux qu'avant (${report})`);
});

test('horloge commune : l\'avion est montré ~0,2 s dans le passé de l\'expéditeur, quel que soit le décalage des horloges', () => {
    const buffer = new SnapshotBuffer(), p = new Vector3(), q = new Quaternion();
    // latence fixe de 50 ms (le plus court trajet : écart d'horloge estimé exactement)
    for (let sent = 0; sent <= 3000; sent += 150) buffer.push(sent, sent + CLOCK + 50, truth(sent / 1000).p, truth(sent / 1000).v, [0, 0, 0, 1]);
    const now = 3000 + CLOCK + 50;
    buffer.sample(now, p, q);
    const expected = new Vector3().fromArray(truth(3 - 0.2).p);
    assert.ok(p.distanceTo(expected) < 0.05, `écart ${p.distanceTo(expected)} m`);
    assert.equal(buffer.extrapolated, 0);
});

test('messages arrêtés : prédiction limitée puis arrêt ; message en double ou en retard ignoré ; page rechargée', () => {
    const buffer = new SnapshotBuffer(), p = new Vector3(), q = new Quaternion();
    const s = (t) => truth(t);
    for (let sent = 0; sent <= 1500; sent += 150) buffer.push(sent, sent + CLOCK, s(sent / 1000).p, s(sent / 1000).v, s(0).q);
    assert.equal(buffer.push(1350, 1350 + CLOCK + 400, s(1.35).p, s(1.35).v, s(0).q), false, 'en retard');
    buffer.sample(1500 + CLOCK + 3000, p, q);
    const last = new Vector3().fromArray(s(1.5).p), v = new Vector3().fromArray(s(1.5).v);
    assert.ok(p.distanceTo(last.clone().addScaledVector(v, MAX_EXTRAPOLATION)) < 1e-6, 'arrêté après la prédiction');
    assert.ok(buffer.extrapolated > MAX_EXTRAPOLATION);
    // (l'expéditeur recharge sa page : son horloge repart de zéro)
    assert.equal(buffer.push(100, 1500 + CLOCK + 4000, s(0).p, s(0).v, s(0).q), true);
    assert.equal(buffer.samples.length, 1);
});

test('remise au départ (saut de plusieurs kilomètres) : pas de courbe à travers la carte', () => {
    const buffer = new SnapshotBuffer(), p = new Vector3(), q = new Quaternion();
    const s = (t) => truth(t);
    for (let sent = 0; sent <= 1500; sent += 150) buffer.push(sent, sent + CLOCK, s(sent / 1000).p, s(sent / 1000).v, s(0).q);
    buffer.push(1650, 1650 + CLOCK, [5000, 10, 5000], [0, 0, 0], [0, 0, 0, 1]);
    buffer.push(1800, 1800 + CLOCK, [5000, 10, 5000], [0, 0, 0], [0, 0, 0, 1]);
    for (let now = 1500; now <= 2200; now += 16) {
        buffer.sample(now + CLOCK, p, q);
        const onCircle = Math.abs(Math.hypot(p.x, p.z) - R) < 1, atNew = p.distanceTo(new Vector3(5000, 10, 5000)) < 1e-6;
        assert.ok(onCircle || atNew, `entre les deux (${now} ms) : ${p.toArray().map((x) => x.toFixed(0))}`);
    }
});
