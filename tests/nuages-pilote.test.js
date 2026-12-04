// Pilote et sonde du banc des nuages « zéro défaut » (tools/nuages/pilote.mjs, sonde.mjs ; docs/nuages-zero-defaut.md
// §3.4, §3.7) : ce qui se calcule sans navigateur. Les trajectoires sont des fonctions pures du temps simulé, envoyées
// telles quelles dans la page ; tools/ n'est pas vu par ESLint : ce test garde aussi la syntaxe des deux modules. Le
// reste (placement, météo, horloge imposée, relevé) se vérifie dans le navigateur : node tools/nuages/banc.mjs --lot=e2e.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pilote from '../tools/nuages/pilote.mjs';
import * as sonde from '../tools/nuages/sonde.mjs';
import { VALEURS, MANOEUVRES, GRAINES } from '../tools/nuages/matrice.mjs';

const { G, MANOEUVRES: VOLS, etatTrajectoire, planTrajectoire } = pilote;
const DEG = Math.PI / 180;
// Angle (rad) entre l'axe avant (-Z) de l'appareil d'assiette q et l'horizontale ; inclinaison : aile droite (+X) vers le bas
const tourner = (q, v) => {
    const [x, y, z, w] = q, [a, b, c] = v;
    const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
    return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
};

test('le pilote connaît chaque valeur de la matrice : manœuvres, météos, heures, événements, graine de l\'événement', () => {
    for (const [appareil, liste] of Object.entries(MANOEUVRES)) for (const m of liste) assert.ok(VOLS[appareil]?.[m], `manœuvre ${appareil} ${m}`);
    for (const m of VALEURS.meteo) assert.ok(pilote.METEOS[m], `météo ${m}`);
    for (const h of VALEURS.heure) assert.ok(h in pilote.HEURES, `heure ${h}`);
    for (const e of VALEURS.evenement) if (e) assert.ok(pilote.EVENEMENTS.includes(e), `événement ${e}`);
    assert.equal(pilote.GRAINE_EVENEMENT, GRAINES.evenement);
});

test('trajectoire : passe au point milieu à mi-durée, vitesse et vitesse verticale de la manœuvre, bornée à [0, T]', () => {
    const milieu = { x: 1200, y: 800, z: -3400 }, cap = 60 * DEG, T = 2;
    for (const [appareil, liste] of Object.entries(VOLS)) for (const [nom, m] of Object.entries(liste)) {
        const plan = planTrajectoire(m, milieu, cap, T), e = etatTrajectoire(plan, T / 2);
        assert.ok(Math.hypot(e.x - milieu.x, e.y - milieu.y, e.z - milieu.z) < 1e-6, `${appareil} ${nom} : milieu`);
        assert.ok(Math.abs(e.cap - cap) < 1e-9, `${appareil} ${nom} : cap au milieu`);
        assert.ok(Math.abs(Math.hypot(e.vx, e.vy, e.vz) - m.V) < 1e-9, `${appareil} ${nom} : vitesse`);
        // (la vitesse est la dérivée de la position : pas de téléportation pour le diagnostic continu)
        const dt = 1 / 120, a = etatTrajectoire(plan, 1), b = etatTrajectoire(plan, 1 + dt);
        assert.ok(Math.hypot((b.x - a.x) / dt - a.vx, (b.y - a.y) / dt - a.vy, (b.z - a.z) / dt - a.vz) < 0.02 * Math.max(1, m.V), `${appareil} ${nom} : vitesse = dérivée`);
        assert.deepEqual(etatTrajectoire(plan, T + 5), etatTrajectoire(plan, T), 'figé à la fin du mouvement');
        assert.deepEqual(etatTrajectoire(plan, -1), etatTrajectoire(plan, 0), 'tenu au départ');
    }
    // Vitesses de la consigne : 700 ft/min, 5 000 ft/min, piqué de 25°, 250 m/s
    assert.ok(Math.abs(etatTrajectoire(planTrajectoire(VOLS.c172.montee, milieu, cap, T), 1).vy - 700 * 0.3048 / 60) < 1e-9);
    assert.ok(Math.abs(etatTrajectoire(planTrajectoire(VOLS.f15.montee5000, milieu, cap, T), 1).vy - 5000 * 0.3048 / 60) < 1e-9);
    assert.ok(Math.abs(etatTrajectoire(planTrajectoire(VOLS.f15.pique25, milieu, cap, T), 1).vy + 250 * Math.sin(25 * DEG)) < 1e-9);
    assert.equal(VOLS.f15.rapide.V, 250);
    assert.equal(VOLS.r44.stationnaire.V, 0);
});

test('virages : taux g tan(phi) / V, altitude constante, inclinaison de 30°, de 45° et de 5 g du côté du virage', () => {
    const T = 2;
    for (const [m, phi] of [[VOLS.c172.virage30, 30 * DEG], [VOLS.c172.virage45, 45 * DEG], [VOLS.f15['virage-serre'], Math.acos(1 / 5)]]) {
        for (const cote of [-1, 1]) {
            const plan = planTrajectoire(m, { x: 0, y: 1000, z: 0 }, 0, T, cote), debut = etatTrajectoire(plan, 0), fin = etatTrajectoire(plan, T);
            assert.ok(Math.abs((fin.cap - debut.cap) / T - cote * G * Math.tan(phi) / m.V) < 1e-9, 'taux de virage');
            assert.ok(Math.abs(fin.y - debut.y) < 1e-9, 'palier');
            // (aile du côté du virage plus basse : à droite, +X de l'appareil pointe vers le bas)
            const aile = tourner(fin.q, [1, 0, 0]);
            assert.ok(Math.abs(Math.asin(-aile[1]) - cote * phi) < 0.02, `inclinaison ${(Math.asin(-aile[1]) / DEG).toFixed(1)}° pour ${(cote * phi / DEG).toFixed(1)}°`);
            assert.ok(Math.abs(Math.hypot(...fin.q) - 1) < 1e-9, 'quaternion unitaire');
        }
    }
});

test('sonde : constantes du relevé (§3.4) et fonctions du côté Node', () => {
    assert.equal(sonde.PLEIN_LARGEUR, 320);
    assert.deepEqual(sonde.DETAIL, [256, 144]);
    assert.equal(sonde.LOINTAIN, 8000);
    // (900 images : 300 de chaque sorte de mesure, image entière, passes du composeur, passes des nuages)
    assert.deepEqual(sonde.COUT, { chauffe: 2000, images: 900 });
    for (const f of ['installer', 'armer', 'desarmer', 'attendreImages', 'demarrer', 'arreter', 'capture', 'etat']) assert.equal(typeof sonde[f], 'function', f);
});
