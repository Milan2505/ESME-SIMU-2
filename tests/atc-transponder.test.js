// Panne du transpondeur (lot 11) : le contrôleur signale une fois, en contact, en vol et dans sa zone, qu'il ne reçoit
// pas la réponse du transpondeur (ATC.setTransponderReply, branché par js/sim/AtcWindow.js sur la panne) ; sans panne,
// rien ne change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATC } from '../js/ATC.js';
import { Airport, AIRPORTS } from '../js/Airport.js';
import { Wind } from '../js/Wind.js';

const FT = 0.3048;
const voices = { stop() {}, setLanguage() {}, cancelRequests() {}, prepare() { return null; } };

function makeAtc() {
    const airport = new Airport(AIRPORTS.esme);
    const wind = new Wind();
    wind.set({ wind: 270, knots: 5, variation: 0, real: true });
    wind.base = 270;
    const atc = new ATC({ airport, wind, voices });
    atc.voice = false;
    const said = [];
    atc._say = (station, fr) => said.push(fr().text);   // (messages spontanés du contrôleur relevés)
    const [a, b] = airport.runways;
    const center = { x: (a.threshold.x + b.threshold.x) / 2, z: (a.threshold.z + b.threshold.z) / 2 };
    return { atc, said, center };
}
// En vol au-dessus du terrain pendant `seconds` s
function fly(atc, center, seconds, dx = 0) {
    for (let t = 0; t < seconds; t += 0.1) {
        atc.update(0.1, { position: { x: center.x + dx, y: 1500 * FT, z: center.z }, heading: 0, onGround: false,
            agl: 1200, speed: 50, engine: true, active: true, traffic: [] });
    }
}
const noReply = (said) => said.filter((text) => /transpondeur/.test(text) && /ne reçois pas/.test(text));

test('transpondeur en panne : message une fois en contact, en vol, dans la zone', () => {
    const { atc, said, center } = makeAtc();
    atc.contact = true;
    atc.setTransponderReply(false);
    fly(atc, center, 5);
    assert.equal(noReply(said).length, 0, 'pas avant le délai');
    fly(atc, center, 60);
    assert.equal(noReply(said).length, 1, 'une fois');
    // réparé puis de nouveau en panne : signalé de nouveau
    atc.setTransponderReply(true);
    fly(atc, center, 5);
    atc.setTransponderReply(false);
    fly(atc, center, 30);
    assert.equal(noReply(said).length, 2);
});

test('transpondeur en panne : rien hors contact ou hors zone ; sans panne : rien', () => {
    let { atc, said, center } = makeAtc();
    atc.setTransponderReply(false);
    fly(atc, center, 60);
    assert.equal(noReply(said).length, 0, 'pas en contact');
    ({ atc, said, center } = makeAtc());
    atc.contact = true;
    atc.setTransponderReply(false);
    fly(atc, center, 60, (atc.zoneNm + 2) * 1852);
    assert.equal(noReply(said).length, 0, 'hors zone');
    ({ atc, said, center } = makeAtc());
    atc.contact = true;
    assert.equal(atc.transponderReply, true, 'réponse reçue par défaut');
    fly(atc, center, 60);
    assert.equal(noReply(said).length, 0, 'sans panne');
});
