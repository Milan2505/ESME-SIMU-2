// US-135 : un gel de plus d'une seconde est une anomalie (rapport v767 : gel de 13 233 ms en vol compté dans une
// « image-longue » de 59 ms, aucune anomalie grave ; gels de 2,6 et 2,2 s hors vol nulle part). Seuils de la décision de
// Milan du 15/12/2026 (js/AnomalyThresholds.js, freeze) : en vol, plus de 1 s = grave ; au hangar, au départ, au choix de
// la carte : alerte ; plus de 5 s : grave partout. Gel injecté par le mode test (__sim.anomalies.provoke('gel', s) :
// boucle bloquante entre deux images), temps réel (×1), page visible. Page cachée, écran du crash, réponse à une boîte
// confirm() : aucun gel.
// Banc chargé (SwiftShader ou plusieurs simulateurs, tests/helpers/anomalies.js) : des images de plusieurs secondes y
// arrivent d'elles-mêmes, surtout au hangar et au départ. Les gels provoqués sont alors cherchés parmi les entrées notées
// après eux, le premier de chaque test après une minute sans gel (THRESHOLDS.cooldown : sinon il serait compté dans
// l'entrée d'un gel du banc plus long), et « aucun gel » ne juge que la signature du cas (durée du trou en jeu).
import { test, expect } from '@playwright/test';
import { startRelay } from './relais-local.js';
import { collect } from '../../tools/rapports.mjs';
import { THRESHOLDS } from '../../js/AnomalyThresholds.js';
import { simWait, waitSimSeconds, waitPhase, waitStarted } from './sim-time.js';
import { startFlight, describeEntries, loaded, markAnomalies } from './anomalies-commun.js';

const gels = (page) => page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'gel'));
// Gels notés ou répétés depuis la marque `since` (s, horloge du diagnostic)
const gelsSince = async (page, since) => (await gels(page)).filter((e) => e.derniere >= since);
const longest = (e) => e.valeurs.msMax ?? e.valeurs.ms;

// Banc chargé : attend une minute (temps réel, horloge du diagnostic) sans aucun gel noté ni répété
async function quietFreezes(page) {
    await page.waitForFunction((cooldown) => {
        const now = performance.now() / 1000;
        return !window.__sim.anomalies.entries.some((e) => e.type === 'gel' && now - e.derniere < cooldown + 1);
    }, THRESHOLDS.cooldown, { timeout: 15 * 60_000, polling: 500 });
}
// Gel provoqué de `seconds` s ; rend l'entrée notée pour lui (la plus courte des entrées nouvelles d'au moins cette durée)
async function freeze(page, seconds) {
    const mark = await markAnomalies(page);
    const ms = seconds * 1000;
    await page.evaluate((s) => window.__sim.anomalies.provoke('gel', s), seconds);
    await simWait(page, ([m, min]) => window.__sim.anomalies.entries.some((e) => e.type === 'gel' && e.t >= m && e.valeurs.ms >= min), [mark, ms], { sim: 10 });
    return (await gels(page)).filter((e) => e.t >= mark && e.valeurs.ms >= ms).sort((a, b) => a.valeurs.ms - b.valeurs.ms)[0];
}

test('US-135 : gel de 1,5 s puis de 13 s en vol : anomalie grave avec durée et contexte, instantané, envoi automatique', async ({ page }, testInfo) => {
    const heavy = loaded(testInfo);
    const relay = await startRelay();
    try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const t0 = await startFlight(page, { query: `&relais=${encodeURIComponent(relay.url)}` });
        await page.evaluate(() => { window.__sim.setTimeScale(1); window.__sim.settings.set('anomalyReports', true); });
        await waitSimSeconds(page, 3);
        const normal = await gelsSince(page, t0);
        if (heavy) {
            console.log(`banc chargé : gels du vol normal laissés de côté : ${describeEntries(normal)}`);
            await quietFreezes(page);
        } else {
            expect(normal, `vol normal : ${describeEntries(normal)}`).toEqual([]);
        }
        // Vue cabine (dernier changement joint au gel), puis gel de 1,5 s
        await page.evaluate(() => window.esmeDebug.toggleView());
        await waitSimSeconds(page, 2);
        let gel = await freeze(page, 1.5);
        console.log(`gel de 1,5 s : ${describeEntries([gel])} ; contexte ${JSON.stringify(gel.contexte)}`);
        expect(gel.gravite).toBe('grave');
        expect(gel.valeurs.ms).toBeGreaterThan(1500);
        expect(gel.valeurs.ms).toBeLessThan(3000);
        expect(gel.valeurs.etape).toBe('vol');
        expect(gel.valeurs.changement).toMatchObject({ quoi: 'vue', detail: 'cabine' });
        expect(gel.valeurs.changement.secondesAvant).toBeLessThanOrEqual(15);
        expect(gel.contexte).toMatchObject({ vue: 'cabine', avion: 'c172', appareil: 'ordinateur', phase: 'vol', reglages: { preset: 'bas' } });
        await expect.poll(() => page.evaluate(() => window.__sim.anomalies.snapshots().map((s) => s.type))).toContain('gel');
        const sentGels = () => page.evaluate(() => window.__sim.anomalies.sent().filter((s) => s.ok && s.type === 'gel').length);
        if (heavy) await expect.poll(sentGels, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
        else await expect.poll(sentGels, { timeout: 20_000 }).toBe(1);
        const sentBefore = await sentGels();
        // Gel de 13 s (celui du rapport v767) : plus long, entrée à lui et envoyé aussi
        await waitSimSeconds(page, 5);
        gel = await freeze(page, 13);
        console.log(`gel de 13 s : ${describeEntries([gel])}`);
        expect(gel.gravite).toBe('grave');
        expect(gel.valeurs.ms).toBeGreaterThan(13_000);
        expect(gel.valeurs.ms).toBeLessThan(15_000);
        await expect.poll(sentGels, { timeout: 20_000 }).toBeGreaterThan(sentBefore);
        // (relais : les deux gels, graves, avec leur contexte ; les autres anomalies du gel, image-longue, pas-manques…, aussi.
        // Banc chargé : un gel du banc plus long que 1,5 s, envoyé avant, retient le gel de 1,5 s ; celui de 13 s part)
        const messages = (await collect({ brokers: [relay.url], seconds: 1 })).filter((x) => x.rapport.type === 'gel');
        const sentMs = messages.map((x) => x.rapport.valeurs.ms).sort((a, b) => a - b);
        if (!heavy) {
            expect(sentMs).toHaveLength(2);
            expect(sentMs[0]).toBeGreaterThan(1500);
        }
        expect(sentMs.at(-1)).toBeGreaterThan(13_000);
        expect(messages.every((x) => x.rapport.gravite === 'grave' && x.rapport.contexte.avion === 'c172'),
            JSON.stringify(messages.map((x) => x.rapport))).toBe(true);
        expect(messages.find((x) => x.rapport.valeurs.ms > 13_000).rapport.contexte.vue).toBe('cabine');
        expect(errors).toEqual([]);
    } finally {
        await relay.close();
    }
});

// Page cachée émulée (comme tests/e2e/anomalies.spec.js, « pas-manques ») : document.hidden forcé, visibilitychange, fil
// principal tenu (aucune image), remise au départ faite comme par le minuteur du crash
async function hidePage(page, ms, { respawn = false } = {}) {
    await page.evaluate(([duration, again]) => new Promise((resolve) => setTimeout(() => {
        const d = document;
        Object.defineProperty(d, 'hidden', { configurable: true, get: () => true });
        Object.defineProperty(d, 'visibilityState', { configurable: true, get: () => 'hidden' });
        d.dispatchEvent(new Event('visibilitychange'));
        const end = performance.now() + duration;
        while (performance.now() < end) { /* page cachée : aucune image */ }
        if (again && window.__sim.phase === 'crash') window.__sim.controls.reset();
        delete d.hidden;
        delete d.visibilityState;
        d.dispatchEvent(new Event('visibilitychange'));
        resolve();
    }, 0)), [ms, respawn]);
}

test('US-135 : hors vol, gel de 1,5 s au hangar : alerte, de 5,5 s : grave ; page cachée, écran du crash : aucun gel', async ({ page }, testInfo) => {
    const heavy = loaded(testInfo);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-avions [data-avion="c172"]');
    await waitSimSeconds(page, 3);
    // (chargement, menu, choix de la carte, de l'aérodrome, arrivée au hangar : aucun gel attendu sur un poste libre ;
    // banc chargé : ceux du banc laissés de côté, puis une minute sans gel avant le gel provoqué)
    const before = await gels(page);
    if (heavy) {
        console.log(`banc chargé : gels des menus et du hangar laissés de côté : ${describeEntries(before)}`);
        await quietFreezes(page);
    } else {
        expect(before, describeEntries(before)).toEqual([]);
    }
    const first = await freeze(page, 1.5);
    expect([first.gravite, first.valeurs.etape]).toEqual(['alerte', 'hangar']);
    expect(first.contexte.phase).toBe('hangar');
    await waitSimSeconds(page, 1);
    const second = await freeze(page, 5.5);
    expect([second.gravite, second.valeurs.etape]).toEqual(['grave', 'hangar']);
    expect(second.valeurs.ms).toBeGreaterThan(5500);
    if (!heavy) expect((await gels(page)).map((e) => [e.gravite, e.valeurs.etape])).toEqual([['alerte', 'hangar'], ['grave', 'hangar']]);

    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    await page.evaluate(() => window.__sim.placeInFlight({ altitudeFt: 4500, speedKt: 100, headingDeg: 90 }));
    await waitSimSeconds(page, 3);
    const mark = await markAnomalies(page);
    // Crash, page cachée 3 s pendant son écran, réapparition pendant ce temps ; puis page cachée 3 s en plein vol
    await page.evaluate(() => window.__sim.model.crash('essai'));
    await simWait(page, () => window.__sim.phase === 'crash', null, { sim: 5 });
    await waitSimSeconds(page, 2.5);
    await hidePage(page, 3000, { respawn: true });
    await simWait(page, () => window.__sim.phase === 'vol', null, { sim: 5 });
    await waitSimSeconds(page, 3);
    await hidePage(page, 3000);
    await waitSimSeconds(page, 3);
    // (banc chargé : seulement la signature d'une page cachée, un trou de 3 s ou plus)
    const after = (await gelsSince(page, mark)).filter((e) => !heavy || longest(e) >= 2900);
    expect(after, `après le crash et la page cachée : ${describeEntries(after)}`).toEqual([]);
    expect(errors).toEqual([]);
});

// Relecture indépendante d'US-135 (15/12/2026) : confirm() bloque le fil principal ; le temps de la réponse devenait un
// gel grave en vol (instantané, envoi). Boîte remplacée par une attente de 2 s qui répond « Annuler » (un joueur qui lit
// puis renonce) ; « Quitter la partie » de la barre des menus (js/sim/MainMenu.js, freezes.confirmDialog)
test('US-135 : réponse à une boîte confirm() en vol après 2 s (« Quitter la partie » annulé) : ni gel, ni pas manqués, ni à-coup', async ({ page }, testInfo) => {
    const heavy = loaded(testInfo);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page);
    await page.evaluate(() => window.__sim.setTimeScale(1));
    await waitSimSeconds(page, 3);
    const mark = await markAnomalies(page);
    const asked = await page.evaluate(() => {
        const questions = [];
        window.confirm = (message) => {
            questions.push(message);
            const end = performance.now() + 2000;
            while (performance.now() < end) { /* boîte ouverte : le joueur lit */ }
            return false;
        };
        document.getElementById('quitter-partie').click();
        return questions;
    });
    expect(asked).toEqual(['Quitter le vol et revenir au menu principal ?']);
    await waitSimSeconds(page, 3);
    expect(await page.evaluate(() => window.__sim.phase), 'vol continué (réponse « Annuler »)').toBe('vol');
    // (banc chargé : seulement la signature de la boîte, un trou de 1,9 à 2,6 s)
    const found = (await gelsSince(page, mark)).filter((e) => !heavy || (longest(e) >= 1900 && longest(e) < 2600));
    expect(found, `après la boîte : ${describeEntries(found)}`).toEqual([]);
    const missed = (await page.evaluate(() => window.__sim.anomalies.entries)).filter((e) => e.type === 'pas-manques' && e.derniere >= mark);
    expect(missed, describeEntries(missed)).toEqual([]);
    const jolts = await page.evaluate((m) => window.esmeFreezes().aCoups.filter((a) => a.at >= Math.floor(m) && a.horsImage >= 1900 && a.horsImage < 2600), mark);
    expect(jolts, JSON.stringify(jolts)).toEqual([]);
    // Cas voisin : même trou de 2 s sans boîte (gel provoqué) : noté, grave
    if (heavy) await quietFreezes(page);
    const gel = await freeze(page, 2);
    expect([gel.gravite, gel.valeurs.etape]).toEqual(['grave', 'vol']);
    expect(errors).toEqual([]);
});
