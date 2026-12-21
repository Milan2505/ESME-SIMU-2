// Qualité en clair dans le journal et les rapports (US-175, critères relus par Milan le 20/12/2026) : « qualité : auto (bas) »
// ou « qualité : choisie (personnalisé) » (Settings.qualityText) ; journal (js/Journal.js), rapport anonyme envoyé
// (js/AnomalyReport.js), issue du relais des rapports (relais/src/rapport.js : liste fermée hors des blocs de code)
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Settings } from '../js/Settings.js';
import { Journal } from '../js/Journal.js';
import { anonymize } from '../js/AnomalyReport.js';
import { nettoyerRapport, signature, corpsIssue } from '../relais/src/rapport.js';

class MemoryStorage {
    constructor() { this.data = new Map(); }
    getItem(k) { return this.data.has(k) ? this.data.get(k) : null; }
    setItem(k, v) { this.data.set(k, String(v)); }
    removeItem(k) { this.data.delete(k); }
}
afterEach(() => { delete globalThis.localStorage; });

test('journal : qualité notée en clair (événement « qualité » et contexte des anomalies)', () => {
    globalThis.localStorage = new MemoryStorage();
    const settings = new Settings({ defaultPreset: 'bas' });
    let t = Date.UTC(2026, 11, 21, 12, 0, 0);
    const journal = new Journal({ storage: new MemoryStorage(), now: () => (t += 1000) });
    journal.begin({ version: 900, appareil: 'téléphone', carte: 'campagne' });
    journal.event('qualité', settings.qualityText());
    settings.set('shadows', 2048);
    journal.event('qualité', settings.qualityText());
    journal.anomaly({ type: 'image-longue', gravite: 'info', fois: 1, valeurs: { ms: 120 },
        contexte: { version: 900, appareil: 'téléphone', carte: 'campagne', avion: 'c172', phase: 'vol', reglages: { qualite: settings.qualityText(), preset: settings.preset } } });
    const text = journal.report();
    assert.match(text, /qualité : auto \(bas\)/);
    assert.match(text, /qualité : choisie \(personnalisé\)/);
    assert.match(text, /ANOMALIE image-longue .*qualité : choisie \(personnalisé\)/);
});

test('rapport anonyme envoyé : qualité en clair gardée dans les réglages', () => {
    const entry = { type: 'image-longue', famille: 'performance', gravite: 'info', fois: 1, valeurs: { ms: 120 },
        contexte: { version: 900, reglages: { qualite: 'auto (bas)', preset: 'bas', auto: true, valeurs: { secret: 1 } } } };
    assert.deepEqual(anonymize(entry).contexte.reglages, { qualite: 'auto (bas)', preset: 'bas', auto: true });
});

test('issue du relais : « qualité : auto (bas) » en tête ; valeur hors de la liste fermée : « ? »', () => {
    const rapport = (qualite) => nettoyerRapport({ version: 900, carte: 'campagne', reglages: { qualite, preset: 'bas', auto: true, valeurs: {} },
        anomalies: [ { type: 'image-longue', famille: 'performance', gravite: 'info', valeurs: { ms: 120 }, fois: 1,
            contexte: { appareil: 'téléphone iOS', version: 900, avion: 'c172', carte: 'campagne', reglages: { qualite, preset: 'bas', auto: true } } } ] }).rapport;
    for (const [qualite, attendu] of [['auto (bas)', 'auto (bas)'], ['choisie (personnalisé)', 'choisie (personnalisé)'], ['@quelqu-un [lien](x)', '?']]) {
        const r = rapport(qualite);
        assert.equal(r.reglages.qualite, qualite, 'gardée dans le rapport nettoyé (bloc de code)');
        const corps = corpsIssue(r, signature(r), '2026-12-21T12:00:00.000Z');
        const tete = corps.split('```')[0];
        assert.ok(tete.includes(`qualité : ${attendu} ·`), tete);
    }
});
