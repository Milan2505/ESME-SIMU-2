// Perte du contexte WebGL (iPhone / iPad : mémoire ; ailleurs : pilote, processus graphique) : simulée par l'extension
// WEBGL_lose_context (loseContext puis restoreContext). Attendu dans tous les cas : bandeau affiché à la perte, perte et
// retour notés au journal (Journal.js) et dans window.__sim.contextEvents, aucune erreur de page.
// - Ordinateur (Chromium) : restauration de three.js, textures dessinées une seule fois redessinées (CanvasMemory :
//   tableau de bord, sol, livrées), vol gardé : pas de rechargement, tableau de bord relu dans la carte graphique non uni.
// - Restauration ratée (simulée) : rechargement propre demandé (recoverFromFreeze : noté au journal, raison gardée pour
//   la page suivante ; en mode test, pas de rechargement réel : il est fait ici par le test) ; page rechargée : message
//   « Affichage 3D relancé », fermé par OK, bandeau d'origine rendu.
// - iPhone / iPad (simulé dans Chromium : écran tactile, « Macintosh » d'un iPad) : rechargement propre, comme avant.
import { test, expect } from '@playwright/test';
import { simWait, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';

const PANEL = ['tableau-cadrans', 'tableau-planches', 'tableau-facade', 'tableau-inscriptions'];
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

const lose = (page) => page.evaluate(() => {
    window.__lose = window.esmeDebug.renderer.getContext().getExtension('WEBGL_lose_context');
    window.__lose.loseContext();
});
// (échec de la restauration : sa raison avec, pour le message d'échec du test)
const contextTypes = (page) => page.evaluate(() => window.__sim.contextEvents.map((e) => (e.type === 'echec' && !/simulé/.test(e.raison) ? `echec : ${e.raison}` : e.type)));
// (événements du contexte et du rechargement ; l'instantané de l'anomalie grave « contexte-perdu » (diagnostic en temps réel)
// est vérifié à part ; la ligne « qualité » du début de partie (US-175) aussi : tests/qualite-journal.test.js)
const journalTypes = (page) => page.evaluate(() => window.__sim.journal.current.evenements.map((e) => e.type).filter((t) => t !== 'instantane' && t !== 'qualité'));
const snapshots = (page) => page.evaluate(() => window.__sim.journal.current.evenements.filter((e) => e.type === 'instantane').length);
const spreads = (page) => page.evaluate((names) => names.map((n) => window.__sim.textureSpread(n)[0] ?? -1), PANEL);

// Perte à l'instant : bandeau, journal, événement ; mémoire de l'instant lisible sans carte graphique
async function loseAndCheck(page) {
    await lose(page);
    await expect(page.locator('#contexte-perdu')).toBeVisible();
    await expect.poll(() => contextTypes(page)).toEqual(['perdu']);
    expect(await page.evaluate(() => window.__sim.journal.current.contexte.pertes)).toBe(1);
    expect(await page.evaluate(() => window.__sim.memory().textures)).toBe(0);
}

test('ordinateur : contexte WebGL perdu en vol puis rendu, vol gardé, tableau de bord redessiné', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?test=1');
    await waitStarted(page);
    // Vol libre en C172 : décollage plein gaz au manche (comme realiste.spec.js)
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
    await page.evaluate(() => { window.__sim.setTimeScale(4); window.__sim.setThrottle(1); });
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || s.indicatedSpeed > 55 * 0.5144; }, null, { sim: 720 });
    await page.evaluate(() => window.__sim.setInput({ pitch: 0.3 }));
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || !s.onGround; }, null, { sim: 480 });
    await page.evaluate(() => window.__sim.setInput({ pitch: 0.1 }));

    // Avant : tableau de bord dessiné (canvas déjà rendus : seule la carte graphique le porte)
    const before = await spreads(page);
    for (const [i, spread] of before.entries()) expect(spread, `${PANEL[i]} dessiné avant la perte`).toBeGreaterThan(5);
    expect(await page.evaluate(() => window.__sim.releasedTextures()), 'canvas libérés après envoi').toBeGreaterThan(0);

    await loseAndCheck(page);
    await page.evaluate(() => window.__lose.restoreContext());
    await expect(page.locator('#contexte-perdu')).toBeHidden();
    await expect.poll(() => contextTypes(page)).toEqual(['perdu', 'rendu', 'restaure']);
    expect(await journalTypes(page)).toEqual(['contexte-perdu', 'contexte-rendu', 'contexte-restaure']);
    // Instantané de l'anomalie pris une fois le contexte revenu (pas d'image vide)
    await expect.poll(() => snapshots(page)).toBe(1);
    expect(await page.evaluate(() => window.__sim.anomalies.snapshots()[0].image)).toBeGreaterThan(10_000);
    expect(await page.evaluate(() => window.__sim.contextEvents.at(-1).textures)).toBeGreaterThan(0);

    // Après : tableau de bord non uni, même contenu ; aucun rechargement demandé, toujours en vol
    const after = await spreads(page);
    for (const [i, spread] of after.entries()) {
        expect(Math.abs(spread - before[i]), `${PANEL[i]} redessiné (avant ${before.map((v) => v.toFixed(1))}, après ${after.map((v) => v.toFixed(1))})`)
            .toBeLessThan(Math.max(2, before[i] * 0.1));
    }
    expect(await page.evaluate(() => sessionStorage.getItem('esme-freeze-precedent'))).toBeNull();
    const airborne = await page.evaluate(() => window.__sim.state);
    await waitSimSeconds(page, 10);
    const later = await page.evaluate(() => window.__sim.state);
    expect(await page.evaluate(() => window.__sim.phase)).toBe('vol');
    expect(later.crashed, 'pas de crash').toBe(false);
    expect(later.onGround, 'toujours en l\'air').toBe(false);
    expect(Math.hypot(later.position.x - airborne.position.x, later.position.z - airborne.position.z), 'l\'avion avance').toBeGreaterThan(200);
    expect(later.loopErrors, 'aucune erreur dans la boucle d\'images').toBe(0);
    expect(await page.evaluate(() => window.esmeDebug.renderer.getContext().isContextLost())).toBe(false);
    expect(errors).toEqual([]);
});

test('ordinateur : restauration ratée (simulée) -> rechargement propre vers le menu', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?test=1');
    await waitStarted(page);
    await waitSimSeconds(page, 1);

    await loseAndCheck(page);
    await page.evaluate(() => { window.__sim.failNextContextRestore(); window.__lose.restoreContext(); });
    await expect(page.locator('#contexte-perdu')).toBeHidden();
    await expect.poll(() => contextTypes(page)).toEqual(['perdu', 'rendu', 'echec']);
    expect(await journalTypes(page)).toEqual(['contexte-perdu', 'contexte-rendu', 'contexte-non-restaure', 'rechargement']);
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('esme-freeze-precedent')).raison)).toMatch(/contexte/);
    await waitSimSeconds(page, 1);
    expect(errors).toEqual([]);

    // Page rechargée (ce que fait recoverFromFreeze hors mode test) : message, fermé par OK, bandeau d'origine rendu
    await page.reload();
    await waitStarted(page);
    const panel = page.locator('#contexte-perdu');
    await expect(panel).toBeVisible();
    await expect(panel.locator('strong')).toHaveText('Affichage 3D relancé');
    await page.evaluate(() => document.getElementById('contexte-perdu-recharger').click());
    await expect(panel).toBeHidden();
    await expect(panel.locator('strong')).toHaveText('Affichage 3D interrompu par la carte graphique');
    await expect(panel.locator('button')).toHaveText('Recharger');
    expect(errors).toEqual([]);
});

// Livrée changée pendant que la précédente se peint encore (couleurs essayées vite au hangar) : la texture abandonnée
// (libérée par usePainted avant la fin de sa peinture) ne doit pas rester suivie par CanvasMemory, qui garderait son
// grand canvas (16 Mo en 2048) pour toute la session. Toutes les interruptions possibles : changements à des délais variés
test('livrée changée en pleine peinture : aucune texture libérée gardée en service', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?test=1');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    const last = await page.evaluate(async () => {
        const THREE = await import('three');
        const { setLiveryColor } = await import('/js/C172Model.js');
        const dispose = THREE.Texture.prototype.dispose;
        THREE.Texture.prototype.dispose = function () { this.userData.liberee = true; return dispose.call(this); };
        let model = null;
        window.esmeDebug.scene.traverse((o) => { if (!model && o.userData.textureSize === 2048) model = o; });
        if (!model) throw new Error('avion du joueur introuvable');
        window.__livree = model;
        let color = 0;
        for (let i = 0; i < 40; i++) {
            color = 0x200000 + i * 0x030507;
            setLiveryColor(model, color);
            await new Promise((resolve) => setTimeout(resolve, (i % 9) * 4));
        }
        return color;
    });
    // Fin de toutes les peintures : la dernière (en fin de file) est confiée à CanvasMemory
    const finished = () => page.evaluate(async (color) => {
        const { paintedTextures } = await import('/js/CanvasMemory.js');
        const tracked = new Set(paintedTextures());
        const maps = [];
        window.__livree.traverse((o) => { if (o.isMesh && o.material?.userData.paintKey) maps.push(o.material); });
        return maps.length > 0 && maps.every((m) => m.userData.paintKey.includes(`|${color}|`) && tracked.has(m.map));
    }, last);
    await expect.poll(finished, { timeout: 120_000 }).toBe(true);
    const kept = await page.evaluate(async () => {
        const { paintedTextures } = await import('/js/CanvasMemory.js');
        return paintedTextures().filter((t) => t.userData.liberee).length;
    });
    expect(kept, 'textures libérées encore suivies').toBe(0);
    expect(errors).toEqual([]);
});

test.describe('iPad (mémoire comptée, simulé)', () => {
    test.use({ userAgent: IPAD_UA, hasTouch: true });

    test('iPad : contexte WebGL rendu sans les textures dessinées -> rechargement propre', async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.addInitScript(() => {
            try { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5, configurable: true }); } catch { /* déjà défini */ }
        });
        await page.goto('/?test=1');
        await waitStarted(page);
        expect(await page.evaluate(() => document.documentElement.classList.contains('tablette')), 'reconnu comme iPad').toBe(true);
        // (iPhone / iPad : canvas envoyés tout de suite puis rendus, chaque seconde : CanvasMemory.uploadWaiting)
        await expect.poll(() => page.evaluate(() => window.__sim.releasedTextures())).toBeGreaterThan(0);

        await loseAndCheck(page);
        await page.evaluate(() => window.__lose.restoreContext());
        await expect(page.locator('#contexte-perdu')).toBeHidden();
        await expect.poll(() => contextTypes(page)).toEqual(['perdu', 'rendu']);
        expect(await journalTypes(page)).toEqual(['contexte-perdu', 'contexte-rendu', 'rechargement']);
        expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('esme-freeze-precedent')).raison)).toMatch(/contexte/);
        await waitSimSeconds(page, 1);
        expect(await contextTypes(page), 'pas de restauration tentée').toEqual(['perdu', 'rendu']);
        expect(errors).toEqual([]);
    });
});
