// Procédures d'urgence des pannes programmables (lot 11, étape 3a ; js/FailureProcedures.js) : chaque panne du catalogue
// des trois appareils (js/Failures.js) a une procédure (ou, pour le F-15, une procédure « non publique » dite comme telle),
// bilingue, avec sa source, une page et son degré de lecture (docs/lot-11-sources.md, section 0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, catalogFor } from '../js/Failures.js';
import { PROCEDURES, READINGS, READING_LABELS, procedureFor } from '../js/FailureProcedures.js';

const AIRCRAFT = ['c172', 'f15', 'r44'];
const text = (t) => typeof t?.fr === 'string' && t.fr.trim().length > 0 && typeof t?.en === 'string' && t.en.trim().length > 0;

test('chaque panne du catalogue des trois appareils a une procédure, et rien de plus', () => {
    let count = 0;
    for (const aircraft of AIRCRAFT) {
        const ids = catalogFor(aircraft).map((e) => e.id);
        assert.ok(ids.length > 0, aircraft);
        for (const id of ids) {
            assert.ok(procedureFor(aircraft, id), `${aircraft} ${id} : procédure manquante`);
            count++;
        }
        // (pas de procédure orpheline : une entrée sans panne du catalogue serait une faute de frappe)
        assert.deepEqual(Object.keys(PROCEDURES[aircraft]).sort(), [...ids].sort(), aircraft);
    }
    assert.equal(count, CATALOG.reduce((n, e) => n + e.aircraft.length, 0));
    assert.equal(procedureFor('c172', 'inconnue'), null);
    assert.equal(procedureFor('c172', 'jetEngine'), null);   // (panne d'un autre appareil)
});

test('chaque procédure : titre et étapes en français et en anglais, source avec page, degré de lecture', () => {
    for (const aircraft of AIRCRAFT) {
        for (const { id } of catalogFor(aircraft)) {
            const p = procedureFor(aircraft, id), name = `${aircraft} ${id}`;
            assert.ok(text(p.title), `${name} : titre`);
            assert.ok(p.steps.length >= 2, `${name} : étapes`);
            for (const step of p.steps) assert.ok(text(step), `${name} : étape`);
            assert.ok(READINGS.includes(p.reading), `${name} : degré de lecture ${p.reading}`);
            assert.ok(text(READING_LABELS[p.reading]));
            assert.match(p.source, /\S/, `${name} : source`);
            // Une page citée (« p. 3-9 »), ou le manuel non public du F-15 dit comme tel, ou une panne sans check-list dans
            // aucune source (batterie, transpondeur du Cessna : décisions du lot) marquée non relue
            if (!p.publicProcedure) assert.match(p.source, /non public/, `${name} : manuel non public`);
            else if (p.reading === 'non relu') assert.match(p.source, /p\. \d|aucune check-list/, `${name} : source`);
            else assert.match(p.source, /p\. \d/, `${name} : page de la source`);
            // Degré de lecture cohérent avec la source : OCR -> « OCR » écrit dans la source ; relu -> aucune mention OCR
            if (p.reading === 'OCR') assert.match(p.source, /OCR/, name);
            if (p.reading === 'relu') assert.doesNotMatch(p.source, /OCR|non relu/, name);
        }
    }
});

test('F-15 : aucune procédure publique (T.O. 1F-15A-1), conseil du jeu non relu ; C172 et R44 : procédures publiques', () => {
    for (const { id } of catalogFor('f15')) {
        const p = procedureFor('f15', id);
        assert.equal(p.publicProcedure, false, id);
        assert.equal(p.reading, 'non relu', id);
    }
    for (const aircraft of ['c172', 'r44']) {
        for (const { id } of catalogFor(aircraft)) assert.equal(procedureFor(aircraft, id).publicProcedure, true, `${aircraft} ${id}`);
    }
    // POH R44 II : tout relu (PDF de l'éditeur)
    for (const { id } of catalogFor('r44')) assert.equal(procedureFor('r44', id).reading, 'relu', id);
});

test('procédures clés : premiers gestes de la source', () => {
    // POH 172P p. 3-9 : AVIONICS OFF d'abord ; p. 3-4 : 65 KIAS ; R44 p. 3-2 : collectif baissé ; p. 3-9 : disjoncteur CLUTCH
    assert.match(procedureFor('c172', 'alternator').steps[0].fr, /AVIONICS/);
    assert.match(procedureFor('c172', 'engine').steps[0].fr, /65 KIAS/);
    assert.match(procedureFor('c172', 'static').source, /p\. 3-8/);
    assert.match(procedureFor('r44', 'engine').steps[0].fr, /Collectif/);
    assert.ok(procedureFor('r44', 'clutch').steps.some((s) => /disjoncteur CLUTCH/.test(s.fr)));
    // (commande du jeu proposée sous la procédure : le disjoncteur CLUTCH n'a pas de commande en cabine)
    assert.deepEqual(procedureFor('r44', 'clutch').controls, ['clutchBreaker']);
    assert.deepEqual(procedureFor('c172', 'pitot').controls, []);
});
