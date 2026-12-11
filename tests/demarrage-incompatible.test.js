// Démarrage raté et navigateur incompatible (script de démarrage d'index.html, 11/12/2026). Un appareil sans WebGL 2 ou
// un navigateur trop ancien (import map, structuredClone) lisait « le site vient sans doute d'être mis à jour » et la page
// se rechargeait 3 fois pour rien. Ici, le vrai script d'index.html joué dans un faux navigateur (node:vm) : message
// « Navigateur incompatible » sans relance automatique (ni minuteur, ni compteur « esme-relance », ni service worker),
// bouton manuel gardé ; le démarrage raté ordinaire (site servi à moitié pendant une mise à jour) relance comme avant ;
// navigateur récent : rien d'affiché. WebGL 2 refusé : createRenderer de simulator.js appelle esmeStartFailed avec
// { incompatible: true }. Dans le vrai navigateur : tests/e2e/demarrage-incompatible.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// (script du démarrage raté : celui qui définit esmeStartFailed)
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('window.esmeStartFailed = function'));

function browser({ modern = true, tries = null } = {}) {
    const storage = new Map(tries === null ? [] : [['esme-relance', String(tries)]]);
    const timers = [], appended = [], listeners = {};
    let reloads = 0, registered = 0;
    const element = () => {
        const parts = {};
        return {
            style: {}, dataset: {}, innerHTML: '', textContent: '',
            querySelector: (tag) => (parts[tag] ??= { textContent: '', addEventListener(type, fn) { this.click = fn; } }),
        };
    };
    const window = {
        document: { createElement: element, body: { appendChild: (node) => appended.push(node) } },
        sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
        location: { search: '', reload: () => { reloads++; } },
        navigator: { serviceWorker: { register: () => { registered++; return Promise.resolve(); } } },
        setTimeout: (fn, ms) => timers.push(ms),
        addEventListener: (type, fn) => { listeners[type] = fn; },
        URLSearchParams,
        ErrorEvent: class ErrorEvent {},
        HTMLScriptElement: { supports: (type) => modern && type === 'importmap' },
        structuredClone: modern ? structuredClone : undefined,
    };
    window.window = window;
    vm.runInNewContext(script, window);
    return { window, storage, timers, appended, reloads: () => reloads, registered: () => registered };
}

test('script du démarrage raté trouvé dans index.html', () => {
    assert.ok(script, 'script qui définit esmeStartFailed');
});

test('navigateur récent : rien d\'affiché au chargement de la page', () => {
    const b = browser();
    assert.equal(b.appended.length, 0);
    assert.equal(typeof b.window.esmeStartFailed, 'function');
});

test('navigateur trop ancien (sans import map ni structuredClone) : « Navigateur incompatible », aucune relance', () => {
    const b = browser({ modern: false });
    assert.equal(b.appended.length, 1);
    const box = b.appended[0];
    assert.equal(box.id, 'demarrage-rate');
    assert.equal(box.dataset.incompatible, '1');
    assert.match(box.innerHTML, /Navigateur incompatible/);
    assert.match(box.innerHTML, /WebGL 2/);
    assert.doesNotMatch(box.innerHTML, /mis à jour : nouvel essai/);
    assert.match(box.querySelector('small').textContent, /trop ancien/);
    assert.deepEqual(b.timers, [], 'pas de rechargement automatique');
    assert.equal(b.storage.get('esme-relance'), undefined, 'compteur de relance inchangé');
    assert.equal(b.registered(), 0);
    // Erreur du module qui suit (import 'three' non résolu) : même message, rien de plus
    b.window.esmeStartFailed('Failed to resolve module specifier "three"');
    assert.equal(b.appended.length, 1);
    // Bouton « Réessayer » : rechargement à la demande seulement
    box.querySelector('button').click();
    assert.equal(b.reloads(), 1);
});

test('WebGL 2 refusé (simulator.js, createRenderer) : message incompatible même au premier essai, sans relance', () => {
    const b = browser({ tries: 0 });
    b.window.esmeStartFailed('WebGL 2 indisponible : Error creating WebGL context.', { incompatible: true });
    const box = b.appended[0];
    assert.match(box.innerHTML, /Navigateur incompatible/);
    assert.match(box.innerHTML, /accélération/);
    assert.deepEqual(b.timers, []);
    assert.equal(b.storage.get('esme-relance'), '0');
    assert.equal(b.registered(), 0);
});

test('démarrage raté ordinaire (fichier mélangé pendant une mise à jour) : relance comme avant, 3 au plus', () => {
    const b = browser();
    b.window.esmeStartFailed('un fichier du simulateur n’a pas pu être chargé');
    const box = b.appended[0];
    assert.equal(box.dataset.incompatible, undefined);
    assert.match(box.innerHTML, /n'a pas pu démarrer/);
    assert.match(box.innerHTML, /nouvel essai dans quelques secondes/);
    assert.deepEqual(b.timers, [4000]);
    assert.equal(b.storage.get('esme-relance'), '1');
    // Après 3 essais : plus de relance, bouton seul
    const last = browser({ tries: 3 });
    last.window.esmeStartFailed('x');
    assert.match(last.appended[0].innerHTML, /Rechargez la page dans une minute/);
    assert.deepEqual(last.timers, []);
});

test('simulator.js : création du rendu enveloppée, échec signalé « incompatible »', () => {
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('function createRenderer('), source.indexOf('attachGL(renderer.getContext())'));
    assert.match(source, /const renderer = createRenderer\(view\);/);
    assert.match(body, /new THREE\.WebGLRenderer\(/);
    assert.match(body, /esmeStartFailed\?\.\([^;]*\{ incompatible: true \}\)/);
    assert.match(body, /throw error;/);
});
