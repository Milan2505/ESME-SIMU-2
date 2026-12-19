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
import { HeliModel, R44_TAILBOOM_CRASH } from '../js/HeliModel.js';
import { review, TAILBOOM_TEXT } from '../js/FlightReview.js';
import { tailboomCut, levelAt, flare, autorotationEntry, lowG, stickCircle, assisted, groundRun, liftoffRoll, rollover, LB }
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

// Scénario : après le contact, l'appareil est perdu (SN-24 ; FAA HFH p. 11-16 ; SN-34 ; NTSB WPR24FA200 ; SIR-96/03 annexe B,
// D-HTOP : « yawed sharply »). Lacet : au moins 2 fois celui d'avant le contact (critère relu par Milan) et au moins
// 10°/s, pour que « part en lacet » ait un sens quand le lacet d'avant est nul (seuil du jeu, non relu). Au sol : patins à
// moins de 30 ft (pales, moyeu ou cabine au sol, appareil couché ; non relu)
for (const kt of [60, 100]) {
    test(`US-153 : 930 kg, ${kt} KIAS, après le contact : rotor anticouple sans poussée, lacet, vol continué jusqu'au crash au sol, raison et débriefing des pales dans la poutre (SN-24, SN-10, HFH p. 11-16, POH p. 3-10, 4-11)`, () => {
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
            'collectif encore levé', `régime du rotor ${Math.round(r.contact.rotor)} %`]) {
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
