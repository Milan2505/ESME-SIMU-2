// Initiation complète sur la carte « Provence » (lot 7), à Aix-les-Milles (LFMA), modèle réaliste, niveau 1 : même pilote
// de test que la carte Campagne (initiation-driver.js), même exigence (chaque étape validée par sa condition), sur le tour
// de piste publié de LFMA (VAC TXT 01, Provence.js : à l'est, 1 500 ft QNH, branche vent arrière à la verticale du
// centre commercial, virage vent traversier en 14 au-delà de la prison de Luynes). En plus : la Tour est « Aix Tour »
// sur 118.755, la piste de la leçon est la piste en service selon le vent, le circuit tenu à 1 500 ft QNH à ±150 ft en
// vent arrière, l'avion revient à sa place de parking de LFMA. ~3 min en temps accéléré ×8 (npm run test:initiation).
import { test, expect } from '@playwright/test';
import { installInitiationDriver } from './initiation-driver.js';
import { LOADING, simWait, waitStarted } from './sim-time.js';

test.use({ viewport: { width: 480, height: 270 } });

test('carte Provence · initiation complète niveau 1 à LFMA : tour de piste publié, chaque étape validée par sa condition', async ({ page }, testInfo) => {
    const errors = [];
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
        const text = message.text();
        if (text.startsWith('[étape]') || text.startsWith('[pilote]')) console.log(text);
    });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=provence');
    await waitStarted(page);   // chargement jusqu'au menu principal (relief et sol réels compris)
    expect(await page.evaluate(() => window.__sim.map)).toBe('provence');
    await page.click('#mp-parametres');
    await page.selectOption('#reglages-dialog select[name="flightModel"]', '"realiste"');
    await page.click('#reglages-fermer');
    await page.click('#mp-initiation');
    // Leçons du registre : sur la carte Campagne seulement (boutons grisés)
    expect(await page.evaluate(() => [...document.querySelectorAll('#initiation-lecons button')].every((b) => b.disabled))).toBe(true);
    await page.click('#initiation-dialog [data-niveau="1"]');
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    expect(await page.evaluate(() => window.__sim.state.flightModel)).toBe('realiste');
    const start = await page.evaluate(() => ({
        icao: window.__sim.atc.aerodrome.icao, tower: window.__sim.atc.stations.find((s) => s.id === 'tower'),
        intro: window.__sim.initiation.steps[0].say, altitudeFt: window.__sim.initiation.site.altitudeFt,
    }));
    expect(start.icao).toBe('LFMA');
    expect(start.tower).toMatchObject({ name: 'Aix Tour', frequency: '118.755' });
    expect(start.altitudeFt).toBe(1500);
    expect(start.intro).toContain('1500 pieds au QNH');
    await page.evaluate(installInitiationDriver, { fastUntil: Number(process.env.INITIATION_JUSQUA ?? -1) });
    // Hauteur au-dessus de la plateforme relevée en vent arrière (altimètre au QNH : altitude lue)
    await page.evaluate(() => {
        const sim = window.__sim, init = sim.initiation;
        window.__downwind = { min: Infinity, max: -Infinity, runway: null, lateral: [] };
        const before = sim.controls.beforeTick;   // (crochet du simulateur et du pilote de test, gardés)
        sim.controls.beforeTick = (dt) => {
            before?.(dt);
            const c = init._runway && init.step?.flight ? init._context() : null;
            if (!c || !c.circuit) return;
            window.__downwind.runway = c.runway.name;
            // Branche vent arrière, palier établi : entre le virage vent arrière et le travers du seuil
            if (c.s?.downwind && c.along > 300 && c.along < c.circuit.points[2][0] - 600 && c.lateral > 1500) {
                const ft = c.altitudeFt;
                window.__downwind.min = Math.min(window.__downwind.min, ft);
                window.__downwind.max = Math.max(window.__downwind.max, ft);
                window.__downwind.lateral.push(c.lateral);
            }
        };
    });
    await page.evaluate(() => window.__sim.setTimeScale(8));

    const simStart = await page.evaluate(() => window.__sim.simTime);
    await simWait(page, () => {
        const i = window.__sim.initiation;
        return !i.active || i.step?.end || window.__sim.state.crashed;
    }, null, { sim: 19_200, real: 40 * 60_000, polling: 250 });
    const result = await page.evaluate((from) => ({
        simDuration: window.__sim.simTime - from,
        log: window.__driver.log, notes: window.__driver.notes, max: window.__driver.max,
        end: Boolean(window.__sim.initiation.step?.end), state: window.__sim.state,
        steps: window.__sim.initiation.steps.map((s) => s.title),
        downwind: { ...window.__downwind, lateral: null, lateralMean: window.__downwind.lateral.reduce((a, b) => a + b, 0) / Math.max(1, window.__downwind.lateral.length) },
        radio: window.__sim.atc.log.map((l) => l.text),
        stand: window.__sim.atc.s?.stand ?? null, assigned: window.__sim.atc.assignedStand,
    }), simStart);
    const report = [
        ...result.log.map((l) => `${String(l.index).padStart(2)} ${l.title} : ${l.how}`),
        '', ...result.notes, '', `vitesse max ${result.max.kias.toFixed(0)} KIAS, facteur de charge ${result.max.minLoad.toFixed(2)} à ${result.max.load.toFixed(2)} g`,
        `piste ${result.downwind.runway}, vent arrière : ${result.downwind.min.toFixed(0)} à ${result.downwind.max.toFixed(0)} ft QNH, à ${result.downwind.lateralMean.toFixed(0)} m de l'axe`,
        `durée de la leçon : ${result.simDuration.toFixed(0)} s de temps simulé`, '', 'Radio :', ...result.radio,
    ].join('\n');
    await testInfo.attach('journal-initiation-provence', { body: report, contentType: 'text/plain' });
    console.log(report);
    expect(result.state.crashed, 'pas de crash').toBe(false);
    expect(result.end, 'leçon menée jusqu\'au bilan').toBe(true);
    const failed = result.log.filter((l) => !l.ok).map((l) => `${l.index} ${l.title} (${l.how})`);
    expect(failed, 'étapes passées sans que leur condition soit remplie').toEqual([]);
    expect(result.log.length, 'toutes les étapes avant le bilan').toBe(result.steps.length - 1);
    // Tour de piste publié : 1 500 ft QNH en vent arrière (±150 ft), à ~1 900 m de l'axe (verticale du centre commercial)
    expect(result.downwind.min, 'vent arrière à 1500 ft QNH (bas)').toBeGreaterThan(1350);
    expect(result.downwind.max, 'vent arrière à 1500 ft QNH (haut)').toBeLessThan(1650);
    expect(Math.abs(result.downwind.lateralMean - 1900), 'branche vent arrière à ~1900 m de l\'axe').toBeLessThan(300);
    // Radio de LFMA : Aix Tour, piste de la leçon, circuit à l'est (main gauche en 14, main droite en 32)
    const hand = result.downwind.runway === '14' ? 'main gauche' : 'main droite';
    expect(result.radio.some((t) => /Aix Tour/.test(t)), 'Aix Tour à la radio').toBe(true);
    expect(result.radio.some((t) => t.includes(`vent arrière ${hand} piste ${result.downwind.runway}`)), `vent arrière ${hand}`).toBe(true);
    expect(result.stand, 'au parking donné par le Sol').toBe(result.assigned);
    expect(errors, 'erreurs console').toEqual([]);
});
