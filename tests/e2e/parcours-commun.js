// Banc du « parcours complet » (tests/e2e/parcours.spec.js, parcours-iphone.spec.js) : page sans réseau (serveur local et
// relais local seulement), toute erreur relevée (console.error, erreur de page, page plantée), gestes d'un joueur par les
// vrais boutons (clic de la souris sur ordinateur ; clic du DOM sur les profils tactiles, comme iphone.spec.js : un
// vrai toucher dépend de la mise en page de l'appareil émulé), départ et vol de chaque appareil, retour au hangar.
import { expect } from '@playwright/test';
import { LOADING, simWait, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';

export const AIRCRAFT = ['c172', 'f15', 'r44'];
export const MAPS = ['campagne', 'ville', 'mer', 'provence'];

export function journey(page, { touch = false } = {}) {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`console : ${message.text().slice(0, 400)}`); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('crash', () => errors.push('page plantée'));
    // (questions du jeu, ex. « Quitter le vol et revenir au menu principal ? » : le joueur dit oui)
    page.on('dialog', (dialog) => dialog.accept());
    const offline = page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    const sim = (expression, arg) => page.evaluate(expression, arg);
    const click = (selector) => (touch ? page.evaluate((s) => document.querySelector(s).click(), selector) : page.click(selector));
    // (bandeau du vol et menus déroulants : boutons parfois cachés tant que le bandeau n'est pas déroulé)
    const press = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);

    async function noErrors(step) {
        expect(errors, `${step} : aucune erreur`).toEqual([]);
        if (['vol', 'depart', 'hangar', 'rejeu'].includes(await sim(() => window.__sim.phase))) {
            expect(await sim(() => window.__sim.state.loopErrors), `${step} : aucune erreur dans la boucle d'images`).toBe(0);
        }
    }

    async function open(query = '') {
        await offline;
        await page.goto(`/?test=1${query}`);
        await waitStarted(page);
        await expect(page.locator('#menu-principal')).toBeVisible();
        await noErrors('menu principal');
    }

    // Vol libre jusqu'au hangar ; autre carte que celle chargée : la page se recharge sur elle (gardant ?test=1…)
    async function toHangar(map) {
        await click('#mp-vol-libre');
        await waitPhase(page, 'carte');
        await click(`#carte-liste button[data-carte="${map}"]`);
        if (await sim(() => window.__sim.map) !== map) {
            // (page rechargée : elle revient d'elle-même au choix de l'aérodrome, sans repasser par le menu)
            await Promise.all([page.waitForNavigation({ waitUntil: 'load', timeout: LOADING }), click('#carte-continuer')]);
        } else await click('#carte-continuer');
        await waitPhase(page, 'aerodrome');
        expect(await sim(() => window.__sim.map)).toBe(map);
        await click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await noErrors(`hangar (${map})`);
    }

    async function chooseAircraft(type) {
        if (await sim(() => window.__sim.aircraftType) === type) return;
        await click(`#hangar-avions [data-avion="${type}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), type, { timeout: LOADING, polling: 250 });
    }

    // Toutes les livrées de l'appareil présenté au hangar, une à une, puis la première
    async function liveries(type) {
        await chooseAircraft(type);
        const values = await page.$$eval('#hangar-livree option', (options) => options.map((o) => o.value));
        expect(values.length, `livrées du ${type}`).toBeGreaterThan(0);
        for (const value of [...values, values[0]]) {
            await page.selectOption('#hangar-livree', value);
            await expect.poll(() => page.$eval('#hangar-livree', (s) => s.value)).toBe(value);
        }
        await noErrors(`livrées ${type}`);
    }

    // Départ (premier de la liste), seconds s de vol simulé gaz en avant, sans crash
    async function departAndFly(type, seconds = 8) {
        await chooseAircraft(type);
        await click('#hangar-partir');
        await waitPhase(page, 'depart');
        await click('#depart-liste button');
        await waitPhase(page, 'vol');
        // (voix réalistes préparées hors du menu, US-183 V2 : en mode test elles sont muettes, seul le branchement est jugé)
        expect((await sim(() => window.__sim.voices())).inGame, 'voix : partie en cours').toBe(true);
        await sim(() => window.__sim.setTimeScale(8));
        await sim((a) => window.__sim.setThrottle(a === 'r44' ? 0.6 : 1), type);
        await waitSimSeconds(page, seconds);
        const s = await sim(() => window.__sim.state);
        expect(s.aircraft).toBe(type);
        expect(s.crashed, `${type} : pas de crash`).toBe(false);
        await sim(() => window.__sim.setTimeScale(1));
        await noErrors(`vol ${type}`);
    }

    async function backToHangar() {
        await press('#retour-hangar');
        await waitPhase(page, 'hangar');
        await noErrors('retour au hangar');
    }

    // En vol : « Quitter » (bandeau) -> menu principal
    async function quitToMenu() {
        await press('#quitter-partie');
        await waitPhase(page, 'menu');
        // Voix réalistes rendues au menu (US-183, V2) : plus de partie, aucun fil de calcul
        expect(await sim(() => window.__sim.voices())).toMatchObject({ inGame: false, worker: false });
        await noErrors('retour au menu');
    }

    return { errors, sim, click, press, noErrors, open, toHangar, chooseAircraft, liveries, departAndFly, backToHangar, quitToMenu };
}

// Second joueur simulé, dans la page, dans un worker (comme multijoueur-fluide.spec.js : son propre client mqtt, sa
// minuterie sur un fil à lui, comme un autre poste) : C172 en cercle au-dessus de l'aérodrome, état publié toutes les
// 0,15 s et en réponse à chaque « hello »
export async function startSecondPlayer(page, { url, code, id = 'pilote0002', name = 'Second' }) {
    await page.evaluate(async ({ url, code, id, name }) => {
        const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent);
        const mqttUrl = new URL(map.imports.mqtt, location.href).href;
        const source = `
            import mqtt from '${mqttUrl}';
            const [url, code, id, name] = ${JSON.stringify([url, code, id, name])};
            const client = mqtt.connect(url);
            const topic = (who) => 'esme-fs/v2/' + code + '/' + who;
            const R = 800, SPEED = 55, W = SPEED / R, t0 = performance.now();
            let seq = 1;
            const state = () => {
                const sent = performance.now() - t0, a = W * sent / 1000;
                return { n: seq++, sent: Math.round(sent), name, o: 1, cr: 'campagne', t: 0.7, a: 'c172',
                    p: [R * Math.cos(a), 500, -1500 + R * Math.sin(a)], v: [-SPEED * Math.sin(a), 0, SPEED * Math.cos(a)], q: [0, 0, 0, 1] };
            };
            const publish = () => client.publish(topic(id), JSON.stringify(state()));
            client.on('connect', () => {
                client.subscribe('esme-fs/v2/' + code + '/+');
                setInterval(publish, 150);
                postMessage('connecte');
            });
            client.on('message', (t, payload) => {
                if (t.endsWith('/' + id)) return;
                try { if (JSON.parse(payload.toString()).hello) publish(); } catch { /* message illisible */ }
            });`;
        const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), { type: 'module' });
        await new Promise((done, fail) => { worker.onmessage = done; worker.onerror = (e) => fail(new Error(e.message)); });
        window.__secondPlayer = { stop: () => worker.terminate() };
    }, { url, code, id, name });
}

export { LOADING, simWait, waitPhase, waitSimSeconds };
