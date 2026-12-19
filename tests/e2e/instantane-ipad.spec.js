// US-155 : instantané d'une anomalie grave sans image figée. Constat du 19/12/2026 (check:full n° 1 de la branche, commit
// 3afa912) : qualite-vol-ipad.spec.js (iPad, F-15 en cabine sur Provence, temps réel, trois simulateurs à la fois) a vu
// une image de 3004 ms puis, juste après elle, une de 2384 ms : un gel en vol est une anomalie grave (US-135), et son
// instantané (js/Diagnostic.js, instantSnapshot) était pris d'un bloc dans l'image suivante : image du jeu en PNG
// (toDataURL, pleine taille), cibles des nuages relues de façon synchrone (readRenderTargetPixels), converties point par
// point en JavaScript puis encodées en PNG (quatre toDataURL). La « cadence-basse » grave d'US-155, conçue pour partir
// quand l'appareil peine (iPhone), prend le même instantané : il ne doit jamais figer l'image.
// Banc : profil de qualite-vol-ipad.spec.js (iPad : 1180 × 788 en densité 2, préréglage Moyen, nuages volumiques actifs)
// sous Chromium ; profil iPhone 13 (tests/e2e/webkit-iphone.js) sous WebKit, préréglage Moyen aussi (cibles des nuages
// comprises). F-15 en vol sur Provence, vue cabine, temps réel (×1). Cadence-basse grave provoquée par les seuils du mode
// test (__sim.anomalies.configure : seuil grave au-dessus de la cadence réelle, plafond du joueur ignoré, instantané
// permis tout de suite) : elle part par le vrai chemin (détecteur chaque seconde, entrée, instantané à l'image suivante),
// les images restent celles du jeu.
// Jugé : instantané complet (image du jeu en PNG, cibles des nuages) ; sous Chromium, encodé dans le fil de calcul et,
// banc non chargé (lancé seul, carte graphique), aucune tranche de travail synchrone de l'instantané de plus de
// MAX_SLICE_MS (relevée par le jeu : tranche ; parties : où passe le temps) ni aucune image de plus de MAX_FRAME_MS depuis
// la seconde de l'anomalie jusqu'à la fin de l'instantané. Banc chargé (plusieurs simulateurs à la fois, SwiftShader :
// tests/helpers/anomalies.js) : tranches et images écrites, non jugées (comme tests/e2e/images-vol.spec.js ; relecture du
// 19/12/2026 : chaque morceau relu attend le processus de la carte graphique, que les autres simulateurs occupent). WebKit sous Windows : rendu logiciel à ~10 i/s, et pas
// d'OffscreenCanvas (encodage par le chemin de secours, sur le fil principal, que Safari 16.4 et plus, seuls admis par le
// jeu, ne prennent pas) : tranches et images écrites, non jugées.
// Mesures du 19/12/2026 (RTX 5070 Ti, lancé seul) : avant, instantané de 531 ms d'un bloc (image du jeu 129 ms, nuages
// 401 ms), image de 544 ms ; après (a0775a4), plus longue tranche 3 à 31,5 ms (relecture des nuages par morceaux, chacun
// juste après l'image du jeu), plus longue image ~30 ms (médiane 17 ms) ; morceaux lus carte graphique au repos (relecture
// du 19/12/2026), cinq lancements seuls de suite : tranche 2,5 / 2,8 / 5,3 / 2,9 / 2,6 ms, plus longue image 41 à 60 ms.
import { test, expect } from '@playwright/test';
import { LOADING, simWait, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';
import { iphoneInit } from './webkit-iphone.js';
import { loaded } from './anomalies-commun.js';

const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const MAX_FRAME_MS = 100;   // ms : image la plus longue tolérée autour de l'instantané (Chromium)
const MAX_SLICE_MS = 30;    // ms : plus longue tranche de travail synchrone de l'instantané

// Sonde posée avant les scripts du jeu : intervalle entre deux rappels d'image (comme qualite-vol-ipad.spec.js)
function probe() {
    const frames = [];
    let last = 0;
    const loop = () => {
        const now = performance.now();
        if (last && !document.hidden) frames.push({ at: Math.round(last), ms: Math.round(now - last) });
        last = now;
        if (frames.length > 20000) frames.splice(0, 10000);
        requestAnimationFrame(loop);
    };
    window.__instantane = { frames };
    requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { last = 0; });
}

// Partie lancée par les vrais menus, F-15 en vol sur Provence en cabine, pilote de test (ailes à plat, altitude tenue)
async function flyF15(page) {
    await page.addInitScript(iphoneInit);
    await page.addInitScript(probe);
    await page.addInitScript(() => localStorage.setItem('esme-menu-vu', '1'));
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    await page.goto('/?test=1&carte=provence&qualite=moyen');
    await waitStarted(page);
    const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="provence"]');
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome', LOADING);
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.evaluate(() => [...document.querySelectorAll('#depart-liste button')].find((b) => /Piste/.test(b.textContent)).click());
    await waitPhase(page, 'vol');
    await page.evaluate(() => {
        window.__sim.setTimeScale(1);
        window.__sim.placeInFlight({ altitudeFt: 3000, speedKt: 350, headingDeg: 140 });
        const controls = window.__sim.controls, before = controls.beforeTick;
        const start = window.__sim.state.altitude;
        controls.beforeTick = (dt) => {
            before?.(dt);
            const st = window.__sim.state, clamp = (v, m) => Math.max(-m, Math.min(m, v));
            window.__sim.setInput({ roll: clamp(-st.roll * 2, 0.4), pitch: clamp(-st.verticalSpeed * 0.03 - (st.altitude - start) * 0.002, 0.5) });
        };
        window.__sim.setThrottle(0.75);
        if (window.esmeDebug.chaseView()) window.esmeDebug.toggleView();
    });
    // (premières secondes : ce qui n'aurait pas été préparé avant le vol est compilé ici, hors du jugement)
    await waitSimSeconds(page, 8);
}

// offline : réseau coupé juste avant l'anomalie (4G perdue en vol) : l'instantané ne doit rien demander au réseau
async function snapshotAroundGrave(page, testInfo, browserName, { offline = false } = {}) {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await flyF15(page);
    if (offline) await page.context().setOffline(true);
    const state = await page.evaluate(() => {
        const { graphics, renderer } = window.esmeDebug, clouds = graphics.clouds3d;
        return { preset: window.__sim.preset, image: `${renderer.domElement.width}x${renderer.domElement.height}`,
            nuages: clouds?.enabled ? `${clouds.current.width}x${clouds.current.height}` : 'coupés' };
    });
    // Cadence-basse grave par le vrai détecteur : seuil grave au-dessus de toute cadence réelle, plafond du joueur sans
    // effet (capRatio), instantané permis tout de suite (le banc a pu en prendre un pour un gel pendant la mise en vol),
    // entrée à elle
    const from = await page.evaluate(() => {
        window.__sim.anomalies.configure({ cadence: { grave: 1e4, alerte: 1e4, capRatio: 1e4 }, snapshotEvery: 0 });
        // (banc lent, WebKit sous Windows : une cadence-basse grave du banc lui-même a pu être notée ; la suivante serait
        // comptée dans elle, sans instantané)
        window.__sim.anomalies.forget('cadence-basse-grave');
        return performance.now();
    });
    await simWait(page, (t) => window.__sim.anomalies.entries.some((e) => e.type === 'cadence-basse' && e.gravite === 'grave' && e.t * 1000 >= t), from, { sim: 30 });
    const grave = await page.evaluate((t) => window.__sim.anomalies.entries.find((e) => e.type === 'cadence-basse' && e.gravite === 'grave' && e.t * 1000 >= t), from);
    // (instantané fini : image et cibles des nuages encodées)
    // (le sien : pris après la marque ; un banc lent a pu en prendre un pour sa propre cadence avant)
    // (ou instantané impossible, noté au journal : échec tout de suite, avec sa raison)
    const impossible = () => page.evaluate(() => window.__sim.journal.current.evenements.filter((e) => e.type === 'instantane-impossible').map((e) => e.detail));
    await expect.poll(async () => (await page.evaluate((t) => window.__sim.anomalies.snapshots().some((s) => s.type === 'cadence-basse' && s.debut >= t), from))
        || (await impossible()).length > 0, { timeout: 60_000 }).toBe(true);
    expect(await impossible(), 'instantané impossible (journal)').toEqual([]);
    // (seuils rendus, pour que rien d'autre ne parte pendant la fin de la mesure)
    await page.evaluate(() => window.__sim.anomalies.configure({ cadence: { grave: 20, alerte: 30, capRatio: 0.9 }, snapshotEvery: 60 }));
    await waitSimSeconds(page, 2);
    const snapshot = (await page.evaluate(() => window.__sim.anomalies.snapshots())).find((s) => s.type === 'cadence-basse' && s.debut >= from);
    const frames = await page.evaluate(() => window.__instantane.frames);
    // Images de la seconde de l'anomalie jusqu'à la fin de l'instantané (sans relevé de fin : 2 s après l'anomalie)
    const start = grave.t * 1000 - 1000, end = (snapshot.fin ?? grave.t * 1000 + 2000) + 100;
    const around = frames.filter((f) => f.at + f.ms >= start && f.at <= end);
    const longest = around.slice().sort((a, b) => b.ms - a.ms);
    const lines = [`Instantané d'une cadence-basse grave (${testInfo.project.name}${loaded(testInfo) ? ', banc chargé : images non jugées' : ''}) : préréglage ${state.preset}, image ${state.image}, cible des nuages ${state.nuages}`,
        `instantané : ${JSON.stringify(snapshot)}`,
        `anomalie notée à ${Math.round(grave.t * 1000)} ms ; images de ${Math.round(start)} à ${Math.round(end)} ms : ${around.length}, plus longues : ${longest.slice(0, 5).map((f) => `${f.ms} ms (${f.at - Math.round(grave.t * 1000) >= 0 ? '+' : ''}${f.at - Math.round(grave.t * 1000)} ms)`).join(', ') || '-'}`,
        `médiane des images de la mesure : ${around.map((f) => f.ms).sort((a, b) => a - b)[around.length >> 1] ?? '-'} ms`];
    console.log(lines.join('\n'));
    await testInfo.attach('instantane', { body: lines.join('\n'), contentType: 'text/plain' });

    expect(errors, 'aucune erreur de page').toEqual([]);
    expect(snapshot.image, `image PNG de l'instantané\n${lines.join('\n')}`).toBeGreaterThan(10_000);
    if (state.nuages !== 'coupés') expect(snapshot.nuages, `cibles des nuages de l'instantané\n${lines.join('\n')}`).toBe(true);
    if (browserName !== 'chromium') return;
    expect(snapshot.encodage, `encodage de l'instantané\n${lines.join('\n')}`).toBe('fil de calcul');
    if (!loaded(testInfo)) {
        expect(snapshot.tranche, `plus longue tranche synchrone de l'instantané (ms)\n${lines.join('\n')}`).toBeLessThanOrEqual(MAX_SLICE_MS);
        expect(longest[0]?.ms ?? 0, `plus longue image autour de l'instantané\n${lines.join('\n')}`).toBeLessThanOrEqual(MAX_FRAME_MS);
    }
}

test.describe('instantané d\'une anomalie grave, iPad', () => {
    test.use({ viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA });
    test('US-155 : iPad, F-15 en cabine sur Provence, Moyen : cadence-basse grave, instantané complet sans image de plus de 100 ms', async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'chromium', 'profil iPad : Chromium (WebKit : profil iPhone ci-dessous)');
        await snapshotAroundGrave(page, testInfo, browserName);
    });
    // Relecture du 19/12/2026 : le fil de calcul était créé à chaque anomalie ; hors ligne (sw.js revérifie js/ auprès du
    // serveur, sans copie de secours), son chargement échouait et l'instantané entier était perdu (journal
    // « instantane-impossible : fil de calcul des instantanés : erreur »), alors que l'instantané d'avant ne demandait rien
    // au réseau
    test('US-155 : iPad hors ligne (réseau coupé avant l\'anomalie) : instantané complet quand même', async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'chromium', 'profil iPad : Chromium');
        await snapshotAroundGrave(page, testInfo, browserName, { offline: true });
    });
});

test.describe('instantané d\'une anomalie grave, iPhone', () => {
    test('US-155 : iPhone (WebKit), F-15 en cabine sur Provence, Moyen : cadence-basse grave, instantané complet (durées écrites)', async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'webkit', 'profil iPhone : WebKit (projet webkit-iphone)');
        await snapshotAroundGrave(page, testInfo, browserName);
    });
});

// Mesure (ESME_INSTANTANE_MESURE=1, hors des vérifications : lancée seule, --workers=1) : taille des morceaux de la
// relecture des cibles des nuages (READ_BYTES de js/Diagnostic.js) ; pour chaque taille, ESME_INSTANTANE_TOURS
// instantanés (tailles alternées) : plus longue tranche, plus longue lecture d'un morceau (tranche quand la lecture la
// donne), lecture au total, durée de l'instantané
test.describe('mesure de la relecture par morceaux, iPad', () => {
    test.use({ viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA });
    test('US-155 : tranche selon la taille des morceaux relus', async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'chromium' || process.env.ESME_INSTANTANE_MESURE !== '1', 'mesure : ESME_INSTANTANE_MESURE=1, Chromium');
        test.setTimeout(20 * 60_000);
        await flyF15(page);
        // (taille en octets, lecture carte graphique au repos ou juste après l'image : variantes alternées)
        const variants = (process.env.ESME_INSTANTANE_VARIANTES ?? '1048576:0,524288:0,2097152:1,1048576:1,524288:1').split(',')
            .map((v) => { const [bytes, idle] = v.split(':'); return { bytes: Number(bytes), idle: idle === '1' }; });
        const rounds = Number(process.env.ESME_INSTANTANE_TOURS ?? 4);
        const rows = [];
        for (let round = 0; round < rounds; round++) {
            for (const variant of variants) {
                const from = await page.evaluate((v) => {
                    window.__sim.anomalies.snapshotRead(v);
                    window.__sim.anomalies.configure({ cadence: { grave: 1e4, alerte: 1e4, capRatio: 1e4 }, snapshotEvery: 0 });
                    window.__sim.anomalies.forget('cadence-basse-grave');
                    return performance.now();
                }, variant);
                await expect.poll(() => page.evaluate((t) => window.__sim.anomalies.snapshots().some((s) => s.debut >= t), from), { timeout: 60_000 }).toBe(true);
                const s = (await page.evaluate(() => window.__sim.anomalies.snapshots())).filter((x) => x.debut >= from)[0];
                await page.evaluate(() => window.__sim.anomalies.configure({ cadence: { grave: 20, alerte: 30, capRatio: 0.9 }, snapshotEvery: 60 }));
                // (plus longue image de la copie à la fin de l'instantané, sonde requestAnimationFrame)
                const image = await page.evaluate(([a, b]) => Math.max(0, ...window.__instantane.frames.filter((f) => f.at + f.ms >= a && f.at <= b).map((f) => f.ms)), [s.debut - 20, s.fin + 50]);
                rows.push({ cle: `${variant.bytes >> 10} Ko${variant.idle ? ', au repos' : ''}`, image, tranche: s.tranche, lecture: s.parties.lecture, barriere: s.parties.barriere ?? 0,
                    ms: s.ms, duree: s.duree, encodage: s.encodage });
                await waitSimSeconds(page, 2);
            }
        }
        const lines = [...new Set(rows.map((r) => r.cle))].map((cle) => {
            const of = rows.filter((r) => r.cle === cle);
            const list = (k) => of.map((r) => r[k]).join(' / ');
            return `${cle} : tranche ${list('tranche')} ms ; lecture au total ${list('lecture')} ms ; barrières ${list('barriere')} ms ; durée ${list('duree')} ms ; plus longue image ${list('image')} ms`;
        });
        console.log(lines.join('\n'));
        await testInfo.attach('mesure-morceaux', { body: `${lines.join('\n')}\n${JSON.stringify(rows)}`, contentType: 'text/plain' });
    });
});
