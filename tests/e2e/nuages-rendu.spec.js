// Rendu des nuages volumiques (« Ultra »), comparé à des images de référence (audit du 30/11/2026 : chaque correction des
// nuages était jugée à la main, et pouvait en défaire une autre sans que personne le voie). Deux vues fixes, mêmes
// nuages (graine du mode test), même heure, avion figé : au-dessus des nuages (forme, bords, dessous, horizon) et dans un
// nuage (brouillard, bord de l'avion). Comparaison image par image de Playwright (toHaveScreenshot) avec une tolérance
// pour le grain de la marche ; références dans nuages-rendu.spec.js-snapshots/, refaites volontairement par
// npx playwright test tests/e2e/nuages-rendu.spec.js --update-snapshots (après avoir regardé les nouvelles images).
// Rendu logiciel (SwiftShader) : les images ne sont pas celles d'une carte graphique, mais un changement du rendu change
// l'image ici aussi.
import { test, expect } from '@playwright/test';
import { simWait, waitPhase, waitSimSeconds, waitStarted, LOADING } from './sim-time.js';

test.use({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });

// Avion figé au point (x, y, z), cap 90°, vue extérieure
async function holdAt(page, place) {
    await page.evaluate((p) => {
        const s = window.__sim, c = s.controls, m = c.model;
        const put = () => {
            m.object.position.set(p.x, p.y, p.z);
            m.object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, -Math.PI / 2);
            m.onGround = false;
            m.velocity.set(0.01, 0, 0);
            m.throttle = 0.6;
        };
        put();
        const after = c.__renduAfter ??= c.afterTick;
        c.afterTick = (dt) => { after?.(dt); put(); };
    }, place);
}

test('nuages volumiques : vues de référence au-dessus et dans un nuage', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne&qualite=ultra');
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
    expect(await page.evaluate(() => window.__sim.graphicsCaps().halfFloat ?? true), 'demi-flottants (nuages volumiques)').toBeTruthy();
    await page.evaluate(() => { window.__sim.setWeather('jour'); window.__sim.setCloudClock?.(1234); });
    // Plus gros nuage présent (graine du mode test)
    const field = await page.evaluate(() => window.__sim.cloudField());
    const cloud = field.clouds.filter((c) => c.rank < field.coverage).sort((a, b) => b.rx * b.rz - a.rx * a.rz)[0];
    expect(cloud, 'un nuage présent').toBeTruthy();
    await page.locator('#ecran').waitFor({ state: 'visible', timeout: LOADING });
    const hideUi = 'body *{visibility:hidden !important} #ecran{visibility:visible !important}';
    await page.addStyleTag({ content: hideUi });
    const shoot = async (name, place) => {
        await holdAt(page, place);
        await waitSimSeconds(page, 6);   // (historique temporel des nuages convergé)
        await simWait(page, () => window.__sim.phase === 'vol', null, { sim: 5 });
        await expect(page.locator('#ecran')).toHaveScreenshot(name, { maxDiffPixelRatio: 0.03, threshold: 0.15, animations: 'allow', timeout: 120_000 });
    };
    // Au-dessus : 300 m au-dessus du sommet du nuage, 900 m à l'ouest
    await shoot('dessus.png', { x: cloud.x - 900, y: cloud.y + cloud.ry * 1.1 + 300, z: cloud.z });
    // Dans le nuage : au cœur
    await shoot('dans.png', { x: cloud.x - cloud.rx * 0.3, y: cloud.y + cloud.ry * 0.4, z: cloud.z });
    expect(errors).toEqual([]);
});
