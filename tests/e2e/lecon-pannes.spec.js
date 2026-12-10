// Bout en bout, lot 11 (étape 4) : leçon « Pannes » (js/lessons/pannes.js) jouée entière sur le modèle réaliste, départ
// en vol. Chaque étape doit passer parce que sa condition est remplie : les gestes sont faits par la leçon (_autoDo : le
// moniteur prend les commandes par sa démonstration, et ses gestes d'interrupteurs passent par setSwitch, comme un clic
// dans la cabine), une fois puis toutes les 5 s. À la fin : note donnée (tableau du moniteur), progression enregistrée (en
// mémoire en mode test), note rangée dans le carnet de vols avec les pannes de la leçon (cause « lecon ») et les gestes
// relevés ; pannes toutes remises en état à la fin.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { simWait, waitStarted, LOADING } from './sim-time.js';

test.use({ viewport: { width: 960, height: 540 } });

test('leçon Pannes : dépression au panneau partiel, alternateur, Pitot givré en montée', async ({ page }, testInfo) => {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="pannes"]');
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    const start = await page.evaluate(() => ({ state: window.__sim.state, lesson: window.__sim.initiation.lesson }));
    expect(start.lesson).toBe('pannes');
    expect(start.state.flightModel).toBe('realiste');
    expect(start.state.onGround, 'départ en vol').toBe(false);

    // Élève de test : journal des étapes (condition remplie au passage ?), gestes faits par la leçon ; trace du vol
    await page.evaluate(() => {
        const init = window.__sim.initiation, log = [], trace = [];
        window.__lessonLog = log;
        window.__lessonTrace = trace;
        const next = init._next.bind(init);
        init._next = (...args) => {
            const step = init.step;
            if (step && !step.end) {
                let ok = Boolean(step.next);
                if (!ok && step.done) { try { ok = Boolean(step.done(init._context(), init._state.flags, 0)); } catch { ok = false; } }
                log.push({ title: step.title, ok, t: Math.round(init._time) });
            }
            return next(...args);
        };
        let acted = null, at = 0, traced = -99;
        setInterval(() => {
            const step = init.step;
            if (!init.active || !step) return;
            const now = init._time ?? 0;
            if (now - traced > 5) {
                traced = now;
                const c = init._context(), r = c.readings, sw = c.sys.switches;
                trace.push(`${Math.round(now)} s ${step.title} : alt ${Math.round(c.altitudeFt)} ft, IAS vraie ${Math.round(c.trueIas)} kt, lue ${r ? Math.round(r.iasKt) : '-'} kt, `
                    + `cap ${Math.round(c.heading)}, conservateur ${r ? Math.round(r.dg) : '-'}, SUCTION ${r?.suctionInHg?.toFixed(1)}, ${r?.volts?.toFixed(1)} V, `
                    + `pannes ${c.failures?.active.map((a) => a.id).join(',') || '-'}, BAT ${sw.masterBat} ALT ${sw.masterAlt} AV ${sw.avionics}/${sw.avionics2} PITOT ${sw.pitotHeat}`);
            }
            if (step.end) return;
            if (step.next) { document.getElementById('moniteur-continuer').click(); return; }
            if (acted !== step || now - at > 5) { acted = step; at = now; init._autoDo(step); }
        }, 250);
    });
    await page.evaluate(() => window.__sim.setTimeScale(8));

    // Jusqu'au bilan (la leçon dure ~5 min de vol)
    await simWait(page, () => { const i = window.__sim.initiation; return !i.active || i.step?.end || window.__sim.state.crashed; }, null, { sim: 2400, polling: 500 });
    await page.evaluate(() => window.__sim.setTimeScale(1));
    const result = await page.evaluate(() => {
        const i = window.__sim.initiation;
        return { log: window.__lessonLog, trace: window.__lessonTrace, state: window.__sim.state, steps: i.steps.map((s) => s.title), end: Boolean(i.step?.end),
            grade: i.grade && { score: i.grade.score, passed: i.grade.passed, mention: i.grade.mention, details: i.grade.details.map((d) => `${d.key} ${d.value} (${d.compare} ${d.limit}) ${d.ok}`), penalties: i.grade.penalties },
            progress: window.__sim.progress?.pannes ?? null, gradeShown: !document.getElementById('moniteur-note')?.hidden,
            lie: i.plan.lie, switches: { ...window.__sim.systems.switches } };
    });
    const journal = [...result.log.map((l) => `${l.t} s ${l.title} : ${l.ok ? 'condition' : 'SANS condition'}`), '', ...result.trace, '', JSON.stringify(result.grade, null, 1)].join('\n');
    writeFileSync(testInfo.outputPath('journal-lecon-pannes.txt'), journal);
    await testInfo.attach('journal-lecon-pannes', { body: journal, contentType: 'text/plain' });
    expect(result.state.crashed).toBe(false);
    expect(result.end, 'leçon menée jusqu\'au bilan').toBe(true);
    expect(result.log.filter((l) => !l.ok).map((l) => l.title), 'étapes passées sans leur condition').toEqual([]);
    expect(result.log.length).toBe(result.steps.length - 1);
    // Gestes du moniteur faits dans la vraie page (setSwitch) ; l'anémomètre a menti pendant la panne Pitot (c.readings)
    expect(result.switches.pitotHeat && result.switches.masterAlt && result.switches.avionics, 'interrupteurs après les gestes').toBe(true);
    expect(result.lie, 'IAS lue au-dessus de la vraie sous Pitot bouché').toBeGreaterThan(5);
    // Note donnée et affichée, progression enregistrée, meilleure mention
    expect(result.grade, 'note de la leçon').toBeTruthy();
    expect(result.gradeShown, 'tableau de la note affiché').toBe(true);
    expect(result.progress?.attempts, 'progression enregistrée').toBe(1);
    expect(result.progress.last).toBe(result.grade.score);
    expect(result.grade.details.filter((d) => !d.endsWith('true')), 'critères manqués').toEqual([]);
    expect(result.grade.passed).toBe(true);
    expect(result.grade.mention).toBe('Excellent');
    const endShot = testInfo.outputPath('lecon-pannes-fin.png');
    await page.screenshot({ path: endShot });
    await testInfo.attach('lecon-pannes-fin', { path: endShot, contentType: 'image/png' });

    // Terminer : la note est rangée dans le carnet de vols, avec les pannes de la leçon et les gestes relevés
    await page.click('#moniteur-continuer');
    await page.waitForFunction(() => window.__sim.lastFlight?.flight?.meta?.lesson === 'pannes', null, { timeout: LOADING, polling: 250 });
    const flight = await page.evaluate(() => window.__sim.lastFlight.flight);
    expect(flight.meta.grade).toBe(result.grade.score);
    expect(flight.meta.criteria.length).toBe(8);
    const pannes = flight.events.filter((e) => e.kind === 'panne').map((e) => `${e.id}:${e.action}:${e.cause}`);
    expect(pannes).toEqual(['vacuum:debut:lecon', 'vacuum:fin:lecon', 'alternator:debut:lecon', 'alternator:fin:lecon',
        'pitot:debut:lecon', 'pitot:fin:rechauffe']);
    const gestures = flight.events.filter((e) => e.kind === 'reaction').map((e) => `${e.id}:${e.gesture}`);
    expect(gestures).toEqual(['alternator:avionicsOff', 'pitot:pitotHeat']);
    // Fin de la leçon : aucune panne active ni armée
    expect(await page.evaluate(() => [window.__sim.failures.active.length, window.__sim.failures.armed.length])).toEqual([0, 0]);
    expect(result.state.loopErrors).toBe(0);
    expect(errors, 'erreurs console').toEqual([]);
});
