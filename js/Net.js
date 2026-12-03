// Téléchargements du jeu (chargement robuste, 02/12/2026) : tous les fichiers du site lus par le jeu (asset/, data/ :
// modèles, textures, sons, relief, décor) passent par ici, quel que soit le chargeur (fetch des chargeurs de three.js,
// fetch directs, images : voir installNet). Pour chacun :
//  - file d'attente : au plus RULES.concurrency téléchargements à la fois. Sur une 4G, quinze fichiers de 4 à 7 Mo partis
//    ensemble se partageaient le débit et finissaient tous en même temps, chacun très lentement ; en file, chacun finit
//    vite, et un fichier qui traîne ne bloque pas les autres ;
//  - aucun délai total (un gros fichier lent en 4G n'est jamais abandonné tant qu'il avance) : un essai n'est abandonné
//    qu'après RULES.stallMs sans aucun octet reçu ;
//  - RULES.attempts essais, délai croissant entre eux (RULES.delays) : réponse coupée, erreur réseau, 5xx, 408, 429, et
//    404 (fichier absent un instant pendant une mise en ligne de GitHub Pages) ; un essai repris après une coupure
//    redemande seulement la fin du fichier (Range, If-Range : seulement si le fichier n'a pas changé entre-temps) ;
//  - version : l'adresse porte l'empreinte du contenu du fichier (?h=…, js/AssetHashes.js, refait par tools/version.sh
//    à chaque commit). Une page nouvelle ne reçoit jamais d'un cache (navigateur, service worker, CDN de GitHub Pages) un
//    fichier ancien sous la même adresse ; un fichier inchangé garde son adresse d'une version à l'autre (pas de
//    nouveau téléchargement) ;
//  - journal : chaque essai raté et chaque échec final (adresse, code HTTP, durée, essais, version du jeu) sont passés à
//    onEvent (simulator.js : Journal.js) et gardés dans summary() (window.esmeNet).
import { VERSION } from './Version.js';
import { ASSET_HASHES } from './AssetHashes.js';

export const RULES = { attempts: 3, delays: [600, 2000], stallMs: 20000, concurrency: 4 };

const state = {
    active: 0, queue: [], lastActivity: 0,
    requests: 0, retries: 0, resumed: 0, failures: [], attemptsFailed: [],
    onEvent: null,
};

// Dernier octet reçu (ms, performance.now) : l'écran de chargement ne juge pas « bloqué » un élément tant que des
// octets arrivent (voir Loading.js)
export const lastNetActivity = () => state.lastActivity;

// Adresse relative au site (asset/…, data/…) d'une adresse absolue, ou null si ce n'est pas un fichier géré
let siteBase = null;
export function managedPath(href) {
    if (typeof location === 'undefined') return null;
    siteBase ??= new URL('.', document.baseURI ?? location.href);
    let url;
    try { url = new URL(href, siteBase); } catch { return null; }
    if (url.origin !== siteBase.origin || !url.pathname.startsWith(siteBase.pathname)) return null;
    const path = decodeURIComponent(url.pathname.slice(siteBase.pathname.length));
    return /^(asset|data)\//.test(path) ? path : null;
}

// Adresse avec l'empreinte du contenu (?h=…) si le fichier est connu
export function versionedUrl(href, path = managedPath(href)) {
    const hash = path && ASSET_HASHES[path];
    if (!hash) return href;
    const url = new URL(href, siteBase ?? undefined);
    url.searchParams.set('h', hash);
    return url.href;
}

// Erreur d'un essai : code HTTP (0 : réseau, -1 : plus d'octets), réessayable ou non
class NetError extends Error {
    constructor(message, { status = 0, retry = true, url = '' } = {}) {
        super(message);
        Object.assign(this, { status, retry, url });
    }
}
const retryable = (status) => status >= 500 || status === 408 || status === 429 || status === 404;

function acquire() {
    if (state.active < RULES.concurrency) {
        state.active++;
        return Promise.resolve();
    }
    return new Promise((resolve) => state.queue.push(resolve));
}
function release() {
    const next = state.queue.shift();
    if (next) next();
    else state.active--;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Un fichier géré : rend une Response complète (200), ou échoue après RULES.attempts essais
async function fetchManaged(original, href, path, init = {}) {
    const url = versionedUrl(href, path);
    const started = performance.now();
    state.requests++;
    await acquire();
    const begun = performance.now();   // (après l'attente dans la file : durée du téléchargement seul)
    try {
        const chunks = [];
        let received = 0, etag = null, headers = null, lastError = null;
        for (let attempt = 1; attempt <= RULES.attempts; attempt++) {
            const tryStart = performance.now();
            const controller = new AbortController();
            const outer = init.signal;
            if (outer?.aborted) throw outer.reason ?? new DOMException('Annulé', 'AbortError');
            const onOuterAbort = () => controller.abort(outer.reason);
            outer?.addEventListener('abort', onOuterAbort, { once: true });
            let stall = null, reader = null;
            // (blocage : requête annulée, et lecture du corps en cours arrêtée, même d'un flux qui ignorerait l'annulation)
            const armStall = () => {
                clearTimeout(stall);
                stall = setTimeout(() => {
                    controller.abort(new NetError(`aucun octet reçu depuis ${RULES.stallMs / 1000} s`, { status: -1, url }));
                    reader?.cancel().catch(() => {});
                }, RULES.stallMs);
            };
            try {
                const requestHeaders = new Headers(init.headers);
                if (received > 0 && etag) {
                    requestHeaders.set('Range', `bytes=${received}-`);
                    requestHeaders.set('If-Range', etag);
                }
                armStall();
                const response = await original(url, { ...init, headers: requestHeaders, signal: controller.signal });
                if (response.status === 206 && received > 0) state.resumed++;
                else if (response.ok) {
                    chunks.length = 0;   // (fichier entier : rien à reprendre, ou il a changé)
                    received = 0;
                    headers = response.headers;
                } else {
                    throw new NetError(`HTTP ${response.status}`, { status: response.status, retry: retryable(response.status), url });
                }
                headers ??= response.headers;
                etag = response.headers.get('etag') ?? etag;
                reader = response.body.getReader();
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    received += value.byteLength;
                    state.lastActivity = performance.now();
                    armStall();
                }
                if (controller.signal.aborted) throw controller.signal.reason;
                const expected = Number(response.headers.get('content-range')?.split('/')[1] ?? response.headers.get('content-length') ?? NaN);
                if (Number.isFinite(expected) && received < expected) {
                    throw new NetError(`réponse incomplète (${received} / ${expected} octets)`, { url });
                }
                clearTimeout(stall);
                outer?.removeEventListener('abort', onOuterAbort);
                const out = new Headers(headers);
                out.delete('content-range');
                out.delete('content-encoding');
                out.set('content-length', String(received));
                // (durée du fichier, essais compris : diagnostic en temps réel, fichier lent ; pas écrit au journal)
                state.onEvent?.('reseau-fini', { url: path, ms: Math.round(performance.now() - begun), attempt });
                return new Response(new Blob(chunks, { type: headers.get('content-type') ?? '' }), { status: 200, statusText: 'OK', headers: out });
            } catch (error) {
                clearTimeout(stall);
                outer?.removeEventListener('abort', onOuterAbort);
                if (outer?.aborted) throw error;   // (annulé par l'appelant : pas un échec du réseau)
                const reason = controller.signal.aborted && controller.signal.reason instanceof NetError ? controller.signal.reason : error;
                lastError = reason instanceof NetError ? reason : new NetError(String(reason?.message ?? reason), { url });
                const record = {
                    url: path, status: lastError.status, ms: Math.round(performance.now() - tryStart), attempt,
                    received, version: VERSION, message: lastError.message,
                };
                state.attemptsFailed.push(record);
                if (state.attemptsFailed.length > 200) state.attemptsFailed.shift();
                if (!lastError.retry || attempt === RULES.attempts) break;
                state.retries++;
                state.onEvent?.('reseau-essai', record);
                await wait(RULES.delays[attempt - 1] ?? RULES.delays.at(-1));
            }
        }
        const failure = {
            url: path, status: lastError?.status ?? 0, ms: Math.round(performance.now() - started), attempts: RULES.attempts,
            version: VERSION, message: lastError?.message ?? '',
        };
        state.failures.push(failure);
        state.onEvent?.('reseau-echec', failure);
        throw Object.assign(new Error(`${path} : ${failure.status > 0 ? `HTTP ${failure.status}` : failure.message} après ${RULES.attempts} essais`), { url: path, status: failure.status, attempts: RULES.attempts });
    } finally {
        release();
    }
}

// Requête du jeu : fichier géré (GET d'un fichier de asset/ ou data/, sans Range demandé par l'appelant) par
// fetchManaged, tout le reste tel quel
function managedFetch(original, input, init) {
    const request = typeof input === 'string' || input instanceof URL ? null : input;
    const href = request ? request.url : String(input);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const path = method === 'GET' ? managedPath(href) : null;
    const hasRange = new Headers(init?.headers ?? request?.headers).has('range');
    if (!path || hasRange) return original(input, init);
    return fetchManaged(original, href, path, { ...init, signal: init?.signal ?? request?.signal });
}

let installed = false;
// À appeler une fois, au tout début (simulator.js) : fetch de la page, et images (ImageLoader de three.js : textures,
// textures des OBJ et des GLB sous Safari) lues par fetch puis données à l'<img> par une adresse blob:
export function installNet({ ImageLoader, onEvent } = {}) {
    state.onEvent = onEvent ?? state.onEvent;
    if (installed || typeof window === 'undefined') return;
    installed = true;
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => managedFetch(original, input, init);
    if (ImageLoader) {
        const load = ImageLoader.prototype.load;
        ImageLoader.prototype.load = function (url, onLoad, onProgress, onError) {
            const full = this.manager.resolveURL(this.path !== undefined ? this.path + url : url);
            if (!managedPath(full)) return load.call(this, url, onLoad, onProgress, onError);
            const image = document.createElementNS('http://www.w3.org/1999/xhtml', 'img');
            const manager = this.manager;
            manager.itemStart(full);
            const fail = (error) => {
                onError?.(error);
                manager.itemError(full);
                manager.itemEnd(full);
            };
            window.fetch(full).then((response) => response.blob()).then((blob) => {
                const objectUrl = URL.createObjectURL(blob);
                image.addEventListener('load', () => {
                    URL.revokeObjectURL(objectUrl);
                    onLoad?.(image);
                    manager.itemEnd(full);
                }, { once: true });
                image.addEventListener('error', (event) => {
                    URL.revokeObjectURL(objectUrl);
                    fail(event);
                }, { once: true });
                image.src = objectUrl;
            }, fail);
            return image;
        };
    }
    window.esmeNet = { summary, rules: RULES };
}

// Relevé : requêtes gérées, nouveaux essais, reprises, échecs finaux (et derniers essais ratés)
export function summary() {
    return {
        requests: state.requests, retries: state.retries, resumed: state.resumed,
        active: state.active, queued: state.queue.length, idle: Math.round(performance.now() - state.lastActivity),
        failures: state.failures.slice(), attemptsFailed: state.attemptsFailed.slice(-20),
    };
}

export { fetchManaged as _fetchManaged, state as _state };
