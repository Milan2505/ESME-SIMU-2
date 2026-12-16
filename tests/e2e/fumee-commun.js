// Test de fumée (US-009, 16/12/2026) : le site chargé comme par un joueur, menu principal affiché, bonne version.
// Utilisé par tests/e2e/fumee.spec.js (site en ligne, npm run test:fumee) et tests/e2e/fumee-site-casse.spec.js.
import { readFileSync } from 'node:fs';

export const FUMEE_URL_DEFAUT = 'https://milan2505.github.io/ESME-SIMU-2/';

// Version attendue : celle de js/Version.js du commit vérifié, écrite au menu « Version 0.N (jj/mm/aaaa) » (MainMenu.js)
export function versionAttendue(texte = readFileSync(new URL('../../js/Version.js', import.meta.url), 'utf8')) {
    const numero = Number(texte.match(/VERSION\s*=\s*(\d+)/)?.[1]);
    const [a, m, j] = (texte.match(/VERSION_DATE\s*=\s*'(\d{4}-\d{2}-\d{2})'/)?.[1] ?? '').split('-');
    if (!numero || !j) throw new Error(`js/Version.js illisible : ${texte.slice(0, 200)}`);
    return { numero, libelle: `Version 0.${numero} (${j}/${m}/${a})` };
}

export async function fumee(page, adresse, { attendue = versionAttendue(), delaiMenu = 5 * 60_000 } = {}) {
    const problemes = [];
    await page.goto(adresse, { waitUntil: 'load', timeout: delaiMenu });
    const issue = await page.waitForFunction(() => {
        if (document.getElementById('demarrage-rate')) return 'echec';
        const menu = document.getElementById('menu-principal');
        const ecran = document.getElementById('chargement');
        return window.esmeStarted === true && menu && !menu.hidden && menu.checkVisibility() && !ecran?.checkVisibility() ? 'menu' : false;
    }, null, { timeout: delaiMenu, polling: 250 }).then((h) => h.jsonValue(), () => 'delai');
    if (issue === 'echec') problemes.push(`démarrage raté : ${await page.locator('#demarrage-rate').innerText()}`);
    if (issue === 'delai') problemes.push(`menu principal non affiché après ${delaiMenu / 1000} s`);
    const version = issue === 'menu' ? (await page.locator('#mp-version').innerText()).trim() : null;
    if (issue === 'menu' && version !== attendue.libelle) problemes.push(`version affichée « ${version} », attendue « ${attendue.libelle} »`);
    return { problemes, version };
}
