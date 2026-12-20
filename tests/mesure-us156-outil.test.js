// Outil de mesure d'US-156 (tools/mesure-us156.mjs) : il remplace, le temps d'un essai lancé par node, des constantes de
// STALL (js/RigidBodyModel.js, exporté pour lui) et des tables de C172P_AERO (js/data/C172pAero.js), qui sont des objets
// partagés. Importé (par un test ou un autre outil), il ne doit rien lancer ni rien modifier : sinon tout ce qui suit
// l'import volerait sur des constantes changées (réserve M3 de la relecture d'US-156).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STALL } from '../js/RigidBodyModel.js';
import { C172P_AERO } from '../js/data/C172pAero.js';

test('outil US-156 importé : STALL et C172P_AERO intacts, aucune mesure lancée', async () => {
    const stall = JSON.stringify(STALL), aero = JSON.stringify(C172P_AERO);
    const argv = process.argv;
    // Arguments d'un essai qui, si l'outil les lisait à l'import, changeraient les deux objets et lanceraient les critères
    process.argv = [argv[0], argv[1], 'criteres', JSON.stringify({ STALL: { round: 0, separateTime: 9 }, AERO: { Clb: 0 } })];
    const lines = [], log = console.log;
    console.log = (...a) => lines.push(a.join(' '));
    try {
        await import('../tools/mesure-us156.mjs');
    } finally {
        console.log = log;
        process.argv = argv;
    }
    assert.equal(JSON.stringify(STALL), stall);
    assert.equal(JSON.stringify(C172P_AERO), aero);
    assert.deepEqual(lines, []);
});
