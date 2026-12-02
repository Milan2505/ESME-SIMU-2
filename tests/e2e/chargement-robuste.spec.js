// Chargement robuste (02/12/2026) : ESME_LOADS chargements d'une partie d'affilée (50 par défaut) à travers le réseau
// simulé du serveur de test (playwright.chargement.config.js : lien 4G partagé, latence, réponses coupées en cours de
// transfert, erreurs 503), une mise en ligne simulée au milieu (fichiers en 404 / 503 pendant 10 s, en plein
// chargement), cache vide (nouveau contexte, une fois sur deux) et plein (même contexte, service worker gardé : ?sw=1).
// Chaque chargement : page, menu, Vol libre, carte Campagne, jusqu'à l'aérodrome. Aucun message d'erreur de l'écran de
// chargement toléré (#chargement-erreur jamais visible). Relevé : durée, requêtes en échec vues par le serveur, nouveaux
// essais du jeu (journal du réseau, window.esmeNet), écrit dans test-results/chargement-robuste.json.
import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { waitPhase, LOADING } from './sim-time.js';

const LOADS = Number(process.env.ESME_LOADS ?? 50);
// (mise en ligne pendant un chargement à cache vide : tout passe par le réseau ; rang pair, au milieu de la série)
const DEPLOY_AT = Math.floor(LOADS / 4) * 2;

test(`chargement robuste : ${LOADS} chargements, réseau 4G simulé, mise en ligne au milieu, sans erreur`, async ({ browser, baseURL }) => {
    test.setTimeout(LOADS * 10 * 60_000);
    const results = [];
    let warm = null;   // (contexte gardé : cache plein)
    for (let i = 0; i < LOADS; i++) {
        const cold = i % 2 === 0;
        const context = cold ? await browser.newContext() : (warm ??= await browser.newContext());
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
        await fetch(`${baseURL}/__net/reset`);
        const start = Date.now();
        let errorSeen = null;
        await page.goto('/?test=1&sw=1');
        try {
            // (4 min au plus : une page démarre en moins d'une minute, même en 4G)
            await page.waitForFunction(() => window.esmeStarted === true, null, { timeout: 240_000, polling: 250 });
            await waitPhase(page, 'menu', 240_000);
        } catch (error) {
            // (démarrage de la page jamais fini : état de la page et réponses ratées vues par le serveur)
            const state = await page.evaluate(() => ({
                started: window.esmeStarted, phase: window.__sim?.phase, url: location.href,
                startFailed: document.getElementById('demarrage-rate')?.textContent ?? null,
                relance: sessionStorage.getItem('esme-relance'), net: window.esmeNet?.summary?.() ?? null,
            })).catch((e) => ({ evaluate: String(e) }));
            const served = await (await fetch(`${baseURL}/__net/log`)).json();
            console.log(`   démarrage bloqué : ${JSON.stringify(state).slice(0, 1500)}`);
            console.log(`   réponses ratées : ${JSON.stringify(served.filter((e) => e.status >= 400 || e.cut !== undefined).slice(-15))}`);
            throw error;
        }
        await page.click('#mp-vol-libre');
        await page.click('#carte-liste button[data-carte="campagne"]');
        await page.click('#carte-continuer');
        // Mise en ligne simulée en plein chargement
        if (i === DEPLOY_AT) await fetch(`${baseURL}/__net/deploy?ms=10000`);
        // (écran de chargement surveillé jusqu'à l'aérodrome : le moindre message d'erreur compte)
        const watch = setInterval(async () => {
            try {
                if (!errorSeen && await page.locator('#chargement-erreur').isVisible()) errorSeen = await page.locator('#chargement-erreur-texte').textContent();
            } catch { /* page fermée */ }
        }, 200);
        // (diagnostic si l'attente dure : phase, éléments attendus, file du réseau ; écrit toutes les 60 s)
        const diag = setInterval(async () => {
            try {
                const state = await page.evaluate(() => ({ phase: window.__sim?.phase, pending: window.__sim?.loadingPending?.(), net: window.esmeNet?.summary?.() }));
                console.log(`   (attente ${Math.round((Date.now() - start) / 1000)} s) ${JSON.stringify(state).slice(0, 1500)}`);
            } catch { /* page occupée */ }
        }, 60_000);
        try {
            await Promise.race([
                waitPhase(page, 'aerodrome', LOADING),
                page.locator('#chargement-erreur').waitFor({ state: 'visible', timeout: LOADING }).then(async () => {
                    errorSeen ??= await page.locator('#chargement-erreur-texte').textContent();
                }),
            ]);
        } finally {
            clearInterval(watch);
            clearInterval(diag);
        }
        const served = await (await fetch(`${baseURL}/__net/log`)).json();
        const net = await page.evaluate(() => window.esmeNet?.summary?.() ?? null).catch(() => null);
        results.push({
            load: i + 1, cache: cold ? 'vide' : 'plein', deploy: i === DEPLOY_AT, seconds: +((Date.now() - start) / 1000).toFixed(1),
            error: errorSeen, pageErrors: errors.slice(0, 3),
            served: served.length, failedServed: served.filter((e) => e.status >= 400 || e.cut !== undefined).length,
            net,
        });
        console.log(`chargement ${i + 1}/${LOADS} (cache ${cold ? 'vide' : 'plein'}${i === DEPLOY_AT ? ', mise en ligne' : ''}) : ${results.at(-1).seconds} s, ${results.at(-1).failedServed} réponses ratées côté serveur${errorSeen ? ` — ERREUR : ${errorSeen}` : ''}`);
        await page.close();
        if (cold) await context.close();
    }
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/chargement-robuste.json', JSON.stringify(results, null, 2));
    const failed = results.filter((r) => r.error);
    console.log(`${LOADS - failed.length} / ${LOADS} sans message d'erreur`);
    expect(failed.map((r) => `chargement ${r.load} : ${r.error}`)).toEqual([]);
});
