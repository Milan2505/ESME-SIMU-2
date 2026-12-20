// Bout en bout, lot 14 (étape E8) : leçon « Autorotation » du R44 (js/lessons/autorotation.js) jouée entière dans le
// vrai simulateur, carte Campagne, départ en vol à 2 000 ft sol et 70 KIAS. Chaque étape doit passer parce que sa
// condition est remplie : les gestes sont faits par la leçon (_autoDo : le moniteur prend les commandes par le pilote de
// l'hélicoptère, js/HeliInstructorPilot.js), une fois puis toutes les 5 s. À la fin : posé sans casse, note donnée et
// affichée, progression enregistrée, note rangée dans le carnet de vols avec la panne moteur de la leçon (cause
// « lecon »). Second test : leçon grisée hors de la carte Campagne (setup.maps), joué sur la carte Ville (initiation ouverte,
// leçons du Cessna ouvertes ; sur la carte Mer, tout le bouton « Initiation » du menu est désactivé, js/sim/MainMenu.js).
// Écrit à l'étape E8, pas encore lancé (une chaîne de fusion tenait la carte graphique) : à lancer avant la fusion du lot.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { simWait, waitStarted, LOADING } from './sim-time.js';

test.use({ viewport: { width: 960, height: 540 } });

test('leçon Autorotation : autorotation d\'entraînement, contrôle des 100 ft, panne moteur et posé', async ({ page }, testInfo) => {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="autorotation"]');
    // Le R44 se charge (modèle, cabine) avant le départ : même attente que le chargement d'un appareil
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    // État lu après le premier pas de la leçon (US-142) : la mise en place (Lessons.js, startLessonSetup) pose la position et
    // la vitesse vraie, mais l'IAS du modèle n'est calculée qu'au premier pas de physique (HeliModel.update) ; entre les
    // deux, phase « vol » et leçon active, elle vaut encore 0 (R44 jamais lancé dans la page). Fenêtre mesurée de 0 à
    // 34 ms (jusqu'à une image sans pas de physique, image de moins de 1/120 s), 9 départs sur 9 : lue à 0 deux fois dans
    // un check:full. Leçon avancée d'un pas (4 pas de physique, 1/30 s) : au moins un pas fait, départ inchangé à 1 m près
    await simWait(page, () => window.__sim.initiation._time > window.__sim.initiation._startTime, null, { sim: 5, polling: 50 });
    const start = await page.evaluate(() => ({ state: window.__sim.state, lesson: window.__sim.initiation.lesson, type: window.__sim.aircraftType,
        agl: window.__sim.state.altitude - window.__sim.heightAt(window.__sim.state.position.x, window.__sim.state.position.z) }));
    expect(start.lesson).toBe('autorotation');
    expect(start.type).toBe('r44');
    expect(start.state.onGround, 'départ en vol').toBe(false);
    expect(start.state.engineRunning, 'moteur en marche au départ').toBe(true);
    // 2 000 ft sol (610 m), 70 KIAS (36 m/s) : à la seconde près du départ
    expect(Math.abs(start.agl - 609.6), 'hauteur de départ (m)').toBeLessThan(30);
    expect(Math.abs(start.state.indicatedSpeed - 36.0), 'vitesse de départ (m/s)').toBeLessThan(3);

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
            if (now - traced > 2) {
                traced = now;
                const c = init._context(), h = c.heli;
                trace.push(`${Math.round(now)} s ${step.title} : ${Math.round(h?.agl ?? 0)} ft sol, IAS ${Math.round(c.speedKt)} kt, `
                    + `Vz ${Math.round(h?.vsFpm ?? 0)} ft/min, rotor ${h?.rotor?.toFixed(1)} %, moteur ${h?.engine?.toFixed(1)} %, `
                    + `collectif ${h?.collective?.toFixed(2)}, poignée ${h?.grip?.toFixed(2)}, régulateur ${h?.governor}, `
                    + `autorotation ${h?.autorotating}, sol ${h?.onGround}`);
            }
            if (step.end) return;
            if (step.next) { document.getElementById('moniteur-continuer').click(); return; }
            if (acted !== step || now - at > 5) { acted = step; at = now; init._autoDo(step); }
        }, 250);
    });
    await page.evaluate(() => window.__sim.setTimeScale(8));

    // Jusqu'au bilan (la leçon dure ~4 min de vol au banc Node)
    await simWait(page, () => { const i = window.__sim.initiation; return !i.active || i.step?.end || window.__sim.state.crashed; }, null, { sim: 1200, polling: 500 });
    await page.evaluate(() => window.__sim.setTimeScale(1));
    const result = await page.evaluate(() => {
        const i = window.__sim.initiation;
        return { log: window.__lessonLog, trace: window.__lessonTrace, state: window.__sim.state, steps: i.steps.map((s) => s.title), end: Boolean(i.step?.end),
            grade: i.grade && { score: i.grade.score, passed: i.grade.passed, mention: i.grade.mention, details: i.grade.details.map((d) => `${d.key} ${d.value} (${d.compare} ${d.limit}) ${d.ok}`), penalties: i.grade.penalties },
            progress: window.__sim.progress?.autorotation ?? null, gradeShown: !document.getElementById('moniteur-note')?.hidden };
    });
    const journal = [...result.log.map((l) => `${l.t} s ${l.title} : ${l.ok ? 'condition' : 'SANS condition'}`), '', ...result.trace, '', JSON.stringify(result.grade, null, 1)].join('\n');
    writeFileSync(testInfo.outputPath('journal-lecon-autorotation.txt'), journal);
    await testInfo.attach('journal-lecon-autorotation', { body: journal, contentType: 'text/plain' });
    expect(result.state.crashed, 'posé sans casse').toBe(false);
    expect(result.state.onGround, 'au sol à la fin').toBe(true);
    expect(result.end, 'leçon menée jusqu\'au bilan').toBe(true);
    expect(result.log.filter((l) => !l.ok).map((l) => l.title), 'étapes passées sans leur condition').toEqual([]);
    expect(result.log.length).toBe(result.steps.length - 1);
    // Note donnée et affichée, progression enregistrée, tous les critères tenus
    expect(result.grade, 'note de la leçon').toBeTruthy();
    expect(result.gradeShown, 'tableau de la note affiché').toBe(true);
    expect(result.progress?.attempts, 'progression enregistrée').toBe(1);
    expect(result.progress.last).toBe(result.grade.score);
    expect(result.grade.details.filter((d) => !d.endsWith('true')), 'critères manqués').toEqual([]);
    expect(result.grade.passed).toBe(true);
    const endShot = testInfo.outputPath('lecon-autorotation-fin.png');
    await page.screenshot({ path: endShot });
    await testInfo.attach('lecon-autorotation-fin', { path: endShot, contentType: 'image/png' });

    // Terminer : la note est rangée dans le carnet de vols, avec la panne moteur de la leçon
    await page.click('#moniteur-continuer');
    await page.waitForFunction(() => window.__sim.lastFlight?.flight?.meta?.lesson === 'autorotation', null, { timeout: LOADING, polling: 250 });
    const flight = await page.evaluate(() => window.__sim.lastFlight.flight);
    expect(flight.meta.grade).toBe(result.grade.score);
    expect(flight.meta.criteria.length).toBe(12);
    const pannes = flight.events.filter((e) => e.kind === 'panne' && e.action === 'debut').map((e) => `${e.id}:${e.cause}`);
    expect(pannes).toEqual(['engine:lecon']);
    expect(result.state.loopErrors).toBe(0);
    expect(errors, 'erreurs console').toEqual([]);
});

test('leçon Autorotation grisée hors de la carte Campagne', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    // Carte Ville : le bouton « Initiation » y est ouvert (en mer il est désactivé : le clic attendrait sans fin)
    await page.goto('/?test=1&carte=ville');
    await waitStarted(page);
    await page.click('#mp-initiation');
    const button = page.locator('#initiation-dialog [data-niveau="autorotation"]');
    await expect(button).toBeDisabled();
    await expect(button).toContainText('Sur la carte Campagne');
    // Les leçons du Cessna faites pour les cartes Campagne et Ville restent ouvertes
    await expect(page.locator('#initiation-dialog [data-niveau="pannes"]')).toBeEnabled();
});
