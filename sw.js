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
    if (url.pathname.includes('/asset/') && !request.headers.has('range')) {
        event.respondWith(cachedThenRefreshed(event, request));
        return;
    }
    // Une requête de navigation (la page elle-même) ne peut pas être recopiée avec des options : on refait la requête par son adresse
    const fresh = request.mode === 'navigate'
        ? fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
        : fetch(request, { cache: 'no-cache' });
    event.respondWith(fresh.catch(() => fetch(request)));
});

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
    const response = await fetch(request);
    if (response.ok && response.status === 200) await store(cache, request, response);
    return response;
}
