// US-135 : un gel de plus d'une seconde est une anomalie (rapport v767 : gel de 13 233 ms en vol compté dans une
// « image-longue » de 59 ms, aucune anomalie grave ; gels de 2,6 et 2,2 s hors vol nulle part). Seuils de la décision de
// Milan du 15/12/2026 (js/AnomalyThresholds.js, freeze) : en vol, plus de 1 s = grave ; au hangar, au départ, au choix de
// la carte : alerte ; plus de 5 s : grave partout. Gel injecté par le mode test (__sim.anomalies.provoke('gel', s) :
// boucle bloquante entre deux images), temps réel (×1), page visible. Page cachée et écran du crash : aucun gel.
import { test, expect } from '@playwright/test';
import { startRelay } from './relais-local.js';
import { collect } from '../../tools/rapports.mjs';
import { simWait, waitSimSeconds, waitPhase, waitStarted } from './sim-time.js';
import { startFlight, describeEntries } from './anomalies-commun.js';

const gels = (page) => page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'gel'));
async function freeze(page, seconds, count) {
    await page.evaluate((s) => window.__sim.anomalies.provoke('gel', s), seconds);
    await simWait(page, (n) => window.__sim.anomalies.entries.filter((e) => e.type === 'gel').length >= n, count, { sim: 10 });
}

test('US-135 : gel de 1,5 s puis de 13 s en vol : anomalie grave avec durée et contexte, instantané, envoi automatique', async ({ page }) => {
    const relay = await startRelay();
    try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await startFlight(page, { query: `&relais=${encodeURIComponent(relay.url)}` });
        await page.evaluate(() => { window.__sim.setTimeScale(1); window.__sim.settings.set('anomalyReports', true); });
        await waitSimSeconds(page, 3);
        expect(await gels(page), 'vol normal').toEqual([]);
        // Vue cabine (dernier changement joint au gel), puis gel de 1,5 s
        await page.evaluate(() => window.esmeDebug.toggleView());
        await waitSimSeconds(page, 2);
        await freeze(page, 1.5, 1);
        let [gel] = await gels(page);
        console.log(`gel de 1,5 s : ${describeEntries([gel])} ; contexte ${JSON.stringify(gel.contexte)}`);
        expect(gel.gravite).toBe('grave');
        expect(gel.valeurs.ms).toBeGreaterThan(1500);
        expect(gel.valeurs.ms).toBeLessThan(3000);
        expect(gel.valeurs.etape).toBe('vol');
        expect(gel.valeurs.changement).toMatchObject({ quoi: 'vue', detail: 'cabine' });
        expect(gel.valeurs.changement.secondesAvant).toBeLessThanOrEqual(15);
        expect(gel.contexte).toMatchObject({ vue: 'cabine', avion: 'c172', appareil: 'ordinateur', phase: 'vol', reglages: { preset: 'bas' } });
        await expect.poll(() => page.evaluate(() => window.__sim.anomalies.snapshots().map((s) => s.type))).toContain('gel');
        await expect.poll(() => page.evaluate(() => window.__sim.anomalies.sent().filter((s) => s.ok && s.type === 'gel').length), { timeout: 20_000 }).toBe(1);
        // Gel de 13 s (celui du rapport v767) : plus long, entrée à lui et envoyé aussi
        await waitSimSeconds(page, 5);
        await freeze(page, 13, 2);
        const found = await gels(page);
        gel = found[1];
        console.log(`gel de 13 s : ${describeEntries([gel])}`);
        expect(gel.gravite).toBe('grave');
        expect(gel.valeurs.ms).toBeGreaterThan(13_000);
        expect(gel.valeurs.ms).toBeLessThan(15_000);
        await expect.poll(() => page.evaluate(() => window.__sim.anomalies.sent().filter((s) => s.ok && s.type === 'gel').length), { timeout: 20_000 }).toBe(2);
        // (relais : les deux gels, graves, avec leur contexte ; les autres anomalies du gel, image-longue, pas-manques…, aussi)
        const messages = (await collect({ brokers: [relay.url], seconds: 1 })).filter((x) => x.rapport.type === 'gel');
        const sentMs = messages.map((x) => x.rapport.valeurs.ms).sort((a, b) => a - b);
        expect(sentMs).toHaveLength(2);
        expect(sentMs[1]).toBeGreaterThan(13_000);
        expect(messages.every((x) => x.rapport.gravite === 'grave' && x.rapport.contexte.vue === 'cabine' && x.rapport.contexte.avion === 'c172'),
            JSON.stringify(messages.map((x) => x.rapport))).toBe(true);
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

test('US-135 : hors vol, gel de 1,5 s au hangar : alerte, de 5,5 s : grave ; page cachée, écran du crash : aucun gel', async ({ page }) => {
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
    // (chargement, menu, choix de la carte, de l'aérodrome, arrivée au hangar : aucun gel attendu sur le poste de test)
    const before = await gels(page);
    expect(before, describeEntries(before)).toEqual([]);
    await freeze(page, 1.5, 1);
    let found = await gels(page);
    expect(found.map((e) => [e.gravite, e.valeurs.etape])).toEqual([['alerte', 'hangar']]);
    expect(found[0].valeurs.ms).toBeGreaterThan(1500);
    expect(found[0].contexte.phase).toBe('hangar');
    await waitSimSeconds(page, 1);
    await freeze(page, 5.5, 2);
    found = await gels(page);
    expect(found.map((e) => [e.gravite, e.valeurs.etape])).toEqual([['alerte', 'hangar'], ['grave', 'hangar']]);
    expect(found[1].valeurs.ms).toBeGreaterThan(5500);

    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    await page.evaluate(() => window.__sim.placeInFlight({ altitudeFt: 4500, speedKt: 100, headingDeg: 90 }));
    await waitSimSeconds(page, 3);
    const count = (await gels(page)).length;
    // Crash, page cachée 3 s pendant son écran, réapparition pendant ce temps ; puis page cachée 3 s en plein vol
    await page.evaluate(() => window.__sim.model.crash('essai'));
    await simWait(page, () => window.__sim.phase === 'crash', null, { sim: 5 });
    await waitSimSeconds(page, 2.5);
    await hidePage(page, 3000, { respawn: true });
    await simWait(page, () => window.__sim.phase === 'vol', null, { sim: 5 });
    await waitSimSeconds(page, 3);
    await hidePage(page, 3000);
    await waitSimSeconds(page, 3);
    found = await gels(page);
    expect(found.slice(count), `après le crash et la page cachée : ${describeEntries(found.slice(count))}`).toEqual([]);
    expect(errors).toEqual([]);
});
