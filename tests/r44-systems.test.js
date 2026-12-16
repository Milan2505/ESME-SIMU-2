// Systèmes du R44 (js/R44Systems.js) : appareil « éteint » au parking.
// Lot 14 (E1) : air au moteur (drive).
// Audit du 30/11/2026, bug 43 : huile et culasse restaient aux températures de croisière après coldAndDark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { R44Systems } from '../js/R44Systems.js';
import { isa } from '../js/Atmosphere.js';

test('coldAndDark : moteur froid (huile et culasse à la température extérieure)', () => {
    const sys = new R44Systems();
    assert.ok(sys.oilTemp > 50, 'en marche au départ : huile chaude');
    sys.coldAndDark();
    assert.equal(sys.running, false);
    assert.ok(sys.oilTemp < 30, `huile ${sys.oilTemp} °C`);
    assert.ok(sys.cht < 30, `culasse ${sys.cht} °C`);
});

// Lot 14 (E1) : air au moteur. Sans air (bancs du lot 11, appels anciens), drive(Ω, dt) prend l'atmosphère type au
// niveau de la mer ; plus haut, moins de couple à poignée égale ; moteur arrêté, l'aiguille d'admission lit la pression
// ambiante (POH p. 2-8 : manomètre en inHg absolus)
test('drive : atmosphère type au niveau de la mer sans air, moins de couple en altitude ; admission moteur arrêté = pression ambiante', () => {
    const turn = (air) => {
        const sys = new R44Systems();
        let belt = 0;
        for (let i = 0; i < 480; i++) belt = air ? sys.drive(42, 1 / 240, air) : sys.drive(42, 1 / 240);
        return { belt, map: sys.manifoldPressure, sys };
    };
    const none = turn(null), sea = turn(isa(0)), high = turn(isa(8000 * 0.3048));
    assert.equal(none.belt, sea.belt);
    assert.equal(none.map, sea.map);
    assert.ok(high.belt < 0.9 * sea.belt, `couple au rotor : ${high.belt.toFixed(0)} contre ${sea.belt.toFixed(0)} N·m`);
    assert.ok(high.map < sea.map, 'admission plus basse en altitude');
    high.sys.setKey(0);
    high.sys.update(1 / 120, 0);
    assert.equal(high.sys.running, false);
    assert.ok(Math.abs(high.sys.manifoldPressure - isa(8000 * 0.3048).pressure / 3386.389) < 1e-9, 'moteur arrêté : pression ambiante');
});

// Lot 14 (E6) : alarmes du régime rotor et voyants (docs/lot-14-sources.md § 3 et 7). Systèmes seuls : régime du rotor
// posé comme le fait HeliModel (drive), collectif passé à update.
const rotorAt = (sys, percent) => { sys.rotorSpeed = 400 * Math.PI / 30 * percent / 100; };

test('LOW RPM : klaxon et voyant sous 97 %, tous deux coupés collectif tout en bas (POH p. 3-10, 3-11, relus)', () => {
    const sys = new R44Systems();
    rotorAt(sys, 96.5);
    sys.update(1 / 120, 0.3);
    assert.equal(sys.warnings.lowRpm, true, 'voyant sous 97 %, collectif levé');
    assert.equal(sys.warnings.lowRpmHorn, true, 'klaxon sous 97 %, collectif levé');
    sys.update(1 / 120, 0);
    assert.equal(sys.warnings.lowRpm, false, 'voyant coupé collectif en bas (« horn and light are disabled »)');
    assert.equal(sys.warnings.lowRpmHorn, false, 'klaxon coupé collectif en bas');
    rotorAt(sys, 97.5);
    sys.update(1 / 120, 0.3);
    assert.equal(sys.warnings.lowRpm, false, 'au-dessus de 97 %');
});

test('avertisseur de survitesse : à 106 % de rotor et au-delà, pas en dessous (POH p. 3-11 : « approaching 108 % » ; 106 % non relu, D14)', () => {
    const sys = new R44Systems();
    for (const [percent, on] of [[102, false], [105.9, false], [106, true], [110, true]]) {
        rotorAt(sys, percent);
        assert.equal(sys.warnings.overspeed, on, `${percent} %`);
    }
    rotorAt(sys, 110);
    sys.toggle('masterBat');
    sys.setKey(0);
    sys.update(1 / 120, 0);
    assert.equal(sys.warnings.overspeed, false, 'sans alimentation : muet');
});

test('voyant FULL THROTTLE : admission (poignée + corrélateur) presque pleine, moteur en marche (POH p. 3-10, relu ; seuil 0,98 non relu)', () => {
    const sys = new R44Systems();
    sys.setGrip(0.5);
    sys.update(1 / 120, 0.5);
    assert.equal(sys.warnings.fullThrottle, false, `admission ${sys.throttle.toFixed(2)}`);
    sys.setGrip(0.9);
    sys.collective = 0.5;
    assert.ok(sys.throttle >= 0.98);
    assert.equal(sys.warnings.fullThrottle, true, 'poignée et corrélateur : pleins gaz');
    sys.setKey(0);
    sys.update(1 / 120, 0.5);
    assert.equal(sys.running, false);
    assert.equal(sys.warnings.fullThrottle, false, 'moteur arrêté : éteint');
});

test('LOW FUEL : 2 s après que le réservoir principal passe sous ~3 gal, pas avant ; éteint au plein (POH p. 3-9, 7-26, relus)', () => {
    const sys = new R44Systems();
    sys.fuel = [3.5, 0];
    sys.update(1 / 120, 0.4);
    assert.equal(sys.warnings.lowFuel, false);
    sys.fuel = [2.9, 0];
    let on = null;
    for (let i = 1; i <= 360; i++) {
        sys.update(1 / 120, 0.4);
        if (on === null && sys.warnings.lowFuel) on = i / 120;
    }
    assert.ok(on !== null && on >= 2 && on < 2.05, `voyant après ${on?.toFixed(3)} s (retard de 2 s)`);
    sys.fuel = [20, 0];
    sys.update(1 / 120, 0.4);
    assert.equal(sys.warnings.lowFuel, false, 'au-dessus du seuil : éteint');
});

// US-152 (docs/recherches/US-152-regulateur-altitude.md) : le moteur du régulateur tourne la poignée de fermée à pleine
// ouverture en « environ 8 secondes » (ATSB, rapport AO-2018-006, R44 VH-HGX, « Post-accident tests and inspections »,
// relu sur la page du rapport) ; sortie maximale dès ~97 % moteur (même rapport, « Engine throttle control and governor
// system », d'après Robinson). Essai du manuel d'entretien (R44 MM § 2.210, étape 10, relu) : moteur à 85 %, poignée
// lâchée, le régulateur ramène 101-102 %. Systèmes seuls, rotor qui suit le moteur (courroies sans glissement).
// Avant US-152 : poignée tournée jusqu'à ~1 course par seconde (écart de 17 points × GOV_I 0,06).
test('régulateur : poignée tournée au plus de 1/8 de course par seconde, à fond dès un grand écart, 101-102 % retrouvés depuis 85 % (ATSB AO-2018-006, MM § 2.210)', () => {
    const sys = new R44Systems();
    sys.setGrip(0.15);
    sys.engineSpeed = 2665 * 0.85 * Math.PI / 30;
    const dt = 1 / 120;
    let fastest = 0, reached = null;
    for (let i = 0; i < 120 * 30; i++) {
        const before = sys.grip;
        sys.drive(sys.engineSpeed / 6.6625, dt);
        sys.update(dt, 0);
        fastest = Math.max(fastest, Math.abs(sys.grip - before) / dt);
        if (reached === null && sys.enginePercent >= 101 && sys.enginePercent <= 102) reached = i * dt;
    }
    assert.ok(fastest <= 1 / 8 + 1e-9, `poignée tournée à ${fastest.toFixed(3)} course/s (maxi 0,125 : ~8 s de bout en bout)`);
    assert.ok(fastest >= 0.12, `grand écart : poignée tournée à fond (${fastest.toFixed(3)} course/s)`);
    assert.ok(reached !== null, 'régime ramené dans 101-102 %');
    // (le jeu vise 102 % du moteur : 102 à la précision de l'intégration)
    assert.ok(sys.enginePercent >= 101 && sys.enginePercent <= 102.01, `régime final ${sys.enginePercent.toFixed(3)} %`);
});

test('régulateur inactif moteur arrêté et sous 80 % moteur : la poignée ne bouge plus (POH p. 4-11, 7-6, relus)', () => {
    const sys = new R44Systems();
    sys.setGrip(0.3);
    sys.setKey(0);
    for (let i = 0; i < 240; i++) { sys.drive(42, 1 / 120); sys.update(1 / 120, 0); }
    assert.equal(sys.running, false);
    assert.equal(sys.grip, 0.3, 'moteur arrêté : poignée laissée');
    // Moteur en marche sous 80 % (autorotation d'entraînement, gaz réduits) : poignée laissée aussi
    const idle = new R44Systems();
    idle.setGrip(0);
    idle.engineSpeed = 2665 * 0.7 * Math.PI / 30;
    idle.update(1 / 120, 0);
    assert.ok(idle.running && idle.enginePercent < 80);
    assert.equal(idle.grip, 0, 'sous 80 % moteur : poignée laissée');
});
