// Pannes programmables du Robinson R44 II (lot 11, étape 2 ; js/Failures.js, js/R44Systems.js, facteur controlAuthority
// de js/HeliModel.js). Source : POH R44 II (RTR 462, PDF de l'éditeur), relu (docs/lot-11-sources.md, section 3) ;
// formes, délais et facteurs non relus (docs/lot-11-pannes.md, « Non relu »).
// - Sans panne : vol au banc (HeliModel + R44Systems) identique au bit près à l'empreinte de référence, module de pannes
//   branché et controlAuthority écrit à chaque pas comme simulator.js (empreinte relevée sur le commit ea61af4, puis
//   relevée de nouveau à chaque changement voulu du vol par le lot 14 : voir BEFORE).
// - Moteur : roue libre, LOW RPM et klaxon sous 97 % (POH p. 3-10), lacet du nez à gauche (p. 3-1), rallumage refusé
//   tant que la panne dure ; autorotation : rotor qui tourne encore (comme heli-model.test.js) ; la plage du POH
//   (97-108 % à 70 KIAS, p. 3-2) est MESURÉE et écrite dans la sortie du test, pas exigée ici (modèle de l'hélicoptère
//   non réglé au lot 11 : écart noté dans docs/lot-11-pannes.md ; exigée depuis le lot 14, étape E2, par
//   tests/perf-r44.test.js : régime collectif en bas au poids mini, 102 % tenu au collectif, points de la p. 3-3).
// - Régulateur : régime qui sort de 101-102 % sans pilote ; surmonté à la poignée ; coupé (GOV OFF), tenu à la poignée.
// - Embrayage : voyant CLUTCH allumé plus de 10 s (p. 3-9), rotor qui perd des tours pendant que le moteur en prend
//   sous forte charge (p. 3-1), rien en croisière ; disjoncteur tiré : voyant éteint.
// - Hydraulique : autorité du cyclique réduite, vibration ; 1 sans panne. Alternateur, pression d'huile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { makeHeli, heliFingerprint } from './helpers/aircraft-fingerprint.js';
import { R44Systems } from '../js/R44Systems.js';
import { Failures, catalogFor } from '../js/Failures.js';
import { empreinteSysteme } from './helpers/empreintes-systeme.js';

const DT = 1 / 120;
const KT = 0.5144;
// Empreinte du vol au banc du R44 sans panne, Node 26. Si le modèle ou les systèmes du R44 changent volontairement, la
// relever de nouveau selon la procédure de docs/lot-14-r44.md § 2 (seul ce test cassé, mesure avant / après) :
// node -e "import('./tests/helpers/aircraft-fingerprint.js').then((m) => console.log(m.heliFingerprint().digest))"
// Historique : f9e23dee…f184 relevée sur ea61af4 (avant l'étape 2b du lot 11 ; HeliModel et R44Systems inchangés depuis
// 562e44d) ; lot 14, étape E1, puissance du moteur selon la pression d'admission et l'air (vol de l'empreinte à 300 m :
// moins de couple à poignée égale, poignée de départ 0,4), commit parent e7f56cc : 9f98e3e8…c1f1 ; lot 14, étape E1, couple
// transmis par le mât appliqué au fuselage au lieu du couple aérodynamique du rotor (POH p. 3-1), commit parent c0e0cf4 :
// 30982579…3657 ; lot 14, étape E2, rotor calé sur les plafonds, la VH et l'autorotation du POH (puissance induite × 1,59
// sur la seule vitesse induite, effet de sol × 1,5 sous la forme de Cheeseman et Bennett, pas en butée basse 0,75°), commit
// parent a63e46a : 71f37474…31d2 (inchangée par E3 et E4) ; lot 14, étape E5, aide au stationnaire en faible facteur de charge
// (sortie de SN-11 : à la coupure du moteur à 50 s, collectif en bas, le facteur de charge tombe à 0 et l'aide garde le
// cyclique latéral et ramène le cyclique en arrière doucement ; vol identique au bit près jusque-là, butée du balancier
// jamais atteinte : écart maxi 5,8°), mesuré contre le code de 88e9775 (E4 ; 5546a54, travail interrompu, sans relevé) :
// 9de52e12…967b ; lot 14, étape E6, régulateur proportionnel et intégral sur la poignée (avant : la poignée intégrait deux
// fois l'écart, cycle entretenu ; régulateur en marche pendant les 30 premières secondes du vol de l'empreinte), commit
// parent 23f38ee (travail interrompu d'E6, sans effet sur le vol : gains d'avant par défaut) : 02849d2c…47fe ; lot 14,
// étape E6, anneau tourbillonnaire refait (SN-22, HFH p. 11-9 : il faut un rotor qui reçoit de la puissance ; avant, après
// la coupure du moteur à 50 s, l'autorotation à faible vitesse allumait un faux anneau, au plus 0,034 sur 3 311 pas, avec
// 1 % de traction en moins ; après, anneau nul tout le vol), commit parent f95a6f9 : 10900fdd…9000 (inchangée par D41 et
// E7) ; lot 14, D41 cas limite (décidé par Milan le 12/12/2026 : l'aide reprend l'assiette plus tôt en faible G ; roulis
// demandé au manche réduit rotor peu chargé, sous 0,8 g : à la coupure du moteur à 50 s, collectif en bas, le facteur de
// charge tombe et le roulis demandé par le vol de l'empreinte n'est plus suivi pendant l'entrée en autorotation ; vol
// identique au bit près jusqu'à 50 s), commit parent 9c42a64 : 04ce97ae…0767 ; lot 14, D46 (décidé par Milan le 12/12/2026 :
// centre de gravité du modèle aligné sur celui du POH au chargement par défaut, station 96,72 in au lieu de ~98,7 ; mât
// incliné de 1,46° au lieu de 3°, même marge du cyclique ; assiette de référence de l'aide -2,5°, celle du stationnaire :
// le vol de l'empreinte change dès le premier pas, écarts maxi 3,6 m de hauteur, 3,4° d'inclinaison, 3,3° d'assiette,
// 0,8 % de rotor ; pas de crash, rotor mini 98,7 %), commit parent 72b7b8d : 8697d40c…0466 ; US-152, poignée tournée par le
// régulateur au plus de 1/8 de course par seconde (ATSB AO-2018-006 ; avant : sans limite, jusqu'à ~1 course par seconde ;
// le régulateur du vol de l'empreinte atteint la limite par moments : vol identique tant qu'il reste dessous,
// pas de crash, rotor mini 98,7 %), commit parent 02fbcdf (note seule, rebasée sur main d0418cd ; empreinte relevée de
// nouveau après le rebase : inchangée) :
// (Linux : relevée par la CI sur 0be3984, exécution du 16/12/2026, check-run 153633225679 ; voir tests/helpers/empreintes-systeme.js)
const BEFORE = empreinteSysteme({
    win32: 'a7139459dee6ede68b4022d89672936bfa27c222ff34875ee14138c7165798d0',
    linux: 'e950a538138725648a8452e37699863040ba0a00f7d45f4820fea2264aa2bb5f',
});

// R44 en vol (hauteur m, 60 kt, collectif donné), module de pannes branché comme simulator.js
function flying({ height = 600, collective = 0.5, seed = 3 } = {}) {
    const f = makeHeli({ seed });
    const { model, object, sys } = f;
    object.position.set(0, height, 0);
    model.restart(false);
    model.velocity.set(0, 0, -60 * KT);
    model.throttle = collective;
    const failures = new Failures({ aircraft: 'r44' });
    sys.failures = failures;
    return { ...f, failures };
}
// Un pas comme le jeu : modèle (rotor entraîné par sys.drive), puis systemsTick (pannes, systèmes, autorité copiée)
function step(f) {
    f.model.step(DT);
    f.failures.tick(DT, null);
    f.sys.update(DT, f.model.throttle);
    f.model.controlAuthority = f.sys.controlAuthority ?? 1;
}
function run(f, seconds, pilot) {
    const n = Math.round(seconds * 120);
    for (let i = 0; i < n && !f.model.crashed; i++) {
        pilot?.(i * DT);
        step(f);
    }
}
const heading = (model) => model._currentHeading() * 180 / Math.PI;   // (° ; + = nez à gauche, HeliModel)
const rollDeg = ({ object }) => Math.asin(new Vector3(1, 0, 0).applyQuaternion(object.quaternion).y) * 180 / Math.PI;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

test('R44 sans panne : vol au banc identique au bit près à celui de US-152 (vitesse maxi de la poignée du régulateur), centrage du POH (pannes branchées, autorité écrite)', () => {
    const plain = heliFingerprint();
    assert.equal(plain.digest, BEFORE, 'empreinte du vol de US-152 (centrage du POH)');
    assert.equal(heliFingerprint({ touch: true }).digest, BEFORE, 'module de pannes branché, controlAuthority = 1 à chaque pas');
    assert.ok(!plain.crashed && plain.minRotor > 80, JSON.stringify(plain));
    // Sans panne : autorité intacte, hydraulique, aucune vibration, aiguille d'huile d'avant le lot 11
    const sys = new R44Systems();
    assert.equal(sys.hydraulics, true);
    assert.equal(sys.controlAuthority, 1);
    assert.equal(sys.oilPsi, 25 + 50 * Math.min(1, sys.rpm / 2000));
    assert.equal(sys.clutchBreaker, true);
    const f = flying();
    run(f, 2);
    assert.equal(f.model.buffet, 0);
    assert.equal(f.model.controlAuthority, 1);
    sys.coldAndDark();
    assert.equal(sys.oilPsi, 0, 'moteur arrêté : pas de pression (comme avant)');
});

test('catalogue du R44 : moteur, régulateur, embrayage, hydraulique, alternateur, huile ; sources du POH R44 II', () => {
    assert.deepEqual(catalogFor('r44').map((e) => e.id), ['engine', 'governor', 'clutch', 'hydraulic', 'alternator', 'oilPressure']);
    for (const e of catalogFor('r44')) assert.match(e.source, /POH R44 II p\. 3-/, `${e.id} : page du POH`);
    const f = new Failures({ aircraft: 'r44' });
    assert.equal(f.trigger('vacuum'), false, 'panne du Cessna refusée');
    assert.equal(f.trigger('jetEngine'), false, 'panne du F-15 refusée');
    assert.equal(f.trigger('engine'), true);
});

test('moteur : roue libre, LOW RPM et klaxon sous 97 %, lacet du nez à gauche', () => {
    const f = flying(), base = flying();
    run(f, 10);
    run(base, 10);
    const h0 = heading(f.model), h0Base = heading(base.model);
    assert.ok(f.model.rotorPercent > 99 && !f.sys.warnings.lowRpm, `croisière : rotor ${f.model.rotorPercent.toFixed(1)} %`);
    const stops = [];
    f.sys.addEventListener('stop', () => stops.push(f.sys.stopReason));
    f.failures.trigger('engine');
    step(f);
    base.model.step(DT);
    base.sys.update(DT, base.model.throttle);
    assert.equal(f.sys.running, false);
    assert.deepEqual(stops, ['panne']);
    // Collectif tenu (réaction du pilote pas encore faite) : le rotor ralentit, le moteur ne l'entraîne plus
    let lowAt = null, belt = 0;
    const drive = f.sys.drive.bind(f.sys);
    f.sys.drive = (w, dt) => (belt = drive(w, dt));
    run(f, 6, (t) => { if (lowAt === null && f.sys.warnings.lowRpm) lowAt = t; });
    run(base, 6);
    assert.equal(belt, 0, 'roue libre : plus aucun couple du moteur au rotor (moteur ralenti sous le régime du rotor)');
    assert.ok(f.sys.engineSpeed / 6.6625 < f.sys.rotorSpeed, 'moteur plus lent que le rotor (roue libre)');
    assert.ok(lowAt !== null && lowAt < 2, `LOW RPM sous 97 % en ${lowAt?.toFixed(2)} s`);
    assert.ok(f.sys.warnings.lowRpm && f.sys.warnings.lowRpmHorn, 'voyant et klaxon (collectif levé)');
    // Lacet : nez à gauche (POH p. 3-1) ; mesuré : ~14° en 6 s avant le lot 14, 5,1° après l'étape E1 (couple transmis :
    // l'aide au lacet compense), 5,8° après l'étape E2 ; sans panne < 1° (0,5° après E2)
    const yaw = heading(f.model) - h0, yawBase = heading(base.model) - h0Base;
    console.log(`R44, panne moteur collectif tenu : cap +${yaw.toFixed(1)}° en 6 s (+ = à gauche), sans panne ${yawBase.toFixed(1)}°`);
    assert.ok(yaw > 5, `nez à gauche : ${yaw.toFixed(1)}°`);
    assert.ok(Math.abs(yawBase) < 1, `sans panne : ${yawBase.toFixed(1)}°`);
    // Collectif tout en bas : klaxon ET voyant coupés (POH p. 3-11, relu : « horn and light are disabled when collective
    // is full down » ; avant le lot 14, E6, le voyant restait allumé : écart du lot 11 corrigé, pas un seuil desserré)
    f.model.throttle = 0;
    step(f);
    assert.equal(f.sys.warnings.lowRpmHorn, false);
    assert.equal(f.sys.warnings.lowRpm, false);
});

test('moteur : autorotation, rotor qui tourne encore ; plage 97-108 % du POH mesurée (pas exigée)', () => {
    // Plané à 70 KIAS (POH p. 3-2), cyclique sur l'anémomètre ; (1) collectif tout en bas ; (2) collectif réglé pour
    // tenir 102 % (le geste du POH : rotor tenu entre 97 et 108 % au collectif). Relevés aussi : les deux points du POH
    // p. 3-3, rotor ~90 % : taux de descente mini (~55 KIAS, ~1 350 ft/min) et plané maxi (~90 KIAS, finesse ~4,7)
    const glide = (holdRotor, target = 70) => {
        const f = flying({ height: 1500 });
        run(f, 10);
        f.failures.trigger('engine');
        let integral = 0, previous = f.model.rotorPercent;
        const rotor = [], ias = [], vz = [], coll = [];
        run(f, 50, (t) => {
            const rate = (f.model.rotorPercent - previous) / DT;   // (%/s : amortit le réglage du collectif)
            previous = f.model.rotorPercent;
            if (holdRotor === null || t < 4) f.model.throttle = Math.max(0, f.model.throttle - DT / 1.5);
            else f.model.throttle = Math.max(0, Math.min(1, f.model.throttle + ((f.model.rotorPercent - holdRotor) * 0.004 + rate * 0.02) * DT));
            const kias = f.model.indicatedSpeed / KT;
            integral = Math.max(-0.5, Math.min(0.5, integral + 0.01 * (kias - target) * DT));
            f.model.controls.pitch = Math.max(-1, Math.min(1, 0.04 * (kias - target) + integral));
            if (t > 30) {
                rotor.push(f.model.rotorPercent);
                ias.push(kias);
                vz.push(f.model.velocity.y / 0.3048 * 60);
                coll.push(f.model.throttle);
            }
        });
        assert.equal(f.model.crashed, false);
        return { f, rotor: [Math.min(...rotor), Math.max(...rotor), mean(rotor)], ias: mean(ias), vz: mean(vz), coll: mean(coll) };
    };
    const down = glide(null), held = glide(102), minSink = glide(90, 55), maxGlide = glide(90, 90);
    const say = (r) => `rotor ${r.rotor[0].toFixed(1)}-${r.rotor[1].toFixed(1)} % (moyenne ${r.rotor[2].toFixed(1)}), ${r.ias.toFixed(0)} KIAS, `
        + `${r.vz.toFixed(0)} ft/min, collectif ${r.coll.toFixed(2)}`;
    const ratio = (r) => (r.ias * 6076.12 / 60 / -r.vz).toFixed(1);
    console.log(`R44, autorotation (POH p. 3-2 : 97-108 % à 70 KIAS) ; collectif en bas : ${say(down)} ; collectif réglé sur 102 % : ${say(held)}`);
    console.log(`R44, autorotation (POH p. 3-3, rotor ~90 %) ; taux mini : ${say(minSink)}, finesse ${ratio(minSink)} (POH ~1 350 ft/min, ~4) ; `
        + `plané maxi : ${say(maxGlide)}, finesse ${ratio(maxGlide)} (POH ~4,7)`);
    for (const r of [down, held, minSink, maxGlide]) {
        assert.ok(r.rotor[0] > 85, `le rotor tourne encore : ${r.rotor[0].toFixed(1)} % (relevés à 90 % : réglage du banc à ±1 %)`);
        assert.ok(r.vz < -500, 'descente');
        assert.equal(r.f.sys.running, false);
    }
});

test('moteur : rallumage refusé tant que la panne dure, permis une fois remise en état', () => {
    const f = makeHeli({ seed: 1 });
    const { sys } = f;
    sys.coldAndDark();
    sys.toggle('masterBat');
    const failures = new Failures({ aircraft: 'r44' });
    sys.failures = failures;
    const messages = [];
    sys.addEventListener('startfail', ({ detail }) => messages.push(detail));
    failures.trigger('engine');
    const crank = () => {
        sys.setKey(4);
        for (let i = 0; i < 120 * 6; i++) { f.model.step(DT); failures.tick(DT, null); sys.update(DT, 0); }
    };
    crank();
    assert.equal(sys.running, false);
    assert.deepEqual(messages, ['Le moteur ne part pas : panne moteur']);
    failures.repair('engine');
    crank();
    assert.equal(sys.running, true, 'remise en état : il part');
    assert.equal(sys.stopReason, null);
});

test('régulateur : il pousse la poignée (survitesse) ; surmonté à la poignée, coupé (GOV OFF) et tenu à la main', () => {
    const f = flying();
    run(f, 10);
    assert.ok(Math.abs(f.sys.enginePercent - 102) < 1, `régulé : ${f.sys.enginePercent.toFixed(1)} %`);
    f.failures.trigger('governor');
    run(f, 20);
    // Mesuré : poignée ouverte en ~4 s, ~113 % de régime rotor au bout de 20 s (trait rouge 108 %, POH section 2)
    assert.ok(f.model.rotorPercent > 105, `régime sorti de 101-102 % : rotor ${f.model.rotorPercent.toFixed(1)} %`);
    assert.equal(f.sys.grip, 1);
    // Le pilote serre la poignée (touches : 0,35 de la course par s) : il gagne contre le régulateur (POH p. 7-6)
    const grip = f.sys.grip;
    run(f, 2, () => f.sys.setGrip(f.sys.grip - 0.35 * DT));
    assert.ok(f.sys.grip < grip - 0.4, `poignée refermée malgré le régulateur : ${f.sys.grip.toFixed(2)}`);
    // Régulateur coupé (POH p. 3-7) : GOV OFF, la poignée ne bouge plus seule ; tenu à la main sur 101,5 %
    f.sys.toggle('governor');
    assert.equal(f.sys.warnings.govOff, true);
    const rotor = [];
    run(f, 40, (t) => {
        f.sys.setGrip(f.sys.grip + (101.5 - f.model.rotorPercent) * 0.05 * DT);
        if (t > 20) rotor.push(f.model.rotorPercent);
    });
    assert.ok(Math.min(...rotor) > 100.5 && Math.max(...rotor) < 102.5,
        `tenu à la poignée : ${Math.min(...rotor).toFixed(2)}-${Math.max(...rotor).toFixed(2)} %`);
    // Remise en état, régulateur remis : il reprend 102 %
    f.failures.repair('governor');
    f.sys.toggle('governor');
    run(f, 20);
    assert.ok(Math.abs(f.sys.enginePercent - 102) < 1, `régulé de nouveau : ${f.sys.enginePercent.toFixed(1)} %`);
});

test('embrayage : voyant CLUTCH plus de 10 s, patinage sous forte charge, rien en croisière ; disjoncteur tiré', () => {
    const gap = (collective, fail) => {
        const f = flying({ collective });
        run(f, 5);
        if (fail) f.failures.trigger('clutch');
        let lit = 0;
        run(f, 15, () => { if (f.sys.warnings.clutch) lit += DT; });
        return { f, lit, gap: f.sys.enginePercent - f.model.rotorPercent };
    };
    // Croisière (collectif 0,5) : la capacité réduite suffit, aucun patinage de plus ; voyant allumé tout du long
    const cruise = gap(0.5, true), cruiseBase = gap(0.5, false);
    assert.ok(cruise.lit > 14.9, `voyant allumé ${cruise.lit.toFixed(1)} s sur 15 (POH p. 3-9 : plus de 10 s, tirer CLUTCH)`);
    assert.equal(cruiseBase.lit, 0);
    assert.ok(Math.abs(cruise.gap - cruiseBase.gap) < 0.1, `croisière : écart moteur - rotor ${cruise.gap.toFixed(2)} contre ${cruiseBase.gap.toFixed(2)}`);
    // Forte charge (collectif 0,75) : les courroies patinent, le moteur prend des tours, le rotor en perd (POH p. 3-1)
    const heavy = gap(0.75, true), heavyBase = gap(0.75, false);
    console.log(`R44, embrayage en panne, collectif 0,75 : moteur ${heavy.f.sys.enginePercent.toFixed(1)} %, rotor ${heavy.f.model.rotorPercent.toFixed(1)} % `
        + `(sans panne : ${heavyBase.f.sys.enginePercent.toFixed(1)} / ${heavyBase.f.model.rotorPercent.toFixed(1)} %)`);
    assert.ok(heavy.gap > 10 && heavyBase.gap < 1, `écart moteur - rotor : ${heavy.gap.toFixed(1)} (sans panne ${heavyBase.gap.toFixed(2)})`);
    assert.ok(heavy.f.sys.enginePercent > heavyBase.f.sys.enginePercent && heavy.f.model.rotorPercent < heavyBase.f.model.rotorPercent);
    // Disjoncteur CLUTCH tiré : ni vérin ni voyant (POH p. 7-9)
    heavy.f.sys.clutchBreaker = false;
    assert.equal(heavy.f.sys.warnings.clutch, false);
});

test('hydraulique : autorité du cyclique réduite et vibration ; 1 et rien sans panne', () => {
    const rollIn = (fail) => {
        const f = flying();
        run(f, 5);
        if (fail) f.failures.trigger('hydraulic');
        step(f);   // (autorité copiée après le pas des systèmes : prise au pas suivant, comme systemsTick)
        let roll1 = 0, maxCyclic = 0, buffet = 0;
        run(f, 3, (t) => {
            f.model.controls.roll = 1;
            if (Math.abs(t - 1) < DT / 2) roll1 = rollDeg(f);
            maxCyclic = Math.max(maxCyclic, Math.abs(f.model.cyclic.roll));
            buffet = Math.max(buffet, f.model.buffet);
        });
        return { f, roll1, maxCyclic, buffet };
    };
    const hyd = rollIn(true), base = rollIn(false);
    assert.equal(hyd.f.sys.hydraulics, false);
    assert.equal(hyd.f.sys.controlAuthority, 0.6);
    assert.equal(hyd.f.model.controlAuthority, 0.6);
    assert.ok(hyd.maxCyclic <= 0.6 + 0.03 + 1e-12, `débattement du cyclique : ${hyd.maxCyclic.toFixed(3)}`);
    assert.equal(base.maxCyclic, 1);
    assert.ok(hyd.roll1 < 0.85 * base.roll1, `roulis à 1 s, cyclique à fond : ${hyd.roll1.toFixed(1)}° contre ${base.roll1.toFixed(1)}°`);
    assert.ok(hyd.buffet > 0 && base.buffet === 0, 'retour vibrant (POH p. 3-7)');
    // Remise en état : autorité 1, plus de vibration
    hyd.f.failures.repair('hydraulic');
    run(hyd.f, 0.1);
    assert.equal(hyd.f.model.controlAuthority, 1);
    assert.equal(hyd.f.model.buffet, 0);
});

test('alternateur : voyant ALT, batterie seule (tension et charge qui baissent), compte-tours gardés', () => {
    const f = flying();
    run(f, 5);
    assert.equal(f.sys.alternatorOn, true);
    assert.equal(f.sys.volts, 28);
    f.failures.trigger('alternator');
    const battery = f.sys.battery;
    run(f, 60);
    assert.equal(f.sys.alternatorOn, false);
    assert.equal(f.sys.warnings.alt, true);
    assert.ok(f.sys.volts < 25 && f.sys.volts > 20, `tension sur la batterie : ${f.sys.volts.toFixed(2)} V`);
    assert.ok(f.sys.amps < 0, 'ampèremètre en décharge');
    assert.ok(f.sys.battery < battery, 'batterie qui se vide');
    assert.ok(f.sys.busPowered && f.sys.running && f.model.rotorPercent > 99, 'réseau et régulateur tenus par la batterie');
    // Procédure (POH p. 3-10) : ALT coupé puis remis : toujours en panne
    f.sys.toggle('alternator');
    f.sys.toggle('alternator');
    run(f, 1);
    assert.equal(f.sys.warnings.alt, true);
    f.failures.repair('alternator');
    run(f, 1);
    assert.equal(f.sys.alternatorOn, true);
    assert.equal(f.sys.warnings.alt, false);
});

test('pression d\'huile : manomètre à 0, voyant OIL, moteur serré après un délai, démarreur sans effet', () => {
    const f = flying();
    run(f, 5);
    assert.equal(f.sys.warnings.oil, false);
    assert.ok(f.sys.oilPsi > 70, `croisière : ${f.sys.oilPsi.toFixed(0)} psi`);
    f.failures.trigger('oilPressure');
    run(f, 4);
    assert.equal(f.sys.oilPsi, 0);
    assert.equal(f.sys.warnings.oil, true, 'voyant OIL (POH p. 3-8)');
    assert.equal(f.sys.running, true, 'pas encore serré');
    let t = 4;
    while (f.sys.running && t < 1200) { step(f); t += DT; }
    // Mesuré : ~239 s en croisière (charge ~0,7 ; délai non relu : 900 s à charge nulle, 180 s à pleine charge)
    console.log(`R44, pression d'huile perdue en croisière : moteur serré après ${t.toFixed(0)} s`);
    assert.ok(t > 180 && t < 900, `serré après ${t.toFixed(0)} s`);
    assert.equal(f.sys.stopReason, 'huile');
    assert.equal(f.sys.oilDamage, 1);
    assert.equal(f.sys._startFailure(), 'Moteur serré faute d\'huile : il ne repartira pas');
    // Remise en état : moteur comme neuf
    f.failures.repair('oilPressure');
    f.sys.update(DT, 0);
    assert.equal(f.sys.oilDamage, 0);
    assert.equal(f.sys.oilPressure, 1);
});
