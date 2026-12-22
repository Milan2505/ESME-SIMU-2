// Service worker : garantit que le navigateur utilise toujours la dernière version publiée.
// GitHub Pages indique aux navigateurs de garder les fichiers 10 minutes en cache (Cache-Control: max-age=600) :
// sans ce fichier, après une mise à jour, on pouvait encore jouer avec l'ancien code pendant 10 minutes.
// Ici, chaque fichier du site est revérifié auprès du serveur (réponse "304 inchangé" très légère si rien n'a bougé).
// Sauf les fichiers lourds du dossier asset/ (modèles, textures, sons), qui changent rarement : servis tout de suite
// depuis le cache du navigateur, et remis à jour en arrière-plan pour la fois suivante. Sur un portable en Wi-Fi, le
// chargement n'attend plus un aller-retour avec le serveur pour chacun d'eux.
// Exception (audit du 01/12/2026) : la première fois qu'un fichier de asset/ est demandé après une mise à jour du jeu, il
// est revérifié avant d'être servi (copie du cache marquée de la version qui l'a rangée ; VERSION : ?v= de
// l'enregistrement, voir simulator.js). Avant, un modèle modifié dans le même commit que le code était servi dans son
// ancienne version au premier lancement : élément en échec à l'écran de chargement, ou exception.
// Bibliothèques du CDN (three.js, générateur d'arbres ez-tree, mqtt) : leur adresse porte leur version (three@0.174.0),
// leur contenu ne change jamais. Gardées dans le cache du site après la première visite : la partie suivante ne les
// retélécharge pas (Safari, sur iPad, vide vite son cache ordinaire)
// Rien n'est mis en cache d'avance : les données de la carte « Provence » (data/provence/, ~9 Mo) ne sont demandées que
// sur cette carte, et revérifiées comme le reste du site (hors de asset/)
// Rangement dans le cache en échec (quota dépassé, stockage refusé) : la réponse du serveur est servie quand même (avant
// le 01/12/2026, three.js ou mqtt arrivaient en erreur et le jeu ne démarrait plus tant que le quota restait plein)
// Fichiers dont l'adresse porte l'empreinte du contenu (?h=…, js/Net.js, 02/12/2026) : contenu fixe pour cette adresse,
// servis depuis le cache sans revérification ; une nouvelle version du fichier a une autre adresse, l'ancienne copie est
// retirée du cache à son arrivée (pas d'accumulation). Jamais de copie d'une autre version servie à sa place : un essai
// raté repart au réseau (Net.js réessaie)
// Modules du jeu à empreinte (US-173, 21/12/2026 : js/*.js?h=…, simulator.js?h=…, adresses écrites dans la carte d'import
// et les modulepreload d'index.html par tools/asset-hashes.mjs) : servis depuis le cache du site sans revérification (une
// page rechargée sans mise en ligne ne redemande aucun module) ; à la première demande, téléchargés avec les nouveaux
// essais du chargement robuste (robust), puis l'empreinte SHA-1 du contenu reçu est comparée à celle de l'adresse.
// Fausse (index.html neuf et module pas encore propagé par le serveur, ou index.html périmé qui demande une ancienne
// empreinte) : ni rangé ni servi ; nouvel essai qui contourne le cache du navigateur, MODULE_MISMATCH_DELAYS, puis 503 :
// le démarrage échoue proprement (index.html : nouvel essai, rechargement, au plus 3, puis message), jamais sur un
// mélange de deux versions. Avant : modules toujours revérifiés au serveur (un 304 chacun à chaque lancement), et WebKit
// réutilisait sans le demander ici l'ancien code de chaque module préchargé (mélange de la v1095)
const MODULE_CACHE = 'esme-modules-v1';
// ms avant chaque nouvel essai d'un module à l'empreinte fausse : 30 s par chargement de la page, 4 × 30 + 3 × 4 = 132 s
// avec les 3 relances du démarrage raté (index.html, 4 s chacune) ; fenêtre à couvrir : tâche « deploy » de GitHub Pages,
// 9 à 103 s, médiane 17 s, sur 25 publications du 16 au 20/12/2026 (tools/mesure-fenetre-mise-en-ligne.mjs ; 103 s
// couvertes) ; (choix, non relu)
const MODULE_MISMATCH_DELAYS = [1000, 3000, 6000, 10000, 10000];
const HASHED_CACHE = 'esme-hashed-v1';
const ASSET_CACHE = 'esme-assets-v1';
const CDN_CACHE = 'esme-cdn-v1';
const VERSION = new URL(self.location.href).searchParams.get('v') ?? '0';
const VERSION_HEADER = 'x-esme-version';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET') return;
    if (url.hostname === 'cdn.jsdelivr.net' && /@\d/.test(url.pathname)) {
        event.respondWith(cdnCached(request));
        return;
    }
    if (url.origin !== self.location.origin) return;
    // (bibliothèques servies par le site, dossier à version lib/<nom>@<version>/ : contenu fixe, comme celles du CDN)
    if (/\/lib\/[^/]+@\d[^/]*\//.test(url.pathname)) {
        event.respondWith(cdnCached(request));
        return;
    }
    if (url.searchParams.has('h') && /\/(js\/.+|simulator)\.js$/.test(url.pathname) && !request.headers.has('range')) {
        event.respondWith(hashedModule(event, request, url));
        return;
    }
    if (url.searchParams.has('h') && /\/(asset|data)\//.test(url.pathname) && !request.headers.has('range')) {
        event.respondWith(hashedCached(event, request, url));
        return;
    }
    if (url.pathname.includes('/asset/') && !request.headers.has('range')) {
        event.respondWith(cachedThenRefreshed(event, request));
        return;
    }
    // (lecture partielle : vidéos du menu, reprise d'un fichier par js/Net.js ; transmise telle quelle, jamais lue en entier ici)
    if (request.headers.has('range')) return;
    // Une requête de navigation (la page elle-même) ne peut pas être recopiée avec des options : on refait la requête par son adresse
    event.respondWith(robust(() => (request.mode === 'navigate'
        ? fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
        : fetch(request, { cache: 'no-cache' }))));
});

// Page, modules du jeu, bibliothèques (chargement robuste, 02/12/2026) : réponse lue en entier avant d'être rendue (une
// réponse coupée en cours de transfert est vue ici), et ROBUST_ATTEMPTS essais à délai croissant sur une coupure, une
// erreur réseau ou une erreur 5xx / 408 / 429. Avant : un seul module du jeu coupé ou en 503 (sur ~120) et le démarrage
// échouait (« Le simulateur n'a pas pu démarrer », relancé 3 fois puis abandonné). Les fichiers de asset/ et data/ sont
// réessayés et repris par la page elle-même (js/Net.js)
const ROBUST_ATTEMPTS = 3, ROBUST_DELAYS = [500, 1500];
async function robust(fetcher) {
    let last = null;
    for (let attempt = 1; attempt <= ROBUST_ATTEMPTS; attempt++) {
        try {
            const response = await fetcher();
            const retryable = response.status >= 500 || response.status === 408 || response.status === 429;
            if (retryable && attempt < ROBUST_ATTEMPTS) throw new Error(`HTTP ${response.status}`);
            if (response.type === 'opaqueredirect' || response.status === 0) return response;
            const body = await response.arrayBuffer();
            return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
        } catch (error) {
            last = error;
            if (attempt < ROBUST_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, ROBUST_DELAYS[attempt - 1]));
        }
    }
    throw last;
}

// Rangement dans le cache, sans jamais faire échouer la réponse ; asset/ : copie marquée de la version du jeu
async function store(cache, request, response, stamp = false) {
    try {
        let copy = response.clone();
        if (stamp) {
            const headers = new Headers(copy.headers);
            headers.set(VERSION_HEADER, VERSION);
            copy = new Response(await copy.blob(), { status: copy.status, statusText: copy.statusText, headers });
        }
        await cache.put(request, copy);
    } catch { /* quota dépassé, stockage refusé : servi sans être gardé */ }
}

// Réponse du cache s'il y en a une rangée par cette version du jeu (la version du serveur la remplace en arrière-plan) ;
// rangée par une version précédente : revérifiée d'abord (repli sur elle hors ligne) ; sinon celle du serveur
async function cachedThenRefreshed(event, request) {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    const refresh = fetch(request, { cache: 'no-cache' }).then(async (response) => {
        if (response.ok && response.status === 200) await store(cache, request, response, true);
        return response;
    });
    if (cached && cached.headers.get(VERSION_HEADER) === VERSION) {
        event.waitUntil(refresh.catch(() => {}));
        return cached;
    }
    return refresh.catch(() => cached ?? fetch(request));
}

// Bibliothèque versionnée du CDN : depuis le cache s'il l'a, sinon téléchargée et gardée
async function cdnCached(request) {
    const cache = await caches.open(CDN_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await robust(() => fetch(request));
    if (response.ok && response.status === 200) await store(cache, request, response);
    return response;
}

// Empreinte du contenu, comme tools/asset-hashes.mjs : 10 premiers chiffres hexadécimaux du SHA-1
async function contentHash(body) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', body));
    return Array.from(digest.subarray(0, 5), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Anciennes versions d'un fichier à empreinte retirées du cache (pas d'accumulation) ; seules les entrées de la même
// adresse sont relues (ignoreSearch) : à la première visite, ~210 modules rangés, chacun relisait tout le cache
async function evictOthers(cache, url) {
    for (const key of await cache.keys(url.origin + url.pathname, { ignoreSearch: true })) {
        const other = new URL(key.url);
        if (other.pathname === url.pathname && other.searchParams.get('h') !== url.searchParams.get('h')) await cache.delete(key);
    }
}

// Module à empreinte : depuis le cache s'il l'a ; sinon téléchargé (robust : essais sur coupure, 5xx, 408, 429), empreinte
// vérifiée, puis gardé ; empreinte fausse : nouvel essai hors du cache du navigateur, puis 503
async function hashedModule(event, request, url) {
    const cache = await caches.open(MODULE_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const expected = url.searchParams.get('h');
    let received = null;
    for (let attempt = 0; attempt <= MODULE_MISMATCH_DELAYS.length; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, MODULE_MISMATCH_DELAYS[attempt - 1]));
        const response = await robust(() => fetch(request.url, { cache: attempt ? 'reload' : 'default', credentials: 'same-origin' }));
        if (!response.ok || response.status !== 200) return response;   // (404… : servi tel quel, le démarrage échoue et se relance)
        received = await contentHash(await response.clone().arrayBuffer());
        if (received === expected) {
            event.waitUntil(store(cache, request, response).then(() => evictOthers(cache, url)).catch(() => {}));
            return response;
        }
    }
    return new Response(`// empreinte fausse : ${expected} demandée, ${received} reçue`, { status: 503, statusText: 'Empreinte fausse',
        headers: { 'Content-Type': 'text/javascript', 'x-esme-empreinte': `${expected} != ${received}` } });
}

// Fichier à empreinte : depuis le cache s'il l'a, sinon téléchargé et gardé (anciennes versions du même fichier retirées)
async function hashedCached(event, request, url) {
    const cache = await caches.open(HASHED_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.status === 200) {
        event.waitUntil(store(cache, request, response).then(() => evictOthers(cache, url)).catch(() => {}));
    }
    return response;
}
