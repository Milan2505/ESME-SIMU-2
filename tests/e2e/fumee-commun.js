// Test de fumée (US-009, 16/12/2026) : le site chargé comme par un joueur. Relevé de tout ce qui va mal, rendu en liste
// (vide : site sain) :
//  - menu principal affiché (écran de chargement parti), pas d'écran « Le simulateur n'a pas pu démarrer » ;
//  - version affichée au menu = celle de js/Version.js du commit vérifié (« Version 0.N (jj/mm/aaaa) », MainMenu.js) ;
//  - aucun fichier principal du site en erreur (page, modules js, feuilles de style, lib/, manifeste) : réponse >= 400
//    ou requête échouée ; cibles de l'import map relues une à une ;
//  - aucune erreur dans la console, aucune erreur de page non rattrapée, page jamais plantée.
// Utilisé par tests/e2e/fumee.spec.js (site en ligne, npm run test:fumee, workflow .github/workflows/fumee.yml) et
// tests/e2e/fumee-site-casse.spec.js (preuve qu'un site cassé est vu, serveur de test).
import { readFileSync } from 'node:fs';

export const FUMEE_URL_DEFAUT = 'https://milan2505.github.io/ESME-SIMU-2/';
const ATTENTE_APRES_MENU = 3000;   // ms : erreurs tardives (modules chargés après le menu, service worker)

// Version attendue : celle de js/Version.js du commit vérifié
export function versionAttendue(texte = readFileSync(new URL('../../js/Version.js', import.meta.url), 'utf8')) {
    const numero = Number(texte.match(/VERSION\s*=\s*(\d+)/)?.[1]);
    const [a, m, j] = (texte.match(/VERSION_DATE\s*=\s*'(\d{4}-\d{2}-\d{2})'/)?.[1] ?? '').split('-');
    if (!numero || !j) throw new Error(`js/Version.js illisible : ${texte.slice(0, 200)}`);
    return { numero, libelle: `Version 0.${numero} (${j}/${m}/${a})` };
}

// Fichier principal du site : page, modules, styles, bibliothèques de lib/, manifeste (même origine, sous l'adresse du site)
export function fichierPrincipal(url, site) {
    const u = new URL(url), base = new URL(site);
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return false;
    const chemin = u.pathname.slice(base.pathname.length);
    return chemin === '' || chemin.endsWith('/') || /\.(html|m?js|css|webmanifest)$/.test(chemin) || chemin.startsWith('lib/');
}

const court = (url, site) => {
    const u = new URL(url);
    return u.pathname.slice(new URL(site).pathname.length) + u.search || '/';
};

// adresse : absolue (base des chemins relevés)
export async function fumee(page, adresse, { attendue = versionAttendue(), delaiMenu = 5 * 60_000 } = {}) {
    const problemes = [];
    const site = new URL('.', new URL(adresse)).href;   // (adresse absolue : base des chemins relevés)
    const relever = (texte) => { if (!problemes.includes(texte)) problemes.push(texte); };
    page.on('console', (m) => { if (m.type() === 'error') relever(`console : ${m.text().slice(0, 400)}`); });
    page.on('pageerror', (e) => relever(`erreur de page : ${e.message.slice(0, 400)}`));
    page.on('crash', () => relever('page plantée'));
    page.on('response', (r) => {
        if (r.status() >= 400 && fichierPrincipal(r.url(), site)) relever(`fichier principal en erreur : ${court(r.url(), site)} (${r.status()})`);
    });
    page.on('requestfailed', (r) => {
        if (fichierPrincipal(r.url(), site)) relever(`fichier principal non reçu : ${court(r.url(), site)} (${r.failure()?.errorText})`);
    });

    const reponse = await page.goto(adresse, { waitUntil: 'load', timeout: delaiMenu });
    if (!reponse?.ok()) relever(`page d'accueil : réponse ${reponse?.status() ?? 'absente'}`);

    const issue = await page.waitForFunction(() => {
        if (document.getElementById('demarrage-rate')) return 'echec';
        const menu = document.getElementById('menu-principal');
        const ecran = document.getElementById('chargement');
        return window.esmeStarted === true && menu && !menu.hidden && menu.checkVisibility() && !ecran?.checkVisibility() ? 'menu' : false;
    }, null, { timeout: delaiMenu, polling: 250 }).then((h) => h.jsonValue(), () => 'delai');
    if (issue === 'echec') relever(`démarrage raté : ${(await page.locator('#demarrage-rate').innerText()).replace(/\s+/g, ' ')}`);
    if (issue === 'delai') relever(`menu principal non affiché après ${delaiMenu / 1000} s`);
    const version = issue === 'menu' ? (await page.locator('#mp-version').innerText()).trim() : null;
    if (issue === 'menu' && version !== attendue.libelle) relever(`version affichée « ${version} », attendue « ${attendue.libelle} »`);

    // Import map : chaque cible de fichier (pas les préfixes en /) relue au serveur, sans cache
    const cibles = await page.evaluate(async () => {
        const texte = document.querySelector('script[type="importmap"]')?.textContent;
        if (!texte) return null;
        const cibles = Object.values(JSON.parse(texte).imports ?? {}).filter((c) => !c.endsWith('/'));
        return Promise.all(cibles.map(async (c) => {
            const url = new URL(c, document.baseURI).href;
            try { return { url, status: (await fetch(url, { cache: 'no-store' })).status }; } catch (e) { return { url, status: 0, erreur: String(e) }; }
        }));
    });
    if (!cibles) relever('import map absente de la page');
    for (const c of cibles ?? []) if (!(c.status >= 200 && c.status < 300)) relever(`import map : ${court(c.url, site)} (${c.status || c.erreur})`);

    await page.waitForTimeout(ATTENTE_APRES_MENU);
    return { problemes, version };
}
