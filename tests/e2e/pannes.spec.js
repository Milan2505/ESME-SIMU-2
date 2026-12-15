// Bout en bout, lot 11 (pannes programmables, étape 3c) : la fenêtre Commandes > Pannes par les vrais boutons, dans le
// vrai simulateur.
// - Cessna : Pitot (glace) armé au sol « à 500 ft en passant au-dessus » -> IAS lue qui monte en montée, PITOT HT (geste
//   relevé, dégivrage) ; alternateur « maintenant » en vol -> voyant LOW VOLTAGE et tension sur batterie, procédure
//   affichée, remise en état ; dépression ; moteur ; diagnostic continu sans alerte nouvelle ; fin du vol, Mes vols :
//   pannes et réactions au débriefing (#debrief-pannes) ; rejeu depuis une panne : pannes actives et lectures des
//   instruments aux bons instants, ×8, sauts avant et arrière, même lecture à un instant quel que soit le chemin ; sortie.
// - Givrage forcé du carburateur : chute de régime après quelques minutes simulées (temps accéléré).
// - Vol sans panne : CSV au même en-tête qu'avant le lot 11 ; F-15 (réacteur gauche) et R44 (embrayage, disjoncteur CLUTCH
//   par la procédure) : une panne chacun par la fenêtre.
// - Multijoueur à deux (relais local) : la panne de l'un ne change rien chez l'autre, aucun champ nouveau dans les messages.
// - Leçon « panne moteur au décollage » : touche R après la panne, la panne de la leçon est gardée jusqu'à sa fin.
// Attentes en temps simulé (sim-time.js) ; aucune erreur console, de page ni de boucle d'images.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import mqtt from 'mqtt';
import { FIELDS, sampleAt } from '../../js/FlightRecorder.js';
import { ICING_TIME } from '../../js/CarbIcing.js';
import { startRelay } from './relais-local.js';
import { startFlight, describeEntries, explainEntries, alertsAfter, markAnomalies } from './anomalies-commun.js';
import { simWait, waitPhase, waitSimSeconds, waitStarted, LOADING } from './sim-time.js';

const KT = 0.514444, FT = 0.3048;
// (gestes de l'interface : même délai que les attentes expect, playwright.config.js ; sinon un bouton jamais cliquable
// n'échouait qu'au délai du test, 60 min)
test.use({ actionTimeout: 120_000 });

// Erreurs relevées (console, page) ; page sans réseau (serveur et relais locaux seulement) ; questions du jeu acceptées
function watch(page, offline = true) {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`console : ${message.text().slice(0, 400)}`); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('dialog', (dialog) => dialog.accept());
    if (offline) page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    return errors;
}

// Vol libre sur la Campagne jusqu'au premier départ (piste), appareil choisi au hangar
async function startFree(page, { aircraft = 'c172', query = '' } = {}) {
    await page.goto(`/?test=1&carte=campagne${query}`);
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await chooseAndDepart(page, aircraft);
}
async function chooseAndDepart(page, aircraft) {
    if (await page.evaluate(() => window.__sim.aircraftType) !== aircraft) {
        await page.click(`#hangar-avions [data-avion="${aircraft}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), aircraft, { timeout: LOADING, polling: 250 });
    }
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
}

// Bouton du menu Commandes du bandeau (vrais boutons : menu déroulé d'abord s'il est replié)
async function commandButton(page, id) {
    if (await page.locator('#commandes .menu-contenu').isHidden()) await page.click('#commandes .menu-titre');
    await page.click(`#${id}`);
}
// Commandes > Pannes…
async function openFailures(page) {
    await commandButton(page, 'pannes');
    await expect(page.locator('#pannes-dialog')).toBeVisible();
}
async function closeFailures(page) {
    await page.click('#pannes-fermer');
    await expect(page.locator('#pannes-dialog')).toBeHidden();
}
// Ligne d'une panne dépliée, paramètres, déclencheur, Armer ; message de la fenêtre vérifié
async function armFailure(page, id, { kind = 'now', value, direction, params = {} } = {}) {
    const row = page.locator(`#pannes-dialog .pannes-ligne[data-panne="${id}"]`);
    if (await row.locator('.pannes-reglages').isHidden()) await row.locator('.pannes-nom').click();
    await expect(row.locator('.pannes-reglages')).toBeVisible();
    for (const [name, v] of Object.entries(params)) await row.locator(`select[name="${name}"]`).selectOption(String(v));
    await row.locator('select[name="declencheur"]').selectOption(kind);
    if (value !== undefined) await row.locator('input[name="valeur"]').fill(String(value));
    if (direction) await row.locator('select[name="sens"]').selectOption(direction);
    await row.locator('.pannes-armer').click();
    await expect(page.locator('#pannes-message')).toHaveText(kind === 'now' ? 'Panne active.' : 'Panne armée.');
    return row;
}

// Aucune erreur de page ni de boucle d'images
async function noErrors(page, errors, step) {
    expect(errors, `${step} : erreurs console`).toEqual([]);
    expect(await page.evaluate(() => window.__sim.state.loopErrors), `${step} : erreurs de la boucle d'images`).toBe(0);
}

// Pannes actives à l'instant t d'après les événements du carnet (comme Failures.activeAt) ; ids dont un événement est
// à moins de margin s de t : incertains (heures arrondies au centième par l'enregistreur), non jugés
function expectedFailures(events, t, margin = 0.05) {
    const active = new Set(), unsure = new Set();
    for (const e of events.filter((x) => x.kind === 'panne').sort((a, b) => a.t - b.t)) {
        if (Math.abs(e.t - t) < margin) unsure.add(e.id);
        if (e.t > t) continue;
        if (e.action === 'debut') active.add(e.id);
        else active.delete(e.id);
    }
    return { active, unsure };
}

test('Cessna : pannes par la fenêtre, voyants, lectures, procédure, gestes, débriefing, rejeu fidèle, diagnostic', async ({ page }, testInfo) => {
    const errors = watch(page);
    const sim = (expression, arg) => page.evaluate(expression, arg);
    const shot = async (name) => {
        const path = testInfo.outputPath(`${name}.png`);
        await page.screenshot({ path });
        await testInfo.attach(name, { path, contentType: 'image/png' });
    };
    await startFree(page);
    // (diagnostic jugé depuis la mise en vol : à-coups du banc chargé au hangar et au départ hors du sujet, voir alertsAfter)
    const t0 = await markAnomalies(page);
    const ground = await sim(() => window.__sim.state.altitude);
    const heightFt = () => sim((g) => (window.__sim.state.altitude - g) / 0.3048, ground);

    // Au sol : Pitot (glace) armé « à 500 ft en passant au-dessus » par la fenêtre
    await openFailures(page);
    await expect(page.locator('#pannes-titre')).toHaveText('Pannes · Cessna 172P');
    const catalog = await sim(() => window.__sim.failures.catalog.map((c) => c.id));
    expect(await page.locator('#pannes-dialog .pannes-ligne').count(), 'une ligne par panne et « au hasard »').toBe(catalog.length + 1);
    const pitotRow = await armFailure(page, 'pitot', { kind: 'altitude', value: 500, direction: 'above', params: { cause: 'glace' } });
    await expect(pitotRow.locator('.pannes-etat')).toContainText('armée');
    await expect(pitotRow.locator('.pannes-etat')).toContainText('500 ft');
    await shot('fenetre-pitot-armee');
    await closeFailures(page);
    expect(await sim(() => window.__sim.failures.armed)).toEqual([expect.objectContaining({ id: 'pitot', trigger: { kind: 'altitude', feet: 500, direction: 'above' }, params: { cause: 'glace' } })]);
    expect(await sim(() => window.__sim.systems.switches.pitotHeat), 'réchauffe Pitot coupée au départ').toBeFalsy();

    // Décollage (comme carnet.spec.js), puis montée au KAP 140 (VS 700 ft/min, ailes à plat)
    await sim(() => { window.__sim.setTimeScale(8); window.__sim.setThrottle(1); });
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || s.indicatedSpeed > 55 * 0.5144; }, null, { sim: 720 });
    await sim(() => window.__sim.setInput({ pitch: 0.3 }));
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || !s.onGround; }, null, { sim: 480 });
    await sim(() => window.__sim.setInput({ pitch: 0.05 }));
    await simWait(page, (g) => window.__sim.state.crashed || window.__sim.state.altitude - g > 100 * 0.3048, ground, { sim: 240 });
    await simWait(page, () => window.__sim.state.autopilot?.ready, null, { sim: 60 });
    await sim(() => {
        window.__sim.kapPress('ap');
        window.__sim.kap.vsTarget = 700;
        window.__sim.setInput({ pitch: 0 });
    });
    expect(await sim(() => window.__sim.state.autopilot.engaged), 'KAP 140 engagé').toBe(true);
    expect(await sim(() => window.__sim.failures.failed('pitot')), 'pas encore de panne sous 500 ft').toBe(false);

    // Pitot bouché à 500 ft : l'IAS lue monte avec l'altitude (pression totale piégée), l'IAS vraie reste celle de la montée
    await simWait(page, () => window.__sim.state.crashed || window.__sim.failures.failed('pitot'), null, { sim: 300 });
    const read = () => sim(() => {
        const s = window.__sim.state, r = window.__sim.failures.readings;
        return { trueKt: s.indicatedSpeed / 0.514444, readKt: (r.ias ?? s.indicatedSpeed) / 0.514444, ias: r.ias, alt: s.altitude, crashed: s.crashed };
    });
    const atFailure = await read();
    expect(atFailure.crashed).toBe(false);
    const pitotStart = (await sim(() => window.__sim.failures.events)).find((e) => e.id === 'pitot');
    expect(pitotStart).toEqual(expect.objectContaining({ action: 'debut', cause: 'altitude', params: { cause: 'glace' } }));
    expect(Math.abs(await heightFt() - 500), 'panne partie vers 500 ft au-dessus du terrain').toBeLessThan(60);
    await simWait(page, (a) => window.__sim.state.crashed || window.__sim.state.altitude > a + 300 * 0.3048, atFailure.alt, { sim: 240 });
    const climbed = await read();
    console.log(`Pitot bouché : IAS lue ${atFailure.readKt.toFixed(1)} -> ${climbed.readKt.toFixed(1)} kt, vraie ${atFailure.trueKt.toFixed(1)} -> ${climbed.trueKt.toFixed(1)} kt, +${((climbed.alt - atFailure.alt) / FT).toFixed(0)} ft`);
    expect(climbed.ias, 'lecture de l\'anémomètre posée par la panne').not.toBeNull();
    expect(climbed.readKt - atFailure.readKt, 'IAS lue qui monte en montée').toBeGreaterThan(15);
    expect(climbed.readKt - climbed.trueKt, 'IAS lue au-dessus de la vraie').toBeGreaterThan(15);
    expect(Math.abs(climbed.trueKt - atFailure.trueKt), 'IAS vraie tenue par la montée').toBeLessThan(10);

    // Geste : PITOT HT -> réaction relevée, glace dégagée (fin de cause « rechauffe ») ; lecture rendue à la vraie
    await sim(() => window.__sim.systems.toggle('pitotHeat'));
    await simWait(page, () => window.__sim.failures.reactions.some((r) => r.id === 'pitot'), null, { sim: 10 });
    expect((await sim(() => window.__sim.failures.reactions)).find((r) => r.id === 'pitot')).toEqual(expect.objectContaining({ gesture: 'pitotHeat', already: false }));
    await simWait(page, () => !window.__sim.failures.failed('pitot'), null, { sim: 90 });
    expect((await sim(() => window.__sim.failures.events)).filter((e) => e.id === 'pitot').map((e) => [e.action, e.cause])).toEqual([['debut', 'altitude'], ['fin', 'rechauffe']]);
    expect(await sim(() => window.__sim.failures.readings.ias), 'IAS lue = vraie après le dégivrage').toBeNull();

    // Palier vers 1 500 ft (ALT du KAP 140), puissance de croisière
    await simWait(page, (g) => window.__sim.state.crashed || window.__sim.state.altitude - g > 1500 * 0.3048, ground, { sim: 240 });
    await sim(() => { window.__sim.kapPress('alt'); window.__sim.setThrottle(0.75); });
    await waitSimSeconds(page, 15);
    expect(await sim(() => window.__sim.state.crashed)).toBe(false);
    const quietBefore = await alertsAfter(page, testInfo, t0);
    expect(quietBefore, await explainEntries(page, quietBefore)).toEqual([]);

    // Alternateur « maintenant » : voyant LOW VOLTAGE, tension du réseau 28 V -> batterie (24 V et moins), ampèremètre en décharge
    const electric = () => sim(() => { const y = window.__sim.systems; return { volts: y.volts, amps: y.amps, light: y.warnings.volts, alternator: y.alternatorOn }; });
    const charged = await electric();
    expect(charged.light).toBe(false);
    expect(charged.volts).toBeGreaterThan(27);
    await openFailures(page);
    const altRow = await armFailure(page, 'alternator');
    await expect(altRow.locator('.pannes-etat')).toContainText('ACTIVE');
    await expect(altRow.locator('.pannes-reparer')).toBeVisible();
    await closeFailures(page);
    await simWait(page, () => window.__sim.systems.warnings.volts, null, { sim: 2 });
    const onBattery = await electric();
    expect(onBattery.alternator).toBe(false);
    expect(onBattery.volts, 'tension sur batterie seule').toBeLessThanOrEqual(24);
    expect(onBattery.volts).toBeGreaterThan(20);
    expect(onBattery.amps, 'ampèremètre en décharge').toBeLessThan(0);
    await waitSimSeconds(page, 20);
    expect((await electric()).volts, 'la batterie se vide').toBeLessThan(onBattery.volts);

    // Procédure : affichée sur l'écran de vol, la fenêtre des pannes refermée
    await openFailures(page);
    await altRow.locator('.pannes-procedure').click();
    await expect(page.locator('#pannes-dialog')).toBeHidden();
    await expect(page.locator('#pannes-procedure')).toBeVisible();
    await expect(page.locator('#pannes-procedure-titre')).toHaveText('Voyant LOW VOLTAGE en vol (ampèremètre en décharge)');
    expect(await page.locator('#pannes-procedure-corps li').count()).toBeGreaterThan(2);
    await expect(page.locator('#pannes-procedure-corps li').first()).toContainText('AVIONICS');
    await expect(page.locator('#pannes-procedure .pannes-source')).toContainText('POH');
    expect(await sim(() => window.__sim.failures.procedureShown)).toBe(true);
    await shot('procedure-alternateur');
    await page.click('#pannes-procedure-fermer');
    await expect(page.locator('#pannes-procedure')).toBeHidden();

    // Remise en état : alternateur rendu, voyant éteint
    await openFailures(page);
    await altRow.locator('.pannes-reparer').click();
    await expect(altRow.locator('.pannes-etat')).toHaveText('—');
    await closeFailures(page);
    await simWait(page, () => window.__sim.systems.alternatorOn && !window.__sim.systems.warnings.volts, null, { sim: 2 });
    expect((await sim(() => window.__sim.failures.events)).filter((e) => e.id === 'alternator').map((e) => [e.action, e.cause])).toEqual([['debut', 'instructeur'], ['fin', 'reparation']]);

    // Dépression : jauge SUCTION à 0, voyants VAC ; gyros qui ralentissent (rien d'anormal pour le diagnostic)
    await openFailures(page);
    await armFailure(page, 'vacuum');
    await closeFailures(page);
    await simWait(page, () => window.__sim.systems.suctionInHg === 0 && window.__sim.systems.warnings.vacL, null, { sim: 2 });
    await waitSimSeconds(page, 30);

    // Moteur : arrêt voulu ; le KAP 140 tient l'altitude, la vitesse tombe jusqu'au plané (65 kt : geste relevé)
    await openFailures(page);
    await armFailure(page, 'engine');
    await closeFailures(page);
    await simWait(page, () => !window.__sim.state.engineRunning, null, { sim: 10 });
    expect(await sim(() => window.__sim.state.stopReason)).toBe('panne');
    await simWait(page, () => window.__sim.state.crashed || window.__sim.failures.reactions.some((r) => r.id === 'engine'), null, { sim: 180 });
    expect(await sim(() => window.__sim.state.crashed)).toBe(false);

    // Diagnostic continu : aucune alerte nouvelle (instruments figés, gyros qui dérivent, tension qui tombe, arrêt voulu)
    const entries = await sim(() => window.__sim.anomalies.entries);
    console.log(`diagnostic après les pannes : ${entries.length} entrée(s) ${describeEntries(entries)}`);
    const quietAfter = await alertsAfter(page, testInfo, t0);
    expect(quietAfter, await explainEntries(page, quietAfter)).toEqual([]);
    await noErrors(page, errors, 'vol avec pannes');

    // Fin du vol, puis nouveau départ (touche R : avion remis sur la piste, nouveau vol sans panne)
    await sim(() => window.__sim.setTimeScale(1));
    await sim(() => window.__sim.endFlight('essai'));
    await expect(page.locator('#fin-vol')).toBeVisible();
    await page.waitForFunction(() => window.__sim.lastFlight !== null, null, { timeout: LOADING });
    const flight = await sim(() => window.__sim.lastFlight.flight);
    const kinds = flight.events.map((e) => (e.kind === 'panne' ? `${e.kind}:${e.id}:${e.action}:${e.cause}` : e.kind === 'reaction' ? `${e.kind}:${e.id}:${e.gesture}` : e.kind === 'arret' ? `${e.kind}:${e.reason}` : null)).filter(Boolean);
    expect(kinds).toEqual(['panne:pitot:debut:altitude', 'reaction:pitot:pitotHeat', 'panne:pitot:fin:rechauffe',
        'panne:alternator:debut:instructeur', 'panne:alternator:fin:reparation', 'panne:vacuum:debut:instructeur',
        'panne:engine:debut:instructeur', 'arret:panne', 'reaction:engine:glideSpeed']);
    expect(flight.samples.some((s) => Number.isFinite(s.iasLu)), 'IAS lue enregistrée pendant la panne Pitot').toBe(true);
    await page.click('#fin-vol-fermer');
    await sim(() => window.__sim.setThrottle(0));
    await commandButton(page, 'reset');
    await simWait(page, () => window.__sim.state.onGround && window.__sim.failures.active.length === 0, null, { sim: 10 });

    // Mes vols : débriefing du vol, pannes en tête avec leurs gestes
    await commandButton(page, 'vols');
    const dialog = page.locator('#debriefing-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('data-volet', 'liste');
    await page.locator('#debrief-liste button', { hasText: 'Débriefing' }).first().click();
    await expect(dialog).toHaveAttribute('data-volet', 'vol');
    const list = page.locator('#debrief-pannes');
    await expect(list).toBeVisible();
    const row = (id) => list.locator(`button.debrief-panne[data-panne="${id}"]`);
    await expect(row('pitot')).toContainText('Premier geste : Réchauffe Pitot ON');
    await expect(row('pitot')).toContainText('Remise en état');
    await expect(row('alternator')).toContainText('non relevé');
    await expect(row('alternator')).toContainText('Remise en état');
    await expect(row('vacuum')).toContainText('aucun geste attendu');
    await expect(row('vacuum')).toContainText('Pas remise en état avant la fin du vol');
    await expect(row('engine')).toContainText('Premier geste : Vitesse de plané');
    await expect(row('arret')).toBeVisible();
    await shot('debriefing-pannes');

    // Rejeu depuis la panne d'alternateur (appui sur sa ligne : curseur à son heure)
    const altStart = flight.events.find((e) => e.kind === 'panne' && e.id === 'alternator' && e.action === 'debut').t;
    await row('alternator').click();
    expect(Math.abs(await sim(() => window.__sim.debriefing.cursorT) - altStart)).toBeLessThan(0.2);
    await page.click('#debrief-rejouer');
    await waitPhase(page, 'rejeu');
    await expect(page.locator('#rejeu')).toBeVisible();
    if (!await sim(() => window.__sim.replay.paused)) await page.click('#rejeu-lecture');
    await expect.poll(() => sim(() => window.__sim.replay.paused), { timeout: LOADING }).toBe(true);

    // Lecture du rejeu à l'instant montré : pannes (voyants, systèmes) d'après les événements, lectures des instruments
    // égales aux champs « Lu » de l'échantillon à cet instant (aucune intégration au rejeu)
    const ids = [...new Set(flight.events.filter((e) => e.kind === 'panne').map((e) => e.id))];
    const shown = async () => {
        // (une image au moins après le geste : l'échantillon de l'instant est posé par replayFrame)
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        return sim((list) => ({ t: window.__sim.replay.t, failed: Object.fromEntries(list.map((id) => [id, window.__sim.failures.failed(id)])), readings: window.__sim.failures.readings }), ids);
    };
    const checks = [];
    const check = async (label) => {
        const r = await shown();
        const { active, unsure } = expectedFailures(flight.events, r.t);
        for (const id of ids) {
            if (!unsure.has(id)) expect(r.failed[id], `${label} (t = ${r.t.toFixed(2)} s) : ${id}`).toBe(active.has(id));
        }
        const s = sampleAt(flight, r.t);
        const want = (key, scale) => (Number.isFinite(s[key]) ? s[key] * scale : null);
        const close = (a, b) => (a === null || b === null ? a === b : Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)));
        expect(close(r.readings.ias, want('iasLu', KT)), `${label} : IAS lue ${r.readings.ias} / ${want('iasLu', KT)}`).toBe(true);
        expect(close(r.readings.altimeter, want('altLu', FT)), `${label} : altimètre lu`).toBe(true);
        expect(close(r.readings.verticalSpeed, want('vsLu', FT / 60)), `${label} : vario lu`).toBe(true);
        checks.push({ label, t: r.t, active: [...active], readings: r.readings });
        return r;
    };
    // (curseur du rejeu, pas de 0,1 s : valeur posée puis input et change, comme un glisser ; Playwright ne remplit pas un
    // curseur range)
    const seekTo = (t) => page.evaluate((value) => {
        const cursor = document.getElementById('rejeu-curseur');
        cursor.value = String(value);
        cursor.dispatchEvent(new Event('input', { bubbles: true }));
        cursor.dispatchEvent(new Event('change', { bubbles: true }));
    }, Math.round(t * 10) / 10);
    await check('départ du rejeu');
    await page.keyboard.press('ArrowRight');
    const afterJump = await check('saut de +10 s');
    expect(afterJump.failed.alternator, '10 s après le début de la panne d\'alternateur').toBe(true);
    // Chaque panne : 3 s avant son début et 3 s après
    for (const e of flight.events.filter((x) => x.kind === 'panne' && x.action === 'debut')) {
        for (const dt of [-3, 3]) {
            await seekTo(e.t + dt);
            const r = await check(`${e.id} ${dt > 0 ? '+' : ''}${dt} s`);
            expect(r.failed[e.id], `${e.id} à ${dt} s de son début`).toBe(dt > 0);
            if (e.id === 'pitot' && dt > 0) expect(r.readings.ias, 'IAS lue rejouée pendant la panne Pitot').not.toBeNull();
        }
    }
    // ×8 en lecture, puis pause ; saut arrière (flèche gauche) ; même lecture à un instant donné quel que soit le chemin
    const pitotT = flight.events.find((e) => e.id === 'pitot' && e.action === 'debut').t;
    const T = Math.round((pitotT + 8) * 10) / 10;
    await seekTo(T);
    const direct = await check('instant T, curseur');
    await page.click('#rejeu [data-x="8"]');
    await page.click('#rejeu-lecture');
    await simWait(page, (t) => window.__sim.replay.t > t + 20, T, { sim: 60 });
    await page.click('#rejeu-lecture');
    await expect.poll(() => sim(() => window.__sim.replay.paused), { timeout: LOADING }).toBe(true);
    expect(await sim(() => window.__sim.replay.speed)).toBe(8);
    await check('après lecture ×8');
    await page.keyboard.press('ArrowLeft');
    await check('saut de -10 s');
    await page.keyboard.press('ArrowLeft');
    await check('second saut de -10 s');
    await seekTo(T);
    const again = await check('instant T, retour');
    expect(again.t).toBe(direct.t);
    expect(again.failed).toEqual(direct.failed);
    expect(again.readings).toEqual(direct.readings);
    await testInfo.attach('rejeu-pannes', { body: JSON.stringify(checks, null, 2), contentType: 'application/json' });

    // Sortie du rejeu : vol en cours (nouveau départ, sans panne) rendu, lectures des instruments rendues aux vraies
    await page.click('#rejeu-quitter');
    await waitPhase(page, 'vol');
    expect(await sim(() => window.__sim.failures.active)).toEqual([]);
    expect(await sim(() => window.__sim.failures.readings)).toEqual({ ias: null, altimeter: null, verticalSpeed: null, rpm: null });
    await noErrors(page, errors, 'fin');
});

test('givrage forcé du carburateur : chute de régime après quelques minutes simulées', async ({ page }, testInfo) => {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`console : ${message.text().slice(0, 400)}`); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    // (Cessna en vol à 4 500 ft, KAP 140 en mode cap : banc du diagnostic continu)
    const t0 = await startFlight(page);
    await page.evaluate(() => window.__sim.setTimeScale(16));
    await waitSimSeconds(page, 20);
    const before = await page.evaluate(() => ({ rpm: window.__sim.state.rpm, ice: window.__sim.state.carbIce, heat: window.__sim.state.carbHeat }));
    // (la météo du mode test givre déjà un peu le carburateur, lentement : moins de 5 % en 20 s)
    expect(before.ice, 'presque pas de glace sans panne').toBeLessThan(0.05);
    expect(before.heat).toBe(false);
    await openFailures(page);
    const row = page.locator('#pannes-dialog .pannes-ligne[data-panne="carbIce"]');
    await expect(row.locator('.pannes-nom small')).toContainText('15 min');
    await armFailure(page, 'carbIce');
    await closeFailures(page);
    await waitSimSeconds(page, 240);
    const after = await page.evaluate(() => ({ rpm: window.__sim.state.rpm, ice: window.__sim.state.carbIce, crashed: window.__sim.state.crashed, running: window.__sim.state.engineRunning }));
    console.log(`givrage forcé : régime ${Math.round(before.rpm)} -> ${Math.round(after.rpm)} tr/min, glace ${before.ice.toFixed(3)} -> ${after.ice.toFixed(3)} en 240 s`);
    expect(after.crashed).toBe(false);
    expect(after.running, 'moteur encore en marche (arrêt vers 15 min)').toBe(true);
    // Formation forcée au taux de la zone la plus sévère : ICING_TIME[3] s jusqu'au venturi bouché (CarbIcing.js), quelle
    // que soit la météo (ici plus lente) ; au moins 240 s de ce taux (temps de l'armement compris en plus)
    expect(after.ice - before.ice, 'glace formée au taux forcé').toBeGreaterThanOrEqual(240 / ICING_TIME[3] - 1e-6);
    expect(before.rpm - after.rpm, 'chute de régime').toBeGreaterThan(50);
    const alerts = await alertsAfter(page, testInfo, t0);
    expect(alerts, await explainEntries(page, alerts)).toEqual([]);
    await noErrors(page, errors, 'givrage');
});

test('vol sans panne : CSV inchangé ; F-15 et R44 : une panne chacun par la fenêtre', async ({ page }) => {
    const errors = watch(page);
    const sim = (expression, arg) => page.evaluate(expression, arg);
    await startFree(page);

    // Vol sans panne (décollage, 30 s de vol : un vol enregistré proposé à la fin) : rien au débriefing, CSV au même en-tête
    // qu'avant le lot 11 (FIELDS, aucune colonne « Lu »)
    await sim(() => { window.__sim.setTimeScale(8); window.__sim.setThrottle(1); });
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || s.indicatedSpeed > 55 * 0.5144; }, null, { sim: 720 });
    await sim(() => window.__sim.setInput({ pitch: 0.3 }));
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || !s.onGround; }, null, { sim: 480 });
    await sim(() => window.__sim.setInput({ pitch: 0.05 }));
    await simWait(page, () => window.__sim.flightTime > 30, null, { sim: 480 });
    expect(await sim(() => window.__sim.state.crashed)).toBe(false);
    await sim(() => window.__sim.endFlight('essai'));
    await expect(page.locator('#fin-vol')).toBeVisible();
    await page.waitForFunction(() => window.__sim.lastFlight !== null, null, { timeout: LOADING });
    await page.click('#fin-vol-debrief');
    await expect(page.locator('#debriefing-dialog')).toHaveAttribute('data-volet', 'vol');
    await expect(page.locator('#debrief-pannes')).toBeHidden();
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#debrief-exporter')]);
    const csv = await readFile(await download.path(), 'utf8');
    const lines = csv.replace(String.fromCharCode(0xfeff), '').split('\n');
    expect(lines.find((l) => !l.startsWith('#')), 'en-tête des colonnes').toBe(FIELDS.join(','));
    expect(lines.filter((l) => /^# event,[^,]*,(panne|reaction|arret),/.test(l)), 'aucun événement de panne').toEqual([]);
    await page.click('#debrief-retour');
    await expect(page.locator('#debriefing-dialog')).toHaveAttribute('data-volet', 'liste');
    await page.click('#debrief-fermer');
    await expect(page.locator('#debriefing-dialog')).toBeHidden();

    // F-15 : réacteur gauche éteint « maintenant »
    await commandButton(page, 'retour-hangar');
    await waitPhase(page, 'hangar');
    await chooseAndDepart(page, 'f15');
    await openFailures(page);
    await expect(page.locator('#pannes-titre')).toHaveText('Pannes · F-15C');
    const jetRow = await armFailure(page, 'jetEngine', { params: { side: 'gauche' } });
    await expect(jetRow.locator('.pannes-etat')).toContainText('ACTIVE');
    await jetRow.locator('.pannes-procedure').click();
    await expect(page.locator('#pannes-procedure')).toBeVisible();
    await expect(page.locator('#pannes-procedure-corps .pannes-avis')).toContainText('Pas de procédure publique');
    await page.click('#pannes-procedure-fermer');
    await simWait(page, () => !window.__sim.systems.engines[0].running, null, { sim: 5 });
    expect(await sim(() => window.__sim.systems.engines[1].running), 'réacteur droit en marche').toBe(true);
    expect(await sim(() => window.__sim.failures.active.map((a) => [a.id, a.params.side]))).toEqual([['jetEngine', 'gauche']]);
    await noErrors(page, errors, 'F-15');

    // R44 : embrayage en panne « maintenant » (voyant CLUTCH), disjoncteur CLUTCH tiré par la commande de la procédure
    await commandButton(page, 'retour-hangar');
    await waitPhase(page, 'hangar');
    await chooseAndDepart(page, 'r44');
    expect(await sim(() => window.__sim.failures.active), 'nouveau vol : aucune panne').toEqual([]);
    await openFailures(page);
    await expect(page.locator('#pannes-titre')).toHaveText('Pannes · Robinson R44 II');
    const clutchRow = await armFailure(page, 'clutch');
    await simWait(page, () => window.__sim.systems.warnings.clutch, null, { sim: 2 });
    await clutchRow.locator('.pannes-procedure').click();
    await expect(page.locator('#pannes-procedure')).toBeVisible();
    const command = page.locator('#pannes-procedure .pannes-commande');
    await expect(command).toHaveText('Tirer le disjoncteur CLUTCH');
    await command.click();
    await expect(command).toHaveText('Disjoncteur CLUTCH tiré : le renfoncer');
    expect(await sim(() => window.__sim.systems.clutchBreaker)).toBe(false);
    await simWait(page, () => !window.__sim.systems.warnings.clutch, null, { sim: 2 });
    await page.click('#pannes-procedure-fermer');
    await noErrors(page, errors, 'R44');
});

test('multijoueur à deux : la panne de l\'un ne change rien chez l\'autre, aucun champ nouveau envoyé', async ({ browser }) => {
    const CODE = 'PANNES';   // (code de partie : lettres et chiffres 2 à 9, Multiplayer.js)
    const relay = await startRelay();
    // Observateur sur le relais : messages d'état de chaque joueur (champs envoyés), avant et après la panne
    const observer = mqtt.connect(relay.url);
    await new Promise((done) => observer.on('connect', done));
    let phase = 'avant';
    const seen = { avant: new Map(), apres: new Map() };   // id -> Set des champs
    observer.subscribe(`esme-fs/v2/${CODE}/+`);
    observer.on('message', (topic, payload) => {
        let data;
        try { data = JSON.parse(payload.toString()); } catch { return; }
        if (!data.p) return;   // (messages d'état seulement)
        const id = topic.split('/').pop();
        if (!seen[phase].has(id)) seen[phase].set(id, new Set());
        for (const key of Object.keys(data)) seen[phase].get(id).add(key);
    });
    const contexts = [await browser.newContext(), await browser.newContext()];
    try {
        const [alice, bob] = await Promise.all(contexts.map((c) => c.newPage()));
        const errors = [];
        for (const page of [alice, bob]) {
            page.on('console', (message) => { if (message.type() === 'error') errors.push(`console : ${message.text().slice(0, 400)}`); });
            page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
        }
        // (Cessna en vol, KAP 140 : banc du diagnostic continu ; relais local ; placés au même point, à 4 500 et 6 000 ft :
        // pas de collision)
        await Promise.all([alice, bob].map((page, i) => startFlight(page, { query: `&carte=campagne&relais=${encodeURIComponent(relay.url)}`, altitudeFt: i ? 6000 : 4500 })));
        await alice.evaluate((code) => window.esmeDebug.multiplayer.create('Alice', 'libre', false, code), CODE);
        await expect.poll(() => alice.evaluate(() => window.esmeDebug.multiplayer.joined), { timeout: 60_000 }).toBe(true);
        await bob.evaluate((code) => window.esmeDebug.multiplayer.join(code, 'Bob'), CODE);
        await expect.poll(() => bob.evaluate(() => window.esmeDebug.multiplayer.joined), { timeout: 60_000 }).toBe(true);
        const aliceId = await alice.evaluate(() => window.esmeDebug.multiplayer.id);
        const bobId = await bob.evaluate(() => window.esmeDebug.multiplayer.id);
        await expect.poll(() => bob.evaluate((id) => window.esmeDebug.remotePlayers.planes.has(id), aliceId), { timeout: 60_000 }).toBe(true);
        await expect.poll(() => alice.evaluate((id) => window.esmeDebug.remotePlayers.planes.has(id), bobId), { timeout: 60_000 }).toBe(true);
        await waitSimSeconds(alice, 10);

        // Panne d'Alice par la fenêtre : alternateur, puis moteur
        const bobBefore = await bob.evaluate(() => ({ engine: window.__sim.state.engineRunning, alternator: window.__sim.systems.alternatorOn, volts: window.__sim.systems.warnings.volts }));
        phase = 'apres';
        await openFailures(alice);
        await armFailure(alice, 'alternator');
        await armFailure(alice, 'engine');
        await closeFailures(alice);
        await simWait(alice, () => !window.__sim.state.engineRunning && window.__sim.systems.warnings.volts, null, { sim: 10 });
        await waitSimSeconds(alice, 10);
        await waitSimSeconds(bob, 5);

        // Chez Bob : rien (aucune panne, systèmes intacts), Alice toujours suivie
        const bobAfter = await bob.evaluate((id) => ({
            engine: window.__sim.state.engineRunning, alternator: window.__sim.systems.alternatorOn, volts: window.__sim.systems.warnings.volts,
            active: window.__sim.failures.active, events: window.__sim.failures.events, alice: window.esmeDebug.remotePlayers.planes.has(id),
        }), aliceId);
        expect(bobBefore).toEqual({ engine: true, alternator: true, volts: false });
        expect(bobAfter).toEqual({ ...bobBefore, active: [], events: [], alice: true });

        // Messages d'Alice : aucun champ nouveau après la panne
        const before = seen.avant.get(aliceId), after = seen.apres.get(aliceId);
        expect(before?.size, 'messages d\'Alice reçus avant la panne').toBeGreaterThan(0);
        expect(after?.size, 'messages d\'Alice reçus après la panne').toBeGreaterThan(0);
        expect([...after].filter((key) => !before.has(key)), `champs nouveaux (avant : ${[...before].join(', ')})`).toEqual([]);
        for (const page of [alice, bob]) expect(await page.evaluate(() => window.__sim.state.loopErrors)).toBe(0);
        expect(errors).toEqual([]);
    } finally {
        observer.end(true);
        for (const c of contexts) await c.close().catch(() => {});
        await relay.close();
    }
});

// Leçon « panne moteur au décollage » : la panne moteur est posée par la leçon (cause « lecon ») ; une remise au départ
// (touche R) pendant la leçon la garde jusqu'à la fin de la leçon (comme le drapeau d'avant le lot 11), sinon l'étape
// « Panne moteur ! » attendrait pour toujours un moteur en panne
test('leçon panne au décollage : touche R après la panne, panne de la leçon gardée, étape suivante atteinte', async ({ page }) => {
    const errors = watch(page);
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="panne-decollage"]');
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    // Élève de test (au pas de la physique) : démonstration du moniteur lancée à chaque étape, « Continuer » quand proposé
    await page.evaluate(() => {
        const init = window.__sim.initiation, controls = window.__sim.controls, before = controls.beforeTick;
        let acted = null, at = 0;
        controls.beforeTick = (dt) => {
            before?.(dt);
            const step = init.step;
            if (!init.active || !step || step.end) return;
            const now = init._time ?? 0;
            if (acted !== step || now - at > 5) { acted = step; at = now; init._autoDo(step); }
            if (step.next) document.getElementById('moniteur-continuer').click();
        };
    });
    await page.evaluate(() => window.__sim.setTimeScale(4));
    const stepTitle = () => page.evaluate(() => window.__sim.initiation.step?.title?.fr ?? window.__sim.initiation.step?.title);
    await simWait(page, () => window.__sim.engineFailed || window.__sim.state.crashed, null, { sim: 300 });
    expect(await stepTitle()).toBe('Panne moteur !');
    expect(await page.evaluate(() => window.__sim.failures.active.map((a) => [a.id, a.cause]))).toEqual([['engine', 'lecon']]);

    // Touche R : remise au départ de la leçon (montée initiale) ; la panne de la leçon reste, le moteur reste arrêté
    await page.keyboard.press('KeyR');
    await waitSimSeconds(page, 3);
    const after = await page.evaluate(() => ({ failed: window.__sim.engineFailed, active: window.__sim.failures.active.map((a) => [a.id, a.cause]), running: window.__sim.state.engineRunning, lesson: window.__sim.initiation.active }));
    expect(after).toEqual({ failed: true, active: [['engine', 'lecon']], running: false, lesson: true });
    // L'étape « Panne moteur ! » se termine (plané à 65 kt), la leçon continue
    await simWait(page, () => { const t = window.__sim.initiation.step?.title; return (t?.fr ?? t) !== 'Panne moteur !' || window.__sim.state.crashed; }, null, { sim: 120 });
    expect(await page.evaluate(() => window.__sim.state.crashed)).toBe(false);
    expect(await stepTitle()).toBe('Sécuriser l\'avion');

    // Fin de la leçon (retour au menu) : panne remise en état
    await page.evaluate(() => document.getElementById('quitter-partie').click());
    await waitPhase(page, 'menu');
    expect(await page.evaluate(() => window.__sim.failures.active)).toEqual([]);
    expect(errors).toEqual([]);
});
