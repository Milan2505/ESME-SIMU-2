// Envoi du rapport au relais (épique « Rapports vers les issues GitHub », premier récit, 13/12/2026) : « un client est sur
// une session, il a un message d'erreur, il met envoyer, et voir si tout se déroule correctement » (Milan). Dans la vraie
// page (?test=1&envoiRapport=1), au menu principal : panneau P, « Envoyer le rapport » -> fichier téléchargé comme avant,
// script Turnstile chargé à ce moment-là seulement (clé de test), POST au relais avec le jeton en en-tête, sans les images,
// « Rapport envoyé ✓ (n° N) ». Hors ligne : gardé, renvoyé au retour du réseau ; refusé : pas gardé ; « trop de rapports » :
// gardé ; au lancement suivant, la file est renvoyée seule. Relais et Turnstile simulés (page.route) : aucun appel réel,
// tout autre hôte que localhost coupé. Partie pure : tests/rapport-envoi.test.js.
// Relecture du 13/12/2026 : le relais simulé répond comme le vrai (Access-Control-Allow-Origin = origine exacte de la
// page, jamais « * ») ; deuxième test : message d'erreur de l'écran de chargement -> « Envoyer le rapport » -> envoi.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitStarted, waitPhase, LOADING } from './sim-time.js';

const RELAIS = 'https://esme-rapports.milan-eliayan.workers.dev/rapport';
const CLE_TEST = '1x00000000000000000000AA';
// Relais simulé : en-têtes CORS de l'origine exacte de la demande (comme relais/src/relais.js) ; origines relevées
function corsDe(request, origines) {
    const origine = request.headers().origin;
    origines.push(origine);
    return { 'Access-Control-Allow-Origin': origine, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, X-Turnstile-Jeton',
        'Access-Control-Allow-Methods': 'POST, OPTIONS' };
}
// Turnstile simulé : chaque widget rendu donne aussitôt un jeton numéroté ; clés de site et emplacement du widget relevés
// (parent du conteneur, visible ou non dans la fenêtre : demande de Milan du 15/12/2026, case sous le bouton)
const TURNSTILE = `window.__turnstile = { cles: [], retires: 0, places: [] };
window.turnstile = {
    render(el, o) { const r = el.getBoundingClientRect();
        window.__turnstile.places.push({ parent: el.parentElement?.id || el.parentElement?.tagName, visible: r.width > 0 && r.top >= 0 && r.top < innerHeight && r.left >= 0 && r.left + 300 <= innerWidth + 1 });
        window.__turnstile.cles.push(o.sitekey); const n = window.__turnstile.cles.length; setTimeout(() => o.callback('jeton-simule-' + n)); return 'w' + n; },
    remove() { window.__turnstile.retires++; },
};`;

test('rapport du panneau P envoyé au relais (Turnstile et relais simulés) : envoyé, hors ligne puis renvoyé, trop de rapports, refusé, file renvoyée au lancement', async ({ page, context }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const scripts = [];
    const envois = [];
    const origines = [];
    let reponse = { status: 202, corps: { issue: 7, url: 'https://github.com/x/y/issues/7', regroupe: false } };
    await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === 'localhost') return route.continue();
        if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/turnstile/v0/api.js') {
            scripts.push(request.url());
            return route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE });
        }
        if (request.url() === RELAIS) {
            const cors = corsDe(request, origines);
            if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
            envois.push({ jeton: request.headers()['x-turnstile-jeton'], type: request.headers()['content-type'], corps: JSON.parse(request.postData()) });
            return route.fulfill({ status: reponse.status, headers: cors, contentType: 'application/json', body: JSON.stringify(reponse.corps) });
        }
        return route.abort();
    });
    await page.goto('/?test=1&envoiRapport=1');
    await waitStarted(page);
    expect(scripts, 'Turnstile pas chargé au lancement').toEqual([]);
    expect(await page.evaluate(() => window.__sim.anomalies.relay().actif)).toBe(true);
    // Une erreur relevée (le joueur a vu quelque chose de faux), panneau P ouvert
    await page.evaluate(() => window.__sim.anomalies.provoke('erreur', 1)).catch(() => {});
    await expect(page.locator('#anomalies-voyant')).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('KeyP');
    await expect(page.locator('#perf')).toBeVisible();
    const bouton = page.locator('#perf-rapport');

    // 1. En ligne : fichier téléchargé comme avant, puis envoyé (202)
    const telechargement = page.waitForEvent('download');
    await bouton.click();
    const fichier = JSON.parse(readFileSync(await (await telechargement).path(), 'utf8'));
    expect(Array.isArray(fichier.instantanes)).toBe(true);
    await expect(bouton).toHaveText('Rapport envoyé ✓ (n° 7)');
    expect(scripts).toEqual(['https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit']);
    expect(await page.evaluate(() => window.__turnstile.cles)).toEqual([CLE_TEST]);
    expect(await page.evaluate(() => window.__turnstile.places)).toEqual([{ parent: 'perf-turnstile', visible: true }]);
    expect(envois).toHaveLength(1);
    expect(envois[0].jeton).toBe('jeton-simule-1');
    expect(envois[0].type).toBe('application/json');
    const envoye = envois[0].corps;
    expect(envoye.version).toBe(fichier.version);
    expect(envoye.origine).toBe('panneau-p');
    expect(envoye.appareil).toBe('ordinateur');
    expect(envoye.instantanes).toBeUndefined();
    expect(envoye.envoyes).toBeUndefined();
    expect(envoye.anomalies.map((a) => a.type)).toContain('erreur-js');
    expect(JSON.stringify(envoye).length).toBeLessThan(60_000);
    expect(origines.every((o) => o === new URL(page.url()).origin), `origines : ${origines}`).toBe(true);

    // 2. Hors ligne : gardé, message clair ; au retour du réseau : renvoyé seul, avec un jeton neuf
    await context.setOffline(true);
    await bouton.click();
    await expect(bouton).toHaveAttribute('title', /^Pas de connexion internet\. Votre rapport est gardé/);
    await expect(bouton).toHaveText('Rapport gardé ✓ (partira tout seul)');
    await expect(page.locator('#perf-attente')).toHaveText(' 1 rapport en attente d\'envoi');
    expect(envois).toHaveLength(1);
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toHaveLength(1);
    reponse = { status: 202, corps: { issue: 7, regroupe: true } };
    await context.setOffline(false);
    await expect.poll(() => envois.length, { timeout: 30_000 }).toBe(2);
    expect(envois[1].jeton).toBe('jeton-simule-2');
    await expect.poll(async () => (await page.evaluate(() => window.__sim.anomalies.relay())).attente.length).toBe(0);
    await expect(page.locator('#perf-attente')).toHaveText('');
    expect(scripts, 'script chargé une seule fois').toHaveLength(1);

    // 3. Refusé (403) : pas gardé, le fichier reste à transmettre
    reponse = { status: 403, corps: { erreur: 'jeton-refuse' } };
    await bouton.click();
    await expect(bouton).toHaveAttribute('title', /a refusé ce rapport \(jeton-refuse\) : il ne sera pas renvoyé\. Le rapport est enregistré dans votre dossier Téléchargements/);
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toHaveLength(0);

    // 4. Trop de rapports (429) : gardé, message (renvoi prévu une minute plus tard : la page est rechargée avant)
    reponse = { status: 429, corps: { erreur: 'trop-de-rapports' } };
    await bouton.click();
    await expect(bouton).toHaveAttribute('title', /Trop de rapports envoyés d'affilée\. Votre rapport est gardé .* dans une minute/);
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toHaveLength(1);

    // 5. Lancement suivant : le rapport gardé en 4 part seul (sans clic), puis la file est vide
    reponse = { status: 202, corps: { issue: 8, regroupe: false } };
    const avant = envois.length;
    await page.reload();
    await waitStarted(page);
    await expect.poll(() => envois.length, { timeout: 60_000 }).toBe(avant + 1);
    await expect.poll(async () => (await page.evaluate(() => window.__sim.anomalies.relay())).attente.length).toBe(0);
    expect(errors.filter((m) => !/erreur provoquée/.test(m))).toEqual([]);
});

test('rapport du panneau P : sans ?envoiRapport=1, mode test : fichier seulement, ni Turnstile ni relais', async ({ page }) => {
    const exterieur = [];
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'localhost') return route.continue();
        exterieur.push(url.href);
        return route.abort();
    });
    await page.goto('/?test=1');
    await waitStarted(page);
    expect(await page.evaluate(() => window.__sim.anomalies.relay().actif)).toBe(false);
    await page.keyboard.press('KeyP');
    await expect(page.locator('#perf')).toBeVisible();
    const telechargement = page.waitForEvent('download');
    await page.click('#perf-rapport');
    await telechargement;
    await expect(page.locator('#perf-rapport')).toHaveText('Rapport enregistré ✓');
    expect(exterieur.filter((u) => /challenges\.cloudflare\.com|workers\.dev/.test(u))).toEqual([]);
});

test('message d\'erreur de l\'écran de chargement -> « Envoyer le rapport » -> rapport envoyé avec le message (Turnstile et relais simulés)', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const envois = [];
    const origines = [];
    let bloque = true;
    await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === 'localhost') {
            // porte-avions coupé : la boîte d'erreur apparaît après les essais automatiques (comme chargement-reessayer.spec.js)
            if (bloque && /\/asset\/carrier\/truman[^/]*\.glb$/.test(url.pathname)) return route.abort('failed');
            return route.continue();
        }
        if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/turnstile/v0/api.js')
            return route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE });
        if (request.url() === RELAIS) {
            const cors = corsDe(request, origines);
            if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
            envois.push(JSON.parse(request.postData()));
            return route.fulfill({ status: 202, headers: cors, contentType: 'application/json', body: JSON.stringify({ issue: 9, regroupe: false }) });
        }
        return route.abort();
    });
    await page.goto('/?test=1&envoiRapport=1&carte=mer');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="mer"]');
    await page.click('#carte-continuer');
    const envoyer = page.locator('#chargement-envoyer');
    await envoyer.waitFor({ state: 'visible', timeout: LOADING });
    const affiche = (await page.locator('#chargement-erreur-texte').textContent()).trim();
    expect(affiche).toMatch(/truman/);
    await envoyer.click();
    await expect(page.locator('#chargement-envoi-etat')).toHaveText('Rapport envoyé, merci ! (n° 9)');
    await expect(envoyer).toHaveText('Rapport envoyé ✓ (n° 9)');
    expect(await page.evaluate(() => window.__turnstile.places)).toEqual([{ parent: 'chargement-turnstile', visible: true }]);
    expect(envois).toHaveLength(1);
    expect(envois[0].origine).toBe('erreur');
    expect(envois[0].message).toBe(affiche);
    expect(envois[0].instantanes).toBeUndefined();
    expect(origines.every((o) => o === new URL(page.url()).origin), `origines : ${origines}`).toBe(true);
    // la partie continue normalement ensuite (Réessayer)
    bloque = false;
    await page.click('#chargement-reessayer');
    await waitPhase(page, 'aerodrome');
    expect(errors.filter((m) => !/erreur provoquée/.test(m))).toEqual([]);
});
