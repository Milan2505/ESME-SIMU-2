// Journal persistant des sessions (js/Journal.js) : survit au rechargement (stockage simulé), arrêt brutal détecté au
// démarrage suivant, étapes et mémoire notées, pertes de contexte comptées, taille bornée, rapport à copier
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journal, JOURNAL_KEY, describe } from '../js/Journal.js';

class MemoryStorage {
    constructor() { this.data = new Map(); }
    getItem(k) { return this.data.has(k) ? this.data.get(k) : null; }
    setItem(k, v) { this.data.set(k, String(v)); }
}

const clock = () => { let t = Date.UTC(2026, 10, 29, 12, 0, 0); return () => (t += 1000); };
const MEM = { textures: 180.2, geometries: 63, renderTargets: 12, drawingBuffer: 7, canvas2d: 20, audio: 30, voices: 0, total: 312.2 };

test('session tuée sans fermeture (jetsam iOS) : arrêt brutal au démarrage suivant, avec dernière étape et mémoire', () => {
    const storage = new MemoryStorage();
    const now = clock();
    const first = new Journal({ storage, now });
    assert.equal(first.begin({ version: 160, carte: 'campagne', appareil: 'téléphone' }), null);
    first.stage('chargement', 'chargement : avion');
    first.stage('menu');
    first.stage('vol', 'f15');
    first.memory(MEM);
    first.memory({ ...MEM, textures: 100, total: 232 });
    first.event('contexte-perdu', 'étape vol');
    // … l'onglet est tué ici : ni pagehide ni close

    const second = new Journal({ storage, now });
    const previous = second.begin({ version: 160, carte: 'campagne' });
    assert.equal(previous.fin.raison, 'arret-brutal');
    assert.equal(previous.etape, 'vol (f15)');
    assert.deepEqual(previous.etapes.map((e) => e.etape), ['chargement (chargement : avion)', 'menu', 'vol (f15)']);
    assert.equal(previous.memoire.total, 232);
    assert.equal(previous.pic.total, 312.2, 'pic gardé');
    assert.equal(previous.contexte.pertes, 1);
    assert.match(describe(previous), /ARRÊT BRUTAL/);
    assert.match(describe(previous), /dernière étape « vol \(f15\) »/);
    assert.match(describe(previous), /232 Mo \(textures 100 · géom\. 63/);
    assert.match(second.report(), /contexte-perdu : étape vol \(vol \(f15\)\)/);
});

test('fin propre, rechargement voulu, arrière-plan, retour du cache', () => {
    const storage = new MemoryStorage();
    const now = clock();
    const a = new Journal({ storage, now });
    a.begin();
    a.close('propre');
    const b = new Journal({ storage, now });
    assert.equal(b.begin().fin.raison, 'propre');
    b.close('rechargement');
    const c = new Journal({ storage, now });
    assert.equal(c.begin().fin.raison, 'rechargement');
    c.hidden(true);   // onglet caché puis fermé par le système, sans pagehide
    const d = new Journal({ storage, now });
    assert.equal(d.begin().fin.raison, 'arriere-plan');
    d.close();
    d.reopen();       // page restaurée du cache du navigateur : session rouverte
    const e = new Journal({ storage, now });
    assert.equal(e.begin().fin.raison, 'arret-brutal');
});

test('étape répétée non dupliquée ; taille bornée (sessions, étapes, événements)', () => {
    const storage = new MemoryStorage();
    const now = clock();
    for (let i = 0; i < 7; i++) {
        const j = new Journal({ storage, now });
        j.begin({ i });
        assert.equal(j.stage('menu'), true);
        assert.equal(j.stage('menu'), false);
        for (let k = 0; k < 60; k++) { j.stage(`etape ${k}`); j.event('contexte-perdu', 'x'.repeat(500)); }
    }
    const saved = JSON.parse(storage.getItem(JOURNAL_KEY));
    assert.equal(saved.length, 4, 'quatre sessions au plus');
    assert.equal(saved.at(-1).etapes.length, 24);
    assert.equal(saved.at(-1).evenements.length, 24);
    assert.equal(saved.at(-1).evenements[0].detail.length, 160);
    assert.equal(saved.at(-1).contexte.pertes, 60);
    assert.ok(storage.getItem(JOURNAL_KEY).length <= 48_000);
});

test('stockage absent, plein ou illisible : le jeu continue', () => {
    const j = new Journal({ storage: null });
    assert.equal(j.begin(), null);
    j.stage('menu');
    assert.match(j.report(), /Session en cours/);
    const full = { getItem: () => '{pas du json', setItem: () => { throw new Error('QuotaExceededError'); } };
    const k = new Journal({ storage: full });
    assert.equal(k.begin(), null);
    k.stage('vol');
    k.memory(MEM);
    assert.equal(k.current.memoire.total, 312.2);
});
