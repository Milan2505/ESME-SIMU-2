// Contrôle aérien de LFMA sur la carte « Provence » (lot 7) : indicatifs et fréquences de l'AIP, piste en service selon le
// vent, retour par un point d'entrée VFR publié (Approche -> Tour -> verticale du point -> vent arrière à l'altitude du
// tour de piste), sortie par un point VFR, ATIS ; ESME (cartes inventées) inchangé. Sources : data/provence/lfma.json
// (AD 2 LFMA.18, VAC LFMA TXT 01 et 03).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ATC } from '../js/ATC.js';
import { Airport, AIRPORTS } from '../js/Airport.js';
import { Wind } from '../js/Wind.js';
import { lfmaAirportConfig, worldOf, VFR_POINTS, CIRCUIT_ALTITUDE_FT } from '../js/Provence.js';

const lfma = JSON.parse(readFileSync(new URL('../data/provence/lfma.json', import.meta.url), 'utf8'));
const NM = 1852, FT = 0.3048;
const voices = { stop() {}, setLanguage() {}, cancelRequests() {}, prepare() { return null; } };

function makeAtc(config, windFrom = 150) {
    const airport = new Airport(config);
    const wind = new Wind();
    wind.set({ wind: windFrom, knots: 8, variation: 0, real: true });
    wind.base = windFrom;   // (vent moyen sans la dérive lente : ATC.js lit wind.base)
    const atc = new ATC({ airport, wind, voices });
    atc.voice = false;
    return { atc, airport };
}
// Avion en vol au point (lat, lon), altitude en ft, cap en °
function flyAt(atc, { lat, lon, x, z, ft = 2000, heading = 0 }) {
    const p = lat !== undefined ? worldOf(lat, lon) : { x, z };
    atc.update(0.1, { position: { x: p.x, y: ft * FT, z: p.z }, heading, onGround: false, agl: ft - 350, speed: 50, engine: true, active: true, traffic: [] });
}
const option = (atc, id) => {
    const o = atc.options.find((opt) => opt.id === id);
    assert.ok(o, `message « ${id} » proposé (proposés : ${atc.options.map((opt) => opt.id).join(', ')})`);
    return o;
};
// Le pilote envoie le message ; réponse du contrôleur (texte), collationnement fait
function send(atc, id) {
    const o = option(atc, id);
    o.action?.();
    const reply = o.reply?.();
    reply?.then?.();
    return reply;
}

test('Provence : indicatifs et fréquences de LFMA (AD 2 LFMA.18), ESME inchangé', () => {
    const { atc } = makeAtc(lfmaAirportConfig());
    const byId = Object.fromEntries(atc.stations.map((s) => [s.id, s]));
    const mhz = (service) => lfma.frequences.find((f) => f.service === service).mhz;
    assert.equal(byId.ground.name, 'Aix Sol');
    assert.equal(byId.ground.frequency, mhz('sol'));
    assert.equal(byId.tower.name, 'Aix Tour');
    assert.equal(byId.tower.frequency, mhz('tour'));
    assert.equal(byId.approach.name, 'Provence Approche');
    assert.equal(byId.approach.frequency, mhz('approche'));
    assert.equal(byId.info.name, 'Provence Information');
    assert.equal(byId.info.frequency, mhz('information'));
    assert.equal(atc.zoneNm, 4);
    const esme = makeAtc(AIRPORTS.esme).atc;
    assert.equal(esme.stations.find((s) => s.id === 'tower').name, 'ESME Tour');
    assert.equal(esme.zoneNm, 1);
    assert.equal(esme.vfrPoints.length, 0);
});

test('Provence : piste en service selon le vent, circuit à l\'est (main gauche en 14, main droite en 32)', () => {
    for (const [from, name, hand] of [[150, '14', 'left'], [120, '14', 'left'], [330, '32', 'right'], [300, '32', 'right']]) {
        const { atc } = makeAtc(lfmaAirportConfig(), from);
        flyAt(atc, { lat: 43.505, lon: 5.367, ft: 1500 });
        assert.equal(atc.s.active.name, name, `vent du ${from}`);
        assert.equal(atc.s.active.circuit, hand);
    }
    assert.equal(lfma.tour_de_piste.cote, 'est');
    assert.equal(lfma.tour_de_piste.altitude_ft, CIRCUIT_ALTITUDE_FT);
});

test('Provence : points VFR du jeu = VAC TXT 03', () => {
    assert.deepEqual(VFR_POINTS.map((p) => p.id), lfma.points_vfr.map((p) => p.id));
    for (const p of VFR_POINTS) {
        const ref = lfma.points_vfr.find((r) => r.id === p.id);
        assert.ok(Math.abs(p.lat - ref.lat) < 1e-5 && Math.abs(p.lon - ref.lon) < 1e-5, p.id);
        assert.equal(p.entry, !/instruction/.test(ref.usage), `${p.id} : point d'entrée / sortie`);
    }
});

test('Provence : retour par AE (Approche, Tour, verticale du point, vent arrière à 1500 ft)', () => {
    const { atc } = makeAtc(lfmaAirportConfig(), 150);
    const ae = lfma.points_vfr.find((p) => p.id === 'AE');
    const aeWorld = worldOf(ae.lat, ae.lon);
    // 6 NM à l'est de AE, sur la fréquence de PROVENCE Approche
    atc.setFrequency('approach');
    flyAt(atc, { x: aeWorld.x + 6 * NM, z: aeWorld.z, ft: 2500, heading: 270 });
    let reply = send(atc, 'approachIn');
    assert.match(reply.message.text, /rejoignez AE, rappelez avant AE/);
    assert.match(reply.message.speech, /Alpha Echo/);
    assert.equal(atc.state, 'appIn');
    assert.ok(!atc.options.some((o) => o.id === 'report2nm'), 'trop loin du point pour appeler la Tour');
    // 4 NM avant AE : l'Approche passe l'avion à la Tour
    flyAt(atc, { x: aeWorld.x + 4 * NM, z: aeWorld.z, ft: 2000, heading: 270 });
    reply = send(atc, 'report2nm');
    assert.match(reply.message.text, /contactez Aix Tour 118\.755/);
    atc.setFrequency('tower');
    flyAt(atc, { x: aeWorld.x + 3.5 * NM, z: aeWorld.z, ft: 2000, heading: 270 });
    reply = send(atc, 'inboundJoin');
    assert.match(reply.message.text, /rappelez verticale AE/);
    assert.match(reply.message.text, /piste 14 en service/);
    assert.equal(atc.state, 'entry');
    // Verticale AE : intégration vent arrière main gauche 14, à l'altitude publiée du circuit
    flyAt(atc, { x: aeWorld.x + 200, z: aeWorld.z, ft: 2000, heading: 270 });
    reply = send(atc, 'entryReport');
    assert.match(reply.message.text, /rejoignez vent arrière main gauche piste 14, 1500 pieds, rappelez vent arrière/);
    assert.equal(atc.state, 'inbound');
});

test('Provence : sortie du circuit par le point VFR de la direction annoncée, puis PROVENCE Approche', () => {
    const { atc } = makeAtc(lfmaAirportConfig(), 150);
    atc.setFrequency('tower');
    atc.contact = true;
    atc.contacted.add('tower');
    atc.state = 'circuit';
    atc._airborne = true;   // (en vol depuis le décollage : pas d'appel « décollé sans autorisation »)
    flyAt(atc, { lat: 43.52, lon: 5.37, ft: 1500, heading: 10 });
    let reply = send(atc, 'leaveCircuit');
    assert.match(reply.message.text, /sortie par AT, rappelez verticale AT/);
    assert.equal(atc.state, 'leaving');
    assert.ok(!atc.options.some((o) => o.id === 'exitReport'), 'pas encore au point');
    const at = lfma.points_vfr.find((p) => p.id === 'AT');
    flyAt(atc, { lat: at.lat - 0.005, lon: at.lon, ft: 2000, heading: 10 });
    reply = send(atc, 'exitReport');
    assert.match(reply.message.text, /contactez Provence Approche 124\.355/);
    assert.equal(atc.state, 'toApproach');
});

test('Provence : ATIS (altitude du tour de piste) ; ESME : intégration sans altitude ni point d\'entrée', () => {
    const { atc } = makeAtc(lfmaAirportConfig(), 330);
    flyAt(atc, { lat: 43.505, lon: 5.367, ft: 1500 });
    const atis = atc._atisMessage().text;
    assert.match(atis, /^Aix-les-Milles information/);
    assert.match(atis, /Piste en service 32/);
    assert.match(atis, /Tour de piste main droite, 1500 pieds/);

    const esme = makeAtc(AIRPORTS.esme, 360).atc;
    esme.setFrequency('tower');
    flyAt(esme, { x: 0, z: -1.2 * NM, ft: 1500, heading: 180 });
    const reply = send(esme, 'inboundJoin');
    assert.match(reply.message.text, /rejoignez vent arrière main (gauche|droite) piste (36|18), (QNH \d+, )?rappelez vent arrière/);
    assert.doesNotMatch(reply.message.text, /pieds|verticale/);
    assert.match(esme._atisMessage().text, /Tour de piste main \w+\. Sol/);
});

test('Provence : tour de piste de l\'initiation à LFMA (VAC TXT 01) ; ESME inchangé', async () => {
    const { circuitFor, CIRCUIT, buildSteps } = await import('../js/Initiation.js');
    const { airport } = makeAtc(lfmaAirportConfig());
    const published = airport.aerodrome.circuit;
    const [rw32, rw14] = [airport.runways.find((r) => r.name === '32'), airport.runways.find((r) => r.name === '14')];
    // Hauteur : 1 500 ft QNH au-dessus de la plateforme du jeu ; branche vent arrière à l'est (côté du circuit des deux pistes)
    assert.equal(published.altitudeFt, 1500);
    assert.ok(Math.abs(published.heightFt + 107 / FT - 1500) < 1);
    for (const rw of [rw14, rw32]) {
        const side = rw.circuitSide;
        assert.ok(side.x * 0.826 + -side.z * 0.564 > 0.9, `piste ${rw.name} : circuit à l'est de l'axe`);
    }
    // En 14 : virage vent traversier au-delà de la prison de Luynes ; en 32 : comme à ESME (2 700 m)
    const prison = worldOf(lfma.reperes.prison.lat, lfma.reperes.prison.lon);
    const along = (rw, p) => (p.x - rw.threshold.x) * rw.direction.x + (p.z - rw.threshold.z) * rw.direction.z;
    const c14 = circuitFor(rw14, published), c32 = circuitFor(rw32, published);
    assert.ok(c14.points[1][0] > along(rw14, prison), 'virage vent traversier au-delà de la prison');
    assert.equal(c32.points[1][0], 2700);
    // Branche vent arrière à la verticale du centre commercial (à 300 m près)
    const mall = worldOf(lfma.reperes.centre_commercial.lat, lfma.reperes.centre_commercial.lon);
    const lateral = (rw, p) => (p.x - rw.threshold.x) * rw.circuitSide.x + (p.z - rw.threshold.z) * rw.circuitSide.z;
    for (const [rw, c] of [[rw14, c14], [rw32, c32]]) assert.ok(Math.abs(lateral(rw, mall) - c.points[2][1]) < 300, `piste ${rw.name}`);
    assert.equal(c14.points[3][2], published.heightFt);
    // ESME : géométrie d'origine (1 000 ft, 1 000 m, 2 700 m)
    assert.deepEqual(circuitFor(null, null).points, CIRCUIT);
    assert.deepEqual(CIRCUIT[2], [2700, 1000, 1000]);
    // Consignes : altitudes QNH à LFMA, d'origine à ESME
    const site = { height: published.heightFt, fieldFt: 107 / FT, altitudeFt: 1500, crosswind: published.crosswind, name: 'Aix-les-Milles',
        landmarks: { prison: published.landmarks.prison.name, mall: published.landmarks.mall.name } };
    const titles = buildSteps(1, 'fr', site).map((s) => s.title), esme = buildSteps(1, 'fr').map((s) => s.title);
    assert.ok(titles.includes('1400 pieds : volets, phare, pompe'));
    assert.ok(esme.includes('900 pieds : volets, phare, pompe'));
    assert.match(buildSteps(1, 'fr', site)[0].say, /1500 pieds au QNH/);
});

test('Provence : pistes nommées 14/32 comme l\'AIP en vigueur (AMDT 10/26), départs et marquages ; ESME inchangé', () => {
    const airport = new Airport(lfmaAirportConfig());
    // Nom publié de chaque seuil (data/provence/lfma.json, AD 2 LFMA.12) contre le cap vrai de la piste du jeu
    for (const seuil of lfma.pistes[0].seuils) {
        const rw = airport.runways.find((r) => r.name === seuil.qfu);
        assert.ok(rw, `piste ${seuil.qfu}`);
        assert.ok(Math.abs(rw.heading - seuil.orientation_vraie) < 0.05, `piste ${seuil.qfu} : cap vrai ${rw.heading.toFixed(2)}`);
    }
    assert.equal(lfma.pistes[0].nom, '14/32');
    // Départs en piste (écran de choix) : identifiants et libellés, numéros peints (texture : nom des pistes locales)
    const runwaySpawns = airport.spawns.filter((s) => s.id.startsWith('lfma-rwy'));
    assert.deepEqual(runwaySpawns.map((s) => [s.id, s.name]), [['lfma-rwy32', 'Piste 32'], ['lfma-rwy14', 'Piste 14']]);
    assert.deepEqual(airport._localRunways.map((r) => r.name), ['32', '14']);
    // ESME : noms tirés du cap vrai, inchangés
    assert.deepEqual(new Airport(AIRPORTS.esme).runways.map((r) => r.name), ['36', '18']);
});

// Autres joueurs à LFMA (107 m, ~351 ft QNH) : leur altitude reçue est QNH. Audit du 30/11/2026 : comparée à 15 ft
// (au sol) et 40 ft (sur la piste) comme à ESME (0 m), un avion arrêté au seuil était pris pour un avion en finale
test('trafic à LFMA : un autre avion arrêté au seuil est au sol, sur la piste (pas en finale)', () => {
    const { atc, airport } = makeAtc(lfmaAirportConfig());
    const rw = airport.runways[0];
    const elevationFt = airport.elevation / FT;
    const other = { id: 'abcdefgh12', callsign: 'F-HABC', heading: rw.heading, crashed: false, offline: false,
        position: { x: rw.threshold.x + rw.direction.x * 30, y: airport.elevation, z: rw.threshold.z + rw.direction.z * 30 },
        altitude: elevationFt + 3 };
    atc.traffic = [other];
    const info = atc._trafficInfo();
    assert.equal(info.onRunway, true, 'avion sur la piste');
    assert.equal(info.onFinal, 0, 'pas en finale');
    const seen = atc._others()[0];
    assert.equal(seen.onGround, true, 'au sol');
    // Le même avion à 800 ft au-dessus du terrain, dans l'axe à 2 km : en finale
    other.position = { x: rw.threshold.x - rw.direction.x * 2000, y: airport.elevation + 800 * FT, z: rw.threshold.z - rw.direction.z * 2000 };
    other.altitude = elevationFt + 800;
    assert.equal(atc._trafficInfo().onFinal, 1, 'en finale');
    assert.equal(atc._others()[0].onGround, false);
});
