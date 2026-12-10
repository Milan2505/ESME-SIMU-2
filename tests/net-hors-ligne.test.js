// Journal v650 du PC portable (07/12/2026) : session restée ouverte la nuit ; au réveil, en vol en F-15, le préchargement
// du R44 (r44.glb, r44-cockpit.glb, r44-anim.json) a brûlé ses 3 essais en 21 s (0 octet, « Failed to fetch »), puis 3
// alertes fichier-echec. Corrections : sans réseau, attente du retour du réseau sans compter d'essai (Net.js) ; échec
// d'un préchargement en arrière-plan : niveau info, alerte seulement si l'appareil est demandé (Net.js setBackground,
// AnomalyMonitor) ; préchargement raté jamais gardé (simulator.js : promesse oubliée, rechargé à la demande).
import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let Net;
const saved = {};
before(async () => {
    globalThis.location ??= { href: 'https://exemple.github.io/ESME-SIMU-2/index.html', origin: 'https://exemple.github.io' };
    globalThis.document ??= { baseURI: 'https://exemple.github.io/ESME-SIMU-2/index.html' };
    Net = await import('../js/Net.js');
    Net.RULES.delays = [5, 10];
    Object.assign(saved, { offline: Net._state.offline, waitOnline: Net._state.waitOnline, onEvent: Net._state.onEvent });
});
afterEach(() => {
    Object.assign(Net._state, saved);
    Net._state.background.clear();
});
const BASE = 'https://exemple.github.io/ESME-SIMU-2/';
const ok = (text) => new Response(text, { status: 200, headers: { 'content-length': String(text.length) } });

test('hors ligne au réveil : retour du réseau attendu, aucun essai brûlé, fichier reçu ensuite', async () => {
    // Réseau absent pendant 3 essais ratés « Failed to fetch » (navigateur hors ligne), puis revenu
    let online = false, waits = 0;
    const events = [];
    Net._state.offline = () => !online;
    Net._state.waitOnline = async () => { waits++; online = true; };
    Net._state.onEvent = (type) => events.push(type);
    const calls = [];
    const original = async () => {
        calls.push(online);
        if (!online) throw new TypeError('Failed to fetch');
        return ok('modèle');
    };
    const response = await Net._fetchManaged(original, `${BASE}asset/r44/essai-anim.json`, 'asset/r44/essai-anim.json');
    assert.equal(await response.text(), 'modèle');
    assert.equal(waits, 1, 'une attente du réseau');
    assert.deepEqual(calls, [true], 'aucun essai lancé tant que le navigateur est hors ligne');
    assert.ok(events.includes('reseau-attente') && !events.includes('reseau-echec'));
});

test('réseau perdu pendant un essai (0 octet) : essai non compté, attente, puis réussi', async () => {
    let online = true, waits = 0;
    Net._state.offline = () => !online;
    Net._state.waitOnline = async () => { waits++; online = true; };
    let n = 0;
    const original = async () => {
        n++;
        // (1er essai : la liaison tombe pendant la requête ; les 3 suivants : ratés aussi, mais en ligne)
        if (n === 1) { online = false; throw new TypeError('Failed to fetch'); }
        if (n <= 3) throw new TypeError('Failed to fetch');
        return ok('x');
    };
    const response = await Net._fetchManaged(original, `${BASE}asset/r44/essai.glb`, 'asset/r44/essai.glb');
    assert.equal(await response.text(), 'x');
    assert.equal(waits, 1);
    assert.equal(n, 4, 'l\'essai perdu hors ligne ne compte pas : 3 essais en ligne restent');
});

test('en ligne : rien ne change (3 essais, échec final), attente bornée hors ligne', async () => {
    Net._state.offline = () => false;
    let n = 0;
    await assert.rejects(Net._fetchManaged(async () => { n++; throw new TypeError('Failed to fetch'); }, `${BASE}asset/a.glb`, 'asset/a.glb'), /après 3 essais/);
    assert.equal(n, 3);
    // Toujours hors ligne : attente au plus RULES.offlineMaxMs, puis les essais comme avant
    const max = Net.RULES.offlineMaxMs;
    Net.RULES.offlineMaxMs = 30;
    try {
        Net._state.offline = () => true;
        Net._state.waitOnline = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        n = 0;
        await assert.rejects(Net._fetchManaged(async () => { n++; throw new TypeError('Failed to fetch'); }, `${BASE}asset/b.glb`, 'asset/b.glb'), /après 3 essais/);
        assert.ok(n >= 3);
    } finally {
        Net.RULES.offlineMaxMs = max;
    }
});

test('préchargement en arrière-plan : échec marqué background, info au diagnostic ; demandé : alerte', async () => {
    Net._state.offline = () => false;
    const failures = [];
    Net._state.onEvent = (type, d) => { if (type === 'reseau-echec') failures.push(d); };
    const fail = async () => { throw new TypeError('Failed to fetch'); };
    Net.setBackground('asset/r44/');
    await assert.rejects(Net._fetchManaged(fail, `${BASE}asset/r44/essai.glb`, 'asset/r44/essai.glb'));
    await assert.rejects(Net._fetchManaged(fail, `${BASE}asset/f15/essai.glb`, 'asset/f15/essai.glb'));
    Net.setBackground('asset/r44/', false);
    await assert.rejects(Net._fetchManaged(fail, `${BASE}asset/r44/essai.glb`, 'asset/r44/essai.glb'));
    assert.deepEqual(failures.map((f) => f.background), [true, false, false]);

    const { AnomalyMonitor } = await import('../js/AnomalyMonitor.js');
    const { KINDS: ANOMALY_LEVELS } = await import('../js/AnomalyThresholds.js');
    const found = [];
    const monitor = new AnomalyMonitor({ now: () => 0, onAnomaly: (e) => found.push(e) });
    monitor.net('reseau-echec', failures[0]);
    monitor.net('reseau-echec', failures[2]);
    assert.deepEqual(found.map((e) => e.type), ['fichier-echec-fond', 'fichier-echec']);
    assert.equal(ANOMALY_LEVELS['fichier-echec-fond'][1], 'info');
    assert.equal(ANOMALY_LEVELS['fichier-echec'][1], 'alerte');
});

test('simulator.js : préchargements en vol marqués arrière-plan, marque retirée à la demande, promesse ratée oubliée', () => {
    const src = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    for (const line of ['remotePlayers.onJetNeeded = () => preloadInBackground(\'f15\');', 'remotePlayers.onHeliNeeded = () => preloadInBackground(\'r44\');']) {
        assert.ok(src.includes(line), line);
    }
    // (F-15 préchargé en multijoueur sur tous les appareils, R44 sauf tablettes : chantier f15-telephone)
    assert.match(src, /preloadInBackground\('f15'\);\s*if \(!isTablet\(\)\) preloadInBackground\('r44'\);/);
    assert.match(src, /setBackground\(AIRCRAFT_ASSETS\[type\], false\);\s*if \(type === 'f15'\) await setupJet\(\);/);
    // (échec : promesse oubliée, l'appareil demandé ensuite est rechargé)
    assert.match(src, /\.catch\(\(error\) => \{\s*heliLoading = null;\s*throw error;/);
    assert.match(src, /\.catch\(\(error\) => \{\s*jetLoading = null;\s*throw error;/);
});
