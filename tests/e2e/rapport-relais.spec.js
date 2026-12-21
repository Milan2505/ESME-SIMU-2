// Envoi du rapport au relais (épique « Rapports vers les issues GitHub », premier récit, 13/12/2026) : « un client est sur
// une session, il a un message d'erreur, il met envoyer, et voir si tout se déroule correctement » (Milan). Dans la vraie
// page (?test=1&envoiRapport=1), au menu principal : panneau P (script Turnstile demandé à son ouverture, clé de test),
// « Envoyer le rapport » -> POST au relais avec le jeton en en-tête, sans les images, « Rapport envoyé ✓ (n° N) », puis
// fichier téléchargé (US-172 : jamais avant la réponse du relais). Hors ligne : gardé, renvoyé au retour du réseau (au
// menu) ; refusé : pas gardé ; « trop de rapports » : gardé ; au lancement suivant, la file est renvoyée seule. Relais et
// Turnstile simulés (page.route) : aucun appel réel, tout autre hôte que localhost coupé. Partie pure :
// tests/rapport-envoi.test.js.
// Relecture du 13/12/2026 : le relais simulé répond comme le vrai (Access-Control-Allow-Origin = origine exacte de la
// page, jamais « * ») ; deuxième test : message d'erreur de l'écran de chargement -> « Envoyer le rapport » -> envoi.
// US-172 (décision de Milan du 21/12/2026) : ordre jeton, POST, puis téléchargement (ordinateur) ou aucun téléchargement
// pendant l'envoi et fichier sur « Enregistrer le fichier » (profil iPhone) ; script Turnstile coupé (2 nouveaux essais à
// 2 s puis 5 s), sans réponse (délai de 15 s, bouton libéré, file pas bloquée), lent (servi en 4 s) ; message « pas encore
// parti », un seul rapport en file pour deux appuis ratés, renvoyé au lancement suivant une fois le menu atteint.
// Projets chromium et webkit-iphone (profil iPhone 13, playwright.config.js).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitStarted, waitPhase, LOADING } from './sim-time.js';
import { iphoneInit } from './webkit-iphone.js';

const RELAIS = 'https://esme-rapports.milan-eliayan.workers.dev/rapport';
const API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const CLE_TEST = '1x00000000000000000000AA';
const IPHONE = 'webkit-iphone';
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

test('rapport du panneau P envoyé au relais (Turnstile et relais simulés) : envoyé, hors ligne puis renvoyé, trop de rapports, refusé, file renvoyée au lancement', async ({ page, context }, info) => {
    test.skip(info.project.name === IPHONE, 'parcours ordinateur (fichier après l\'envoi) ; iPhone : tests US-172 plus bas');
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const scripts = [];
    const envois = [];
    const origines = [];
    const ordre = [];   // (US-172 : script, post, telechargement)
    page.on('download', () => ordre.push('telechargement'));
    let reponse = { status: 202, corps: { issue: 7, url: 'https://github.com/x/y/issues/7', regroupe: false } };
    await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === 'localhost') return route.continue();
        if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/turnstile/v0/api.js') {
            scripts.push(request.url());
            ordre.push('script');
            return route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE });
        }
        if (request.url() === RELAIS) {
            const cors = corsDe(request, origines);
            if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
            envois.push({ jeton: request.headers()['x-turnstile-jeton'], type: request.headers()['content-type'], corps: JSON.parse(request.postData()) });
            ordre.push('post');
            return route.fulfill({ status: reponse.status, headers: cors, contentType: 'application/json', body: JSON.stringify(reponse.corps) });
        }
        return route.abort();
    });
    await page.goto('/?test=1&envoiRapport=1');
    await waitStarted(page);
    expect(scripts, 'Turnstile pas chargé au lancement ni au menu').toEqual([]);
    expect(await page.evaluate(() => window.__sim.anomalies.relay().actif)).toBe(true);
    // Une erreur relevée (le joueur a vu quelque chose de faux), panneau P ouvert : script de Turnstile demandé à ce moment
    await page.evaluate(() => window.__sim.anomalies.provoke('erreur', 1)).catch(() => {});
    await expect(page.locator('#anomalies-voyant')).toBeVisible({ timeout: 60_000 });
    expect(scripts, 'pas de script Turnstile à la première anomalie').toEqual([]);
    await page.keyboard.press('KeyP');
    await expect(page.locator('#perf')).toBeVisible();
    await expect.poll(() => scripts.length, { message: 'script demandé à l\'ouverture du panneau P' }).toBe(1);
    const bouton = page.locator('#perf-rapport');
    await expect(page.locator('#perf-fichier'), 'ordinateur : pas de bouton « Enregistrer le fichier »').toBeHidden();

    // 1. En ligne : envoyé (202), puis fichier téléchargé (jamais avant la réponse du relais)
    const telechargement = page.waitForEvent('download');
    await bouton.click();
    const fichier = JSON.parse(readFileSync(await (await telechargement).path(), 'utf8'));
    expect(Array.isArray(fichier.instantanes)).toBe(true);
    await expect(bouton).toHaveText('Rapport envoyé ✓ (n° 7)');
    expect(ordre, 'ordre : script (ouverture du panneau P), POST au relais, puis téléchargement').toEqual(['script', 'post', 'telechargement']);
    expect(scripts).toEqual([API]);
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
    expect(envoye.envoi.essai).toBe(1);
    expect(envoye.envoi.jetonMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(envoye).length).toBeLessThan(60_000);
    expect(origines.every((o) => o === new URL(page.url()).origin), `origines : ${origines}`).toBe(true);
    expect(await page.evaluate(() => window.__sim.journal.current.evenements.some((e) => e.type === 'rapport-jeton'))).toBe(true);

    // 2. Hors ligne : gardé, message clair, pas de coche ; au retour du réseau (au menu) : renvoyé seul, avec un jeton neuf
    await context.setOffline(true);
    await bouton.click();
    await expect(bouton).toHaveAttribute('title', /^Votre rapport n'est pas encore parti : pas de connexion internet\. Il est gardé sur cet appareil/);
    await expect(bouton).toHaveText('Rapport pas encore parti (gardé)');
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
    await expect(bouton).toHaveAttribute('title', /n'est pas parti : le service des rapports l'a refusé, il ne sera pas renvoyé\. Le rapport est enregistré dans votre dossier Téléchargements/);
    await expect(bouton).toHaveText('Rapport non envoyé');
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toHaveLength(0);

    // 4. Trop de rapports (429) : gardé, message (renvoi prévu une minute plus tard au menu : la page est rechargée avant)
    reponse = { status: 429, corps: { erreur: 'trop-de-rapports' } };
    await bouton.click();
    await expect(bouton).toHaveAttribute('title', /trop de rapports ont été envoyés d'affilée\. Il est gardé sur cet appareil/);
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toHaveLength(1);

    // 5. Lancement suivant : le rapport gardé en 4 part seul (sans clic) une fois le menu atteint, puis la file est vide
    reponse = { status: 202, corps: { issue: 8, regroupe: false } };
    const avant = envois.length;
    await page.reload();
    await waitStarted(page);
    await expect.poll(() => envois.length, { timeout: 60_000 }).toBe(avant + 1);
    await expect.poll(async () => (await page.evaluate(() => window.__sim.anomalies.relay())).attente.length).toBe(0);
    expect(errors.filter((m) => !/erreur provoquée/.test(m))).toEqual([]);
});

test('rapport du panneau P : sans ?envoiRapport=1, mode test : fichier seulement, ni Turnstile ni relais (même à l\'ouverture du panneau P)', async ({ page, context }, info) => {
    const iphone = info.project.name === IPHONE;
    if (iphone) await context.addInitScript(iphoneInit);
    const exterieur = [];
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (!url.protocol.startsWith('http') || url.hostname === 'localhost') return route.continue();
        exterieur.push(url.href);
        return route.abort();
    });
    await page.goto('/?test=1');
    await waitStarted(page);
    expect(await page.evaluate(() => window.__sim.anomalies.relay().actif)).toBe(false);
    await page.keyboard.press('KeyP');
    await expect(page.locator('#perf')).toBeVisible();
    await expect(page.locator('#perf-fichier'), 'envoi coupé : pas de bouton séparé').toBeHidden();
    const telechargement = page.waitForEvent('download');
    await page.evaluate(() => document.getElementById('perf-rapport').click());
    await telechargement;
    await expect(page.locator('#perf-rapport')).toHaveText('Rapport enregistré ✓');
    expect(exterieur.filter((u) => /challenges\.cloudflare\.com|workers\.dev/.test(u))).toEqual([]);
});

test('message d\'erreur de l\'écran de chargement -> « Envoyer le rapport » -> rapport envoyé avec le message (Turnstile et relais simulés)', async ({ page }, info) => {
    test.skip(info.project.name === IPHONE, 'carte Mer en erreur : parcours ordinateur seulement (inchangé par US-172)');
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

// --- US-172 : Chromium (ordinateur) et profil iPhone ---
// Page du jeu (?test=1&envoiRapport=1) au menu ; script(route, n) : réponse à la n-ième demande du script Turnstile ;
// relais simulé (202, issue n° 12) ; demandes du script (instant), POST et téléchargements relevés dans l'ordre
async function ouvrir(page, context, info, script) {
    const iphone = info.project.name === IPHONE;
    if (iphone) await context.addInitScript(iphoneInit);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const scripts = [];
    const envois = [];
    const ordre = [];
    page.on('download', () => ordre.push('telechargement'));
    await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (!url.protocol.startsWith('http') || url.hostname === 'localhost') return route.continue();
        if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/turnstile/v0/api.js') {
            scripts.push({ t: Date.now(), url: request.url() });
            ordre.push('script');
            return script(route, scripts.length);
        }
        if (request.url() === RELAIS) {
            const origine = request.headers().origin;
            const cors = { 'Access-Control-Allow-Origin': origine, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, X-Turnstile-Jeton',
                'Access-Control-Allow-Methods': 'POST, OPTIONS' };
            if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
            envois.push(JSON.parse(request.postData()));
            ordre.push('post');
            return route.fulfill({ status: 202, headers: cors, contentType: 'application/json', body: JSON.stringify({ issue: 12, regroupe: false }) });
        }
        return route.abort();
    });
    await page.goto('/?test=1&envoiRapport=1');
    await waitStarted(page);
    expect(scripts, 'aucune demande du script au lancement ni au menu').toEqual([]);
    return { iphone, errors, scripts, envois, ordre };
}
const servir = (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE });
const ouvrirPanneau = async (page) => {
    await page.keyboard.press('KeyP');
    await expect(page.locator('#perf')).toBeVisible();
};
const appuyer = (page, id = 'perf-rapport') => page.evaluate((i) => document.getElementById(i).click(), id);
const finEnvoi = (page) => page.waitForFunction(() => !/Envoi du rapport|Instantané en cours/.test(document.getElementById('perf-rapport').textContent),
    null, { timeout: 120_000, polling: 100 });
const evenements = (page, type) => page.evaluate((t) => window.__sim.journal.current.evenements.filter((e) => e.type === t).map((e) => e.detail), type);

test('US-172 : script Turnstile lent (4 s) : jeton, POST, puis fichier (ordinateur) ou bouton « Enregistrer le fichier » (iPhone) ; aucun échec', async ({ page, context }, info) => {
    const { iphone, errors, scripts, envois, ordre } = await ouvrir(page, context, info, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        return servir(route);
    });
    await ouvrirPanneau(page);
    await expect.poll(() => scripts.length, { message: 'script demandé à l\'ouverture du panneau P' }).toBe(1);
    await expect(page.locator('#perf-fichier')).toBeVisible({ visible: iphone });
    await appuyer(page);
    await finEnvoi(page);
    await expect(page.locator('#perf-rapport')).toHaveText('Rapport envoyé ✓ (n° 12)');
    expect(scripts.map((s) => s.url)).toEqual([API]);
    expect(envois).toHaveLength(1);
    expect(envois[0].envoi.essai).toBe(1);
    expect(envois[0].envoi.echecs).toBeUndefined();
    expect(envois[0].appareil).toBe(iphone ? 'téléphone iOS' : 'ordinateur');
    if (iphone) {
        // iPhone : aucune demande de téléchargement pendant l'envoi ; le fichier sur le bouton séparé, ensuite
        await page.waitForTimeout(1000);
        expect(ordre).toEqual(['script', 'post']);
        const telechargement = page.waitForEvent('download');
        await appuyer(page, 'perf-fichier');
        await telechargement;
        await expect(page.locator('#perf-fichier')).toHaveText('Fichier enregistré ✓');
        expect(ordre).toEqual(['script', 'post', 'telechargement']);
    } else {
        await expect.poll(() => ordre).toEqual(['script', 'post', 'telechargement']);
    }
    expect(await evenements(page, 'rapport-verification')).toEqual([]);
    expect((await evenements(page, 'rapport-jeton'))[0]).toMatch(/^jeton en \d+ ms, essai 1, étape menu$/);
    expect(errors).toEqual([]);
});

test('US-172 : script Turnstile coupé : 2 nouveaux essais (2 s puis 5 s), « pas encore parti », un seul rapport en file pour deux appuis, renvoyé au lancement suivant', async ({ page, context }, info) => {
    test.setTimeout(LOADING * 3);
    let coupe = true;
    const { iphone, errors, scripts, envois, ordre } = await ouvrir(page, context, info, (route) => (coupe ? route.abort('failed') : servir(route)));
    await ouvrirPanneau(page);
    // Ouverture du panneau P : 3 demandes à la même adresse, espacées d'au moins 2 s puis 5 s ; échec noté au journal
    await expect.poll(() => scripts.length, { timeout: 30_000 }).toBe(3);
    expect(scripts.every((s) => s.url === API), 'même adresse, sans paramètre anti-cache').toBe(true);
    const ecarts = [scripts[1].t - scripts[0].t, scripts[2].t - scripts[1].t];
    expect(ecarts[0], `écarts ${ecarts}`).toBeGreaterThanOrEqual(1900);
    expect(ecarts[1], `écarts ${ecarts}`).toBeGreaterThanOrEqual(4900);
    await expect.poll(() => evenements(page, 'rapport-prechargement')).toHaveLength(1);
    // Premier appui : 3 nouvelles demandes, puis rapport gardé, message « pas encore parti », bouton sans coche
    await appuyer(page);
    await finEnvoi(page);
    expect(scripts).toHaveLength(6);
    const bouton = page.locator('#perf-rapport');
    await expect(bouton).toHaveText('Rapport pas encore parti (gardé)');
    await expect(bouton).toHaveAttribute('title', 'Votre rapport n\'est pas encore parti : la vérification anti-robot n\'a pas abouti. Il est gardé sur cet '
        + 'appareil et partira tout seul au prochain passage au menu principal ou au prochain lancement du jeu. Rien à faire.');
    const [ journal1 ] = await evenements(page, 'rapport-verification');
    expect(journal1).toMatch(/^chargement onerror, \d+ ms, essai 1, script ×3, étape menu, en ligne oui, réseau [^,]+, accueil (oui|non), téléchargement (en cours|non)/);
    let attente = (await page.evaluate(() => window.__sim.anomalies.relay())).attente;
    expect(attente).toHaveLength(1);
    expect(attente[0].envoi.echecs[0]).toMatchObject({ cause: 'onerror', essai: 1, essaisScript: 3, phase: 'menu', enLigne: true });
    // Deuxième appui raté de la même session : toujours un seul rapport en file (le plus récent)
    const premierDate = attente[0].date;
    await page.waitForTimeout(1100);
    await appuyer(page);
    await finEnvoi(page);
    expect(scripts).toHaveLength(9);
    attente = (await page.evaluate(() => window.__sim.anomalies.relay())).attente;
    expect(attente, 'un seul rapport en file pour la session').toHaveLength(1);
    expect(attente[0].date > premierDate, 'le plus récent').toBe(true);
    await expect(page.locator('#perf-attente')).toHaveText(' 1 rapport en attente d\'envoi');
    expect(envois).toHaveLength(0);
    if (iphone) expect(ordre.filter((x) => x === 'telechargement'), 'iPhone : aucun téléchargement automatique').toEqual([]);
    else expect(ordre.filter((x) => x === 'telechargement'), 'ordinateur : fichier après chaque réponse').toHaveLength(2);
    // Lancement suivant, script joignable : renvoi seul une fois le menu atteint, un seul rapport reçu
    coupe = false;
    await page.reload();
    await waitStarted(page);
    await expect.poll(() => envois.length, { timeout: 60_000 }).toBe(1);
    await expect.poll(async () => (await page.evaluate(() => window.__sim.anomalies.relay())).attente.length).toBe(0);
    await page.waitForTimeout(3000);
    expect(envois, 'un seul rapport reçu').toHaveLength(1);
    expect(envois[0].envoi.essai).toBe(2);
    expect(envois[0].envoi.echecs).toHaveLength(1);
    expect(envois[0].journal, 'premier échec dans le journal du rapport').toMatch(/rapport-verification/);
    expect(errors).toEqual([]);
});

test('US-172 : script Turnstile sans réponse : échec « délai » à 15 s, bouton libéré, file pas bloquée', async ({ page, context }, info) => {
    let mode = 'muet';
    const retenues = [];
    const { errors, scripts, envois } = await ouvrir(page, context, info, (route) => {
        if (mode === 'muet') { retenues.push(route); return undefined; }
        return servir(route);
    });
    await ouvrirPanneau(page);
    const t0 = Date.now();
    await expect.poll(() => scripts.length).toBe(1);
    // Appui pendant le chargement demandé à l'ouverture du panneau : même demande, échec au délai
    await appuyer(page);
    await expect(page.locator('#perf-rapport')).toHaveText('Envoi du rapport…');
    await finEnvoi(page);
    const duree = Date.now() - t0;
    expect(duree, `échec après ${duree} ms`).toBeGreaterThanOrEqual(14_000);
    expect(duree, `échec après ${duree} ms`).toBeLessThan(25_000);
    expect(scripts, 'délai : pas de nouvel essai').toHaveLength(1);
    await expect(page.locator('#perf-rapport')).toHaveText('Rapport pas encore parti (gardé)');
    const [ journal ] = await evenements(page, 'rapport-verification');
    expect(journal).toMatch(/^chargement delai, \d+ ms, essai 1, script ×1, étape menu,/);
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toHaveLength(1);
    // File pas bloquée : renvoi possible tout de suite (script servi cette fois). La demande retenue est d'abord coupée
    // (banc : tant qu'elle reste ouverte, Chromium sert la nouvelle balise de même adresse par la même requête, sans
    // nouvel appel à la route : la seconde demande attendait la même réponse et échouait au délai, 0 rapport parti)
    await Promise.all(retenues.map((r) => r.abort().catch(() => {})));
    mode = 'servi';
    expect(await page.evaluate(() => window.__sim.anomalies.flushRelay())).toBe(1);
    expect(envois).toHaveLength(1);
    expect(envois[0].envoi.echecs[0].cause).toBe('delai');
    expect(scripts).toHaveLength(2);
    expect(errors).toEqual([]);
});

// US-172, tableau Cloudflare du 20/12/2026 (20 h : défi résolu, aucune requête au relais) : défi résolu 34 s après la
// demande, après le délai de 30 s du jeu ; avant, le jeton était jeté et le rapport attendait le lancement suivant
const TURNSTILE_LENT = TURNSTILE.replace("setTimeout(() => o.callback('jeton-simule-' + n))", "setTimeout(() => o.callback('jeton-simule-' + n), 34000)");
test('US-172 : défi résolu après le délai de 30 s : « pas encore parti », puis le rapport part avec le jeton tardif, une seule fois', async ({ page, context }, info) => {
    test.setTimeout(120_000);
    expect(TURNSTILE_LENT).not.toBe(TURNSTILE);
    const { errors, scripts, envois } = await ouvrir(page, context, info,
        (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: TURNSTILE_LENT }));
    await ouvrirPanneau(page);
    await expect.poll(() => scripts.length).toBe(1);
    await appuyer(page);
    await finEnvoi(page);
    await expect(page.locator('#perf-rapport')).toHaveText('Rapport pas encore parti (gardé)');
    expect((await evenements(page, 'rapport-verification'))[0]).toMatch(/^verification sans-jeton, \d+ ms, essai 1, étape menu,/);
    expect(envois).toHaveLength(0);
    // Jeton tardif : rapport parti tout seul, retiré de la file, bouton à jour
    await expect.poll(() => envois.length, { timeout: 20_000 }).toBe(1);
    await expect(page.locator('#perf-rapport')).toHaveText('Rapport envoyé ✓ (n° 12)');
    expect(envois[0].envoi.essai).toBe(1);
    expect(envois[0].envoi.echecs.map((e) => e.cause)).toEqual(['sans-jeton']);
    expect(envois[0].envoi.jetonMs).toBeGreaterThanOrEqual(30_000);
    expect((await page.evaluate(() => window.__sim.anomalies.relay())).attente).toEqual([]);
    expect((await evenements(page, 'rapport-jeton'))[0]).toMatch(/^jeton tardif en \d+ ms, essai 1, étape menu$/);
    await page.waitForTimeout(2000);
    expect(envois, 'une seule fois').toHaveLength(1);
    expect(errors).toEqual([]);
});
