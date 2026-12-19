// Diagnostic en temps réel (js/AnomalyMonitor.js) dans le vrai simulateur : coût mesuré en vol (< 0,2 ms par image),
// chaque détecteur déclenché par une anomalie provoquée (fichier en échec, erreur JavaScript, NaN en sortie,
// scintillement, fuite de mémoire GPU, perte du contexte WebGL, NaN de la physique), entrée au journal persistant,
// instantané d'une anomalie grave (image comprise), voyant, liste du panneau P, rapport téléchargé ; envoi automatique
// proposé une fois, accepté, reçu par un relais local et regroupé par tools/rapports.mjs.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { startRelay } from './relais-local.js';
import { collect } from '../../tools/rapports.mjs';
import { groupReports } from '../../js/AnomalyReport.js';
import { simWait, waitSimSeconds } from './sim-time.js';
import { startFlight, describeEntries, explainEntries, alertsAfter } from './anomalies-commun.js';

const PROVOKED = 'erreur provoquée (test du diagnostic)';
const types = (page) => page.evaluate(() => window.__sim.anomalies.entries.map((e) => e.type));
async function provoke(page, kind, expected, { seconds = 2, sim = 30 } = {}) {
    await page.evaluate(([k, s]) => window.__sim.anomalies.provoke(k, s), [kind, seconds]);
    try {
        await simWait(page, (type) => window.__sim.anomalies.entries.some((e) => e.type === type), expected, { sim });
    } catch (error) {
        const entries = await page.evaluate(() => window.__sim.anomalies.entries);
        const probe = await page.evaluate(() => window.__sim.anomalies.probe());
        throw new Error(`${kind} : ${expected} attendu ; relevé : ${describeEntries(entries)} ; sonde ${JSON.stringify(probe)} (${error.message})`, { cause: error });
    }
}

test('coût mesuré, anomalies provoquées relevées, journal, instantané, voyant, panneau P, rapport', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (error) => { if (error.message !== PROVOKED) errors.push(error.message); });
    await startFlight(page);
    // Coût : 20 s de vol en temps réel (pilote automatique), détecteurs, physique et sonde compris
    await page.evaluate(() => window.__sim.anomalies.resetCost());
    await waitSimSeconds(page, 20);
    const cost = await page.evaluate(() => window.__sim.anomalies.cost());
    const probe = await page.evaluate(() => window.__sim.anomalies.probe());
    console.log(`coût du diagnostic : ${JSON.stringify(cost)} ; sonde : ${JSON.stringify(probe)}`);
    expect(cost.images, 'images mesurées').toBeGreaterThan(100);
    // (US-157 : 32 images par relecture, 4 avant ; même exigence en images : 20 relectures de 4 images)
    expect(probe.imagesRelues, 'images relues par la sonde').toBeGreaterThan(80);
    expect(probe.erreurs, 'relectures en échec').toBe(0);
    // (toutes les images sondées depuis le début de la partie : aucune image sautée, anneau jamais plein ; les deux
    // derniers groupes au plus pas encore relus, 32 images chacun)
    expect(probe.imagesSautees, 'images sautées (anneau de lecture plein)').toBe(0);
    expect(probe.imagesRelues, `images relues sur ${probe.images} sondées`).toBeGreaterThanOrEqual(probe.images - 2 * 32);
    expect(cost.total, 'ms par image').toBeLessThan(0.2);
    // Vol normal : aucune alerte depuis la mise en vol (images longues du banc chargé : simple information ; gels du banc
    // chargé laissés de côté, tests/helpers/anomalies.js)
    const quiet = await alertsAfter(page, testInfo);
    expect(quiet, await explainEntries(page, quiet)).toEqual([]);
    await expect(page.locator('#anomalies-voyant')).toBeHidden();

    await page.evaluate(() => window.__sim.setTimeScale(4));
    await provoke(page, 'fichier', 'fichier-echec');
    await provoke(page, 'erreur', 'erreur-js');
    await provoke(page, 'sortie-nan', 'sortie-nan');
    // (instantané de la première anomalie grave : image du jeu, 240 dernières images)
    await expect.poll(() => page.evaluate(() => window.__sim.anomalies.snapshots().length)).toBe(1);
    const [snapshot] = await page.evaluate(() => window.__sim.anomalies.snapshots());
    expect(snapshot.type).toBe('sortie-nan');
    expect(snapshot.image, 'image PNG de l\'instantané').toBeGreaterThan(10_000);
    expect(snapshot.images).toBeGreaterThan(10);
    // (US-157 : vignette lue par groupes de 32, image fautive relevée après coup : l'instantané le dit, l'entrée garde
    // l'instant et le contexte de l'image fautive, tests/sonde-image.test.js)
    expect(snapshot.imagesApres, 'images entre l\'image fautive et sa lecture').toBeGreaterThan(0);
    expect(snapshot.note).toMatch(new RegExp(`^image relevée ${snapshot.imagesApres} images après l'image fautive`));
    await waitSimSeconds(page, 3);   // (quadrilatère NaN retiré, historique de l'image vidé)
    await provoke(page, 'scintillement', 'scintillement', { seconds: 4 });
    // Fuite : 16 Mo de textures par seconde pendant 40 s ; seuils raccourcis (fenêtre 20 s, +40 Mo)
    await page.evaluate(() => window.__sim.anomalies.configure({ leak: { every: 1, window: 20, gpu: 40, js: 1e6 } }));
    await page.evaluate(() => window.__sim.setTimeScale(1));
    await provoke(page, 'fuite', 'fuite-memoire-gpu', { seconds: 40, sim: 45 });
    await provoke(page, 'contexte', 'contexte-perdu');
    await expect.poll(() => page.evaluate(() => window.__sim.contextEvents.map((e) => e.type)), { timeout: 60_000 }).toContain('restaure');
    await provoke(page, 'physique-nan', 'physique-nan', { sim: 5 });
    const found = await types(page);
    console.log(`anomalies relevées : ${found.join(', ')}`);
    for (const type of ['fichier-echec', 'erreur-js', 'sortie-nan', 'scintillement', 'fuite-memoire-gpu', 'contexte-perdu', 'physique-nan']) expect(found).toContain(type);

    // Journal persistant : chaque anomalie datée, avec son contexte (version, appareil, carte, avion, réglages, position)
    const journal = await page.evaluate(() => window.__sim.journal.current.anomalies);
    const nan = journal.find((a) => a.type === 'sortie-nan');
    expect(nan.le).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(nan.contexte).toMatchObject({ carte: 'campagne', avion: 'c172', phase: 'vol', reglages: 'bas' });
    expect(nan.contexte.version).toBeGreaterThan(0);
    expect(nan.contexte.appareil).toBe('ordinateur');
    expect(nan.contexte.position).toHaveLength(3);
    expect(await page.evaluate(() => window.__sim.journal.current.evenements.some((e) => e.type === 'instantane'))).toBe(true);

    // Voyant (alertes et graves), panneau P (liste), rapport téléchargé
    await expect(page.locator('#anomalies-voyant')).toBeVisible();
    await expect(page.locator('#anomalies-voyant')).toHaveClass(/grave/);
    await page.click('#anomalies-voyant');
    await expect(page.locator('#perf')).toBeVisible();
    // (le panneau montre les 8 dernières anomalies : la dernière provoquée, physique-nan, y est toujours ; depuis US-135, le
    // contexte rendu après la perte provoquée fige une image de 1,4 à 2,7 s, notée « gel » : vrai gel, qui fait sortir les
    // plus anciennes de la liste affichée ; toutes restent dans entries et le rapport, jugés plus haut et plus bas)
    await expect(page.locator('#perf-anomalies')).toContainText(/Anomalies \(\d+\) :/);
    await expect(page.locator('#perf-anomalies')).toContainText('physique-nan');
    const download = page.waitForEvent('download');
    await page.click('#perf-rapport');
    const file = await (await download).path();
    const report = JSON.parse(readFileSync(file, 'utf8'));
    expect(report.anomalies.map((e) => e.type)).toEqual(expect.arrayContaining(found));
    expect(report.instantanes[0].capture.image).toMatch(/^data:image\/png;base64,/);
    expect(report.journal).toContain('ANOMALIE sortie-nan');
    // Voyant masqué par le réglage (anomalies toujours relevées)
    await page.evaluate(() => window.__sim.settings.set('anomalyIndicator', false));
    await expect(page.locator('#anomalies-voyant')).toBeHidden();
    const capture = testInfo.outputPath('anomalies-panneau.png');
    await page.screenshot({ path: capture });
    await testInfo.attach('anomalies-panneau', { path: capture, contentType: 'image/png' });
    expect(errors).toEqual([]);
});

// US-155 (relecture du 19/12/2026) : l'instantané d'une anomalie grave est encodé hors de l'image et gardé une fois fini
// (0,5 s plus tard sous Chromium, 1,8 s sous WebKit) ; « Envoyer le rapport » cliqué entre-temps partait sans lui. Le
// rapport attend maintenant les instantanés en cours (3 s au plus). Clic dans l'image même où l'anomalie est notée
// (instantané demandé, pas encore fini)
test('US-155 : rapport demandé pendant l\'encodage d\'un instantané : il l\'attend et le contient', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page);
    await page.evaluate(() => window.__sim.anomalies.configure({ snapshotEvery: 0 }));
    const download = page.waitForEvent('download');
    const before = await page.evaluate(() => new Promise((resolve) => {
        const count = () => window.__sim.anomalies.snapshots().filter((s) => s.type === 'sortie-nan').length;
        window.__sim.anomalies.provoke('sortie-nan', 2);
        const look = () => {
            if (!window.__sim.anomalies.entries.some((e) => e.type === 'sortie-nan')) return requestAnimationFrame(look);
            const n = count();
            document.getElementById('perf-rapport').click();
            resolve(n);
        };
        look();
    }));
    expect(before, 'instantané de sortie-nan pas encore fini au clic').toBe(0);
    const report = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
    const shots = report.instantanes.filter((s) => s.anomalie.type === 'sortie-nan');
    expect(shots, `instantanés du rapport : ${report.instantanes.map((s) => s.anomalie.type).join(', ') || 'aucun'}`).toHaveLength(1);
    expect(shots[0].capture.image).toMatch(/^data:image\/png;base64,/);
    expect(errors).toEqual([]);
});

// Rapport v590 (05/12/2026) : « pas-manques » (3,9 s perdues) juste après une réapparition suivant un crash. Une seule
// image de 3 à 4 s (le détecteur se vide à chaque alerte, au-delà de 1 s) ; la réapparition elle-même ne dure rien (mesuré :
// remise au départ 0 à 1 ms, image suivante 19 à 24 ms). Page cachée pendant l'écran du crash (autre fenêtre), réapparition
// faite pendant ce temps par le minuteur du jeu : aucune image tant qu'elle est cachée, la première image visible, en vol,
// portait tout le temps passé caché. Page cachée émulée : Chromium sans fenêtre ne cache jamais une page ; document.hidden
// forcé, visibilitychange, fil principal tenu (aucune image), remise au départ faite comme par le minuteur du crash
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
// Vraies longues images en vol, page visible : fil principal tenu ms
const block = (page, ms) => page.evaluate((duration) => new Promise((resolve) => setTimeout(() => {
    const end = performance.now() + duration;
    while (performance.now() < end) { /* image longue */ }
    resolve();
}, 0)), ms);
const missedEntries = (page) => page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'pas-manques'));

test('pas-manques : réapparition après un crash et page cachée non comptées, vraies longues images en vol comptées', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page);
    await page.evaluate(() => window.__sim.setTimeScale(1));
    await waitSimSeconds(page, 5);
    // Crash, page cachée 3 s pendant son écran, réapparition pendant ce temps (minuteur du jeu : 5 s après le crash)
    await page.evaluate(() => window.__sim.model.crash('essai'));
    await simWait(page, () => window.__sim.phase === 'crash', null, { sim: 5 });
    await waitSimSeconds(page, 2.5);
    await hidePage(page, 3000, { respawn: true });
    await simWait(page, () => window.__sim.phase === 'vol', null, { sim: 5 });
    await waitSimSeconds(page, 5);
    let found = await missedEntries(page);
    expect(found, `réapparition, page cachée : ${await explainEntries(page, found)}`).toEqual([]);
    // Page cachée 3 s en plein vol
    await hidePage(page, 3000);
    await waitSimSeconds(page, 5);
    found = await missedEntries(page);
    expect(found, `page cachée en vol : ${await explainEntries(page, found)}`).toEqual([]);
    // Vraies longues images en vol (3 de 0,6 s : 1,5 s perdue) : toujours relevées
    for (let k = 0; k < 3; k++) {
        await block(page, 600);
        await waitSimSeconds(page, 0.5);
    }
    await simWait(page, () => window.__sim.anomalies.entries.some((e) => e.type === 'pas-manques'), null, { sim: 5 });
    found = await missedEntries(page);
    expect(found).toHaveLength(1);
    expect(found[0].valeurs.perdues).toBeGreaterThan(1);
    expect(found[0].valeurs.perdues).toBeLessThan(2.5);
    expect(errors).toEqual([]);
});

// US-010 (15/12/2026) : un vrai gel du jeu (fil principal tenu 1,5 s par une boucle bloquante, page visible, temps réel)
// est relevé à l'entrée en vol (au sol, arrêté, dans les 10 premières secondes du vol : là où tombaient les alertes de
// pannes.spec.js:108 et des joueurs à 0-2 kt) comme en croisière. Garde-fou de toute correction du détecteur ou du banc
// sur les fausses alertes sous charge : aucun délai de stabilisation ni aucune exclusion ne doit masquer un vrai gel.
test('pas-manques (US-010) : vrai gel injecté à l\'entrée en vol, au sol, puis en croisière : alerte levée les deux fois', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page, { inFlight: false });
    const start = await page.evaluate(() => performance.now() / 1000);
    // (quelques images jugées d'abord : la première image jugée après le départ n'est pas comptée, voir AnomalyMonitor.missed)
    await waitSimSeconds(page, 1);
    const ground = await page.evaluate(() => ({ onGround: window.__sim.state.onGround, kt: window.__sim.state.speed * 1.94384, timeScale: window.__sim.timeScale }));
    expect(ground, 'au départ : au sol, arrêté, temps réel').toEqual({ onGround: true, kt: expect.any(Number), timeScale: 1 });
    expect(ground.kt).toBeLessThan(2);
    await block(page, 1500);
    await simWait(page, () => window.__sim.anomalies.entries.some((e) => e.type === 'pas-manques'), null, { sim: 5 });
    let found = await missedEntries(page);
    expect(found, describeEntries(found)).toHaveLength(1);
    expect(found[0].t - start, 'alerte dans les 10 premières secondes du vol').toBeLessThan(10);
    expect(found[0].t).toBeGreaterThan(start);
    expect(found[0].contexte.kt, 'alerte au sol, arrêté').toBeLessThan(2);
    expect(found[0].valeurs.perdues).toBeGreaterThan(1);
    expect(found[0].valeurs.perdues).toBeLessThan(2.5);
    // (message d'échec des tests du diagnostic : le gel y est montré par l'enregistreur d'à-coups, hors image, tâche longue)
    const why = await explainEntries(page, found);
    expect(Math.max(...[...why.matchAll(/hors image (\d+) ms/g)].map((m) => Number(m[1]))), why).toBeGreaterThanOrEqual(1400);
    const longTasks = why.split('tâches longues : ')[1] ?? '';
    expect(Math.max(0, ...[...longTasks.matchAll(/: (\d+) ms/g)].map((m) => Number(m[1]))), why).toBeGreaterThanOrEqual(1400);

    // Croisière (4 500 ft, 100 kt) : même gel, alerte de nouveau levée (comptée dans fois : une entrée par type et par minute)
    await page.evaluate(() => window.__sim.placeInFlight({ altitudeFt: 4500, speedKt: 100, headingDeg: 90 }));
    await waitSimSeconds(page, 3);
    const before = await page.evaluate(() => ({ fois: window.__sim.anomalies.entries.find((e) => e.type === 'pas-manques').fois, t: performance.now() / 1000, onGround: window.__sim.state.onGround }));
    expect(before.onGround, 'en croisière').toBe(false);
    await block(page, 1500);
    await simWait(page, (n) => window.__sim.anomalies.entries.find((e) => e.type === 'pas-manques').fois > n, before.fois, { sim: 5 });
    found = await missedEntries(page);
    expect(found).toHaveLength(1);
    expect(found[0].derniere, 'alerte levée après le gel en croisière').toBeGreaterThan(before.t);
    expect(await page.evaluate(() => window.__sim.state.crashed)).toBe(false);
    expect(errors).toEqual([]);
});

test('envoi automatique proposé une fois, accepté : rapport anonyme reçu par le relais et regroupé', async ({ page }) => {
    const relay = await startRelay();
    try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await startFlight(page, { query: `&proposer=1&relais=${encodeURIComponent(relay.url)}` });
        await expect(page.locator('#rapports-proposition')).toBeHidden();
        await provoke(page, 'fichier', 'fichier-echec');
        await expect(page.locator('#rapports-proposition')).toBeVisible();
        await page.click('#rapports-oui');
        await expect(page.locator('#rapports-proposition')).toBeHidden();
        expect(await page.evaluate(() => window.__sim.settings.values.anomalyReports)).toBe(true);
        await expect.poll(() => page.evaluate(() => window.__sim.anomalies.sent().filter((s) => s.ok).length), { timeout: 20_000 }).toBe(1);
        // Seconde anomalie d'un autre type : envoyée aussi, sans nouvelle proposition (NaN de la physique : image en NaN
        // aussi, envoyée de même)
        await provoke(page, 'physique-nan', 'physique-nan', { sim: 5 });
        await expect.poll(() => page.evaluate(() => window.__sim.anomalies.sent().filter((s) => s.ok).map((s) => s.type)), { timeout: 20_000 })
            .toEqual(expect.arrayContaining(['fichier-echec', 'physique-nan']));
        const sent = await page.evaluate(() => window.__sim.anomalies.sent());
        expect(sent.every((s) => s.ok), JSON.stringify(sent)).toBe(true);
        expect(await page.evaluate(() => localStorage.getItem('esme-rapports-propose'))).toBe('oui');
        const messages = await collect({ brokers: [relay.url], seconds: 1 });
        expect(messages).toHaveLength(sent.length);
        const text = JSON.stringify(messages);
        expect(text).not.toContain('Observateur');
        expect(text).not.toContain('localhost');
        expect(text).not.toContain('data:image');
        const groups = groupReports(messages);
        expect(groups.map((g) => g.type)).toEqual(expect.arrayContaining(['fichier-echec', 'physique-nan']));
        expect(groups.every((g) => g.appareil === 'ordinateur' && g.sessions === 1)).toBe(true);
        expect(errors).toEqual([]);
    } finally {
        await relay.close();
    }
});
