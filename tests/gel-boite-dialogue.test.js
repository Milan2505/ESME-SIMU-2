// US-135, relecture indépendante (15/12/2026) : une boîte confirm() du navigateur bloque le fil principal ; le temps que
// le joueur met à répondre devenait un « trou avant l'image » à l'image suivante, donc un gel grave en vol (instantané,
// envoi automatique) : « Quitter l'initiation ? », « Quitter la partie » annulé, « Fermer la partie »… Toute boîte passe
// par freezes.confirmDialog (js/sim/FreezeRecorder.js) : au retour, horloge du trou remise à la réponse (seconde relecture :
// le travail fait après la réponse reste mesuré).
// Banc : vrai enregistreur d'à-coups (installFreezeRecorder) et vrai AnomalyMonitor, horloge pilotée, navigateur factice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { AnomalyMonitor } from '../js/AnomalyMonitor.js';
import { installFreezeRecorder } from '../js/sim/FreezeRecorder.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Enregistreur installé sur un navigateur factice ; chaque image jugée comme dans Diagnostic.anomalyFreezeFrame (en vol)
function bench() {
    const clock = { t: 100_000 };
    Object.defineProperty(globalThis, 'performance', { value: { now: () => clock.t }, configurable: true, writable: true });
    globalThis.window = { addEventListener() {}, confirm: () => true };
    globalThis.document = { hidden: false, addEventListener() {}, getElementById: () => null };
    const found = [];
    const monitor = new AnomalyMonitor({ now: () => clock.t, onAnomaly: (e) => found.push(e) });
    const S = {
        anomalies: monitor, multiplayer: { players: new Map() }, weapons: { inFlight: [], aaInFlight: [] }, aircraftType: 'c172', chaseView: false,
        diagnostic: { anomalyFreezeFrame: (image, gap) => monitor.freeze(image + gap, 'vol'), anomalyLongTask() {} },
    };
    const setIntervalBefore = globalThis.setInterval;
    globalThis.setInterval = () => 0;   // (relevé du journal chaque seconde : pas dans ce banc)
    let recorder;
    try { recorder = installFreezeRecorder(S); } finally { globalThis.setInterval = setIntervalBefore; }
    // Une image de 16 ms (vol), précédée de `gap` ms sans image ; pas manqués jugés comme dans Diagnostic.anomalyFrame
    const frame = (gap = 0) => {
        clock.t += gap;
        recorder.freezeFrameStart(clock.t);
        clock.t += 16;
        recorder.lap('vol');
        recorder.freezeFrameEnd();
        const delta = (gap + 16) / 1000;
        monitor.missed(delta > 0.1 && delta < 5 ? delta - 0.1 : 0, true);
    };
    return { clock, found, monitor, recorder, frame, types: () => found.map((e) => e.type) };
}

test('US-135 : vraie image figée de 2 s en vol (sans boîte) : gel grave, pas manqués, à-coup noté', () => {
    const b = bench();
    b.frame();
    b.frame();
    b.frame(2000);
    assert.deepEqual(b.types(), ['gel', 'pas-manques']);
    assert.equal(b.found[0].gravite, 'grave');
    assert.equal(b.found[0].valeurs.ms, 2016);
    assert.equal(b.recorder.freezeLog.length, 1);
});

test('US-135 : réponse à confirm() après 2 s en vol : ni gel, ni pas manqués, ni à-coup ; réponse du joueur rendue', () => {
    for (const answer of [false, true]) {
        const b = bench();
        b.frame();
        b.frame();
        window.confirm = (message) => {
            assert.equal(message, 'Quitter l\'initiation ?');
            b.clock.t += 2000;   // (le joueur lit et répond : fil principal tenu, aucune image)
            return answer;
        };
        assert.equal(b.recorder.confirmDialog('Quitter l\'initiation ?'), answer);
        b.frame();
        b.frame();
        assert.deepEqual(b.types(), [], `réponse ${answer}`);
        assert.equal(b.recorder.freezeLog.length, 0, 'aucun à-coup noté');
        // (images suivantes jugées de nouveau : un vrai gel juste après est noté, ses pas manqués aussi)
        b.frame(1500);
        assert.deepEqual(b.types(), ['gel', 'pas-manques']);
    }
});

test('US-135 : travail de plus de 1 s fait après la réponse, dans le même gestionnaire : gel noté (seconde relecture)', () => {
    const b = bench();
    b.frame();
    b.frame();
    window.confirm = () => { b.clock.t += 2000; return true; };
    b.recorder.confirmDialog('Fermer la partie ?');
    b.frame(1500);   // (fermeture de la partie après la réponse : 1,5 s sans image)
    assert.equal(b.types()[0], 'gel');
    assert.equal(b.found[0].valeurs.ms, 1516, 'seul le travail d\'après la réponse, pas le temps de lecture');
});

test('US-135 : boîte du navigateur qui lève une erreur : mesure remise à zéro quand même', () => {
    const b = bench();
    b.frame();
    window.confirm = () => { b.clock.t += 3000; throw new Error('boîte refusée'); };
    assert.throws(() => b.recorder.confirmDialog('Fermer la partie ?'), /boîte refusée/);
    b.frame();
    assert.deepEqual(b.types(), []);
});

// Fichiers du jeu (publiés) : js/**, simulator.js, sw.js, index.html, manuel.* (sans lib/, tests/, tools/)
function gameFiles() {
    const out = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) walk(path);
            else if (/\.(js|mjs|html)$/.test(entry.name)) out.push(path);
        }
    };
    walk(join(ROOT, 'js'));
    for (const name of readdirSync(ROOT)) if (/^(simulator\.js|sw\.js|index\.html|manuel\..*\.?(js|html))$/.test(name)) out.push(join(ROOT, name));
    return out;
}

test('US-135 : aucun appel direct à confirm(), alert() ou prompt() dans le jeu : seulement par freezes.confirmDialog', () => {
    const direct = [];
    for (const file of gameFiles()) {
        const rel = relative(ROOT, file).split('\\').join('/');
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
            const code = line.replace(/\/\/.*$/, '');
            // (window.confirm de la porte elle-même : seul appel permis)
            if (rel === 'js/sim/FreezeRecorder.js' && /window\.confirm\(message\)/.test(code)) return;
            if (/(?<![\w.$])(?:window\.)?(?:confirm|alert|prompt)\s*\(/.test(code)) direct.push(`${rel}:${i + 1} ${line.trim().slice(0, 90)}`);
        });
    }
    assert.deepEqual(direct, []);
});
