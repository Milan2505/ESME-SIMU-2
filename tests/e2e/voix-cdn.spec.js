// Voix réalistes indisponibles dans le vrai simulateur (relecture du 05/12/2026, chantier voix-cdn). Rapports
// « cdn-indisponible », service « voix », « Failed to fetch » au chargement (v587, v589, v590, v601) : c'est le message de
// Chromium pour une requête coupée, celui des bancs de tools/ (mesure-commun.mjs gamePage : tout le réseau coupé sauf le
// serveur local, route.abort()). Ici, le même réseau des voix coupé (Hugging Face et jsDelivr), puis en 404, puis lent :
// le repli doit rattraper l'échec sans bloquer le vol. Attendu : départ et vol possibles, messages de la radio dits par la
// voix de l'ordinateur (coupé, 404) ou écrits pendant le téléchargement (lent), aucune erreur dans la console ni de page,
// une seule anomalie de la bonne gravité (coupé : info ; 404 : alerte ; lent : aucune).
// Mode test : voix muettes ; les voix réalistes sont choisies comme le ferait le joueur (setMode('neural') : préparation
// lancée à la sortie du menu principal, comme hors du mode test depuis US-183, V2 : RadioVoices.enterGame).
import { test, expect } from '@playwright/test';
import { simWait, waitPhase, waitStarted } from './sim-time.js';

const VOICE_HOSTS = new Set(['huggingface.co', 'cdn.jsdelivr.net']);

// Réseau : serveur local seul (comme les autres tests), hôtes des voix selon le cas ; voix de l'ordinateur factice qui note
// chaque texte dit (Chromium sans fenêtre n'en a pas toujours)
async function prepare(page, voiceNetwork) {
    const asked = [];
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'localhost') return route.continue();
        if (VOICE_HOSTS.has(url.hostname)) {
            asked.push(url.href);
            return voiceNetwork(route);
        }
        return route.abort();
    });
    await page.addInitScript(() => {
        window.__spoken = [];
        const synth = {
            speak(utterance) { window.__spoken.push(utterance.text); setTimeout(() => utterance.onend?.(), 50); },
            cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {},
        };
        Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    });
    const problems = [];
    page.on('pageerror', (error) => problems.push(`pageerror : ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') problems.push(`console.error : ${message.text()}`); });
    return { asked, problems };
}

async function fly(page) {
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
}

const voiceAnomalies = (page) => page.evaluate(() => window.__sim.anomalies.entries
    .filter((e) => e.type === 'cdn-indisponible' && e.valeurs?.service === 'voix')
    .map((e) => ({ gravite: e.gravite, fois: e.fois, detail: e.valeurs.detail })));

for (const { name, network, gravite, detail } of [
    { name: 'réseau des voix coupé (« Failed to fetch »)', network: (route) => route.abort(), gravite: 'info', detail: /Failed to fetch/ },
    { name: 'modèle introuvable (404)', network: (route) => route.fulfill({ status: 404, body: 'introuvable' }), gravite: 'alerte', detail: /404/ },
]) {
    test(`voix réalistes, ${name} : repli sur la voix de l'ordinateur, vol possible, une anomalie ${gravite}`, async ({ page }) => {
        const { asked, problems } = await prepare(page, network);
        await page.goto('/?test=1&carte=campagne');
        await waitStarted(page);
        await page.evaluate(() => { window.__sim.atc.setVoice(true); window.__sim.atc.voices.setMode('neural'); });
        // (voix préparées à la sortie du menu principal depuis US-183, V2 : l'échec n'arrive qu'après le départ ; le fil de
        // calcul réessaie un téléchargement coupé : 3 essais à 1 puis 3 s ; 404 : un seul. Temps réel : minuteries du fil de calcul)
        await fly(page);
        await page.waitForFunction(() => window.__sim.atc.voices.status.state === 'error', null, { timeout: 60_000 });
        await page.evaluate(() => window.__sim.atc.playAtis());
        await simWait(page, () => window.__spoken.length > 0 && !window.__sim.atc.busy, null, { sim: 120 });
        const spoken = await page.evaluate(() => window.__spoken);
        const log = await page.evaluate(() => window.__sim.atc.log.filter((l) => l.from === 'atis').length);
        expect(spoken.length, 'ATIS dit une fois, par la voix de l\'ordinateur').toBe(1);
        expect(log).toBe(1);
        const anomalies = await voiceAnomalies(page);
        expect(anomalies, JSON.stringify(anomalies)).toHaveLength(1);
        expect(anomalies[0].gravite).toBe(gravite);
        expect(anomalies[0].fois).toBe(1);
        expect(anomalies[0].detail).toMatch(detail);
        const models = asked.filter((u) => u.endsWith('.onnx.json'));
        expect(models.length, models.join('\n')).toBe(gravite === 'info' ? 3 : 1);
        // (worker libéré : plus aucune demande ensuite)
        const before = asked.length;
        await page.evaluate(() => window.__sim.atc.playAtis());
        await simWait(page, () => window.__spoken.length > 1 && !window.__sim.atc.busy, null, { sim: 120 });
        expect(asked.length, 'aucun nouvel essai des voix').toBe(before);
        expect(await page.evaluate(() => window.__sim.phase)).toBe('vol');
        expect(problems).toEqual([]);
    });
}

test('voix réalistes, réseau des voix lent : messages écrits pendant le téléchargement, vol possible, aucune anomalie', async ({ page }) => {
    const held = [];
    const { problems } = await prepare(page, (route) => { held.push(route); });   // (jamais de réponse pendant le test)
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.evaluate(() => { window.__sim.atc.setVoice(true); window.__sim.atc.voices.setMode('neural'); });
    await fly(page);
    expect(await page.evaluate(() => window.__sim.atc.voices.status.state)).toBe('loading');
    await page.evaluate(() => window.__sim.atc.playAtis());
    await simWait(page, () => window.__sim.atc.log.some((l) => l.from === 'atis') && !window.__sim.atc.busy, null, { sim: 120 });
    expect(await page.evaluate(() => window.__spoken), 'pas de voix de l\'ordinateur pendant le téléchargement').toEqual([]);
    expect(await voiceAnomalies(page)).toEqual([]);
    expect(await page.evaluate(() => window.__sim.phase)).toBe('vol');
    expect(problems).toEqual([]);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
});
