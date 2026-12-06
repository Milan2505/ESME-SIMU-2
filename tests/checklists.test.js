// Checklists du C172P (lot 12, js/Checklists.js) : contenu (POH 172P sections 3 et 4), cochage automatique sur l'état des
// vrais systèmes (Systems.js), cochage manuel, élément sauté signalé, listes d'urgence ouvertes d'elles-mêmes, défi
// chronométré de la mise en route au décollage
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLISTS, CHALLENGE_LISTS, ChecklistRun, ChecklistBook, checklistById, engineOut, formatChallenge } from '../js/Checklists.js';
import { Systems } from '../js/Systems.js';

// Situation au parking, avion froid (Systems.coldStart : tout coupé)
function situation() {
    const sys = new Systems();
    sys.coldAndDark();
    return {
        sys, parkingBrake: true, throttle: 0, flaps: 0, rpm: 0, onGround: true, airborne: false, speedKt: 0, aglFt: 0,
        trimTakeoff: false, apEngaged: false, engineFailed: false,
    };
}

test('contenu : listes normales et d\'urgence du POH 172P, identifiants uniques, texte du POH et traductions', () => {
    const ids = CHECKLISTS.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ['avant-mise-en-route', 'mise-en-route', 'avant-decollage', 'decollage', 'avant-atterrissage', 'apres-atterrissage', 'arret'])
        assert.equal(checklistById(id)?.kind, 'normale', id);
    for (const id of ['panne-roulage', 'panne-apres-decollage', 'panne-vol', 'atterrissage-sans-moteur', 'givrage'])
        assert.equal(checklistById(id)?.kind, 'urgence', id);
    for (const list of CHECKLISTS) {
        assert.ok(list.fr && list.en && list.page, list.id);
        // (libellés repris du POH sans relecture du scan : marqués « non relu », listés au compte rendu du lot 12)
        assert.equal(list.relu, false);
        assert.match(list.page, /non relu/);
        const itemIds = list.items.map((it) => it.id);
        assert.equal(new Set(itemIds).size, itemIds.length, list.id);
        for (const it of list.items) {
            assert.match(it.poh, / -- [A-Z0-9]/, `${list.id}/${it.id}`);
            assert.ok(it.fr && it.en, `${list.id}/${it.id}`);
        }
    }
    for (const id of CHALLENGE_LISTS) assert.ok(checklistById(id));
});

test('mise en route : cochée seule sur l\'état des systèmes, dans l\'ordre du POH', () => {
    const c = situation();
    const run = new ChecklistRun(checklistById('mise-en-route'));
    // (à froid : réchauffe repoussée et robinet ouvert, déjà en place à l'ouverture de la liste)
    assert.deepEqual(run.tick(c), [ 1, 2 ]);
    c.sys.setMixture(1);
    assert.deepEqual(run.tick(c), [ 0 ]);
    // Master avant l'amorçage et les gaz : ces deux éléments sont signalés sautés
    c.sys.switches.masterBat = c.sys.switches.masterAlt = true;
    assert.deepEqual(run.tick(c), [ 6 ]);
    assert.deepEqual(run.state.map((s) => s.skipped), [ false, false, false, true, true, false, false, false, false ]);
    c.sys.primeStrokes = 3;
    c.throttle = 0.1;
    run.tick(c);
    assert.equal(run.state[3].status, 'auto');
    assert.equal(run.state[3].skipped, true);   // (fait en retard : reste signalé)
    // (abords de l'hélice : à la main seulement, jamais « sauté »)
    assert.equal(run.state[5].skipped, false);
    run.toggle(5);
    assert.equal(run.state[5].status, 'manuel');
    c.sys.running = true;
    run.tick({ ...c, dt: 1 });
    assert.equal(run.state[7].status, 'auto');
    assert.equal(run.state[8].status, 'attente');   // pression d'huile : après 5 s moteur tournant
    for (let i = 0; i < 6; i++) run.tick({ ...c, dt: 1 });
    assert.equal(run.complete, true);
    assert.equal(run.skipped, 2);
});

test('cochage manuel : coché puis décoché, un élément automatique ne se décoche pas à la main', () => {
    const c = situation();
    const run = new ChecklistRun(checklistById('avant-mise-en-route'));
    run.toggle(0);
    assert.equal(run.state[0].status, 'manuel');
    run.toggle(0);
    assert.equal(run.state[0].status, 'attente');
    run.tick(c);
    const freins = checklistById('avant-mise-en-route').items.findIndex((it) => it.id === 'freins');
    assert.equal(run.state[freins].status, 'auto');
    run.toggle(freins);
    assert.equal(run.state[freins].status, 'auto');
    // (coché seul, gardé coché quand l'état change : une ligne faite ne se défait pas)
    c.parkingBrake = false;
    run.tick(c);
    assert.equal(run.state[freins].status, 'auto');
});

test('essai des magnétos : R puis L puis BOTH à 1700 tr/min ; réchauffe essayée puis repoussée', () => {
    const c = situation();
    const run = new ChecklistRun(checklistById('avant-decollage'));
    const idx = (id) => run.list.items.findIndex((it) => it.id === id);
    Object.assign(c, { rpm: 1700 });
    c.sys.running = true;
    c.sys.magnetos = 3;
    run.tick(c);
    assert.equal(run.state[idx('magnetos')].status, 'attente');
    c.sys.magnetos = 1; run.tick(c);
    c.sys.magnetos = 2; run.tick(c);
    assert.equal(run.state[idx('magnetos')].status, 'attente');
    c.sys.magnetos = 3; run.tick(c);
    assert.equal(run.state[idx('magnetos')].status, 'auto');
    c.sys.switches.carbHeat = true; run.tick(c);
    assert.equal(run.state[idx('rechauffe')].status, 'attente');
    c.sys.switches.carbHeat = false; run.tick(c);
    assert.equal(run.state[idx('rechauffe')].status, 'auto');
});

test('urgences : panne en vol ouverte d\'elle-même une fois, panne au roulage, coupure volontaire ignorée', () => {
    const book = new ChecklistBook();
    const c = situation();
    c.sys.running = true;
    c.sys.magnetos = 3;
    c.sys.setMixture(1);
    Object.assign(c, { onGround: false, airborne: true, aglFt: 2000, speedKt: 90, rpm: 2400 });
    assert.equal(book.tick(c, 0.1).opened, null);
    c.sys.running = false;   // (moteur arrêté, clé et mixture en place : panne)
    assert.equal(engineOut(c), true);
    assert.equal(book.tick(c, 0.1).opened, 'panne-vol');
    assert.equal(book.open, 'panne-vol');
    assert.equal(book.tick(c, 0.1).opened, null);   // (une fois tant que la panne dure)
    // Plané à 65 kt, réchauffe tirée : cochés seuls
    c.speedKt = 65;
    c.sys.switches.carbHeat = true;
    const { checked } = book.tick(c, 0.1);
    assert.deepEqual(checked.map((e) => e.index), [ 0, 1 ]);
    assert.equal(book.run('panne-vol').state[0].status, 'auto');
    assert.equal(book.run('panne-vol').state[1].status, 'auto');
    // Basse hauteur : juste après le décollage
    const low = new ChecklistBook();
    low.tick({ ...c, aglFt: 300 }, 0.1);
    assert.equal(low.open, 'panne-apres-decollage');
    // Au roulage, au décollage
    const run = new ChecklistBook();
    assert.equal(run.tick({ ...c, onGround: true, airborne: false, aglFt: 0, speedKt: 40 }, 0.1).opened, 'panne-roulage');
    // Moteur coupé par le pilote (étouffoir, clé OFF) : pas d'urgence
    const cut = situation();
    Object.assign(cut, { onGround: false, airborne: true, aglFt: 2000, speedKt: 70 });
    assert.equal(engineOut(cut), false);
    assert.equal(new ChecklistBook().tick(cut, 0.1).opened, null);
    // Panne demandée de l'extérieur (lot 11)
    const ext = new ChecklistBook();
    assert.equal(ext.openFor('atterrissage-sans-moteur'), 'atterrissage-sans-moteur');
    assert.equal(ext.openFor('inconnue'), null);
});

test('défi : chronométré de la mise en route à l\'envol, listes enchaînées, éléments sautés comptés', () => {
    const book = new ChecklistBook();
    const c = situation();
    assert.equal(book.startChallenge({ ...c, sys: { ...c.sys, running: true } }), false);   // (moteur tournant : refusé)
    assert.equal(book.startChallenge(c), true);
    assert.equal(book.open, 'avant-mise-en-route');
    // Tout ce qui se coche à la main, coché à mesure ; le reste par les systèmes
    // Le pilote lit la liste dans l'ordre : coche à la main ce qui se coche à la main, s'arrête au premier élément détectable
    // pas encore fait (sauf s'il est signalé sauté : il continue)
    const manual = () => {
        const run = book.run(book.open);
        for (const [ i, it ] of run.list.items.entries()) {
            const st = run.state[i];
            if (st.status !== 'attente') continue;
            if (!it.check) run.toggle(i);
            else if (!st.skipped) break;
        }
    };
    const step = (dt) => { manual(); const e = book.tick(c, dt); manual(); return e; };
    step(10);
    assert.equal(book.open, 'mise-en-route');   // (liste faite : suivante)
    c.sys.setMixture(1);
    c.sys.primeStrokes = 3;
    c.throttle = 0.1;
    c.sys.switches.masterBat = c.sys.switches.masterAlt = true;
    step(20);
    c.sys.running = true;
    c.sys.magnetos = 3;
    c.rpm = 900;
    c.sys.switches.avionics = true;   // (avionique allumée après la mise en route, avant la liste suivante)
    for (let i = 0; i < 6; i++) step(1);
    assert.equal(book.open, 'avant-decollage');
    // Avant le décollage : sans l'essai de la réchauffe (sauté), le reste fait
    c.trimTakeoff = true;
    c.rpm = 1700;
    for (const m of [ 1, 2, 3 ]) { c.sys.magnetos = m; step(5); }
    c.rpm = 1000;
    step(5);
    c.parkingBrake = false;
    step(5);
    assert.equal(book.open, 'avant-decollage');
    const ad = book.run('avant-decollage');
    assert.equal(ad.state[ad.list.items.findIndex((it) => it.id === 'rechauffe')].skipped, true);
    // Décollage : plein gaz, envol
    c.throttle = 1;
    Object.assign(c, { onGround: false, airborne: true, speedKt: 60 });
    const { challengeDone } = step(30);
    assert.ok(challengeDone);
    assert.equal(Math.round(challengeDone.seconds), 10 + 20 + 6 + 15 + 5 + 5 + 30);
    assert.equal(challengeDone.skipped, 1);
    assert.equal(challengeDone.incomplete, 1);
    assert.equal(book.challenge.running, false);
    // (chrono arrêté)
    step(100);
    assert.equal(Math.round(book.challengeSeconds), 91);
    assert.equal(formatChallenge(91), '1 min 31 s');
    assert.equal(formatChallenge(7.4), '7 s');
});
