// US-153 : contact des pales du R44 avec la poutre de queue (HeliModel + R44Systems, hors navigateur). Critères Gherkin
// relus par Milan le 19/12/2026 (docs/backlog.md, carte US-153 ; recherche, sources et mesures :
// docs/recherches/US-153-pales-poutre.md). Option A, géométrique : battement vers le bas au-dessus de la poutre = battement
// vers l'arrière du disque (borné par la butée) + flexion K × part décrochée × ((Ω100/Ω)² - 1), K = 7,75° (non relu) ;
// contact à 15° (AAIB Bulletin 5/2005, G-OUEL, p. 107-108, relu), jamais à 80 % de régime ou plus (même source : essais
// Robinson / FAA de 1995), en vol, rotor tournant, 1,5 tour de rotor après la condition (non relu ; NTSB SIR-96/03 p. 27 :
// « un ou deux tours »). Après le contact : vol continué jusqu'au sol (poutre coupée, rotor anticouple, dérive et
// stabilisateur perdus), crash au sol (décision de Milan du 19/12/2026).
// Banc : tests/helpers/r44-perf.js (tailboomCut : coupure moteur en palier, collectif tenu ou baissé, vitesse tenue au
// cyclique, aide en marche comme le jeu). Les tolérances ne se desserrent pas (CLAUDE.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HeliModel, R44_HELI, R44_TAILBOOM_CRASH } from '../js/HeliModel.js';
import { review, TAILBOOM_TEXT } from '../js/FlightReview.js';
import { bench, run, tailboomCut, stallPull, groundRundown, levelAt, flare, autorotationEntry, lowG, stickCircle, assisted, groundRun, liftoffRoll, rollover, LB }
    from './helpers/r44-perf.js';

const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : String(v));
const HEAVY = 2500 * LB;   // 1 134 kg, masse maxi (POH R44 II p. 2-3)

// Scénario : l'essai de coupure de Robinson ne touche pas la poutre (AAIB Bulletin 5/2005 p. 107-108 : coupure en croisière à
// 105 kt, collectif tenu 1,1 s puis baissé à fond en 0,9 s ; régime au plus bas 80 % ; battement vers l'arrière au plus
// 7,2° de tous les essais ; aucun contact). ±3 % sur le régime : tolérance du jeu (masse de l'essai non dite ; non relu)
test('US-153 : essai de coupure de Robinson / FAA (105 KIAS, collectif tenu 1,1 s puis baissé en 0,9 s), 930 et 1 134 kg : régime ≥ 77 %, battement vers l\'arrière ≤ 7,2°, pas de contact (AAIB 5/2005 p. 107-108, relu)', () => {
    for (const massKg of [930, HEAVY]) {
        const r = tailboomCut({ massKg, kt: 105, hold: 1.1, lower: 0.9, seconds: 15 });
        const what = `${massKg.toFixed(0)} kg : régime mini ${f1(r.rotorMin)} %, battement vers l'arrière maxi ${f1(r.aftFlapMax)}°`;
        assert.ok(r.rotorMin >= 80 - 3, `${what} : régime`);
        assert.ok(r.aftFlapMax <= 7.2, `${what} : battement`);
        assert.equal(r.cut, false, `${what} : pales dans la poutre`);
        assert.equal(r.crashed, false, `${what} : crash`);
    }
});

// Scénario : jamais de contact à 80 % de régime ou plus (AAIB 5/2005 p. 107-108 ; POH R44 II p. 4-11). Chaque contact passe
// par HeliModel._cutTailboom, relevé ici avec le régime ; vols du banc près des limites, tous à 80 % ou plus de régime ou
// sans rotor décroché (docs/recherches/US-153-pales-poutre.md § 4.2) : aucun contact. Faible G : le mast bumping reste la
// seule rupture (D41 inchangée)
test('US-153 : vols du banc près des limites (palier 40 et 100 KIAS de 726 à 1 134 kg, arrondi du POH, entrées en autorotation, faible G, manche en rond, tiré-poussé, tempête, mise en route, décollage, roulis dynamique) : aucun contact des pales avec la poutre ; faible G : mast bumping seul (D41)', () => {
    const cuts = [];
    const original = HeliModel.prototype._cutTailboom;
    HeliModel.prototype._cutTailboom = function cut() {
        cuts.push({ flight: current, rotor: this.rotorPercent });
        return original.call(this);
    };
    let current = '';
    const fly = (name, fn) => { current = name; return fn(); };
    try {
        for (const massKg of [726, 930, HEAVY]) for (const kt of [40, 100]) fly(`palier ${kt} KIAS ${massKg.toFixed(0)} kg`, () => levelAt(massKg, kt));
        for (const massKg of [726, 930, HEAVY]) fly(`arrondi ${massKg.toFixed(0)} kg`, () => flare(massKg));
        fly('autorotation sans arrondi', () => flare(930, false));
        for (const mode of ['failure', 'practice']) for (const kt of [60, 100]) fly(`entrée en autorotation ${mode} ${kt} KIAS`, () => autorotationEntry({ kt, mode }));
        const lateral = fly('faible G, cyclique latéral', () => lowG({ response: 'lateral' }));
        assert.ok(lateral.crashed && /mast bumping/i.test(lateral.crashReason ?? ''), `faible G, cyclique latéral : ${lateral.crashReason}`);
        for (const response of ['aft', 'none']) {
            const r = fly(`faible G ${response}`, () => lowG({ response }));
            assert.ok(!r.crashed || /mast bumping/i.test(r.crashReason ?? ''), `faible G ${response} : ${r.crashReason}`);
        }
        for (const assist of [true, false]) {
            const r = fly(`manche en rond, aide ${assist}`, () => stickCircle({ assist }));
            assert.ok(!r.crashed || /mast bumping/i.test(r.crashReason ?? ''), `manche en rond, aide ${assist} : ${r.crashReason}`);
        }
        fly('tiré-poussé de l\'aide', () => assisted());
        fly('tempête 120 s', () => assisted({ turbulence: 1, seconds: 120 }));
        fly('mise en route et arrêt', () => groundRun({ massKg: 930 }));
        fly('décollage, cyclique latéral', () => liftoffRoll({ massKg: 930 }));
        fly('roulis dynamique', () => rollover({}));
    } finally {
        HeliModel.prototype._cutTailboom = original;
    }
    assert.deepEqual(cuts, [], 'pales dans la poutre');
});

// Scénario : rotor décroché en vol en avant, collectif tenu : les pales coupent la poutre (SN-24, SN-10 ; FAA HFH p. 11-16 ;
// AAIB 5/2005 p. 108). Ligne de décrochage du POH p. 4-11 à 3 000 ft : 80 % + 3 % (déjà vérifiée, lot 14, E3) ; ±1 % : pas
// du relevé. Contact avant 1 000 ft perdus et sous 75 % : critères relus par Milan ; au plus 2 tours de rotor après que le
// battement vers le bas a atteint 15° (NTSB SIR-96/03 p. 27 : « un ou deux tours »)
for (const kt of [60, 100]) {
    test(`US-153 : 930 kg, ${kt} KIAS, moteur coupé, collectif tenu, aide en marche : rotor décroché sous la ligne de 80 % + 1 %/1 000 ft, pales dans la poutre sous 75 % avant 1 000 ft perdus, au plus 2 tours après 15° de battement (SN-24, SN-10, HFH p. 11-16, AAIB 5/2005)`, () => {
        const r = tailboomCut({ massKg: 930, kt });
        const what = `décrochage plein à ${f1(r.stallAt)} s (${f1(r.stallRotor)} %), contact ${JSON.stringify(r.contact)}, `
            + `15° à ${f1(r.conditionAt)} s, ${f1(r.revsToContact)} tours`;
        assert.ok(r.stallAt !== null && r.stallRotor <= 83 + 1, `${what} : décrochage`);
        assert.ok(r.contact, `${what} : pas de contact`);
        assert.ok(r.contact.lostFt < 1000, `${what} : hauteur perdue`);
        assert.ok(r.contact.rotor < 75, `${what} : régime au contact`);
        assert.ok(r.revsToContact !== null && r.revsToContact <= 2, `${what} : délai`);
    });
}

// Scénario : le cyclique arrière précipite le contact (SN-24, relu). Mesuré sur la note : 3,6 s contre 4,9 s
test('US-153 : 930 kg, 100 KIAS, moteur coupé, collectif tenu : manche tiré de 0,5 en plus, contact plus tôt que sans le geste (SN-24)', () => {
    const hold = tailboomCut({ massKg: 930, kt: 100 }), pulled = tailboomCut({ massKg: 930, kt: 100, pull: 0.5 });
    assert.ok(hold.contact && pulled.contact, `contacts : ${JSON.stringify(hold.contact)} / ${JSON.stringify(pulled.contact)}`);
    assert.ok(pulled.contact.t < hold.contact.t, `contact à ${f1(pulled.contact.t)} s manche tiré, ${f1(hold.contact.t)} s sans`);
});

// L'aide au pilotage n'empêche pas le contact (elle ne touche pas au collectif ; l'alarme LOW RPM avertit) et, rotor
// décroché, n'ajoute pas de cyclique arrière : cyclique borné par celui d'avant le décrochage plus ce que le pilote tire en
// plus (décisions de Milan du 19/12/2026 ; SN-24). 0,02 de la course : le relevé du banc se fait une fois par pas de
// 1/120 s, l'aide borne dès le sous-pas de 1/240 s qui suit le début du décrochage
test('US-153 : aide en marche, rotor décroché (930 et 1 134 kg, 60 et 100 KIAS, manche tiré ou non) : pas de cyclique arrière ajouté par l\'aide ; contact non empêché', () => {
    for (const massKg of [930, HEAVY]) for (const kt of [60, 100]) for (const pull of [0, 0.5]) {
        const r = tailboomCut({ massKg, kt, pull });
        assert.ok(r.assistAft <= 0.02, `${massKg.toFixed(0)} kg, ${kt} KIAS, manche ${pull} : cyclique arrière ajouté ${r.assistAft.toFixed(3)}`);
    }
    assert.ok(tailboomCut({ massKg: 930, kt: 100 }).cut, 'aide en marche : pas de contact');
});

// La borne de l'aide agit (relecture du 19/12/2026 : sans elle, aucun test ne rougissait) : avant le contact, l'aide poussait
// déjà le cyclique en avant ; après le contact, rotor toujours décroché, appareil qui part en lacet et en roulis, l'aide
// voulait le cyclique en arrière. Mesure (930 / 1 134 kg, 100 KIAS, manche tiré de 0,3) : sans la borne, jusqu'à 0,95 /
// 0,30 de la course ajoutés en arrière ; avec, rien. Mode faible G de l'aide compris depuis la décision de Milan du
// 19/12/2026 (test suivant)
test('US-153 : aide en marche, poutre coupée, rotor toujours décroché (930 et 1 134 kg, 100 KIAS, manche tiré) : pas de cyclique arrière ajouté par l\'aide', () => {
    for (const massKg of [930, HEAVY]) {
        const r = tailboomCut({ massKg, kt: 100, pull: 0.3, seconds: 60 });
        assert.ok(r.cut, `${massKg.toFixed(0)} kg : pas de contact`);
        assert.ok(r.assistAftCut <= 0.02, `${massKg.toFixed(0)} kg : cyclique arrière ajouté après le contact ${r.assistAftCut.toFixed(3)}`);
    }
});

// Nouveau décrochage après un court répit du rotor (relecture du 19/12/2026 ; décision de Milan du 19/12/2026 : rotor
// décroché, l'aide n'ajoute pas de cyclique arrière ; SN-24, relu). Poutre coupée, 60 KIAS, manche tiré de 0,5 : à 19,1 s
// après la coupure (rotor 87 %), le rotor cesse de décrocher deux sous-pas de 1/240 s ; la borne oubliée, l'aide sautait
// en un sous-pas de 0,27 à 0,59 de la course en arrière, le rotor décrochait de nouveau et la borne s'ancrait sur ce
// cyclique déjà ramené en arrière : 0,323 de la course ajoutés (mesure d'avant la correction ; 0,332 au banc à ancre
// gardée). Depuis : poutre coupée, la borne est gardée jusqu'à la fin du vol (la borne relâchée en douceur de b3a9401,
// HELI_LOWG_AFT par seconde, laissait encore 0,337 au banc à ancre gardée). 0,02 : pas du relevé
test('US-153 : 930 kg, 60 KIAS, poutre coupée, manche tiré de 0,5 : nouveau décrochage après un court répit du rotor, pas de cyclique arrière ajouté par l\'aide (décision de Milan du 19/12/2026 ; SN-24)', () => {
    const r = tailboomCut({ massKg: 930, kt: 60, pull: 0.5, seconds: 60 });
    const what = `${r.restallsAfterCut} nouveaux décrochages après la coupe, cyclique arrière ajouté ${r.assistAftCut.toFixed(3)}`;
    assert.ok(r.cut, `${what} : pas de contact`);
    assert.ok(r.restallsAfterCut >= 1, `${what} : aucun nouveau décrochage`);
    assert.ok(r.assistAftCut <= 0.02, what);
});

// Rotor presque arrêté après la coupe (relecture du 19/12/2026 ; décision de Milan du 19/12/2026 : rotor décroché, l'aide
// n'ajoute pas de cyclique arrière ; après le contact, vol continué jusqu'au sol ; SN-24, relu). 930 kg, 100 KIAS, pilote
// du test « faible G de l'aide » (manche lâché : le pilote de test, qui tient la vitesse au cyclique, pousse à fond quand
// l'anémomètre ne lit plus rien) : rotor à ~7 %, sur le seuil de 3 rad/s du décrochage (HeliModel, rotorStall), décrochage
// qui bascule d'un pas à l'autre (56 nouveaux décrochages au relevé). Borne relâchée en douceur (b3a9401) : à chaque répit,
// le cyclique de l'aide revenait en arrière, et la borne se réancrait au décrochage suivant : 0,395 de la course ajoutés ;
// manche poussé à fond dès la coupure : 0,997 (banc à ancre gardée, 770855e). Depuis : poutre coupée, borne gardée jusqu'à
// la fin du vol. Apport mesuré contre l'ancre gardée, à chaque pas jusqu'au crash ; 0,02 : pas du relevé (comme plus haut)
test('US-153 : 930 kg, 100 KIAS, poutre coupée, rotor presque arrêté qui décroche et se reprend, manche lâché (pilote du faible G) ou poussé à fond dès la coupure : pas de cyclique arrière ajouté par l\'aide jusqu\'au crash (décision de Milan du 19/12/2026 ; SN-24)', () => {
    for (const [name, pull] of [['lâché', 0], ['poussé à fond dès la coupure', -2]]) {
        const r = tailboomCut({ massKg: 930, kt: 100, pull, seconds: 60 });
        const what = `manche ${name} : contact à ${f1(r.contact?.t)} s, régime mini après la coupe ${f1(r.rotorMinCut)} %, `
            + `${r.restallsAfterCut} nouveaux décrochages, cyclique arrière ajouté ${r.assistAftCut.toFixed(3)}`;
        assert.ok(r.cut, `${what} : pas de contact`);
        if (pull === 0) {
            assert.ok(r.rotorMinCut < 10 && r.restallsAfterCut >= 20, `${what} : rotor presque arrêté qui décroche et se reprend`);
            const pushed = r.samples.filter((s) => s.t > r.contact.t + 1 && s.pitchIn <= -0.999).length;
            assert.ok(pushed >= 100, `${what} : manche poussé à fond ${pushed / 10} s après le contact`);
        }
        assert.ok(r.assistAftCut <= 0.02, what);
        assert.equal(r.crashReason, R44_TAILBOOM_CRASH, what);
        assert.ok(r.crashFt < 30, `${what} : crash à ${f1(r.crashFt)} ft de patins`);
    }
});

// Vol avant la coupe inchangé (relecture du 19/12/2026) : la borne relâchée en douceur (b3a9401) changeait le vol avant
// la coupe (borne encore tenue quand le rotor ne décroche plus : contact à 7,72 s au lieu de 6,58 s, 222 ft perdus au lieu
// de 98, assiette -37,5° au lieu de -27,8°). Avant la coupe, règle de 736e48e : borne oubliée dès que
// le rotor ne décroche plus. Valeurs relevées sur js/HeliModel.js de 736e48e (tailboomCut, même vol) ; tolérance : 0,001
// (seul l'arrondi du relevé ; le vol est le même au bit près, balayage de 126 vols de la note § 7.1)
test('US-153 : vol avant la coupe inchangé (930 kg, 100 KIAS, collectif tenu 2,5 s puis baissé en 0,9 s, manche tiré de 0,3) : contact, régime, hauteur perdue, assiette, inclinaison et vitesse verticale de 736e48e au millième', () => {
    const r = tailboomCut({ massKg: 930, kt: 100, hold: 2.5, lower: 0.9, pull: 0.3, seconds: 8 });
    assert.ok(r.contact, 'pas de contact');
    const ref = { t: 6.583333, rotor: 60.042568, lostFt: 98.191481, pitch: -27.823798, bank: -3.768123, vs: -4623.599637 };
    for (const [key, value] of Object.entries(ref)) {
        assert.ok(Math.abs(r.contact[key] - value) <= 1e-3, `${key} au contact : ${r.contact[key]} (736e48e : ${value}) ; contact ${JSON.stringify(r.contact)}`);
    }
});

// Rotor décroché, poutre coupée, faible G (décision de Milan du 19/12/2026 : l'aide n'ajoute pas de cyclique arrière ;
// SN-24, relu). Appareil perdu (au plus bas des faibles G : facteur de charge ~0 à 0,2, rotor 7 à 34 %) : le mode faible G
// de l'aide (D41) garde le cyclique latéral de l'aide ou remet les ailes à plat, et la borne du battement (rotor déchargé,
// ~8,5°) réduisait alors l'avant du disque avec le latéral : cyclique ramené en arrière au-delà de la borne du rotor décroché. Mesure d'avant la
// correction (banc tailboomCut, 100 KIAS, 60 s) : 930 kg 0,07 (manche lâché) et 0,17 (tiré de 0,3) de la course ;
// 1 134 kg 0,00 et 0,39 ; 18 à 22 s et 11 à 17 s de faible G. Depuis : l'avant du disque gardé, le latéral réduit dans ce
// qui reste sous la borne du battement. 0,02 : pas du relevé (comme plus haut). Fin du vol inchangée : crash au sol
for (const massKg of [930, HEAVY]) {
    test(`US-153 : ${massKg.toFixed(0)} kg, 100 KIAS, poutre coupée, rotor décroché, faible G de l'aide (manche lâché et tiré de 0,3) : pas de cyclique arrière ajouté au-delà de la borne du rotor décroché ; crash au sol (décision de Milan du 19/12/2026 ; SN-24, D41)`, () => {
        for (const pull of [0, 0.3]) {
            const r = tailboomCut({ massKg, kt: 100, pull, seconds: 60 });
            const what = `manche ${pull} : faible G ${r.lowGAfterCut.toFixed(1)} s, cyclique arrière ajouté ${r.assistAftCutLowG.toFixed(3)}`;
            assert.ok(r.cut, `${what} : pas de contact`);
            assert.ok(r.lowGAfterCut >= 5, `${what} : faible G non vécu après la coupe`);
            assert.ok(r.assistAftCutLowG <= 0.02, what);
            assert.equal(r.crashReason, R44_TAILBOOM_CRASH, what);
            assert.ok(r.crashFt < 30, `${what} : crash à ${r.crashFt?.toFixed(1)} ft de patins`);
        }
    });
}

// Porte des 80 % (AAIB 5/2005 p. 107-108 : jamais de contact à 80 % ou plus) : avec la flexion du jeu, le battement vers
// le bas reste sous 15° à 80 % ou plus (butée 10° + 7,75° × (1/0,8² - 1) = 14,4°) ; la porte se vérifie donc sur un
// banc au seuil abaissé à 4° : essai de coupure de Robinson (régime mini 80,9 / 80,7 %, battement jusqu'à 5,9 / 5,8°,
// au-dessus de 4° en croisière) : aucun contact
test('US-153 : porte des 80 % : seuil de contact abaissé à 4° (banc), essai de coupure de Robinson au-dessus de 80 % : battement au-delà du seuil, aucun contact', () => {
    const aircraft = { ...R44_HELI, boomStrikeAngle: 4 * Math.PI / 180 };
    for (const massKg of [930, HEAVY]) {
        const r = tailboomCut({ massKg, kt: 105, hold: 1.1, lower: 0.9, seconds: 15, aircraft });
        const what = `${massKg.toFixed(0)} kg : régime mini ${f1(r.rotorMin)} %, battement vers le bas maxi ${f1(r.boomFlapMax)}°`;
        assert.ok(r.rotorMin >= 80 && r.boomFlapMax >= 5, what);
        assert.equal(r.cut, false, `${what} : pales dans la poutre`);
    }
});

// Porte « en vol » (patins sans appui, groundLoad < 0,05) : au sol, rotor qui ralentit moteur coupé, collectif levé de 0,3
// sans quitter le sol, la pale décrochée fléchit bien au-delà de 15° (calcul du battement sans limite : la flexion croît
// en 1/Ω²) pendant ~20 s, patins chargés : aucun contact (le disque ne bascule pas vers la poutre posé sur ses patins ;
// SN-24 et SN-10 parlent du vol)
test('US-153 : porte « en vol » : au sol, moteur coupé, rotor qui ralentit sous 80 %, collectif levé, patins chargés : aucun contact', () => {
    const r = groundRundown({ massKg: 930, collective: 0.3 });
    const what = `battement maxi ${f1(r.boomFlapMax)}°, ${f1(r.aboveStrike)} s au-dessus de 15°, appui mini ${r.groundLoadMin.toFixed(2)}`;
    assert.equal(r.cut, false, `${what} : pales dans la poutre`);
    assert.ok(r.aboveStrike >= 5 && r.groundLoadMin >= 0.3, what);
    assert.equal(r.crashed, false, what);
});

// Scénario : après le contact, l'appareil est perdu (SN-24 ; FAA HFH p. 11-16 ; SN-34 ; NTSB WPR24FA200 ; SIR-96/03 annexe B,
// D-HTOP : « yawed sharply »). Lacet : au moins 2 fois celui d'avant le contact (critère relu par Milan) et au moins
// 10°/s, pour que « part en lacet » ait un sens quand le lacet d'avant est nul (seuil du jeu, non relu). Le plancher de
// 10°/s est le seul critère qui dépend du coup des pales (R44_HELI.boomStrikeLoss, 5 % du régime, non relu, gardé par
// Milan le 19/12/2026) : sans lui, lacet maxi 6,3°/s à 60 KIAS et 5,9°/s à 100 KIAS (note § 7.1). Au sol : patins à
// moins de 30 ft (pales, moyeu ou cabine au sol, appareil couché ; non relu)
for (const kt of [60, 100]) {
    test(`US-153 : 930 kg, ${kt} KIAS, après le contact : rotor anticouple sans poussée, lacet (au moins 2 fois celui d'avant, et au moins 10°/s : plancher qui dépend de boomStrikeLoss, non relu, gardé par Milan le 19/12/2026), vol continué jusqu'au crash au sol, raison et débriefing des pales dans la poutre (SN-24, SN-10, HFH p. 11-16, POH p. 3-10, 4-11)`, () => {
        const r = tailboomCut({ massKg: 930, kt, seconds: 180 });
        assert.ok(r.contact, 'pas de contact');
        assert.equal(r.tailThrustAfter, 0, 'poussée du rotor anticouple après le contact');
        assert.ok(r.yawAfter >= 2 * r.yawBefore && r.yawAfter >= 10, `lacet ${f1(r.yawBefore)} -> ${f1(r.yawAfter)} °/s`);
        assert.ok(r.crashed && r.crashAt > r.contact.t, `crash ${f1(r.crashAt)} s, contact ${f1(r.contact.t)} s`);
        assert.equal(r.crashReason, R44_TAILBOOM_CRASH);
        assert.ok(r.crashFt < 30, `crash à ${f1(r.crashFt)} ft de patins`);
        const findings = review({ meta: { aircraft: 'r44' }, samples: r.samples, events: r.events });
        const boom = findings.filter((x) => x.kind === 'tailboom');
        assert.equal(boom.length, 1, JSON.stringify(findings));
        const text = boom[0].message;
        for (const word of ['SN-24', 'SN-10', 'HFH p. 11-16', 'POH p. 3-10', 'POH p. 4-11', 'baissez le collectif', 'klaxon LOW RPM',
            'collectif encore levé', 'cyclique en arrière (POH p. 3-10)', `régime du rotor ${Math.round(r.contact.rotor)} %`]) {
            assert.ok(text.includes(word), `« ${word} » absent : ${text}`);
        }
        assert.equal(boom[0].severity, 'severe');
        const crash = findings.find((x) => x.kind === 'crash');
        assert.ok(crash && crash.message.includes(R44_TAILBOOM_CRASH) && !crash.message.includes(TAILBOOM_TEXT), crash?.message);
        // (après le contact, l'appareil est perdu : pas d'écart de faible G du pilote ni d'explication du mast bumping)
        assert.equal(findings.filter((x) => x.kind === 'low-g' && x.t >= r.contact.t).length, 0, JSON.stringify(findings));
    });
}

// Vol d'avant le carnet du contact (crash seul) : l'explication va au crash
test('US-153 : débriefing, crash des pales dans la poutre sans contact relevé au carnet : explication au crash', () => {
    const findings = review({ meta: { aircraft: 'r44' }, samples: [{ t: 0, agl: 500 }, { t: 1, agl: 0 }],
        events: [{ t: 1, kind: 'crash', text: R44_TAILBOOM_CRASH }] });
    const crash = findings.find((x) => x.kind === 'crash');
    assert.ok(crash.message.includes(TAILBOOM_TEXT), crash.message);
    assert.equal(findings.filter((x) => x.kind === 'tailboom').length, 0);
});

// --- Étape 2 : vibrations, son et message au joueur ---------------------------------------------------------------------
// Vibrations avant le contact (AAIB 5/2005 p. 108 : « extremely violent airframe vibration immediately preceded », sans
// chiffre) : buffet de la cabine qui monte dans les 3° de battement avant le contact, plein au contact (début et amplitude
// non relus, comme l'avertissement du contact rotor-mât, D41) ; aucune dans l'essai Robinson (régime ≥ 80 %)
test('US-153 : vibrations de la cabine avant le contact (930 kg, 60 et 100 KIAS, collectif tenu) : avertissement installé au moins 0,3 s avant, vibrations pleines ; aucune dans l\'essai Robinson (AAIB 5/2005 p. 108)', () => {
    for (const kt of [60, 100]) {
        const r = tailboomCut({ massKg: 930, kt, seconds: 15 });
        assert.ok(r.contact && r.warnAt !== null, `${kt} KIAS : contact ${JSON.stringify(r.contact)}, avertissement ${r.warnAt}`);
        assert.ok(r.contact.t - r.warnAt >= 0.3, `${kt} KIAS : avertissement ${f1(r.contact.t - r.warnAt)} s avant le contact`);
        assert.ok(r.buffetBefore >= 0.9, `${kt} KIAS : vibrations ${r.buffetBefore.toFixed(2)}`);
        assert.ok(r.buffetAfter >= 0.5, `${kt} KIAS : rotor déséquilibré après le contact, vibrations ${r.buffetAfter.toFixed(2)}`);
    }
    for (const massKg of [930, HEAVY]) {
        const r = tailboomCut({ massKg, kt: 105, hold: 1.1, lower: 0.9, seconds: 15 });
        assert.equal(r.warnMax, 0, `essai Robinson, ${massKg.toFixed(0)} kg : avertissement ${r.warnMax}`);
    }
});

// Son (js/R44Sound.js) : choc des pales (trois coups) et rotor anticouple arraché qui se tait, une fois au contact ; après,
// rotor déséquilibré : coups sourds par tour (boucle du contact rotor-mât, plus faible). Contexte audio factice
test('US-153 : son du contact, trois coups de pale puis sifflement qui s\'éteint ; joué une fois au volume demandé ; rotor déséquilibré ensuite', async () => {
    globalThis.window ??= { addEventListener() {}, matchMedia: () => ({ matches: false }) };
    globalThis.document ??= { addEventListener() {}, createElement: () => ({}) };
    const { R44Sound, BOOM_STRIKE, boomStrikeBuffer } = await import('../js/R44Sound.js');
    const rate = 8000;
    const audio = { sampleRate: rate, createBuffer: (channels, length) => { const data = new Float32Array(length); return { length, getChannelData: () => data }; } };
    const data = boomStrikeBuffer(audio).getChannelData(0);
    assert.equal(data.length, Math.round(rate * BOOM_STRIKE.length));
    // (bruit à graine fixe : même son à chaque fois, test indépendant du hasard ; avec Math.random, 5 échecs sur 100)
    const again = boomStrikeBuffer(audio).getChannelData(0);
    assert.ok(again.every((v, i) => v === data[i]), 'même son à chaque calcul');
    assert.ok(data.every(Number.isFinite), 'valeurs finies');
    const peak = (t0, t1) => Math.max(...data.slice(Math.round(t0 * rate), Math.round(t1 * rate)).map(Math.abs));
    // (chaque coup : énergie des 10 ms qui suivent au moins 1,4 fois celle des 10 ms d'avant, où sonnent encore les coups
    // précédents)
    const rms = (t0, t1) => Math.sqrt(data.slice(Math.round(t0 * rate), Math.round(t1 * rate)).reduce((s, v) => s + v * v, 0) / ((t1 - t0) * rate));
    for (const at of BOOM_STRIKE.hits.slice(1)) assert.ok(rms(at, at + 0.01) > 1.4 * rms(at - 0.01, at), `coup à ${at} s`);
    assert.ok(rms(0, 0.01) > 0.1, 'premier coup');
    assert.ok(peak(0, 0.05) <= 1.5, `crête ${peak(0, 0.05).toFixed(2)}`);
    assert.ok(peak(BOOM_STRIKE.length - 0.2, BOOM_STRIKE.length) < 0.01, 'silence à la fin');
    // (lecture : une source, au volume demandé)
    const sound = new R44Sound(), played = [];
    sound._boomStrike = { duration: BOOM_STRIKE.length };
    sound._master = {};
    sound._audio = {
        createBufferSource: () => ({ connect: (g) => g, start: () => played.push('start') }),
        createGain: () => { const g = { gain: { value: 1 }, connect: () => g }; played.push(g); return g; },
    };
    sound.boomStrike(0.7);
    sound.boomStrike(0);
    assert.deepEqual(played.filter((x) => x === 'start'), ['start']);
    assert.equal(played.find((x) => x !== 'start').gain.value, 0.7 * BOOM_STRIKE.gain);
    // (rotor déséquilibré : coups de la boucle du contact rotor-mât)
    const sets = [];
    sound._audio = { currentTime: 0 };
    sound._loops = new Proxy({}, { get: (loops, key) => (loops[key] ??= { set: (...args) => sets.push([key, ...args]) }) });
    sound._overspeed = { gain: { setTargetAtTime() {} } };
    const state = { engineRpm: 0, running: false, cranking: false, rotorRpm: 260, load: 0, slap: 0, speed: 40, horn: false, mast: 0 };
    sound.update({ ...state, boom: true }, 1);
    const knock = sets.filter(([k]) => k === 'mastKnock').pop();
    assert.ok(knock[1] > 0.3 && knock[1] < 0.9, `coups du rotor déséquilibré : ${knock[1]}`);
    sound.update({ ...state, boom: false }, 1);
    assert.equal(sets.filter(([k]) => k === 'mastKnock').pop()[1], 0);
});

// Coût du son du contact (relecture du 19/12/2026) : calculé d'un coup au chargement du R44, sur le fil principal (y
// compris en vol, quand un R44 d'un autre joueur arrive), une exponentielle et un sinus par échantillon, par coup et par
// partiel : ~85 ms à 48 kHz. Synthèse par récurrence (oscillateurs amortis), même son ; répartie sur les images,
// BOOM_STRIKE.chunk s par image (R44Sound.update), finie tout de suite si le contact arrive avant
test('US-153 : son du contact, même son qu\'avant à 1e-4 près, sans exponentielle ni sinus par échantillon, synthétisé par morceaux au fil des images', async () => {
    globalThis.window ??= { addEventListener() {}, matchMedia: () => ({ matches: false }) };
    globalThis.document ??= { addEventListener() {}, createElement: () => ({}) };
    const { R44Sound, BOOM_STRIKE, boomStrikeBuffer, boomStrikeSynth } = await import('../js/R44Sound.js');
    const { seededRandom } = await import('../js/Random.js');
    const fake = (rate) => ({ sampleRate: rate, createBuffer: (channels, length) => { const data = new Float32Array(length); return { length, getChannelData: () => data }; } });
    // (formule d'origine, échantillon par échantillon, même tirage)
    const reference = (rate) => {
        const random = seededRandom(BOOM_STRIKE.seed), length = Math.round(rate * BOOM_STRIKE.length), data = new Float64Array(length);
        const { hits, partials, noise, whine, whineTime } = BOOM_STRIKE, tau = whineTime / Math.log(whine[0] / whine[1]);
        for (let i = 0; i < length; i++) {
            const t = i / rate;
            let v = 0;
            for (const [k, at] of hits.entries()) {
                const u = t - at;
                if (u < 0) continue;
                const level = 1 - 0.2 * k;
                v += level * Math.exp(-u / noise) * (random() * 2 - 1);
                for (const [f, d] of partials) v += level * 0.35 * Math.exp(-u / d) * Math.sin(2 * Math.PI * f * u);
            }
            const phase = 2 * Math.PI * whine[0] * tau * (1 - Math.exp(-t / tau));
            v += 0.3 * Math.max(0, 1 - t / whineTime) * Math.sign(Math.sin(phase)) * Math.min(1, t / 0.05);
            data[i] = v / 3;
        }
        return data;
    };
    for (const rate of [8000, 44100]) {
        const data = boomStrikeBuffer(fake(rate)).getChannelData(0), ref = reference(rate);
        let worst = 0;
        for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(data[i] - ref[i]));
        assert.ok(worst < 1e-4, `${rate} Hz : écart à la formule d'origine ${worst.toExponential(2)}`);
    }
    // Exponentielles et sinus : quelques-uns au départ, aucun par échantillon (avant : ~33 par échantillon à 48 kHz)
    const counted = { exp: Math.exp, sin: Math.sin }, calls = { exp: 0, sin: 0 };
    Math.exp = (v) => { calls.exp++; return counted.exp(v); };
    Math.sin = (v) => { calls.sin++; return counted.sin(v); };
    try { boomStrikeBuffer(fake(48000)); } finally { Object.assign(Math, counted); }
    assert.ok(calls.exp + calls.sin <= 100, `exponentielles ${calls.exp}, sinus ${calls.sin} pour ${48000 * BOOM_STRIKE.length} échantillons`);
    // Par morceaux : même son ; R44Sound en fait un par image (update), le finit tout de suite au contact s'il ne l'est pas
    const audio = fake(48000), whole = boomStrikeBuffer(audio).getChannelData(0);
    const synth = boomStrikeSynth(audio), chunk = Math.ceil(BOOM_STRIKE.chunk * audio.sampleRate);
    let steps = 1;
    while (!synth.step(chunk)) steps++;
    assert.equal(steps, Math.ceil(whole.length / chunk));
    assert.ok(synth.buffer.getChannelData(0).every((v, i) => v === whole[i]), 'par morceaux : même son');
    const sound = new R44Sound();
    sound._audio = { ...audio, currentTime: 0, createBufferSource: () => ({ connect: (g) => g, start() {} }), createGain: () => { const g = { gain: { value: 1 }, connect: () => g }; return g; } };
    sound._master = {};
    sound._loops = new Proxy({}, { get: (loops, key) => (loops[key] ??= { set() {} }) });
    sound._overspeed = { gain: { setTargetAtTime() {} } };
    sound._boomSynth = boomStrikeSynth(audio);
    const state = { engineRpm: 0, running: false, cranking: false, rotorRpm: 0, load: 0, slap: 0, speed: 0, horn: false, mast: 0 };
    for (let i = 1; i < steps; i++) sound.update(state, 0);
    assert.equal(sound._boomStrike, undefined, 'fini trop tôt');
    sound.update(state, 0);
    assert.ok(sound._boomStrike && sound._boomStrike.getChannelData(0).every((v, i) => v === whole[i]), 'fini en ' + steps + ' images');
    // (contact avant la fin : fini tout de suite, joué)
    const early = new R44Sound();
    Object.assign(early, { _audio: sound._audio, _master: {}, _boomSynth: boomStrikeSynth(audio) });
    early.boomStrike(1);
    assert.ok(early._boomStrike && early._boomStrike.getChannelData(0).every((v, i) => v === whole[i]), 'contact avant la fin');
});

// Message au joueur (au « vous », règle des textes du joueur) : bandeau de la page, allumé du contact au crash par
// simulator.js (updateStallWarning) ; jamais ailleurs : tests/e2e/alarmes.spec.js. Annoncé par les lecteurs d'écran
// (role="alert", relecture du 19/12/2026 ; allumé dans le vrai jeu : tests/e2e/poutre-r44.spec.js)
test('US-153 : bandeau « poutre de queue coupée » de la page, au « vous », annoncé (role="alert")', async () => {
    const { readFile } = await import('node:fs/promises');
    const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
    const banner = /<div id="alarme-poutre"([^>]*)>([^]*?)<\/div>/.exec(html);
    assert.ok(banner, 'bandeau absent');
    assert.match(banner[1], /\brole="alert"/, 'bandeau non annoncé aux lecteurs d\'écran');
    assert.match(banner[2], /POUTRE DE QUEUE COUPÉE/);
    assert.match(banner[2], /\bvous\b/);
    assert.doesNotMatch(banner[2], /\b(tu|ton|ta|tes)\b/i);
    const sim = await readFile(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(sim, /tailboomAlarm\.classList\.toggle\('actif', allowed && aircraftType === 'r44' && heliModel\.tailboomCut && !controls\.isCrashed\(\)\)/);
    assert.match(sim, /recorder\.event\(flightClock, 'poutre'/);
});

// Borne de l'aide (cyclique du début du décrochage, _stallPitch) oubliée au sol (relecture du 19/12/2026) : avant, remise
// à zéro seulement en vol, rotor non décroché ; un décrochage qui durait jusqu'au poser laissait une borne périmée au
// décrochage suivant. Posé (appui > 0,5 : branche « au sol » de l'aide), elle est oubliée à chaque pas
test('US-153 : borne de l\'aide rotor décroché oubliée au sol', () => {
    const b = bench({ massKg: 930, onGround: true });
    run(b, 1, () => { b.model.throttle = 0; });
    assert.ok(b.model.groundLoad > 0.5, `appui ${b.model.groundLoad}`);
    b.model._stallPitch = { cyclic: 0.4, input: 0 };   // (borne laissée par un décrochage qui a duré jusqu'au poser)
    run(b, 1 / 60, () => { b.model.throttle = 0; });
    assert.equal(b.model._stallPitch, null);
});

// Ancre gardée à la coupe (relecture du 19/12/2026 ; décision de Milan du 19/12/2026 : rotor décroché, l'aide n'ajoute pas
// de cyclique arrière ; poutre coupée, borne gardée jusqu'au sol, celle du décrochage en cours à la coupe ; SN-24, relu).
// Mutation qui oublie l'ancre à la coupe et la reprend au premier décrochage qui suit (le pas d'après : cyclique du
// moment) : aucun autre test ne rougissait (manche du pilote de test qui ne repasse pas sous celui de la coupe). Manche
// en rond (tour de 2 s, pilote de stickCircle) dès la coupure, collectif tenu jusqu'au contact et après : le manche va et
// vient de part et d'autre de sa position au début du décrochage. Avec la mutation : contact à 10,78 s (60 KIAS) et
// 0,70 s (120 KIAS), 1,037 et 1,131 de la course ajoutés en arrière ; sans : 0,000. Apport mesuré contre l'ancre relevée
// sur le modèle au dernier pas avant la coupe (assistAftCutAnchor ; kept, reconstruit au pas du relevé, lit 0,068 et
// 0,067 sur ces vols sans la mutation : manche trop rapide pour lui). 0,02 : pas du relevé (comme plus haut)
test('US-153 : 930 kg, 60 et 120 KIAS, collectif tenu, manche en rond (tour de 2 s) dès la coupure : poutre coupée rotor décroché, ancre du décrochage en cours à la coupe gardée, pas de cyclique arrière ajouté par l\'aide jusqu\'à la fin du vol (décision de Milan du 19/12/2026 ; SN-24)', () => {
    for (const kt of [60, 120]) {
        const r = tailboomCut({ massKg: 930, kt, circle: 2, seconds: 60 });
        const what = `${kt} KIAS : contact à ${f1(r.contact?.t)} s, rotor décroché à la coupe : ${r.stalledAtCut}, `
            + `cyclique arrière ajouté ${r.assistAftCutAnchor.toFixed(3)}`;
        assert.ok(r.cut, `${what} : pas de contact`);
        assert.equal(r.stalledAtCut, true, what);
        assert.ok(r.assistAftCutAnchor <= 0.02, what);
    }
});

// Le geste du joueur passe (décision de Milan du 19/12/2026 : borne de l'aide rotor décroché = cyclique du début du
// décrochage plus ce que le joueur tire en plus depuis). Mutation qui retire le terme du manche (borne = cyclique de
// l'ancre seul) : aucun autre test ne rougissait. Rotor décroché, avant la coupe, 60 KIAS, collectif tenu : ancre posée,
// manche tenu à celui de l'ancre 0,3 s, puis tiré de 0,3 en plus 0,9 s ; même ancre et rotor décroché tout du long.
// Mesure : cyclique ramené en arrière de 0,266 (930 kg) et 0,248 (1 134 kg) au-delà de l'ancre ; avec la mutation, 0,000.
// Au moins les deux tiers du geste (0,2) ; borne tenue à 0,02 près (pas du relevé)
test('US-153 : rotor décroché, le geste du joueur passe (930 et 1 134 kg, 60 KIAS, manche tiré de 0,3 en plus après l\'ancre de l\'aide) : le cyclique suit son geste, borne de l\'aide tenue (décision de Milan du 19/12/2026)', () => {
    for (const massKg of [930, HEAVY]) {
        const r = stallPull({ massKg, kt: 60 });
        const what = `${massKg.toFixed(0)} kg : ancre ${JSON.stringify(r.anchor)}, même ancre ${r.sameAnchor}, décroché ${r.stalled}, `
            + `coupe ${r.cut}, cyclique au-delà de l'ancre manche tenu ${r.held.toFixed(3)}, tiré ${r.pulled.toFixed(3)}, `
            + `au-delà de la borne ${r.capExcess.toFixed(3)}`;
        assert.ok(r.anchor && r.sameAnchor && r.stalled && !r.cut, `${what} : vol hors du cas visé`);
        assert.ok(r.held <= 0.02, `${what} : cyclique arrière ajouté manche tenu`);
        assert.ok(r.pulled >= 0.2, `${what} : le geste ne passe pas`);
        assert.ok(r.capExcess <= 0.02, `${what} : borne dépassée`);
    }
});
