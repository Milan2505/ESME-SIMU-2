// Mesure de l'entrée en vol pour « pas-manques » (US-010, 15/12/2026) : pas un test de non-régression, un banc de mesure
// lancé à part (playwright.pas-manques.config.js, hors de test:e2e). Rejoue le début de tests/e2e/pannes.spec.js:108
// (départ de piste sur la Campagne, fenêtre des pannes, capture d'écran, temps réel) et de tests/e2e/anomalies.spec.js:130
// (départ en vol par placeInFlight, KAP 140), relève chaque image dessinée (début, fin, étape, temps accéléré) par une
// enveloppe de requestAnimationFrame posée avant le jeu, puis rejoue le vrai AnomalyMonitor (js/AnomalyMonitor.js) sur
// cette chronologie, exactement comme js/sim/Diagnostic.js le nourrit (missed(delta - 0,1 si 0,1 < delta < 5, jugée)).
// Relevé : test-results/pas-manques/<scénario>-<n>.json ; résumé dans la sortie.
// ESME_PM_SCENARIOS (pannes,anomalies), ESME_PM_SANS_CAPTURE=1 (pannes sans la capture d'écran).
// ESME_PM_CHARGE (charge extérieure rejouée à l'entrée en vol, scénario pannes) : normale|basse : les tests Node
// (node --test tests/*.test.js, tous les cœurs, 83 s le 15/12, comme le `npm run check` d'une autre copie, qui ne prend
// pas le verrou GPU) ; cpu-normale|cpu-basse : un calcul pur par cœur logique pendant 4 s. « normale » : priorité normale
// rétablie par le processus lancé (comme un terminal ordinaire ; sans cela il hériterait de la priorité basse du
// lancement Playwright) ; « basse » : laissée sous la normale, comme les navigateurs.
// Mesures du 15/12/2026 (RTX 5070 Ti Laptop, un simulateur, verrou GPU) : docs/backlog.md, US-010.
import { test } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { AnomalyMonitor } from '../../js/AnomalyMonitor.js';
import { startFlight } from './anomalies-commun.js';
import { waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';

const SCENARIOS = (process.env.ESME_PM_SCENARIOS ?? 'pannes,anomalies').split(',');
const LOAD = process.env.ESME_PM_CHARGE ?? '';

// Charges extérieures en cours : arrêtées à la fin de chaque test, avec tous leurs processus (relecture du 15/12 :
// une charge « normale » ou « basse » dure plus que le test et survivrait au verrou GPU)
const loads = new Set();
function stopLoads() {
    for (const child of loads) {
        if (child.exitCode !== null || child.signalCode !== null) continue;
        if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
    }
    loads.clear();
}
test.afterEach(stopLoads);

// Charge extérieure lancée maintenant, marques charge-debut / charge-fin dans la page
function startLoad(page) {
    if (!LOAD) return;
    const raise = LOAD.endsWith('normale') ? "require('node:os').setPriority(require('node:os').constants.priority.PRIORITY_NORMAL);" : '';
    const work = LOAD.startsWith('cpu-')
        ? `const n = require('node:os').availableParallelism(); const k = []; for (let i = 0; i < n; i++) k.push(require('node:child_process').spawn(process.execPath, ['-e', 'const e = Date.now() + 4000; while (Date.now() < e) {}'], { stdio: 'ignore' })); let left = n; for (const c of k) c.on('exit', () => { if (--left === 0) process.exit(0); });`
        : "require('node:child_process').spawnSync(process.execPath, ['--test', 'tests/*.test.js'], { stdio: 'ignore' });";
    const script = `${raise}${work}`;
    page.evaluate(() => window.__pm.mark('charge-debut')).catch(() => {});
    const child = spawn(process.execPath, ['-e', script], { stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32' });
    loads.add(child);
    child.on('exit', () => { loads.delete(child); page.evaluate(() => window.__pm.mark('charge-fin')).catch(() => {}); });
}

// Enveloppe de requestAnimationFrame : une image « dessinée » est un rappel après lequel le temps simulé a avancé
// (drawFrame : simClock += min(delta, 0,1) après le plafond d'images) ; marques posées par le banc (capture, etc.)
function installProbe() {
    const log = [], marks = [];
    window.__pm = { log, marks, mark: (name) => marks.push([name, performance.now()]) };
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => raf((time) => {
        const start = performance.now();
        const before = window.__sim?.simTime;
        try {
            callback(time);
        } finally {
            const s = window.__sim;
            if (s && s.simTime !== before && log.length < 50000) {
                let phase = '?';
                try { phase = s.phase; } catch { /* page pas prête */ }
                log.push([start, performance.now(), phase, s.timeScale, document.hidden ? 1 : 0]);
            }
        }
    });
}

// Rejeu du vrai moniteur : mêmes entrées que Diagnostic.anomalyFrame (delta : d'un début d'image dessinée au suivant)
export function replay(log) {
    let now = 0;
    const monitor = new AnomalyMonitor({ now: () => now });
    const fed = [];
    for (let i = 1; i < log.length; i++) {
        const [start, end, phase, scale, hidden] = log[i];
        const delta = (start - log[i - 1][0]) / 1000;
        const judged = !hidden && scale === 1 && phase === 'vol';
        now = end;
        const seconds = delta > 0.1 && delta < 5 ? delta - 0.1 : 0;
        monitor.missed(seconds, judged);
        if (seconds > 0 && judged) fed.push([Math.round(end), Math.round(delta * 1000)]);
    }
    return { entries: monitor.entries.map((e) => ({ t: e.t, fois: e.fois, derniere: e.derniere, perdues: e.valeurs.perdues })), fed };
}

function summarize(name, data) {
    const { log, marks } = data;
    const flight = log.findIndex((f) => f[2] === 'vol');
    const t0 = flight >= 0 ? log[flight][0] : 0;
    const frames = log.map((f, i) => ({ i, at: f[0] - t0, ms: i ? f[0] - log[i - 1][0] : 0, run: f[1] - f[0], phase: f[2], scale: f[3] }));
    const inFlight = frames.filter((f) => f.i > flight && f.phase === 'vol' && f.scale === 1);
    const worst = [...inFlight].sort((a, b) => b.ms - a.ms).slice(0, 8)
        .map((f) => `${(f.at / 1000).toFixed(2)} s : ${Math.round(f.ms)} ms (dont dessin ${Math.round(f.run)} ms)`);
    const result = replay(log);
    const lost = inFlight.slice(1).reduce((a, f) => a + (f.ms > 100 && f.ms < 5000 ? f.ms - 100 : 0), 0);
    const markText = marks.map(([m, at]) => `${m} ${((at - t0) / 1000).toFixed(2)} s`).join(', ');
    console.log(`[pas-manques] ${name} : vol à ${(t0 / 1000).toFixed(2)} s de la page ; ${inFlight.length} images en vol (temps réel) ; `
        + `perdu ${(lost / 1000).toFixed(2)} s ; moniteur rejoué : ${JSON.stringify(result.entries)}\n  pires : ${worst.join(' ; ')}\n  marques : ${markText}`);
    return { t0, worst, lost, replay: result };
}

async function startPannes(page) {
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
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
    startLoad(page);
    // Fenêtre Commandes > Pannes, Pitot armé, capture, fermeture (pannes.spec.js:121-129)
    if (await page.locator('#commandes .menu-contenu').isHidden()) await page.click('#commandes .menu-titre');
    await page.click('#pannes');
    await page.locator('#pannes-dialog').waitFor({ state: 'visible' });
    const row = page.locator('#pannes-dialog .pannes-ligne[data-panne="pitot"]');
    if (await row.locator('.pannes-reglages').isHidden()) await row.locator('.pannes-nom').click();
    await row.locator('select[name="cause"]').selectOption('glace');
    await row.locator('select[name="declencheur"]').selectOption('altitude');
    await row.locator('input[name="valeur"]').fill('500');
    await row.locator('select[name="sens"]').selectOption('above');
    await row.locator('.pannes-armer').click();
    if (!process.env.ESME_PM_SANS_CAPTURE) {
        await page.evaluate(() => window.__pm.mark('capture-debut'));
        await page.screenshot({ path: test.info().outputPath('capture.png') });
        await page.evaluate(() => window.__pm.mark('capture-fin'));
    }
    await page.click('#pannes-fermer');
    await page.locator('#pannes-dialog').waitFor({ state: 'hidden' });
    await waitSimSeconds(page, 8);
}

async function startAnomalies(page) {
    await startFlight(page);
    await page.evaluate(() => window.__pm.mark('kap-engage'));
    await waitSimSeconds(page, 5);
}

for (const name of SCENARIOS) {
    test(`mesure de l'entrée en vol : ${name}`, async ({ page }, testInfo) => {
        await page.addInitScript(installProbe);
        if (name === 'pannes') await startPannes(page);
        else await startAnomalies(page);
        const data = await page.evaluate(() => ({ log: window.__pm.log, marks: window.__pm.marks, freezes: window.esmeFreezes(),
            entries: window.__sim.anomalies.entries.map((e) => ({ type: e.type, t: e.t, fois: e.fois, valeurs: e.valeurs })) }));
        const summary = summarize(name, data);
        console.log(`  jeu : ${JSON.stringify(data.entries.filter((e) => e.type === 'pas-manques'))} ; à-coups : ${JSON.stringify(data.freezes.aCoups.filter((a) => a.at * 1000 >= summary.t0 - 2000))}`);
        mkdirSync('test-results/pas-manques', { recursive: true });
        writeFileSync(`test-results/pas-manques/${name}-${testInfo.repeatEachIndex}-${testInfo.workerIndex}.json`, JSON.stringify({ ...data, summary }));
    });
}
