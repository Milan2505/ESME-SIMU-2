// Jeton Turnstile (Cloudflare) pour l'envoi du rapport au relais (js/ReportRelay.js). Rendu explicite ; chaque jeton : un
// widget rendu dans un petit conteneur (widget « Managed » côté Cloudflare depuis le 15/12/2026, appearance
// « interaction-only » : invisible, sauf si Cloudflare demande une case à cocher ; la clé de test peut l'afficher un
// instant), retiré dès le jeton reçu.
// Chargement du script (US-172, décision de Milan du 21/12/2026) : demandé par load() à l'ouverture du panneau P (voir
// js/sim/Diagnostic.js : jamais au menu tout seul, jamais pendant un chargement ni en vol, jamais quand l'envoi n'est pas
// permis) ou, à défaut, au premier jeton ; une seule demande à la fois, promesse gardée et partagée par les envois qui
// l'attendent. Script coupé (onerror) : LOAD_RETRY_DELAYS.length nouveaux essais, à la même adresse (sans paramètre
// anti-cache : Cloudflare exige l'adresse exacte), après 2 s puis 5 s ; sans réponse en LOAD_TIMEOUT : échec « delai »,
// sans nouvel essai (le bouton ne reste jamais sur « Envoi du rapport… », la file n'est plus bloquée). Échec final :
// promesse oubliée, le prochain jeton recommence.
// Erreurs : { code: 'chargement' | 'verification', cause, detail, ms, essaisScript, codes } ; cause : 'onerror' (script
// coupé), 'delai' (script sans réponse), 'sans-turnstile' (script chargé sans window.turnstile), 'sans-jeton' (widget
// sans jeton dans TOKEN_TIMEOUT), 'codes' (MAX_WIDGET_ERRORS codes d'erreur du widget), 'expire', 'case-sans-reponse',
// 'widget-impossible' ; ms : durée depuis la demande du jeton ; codes : codes d'erreur de Turnstile reçus (600xxx,
// 110xxx…). Le journal du jeu (Diagnostic.js) y ajoute le contexte (phase, réseau, écran d'accueil, téléchargement).
// Erreur du widget : Turnstile réessaie seul (retry « auto », error-callback ne rend pas true) ; échec au 2e code
// d'erreur ou au délai.
// Jeton tardif (US-172, tableau Cloudflare du 20/12/2026 : à 19:01 un défi résolu après l'échec « pas de jeton en 30 s »,
// à 20 h un défi résolu sans aucune vérification par le relais : le jeton arrivé après le délai était jeté) : avec
// token({ onLate }), au délai TOKEN_TIMEOUT l'envoi échoue (le joueur est prévenu, le rapport gardé), mais le widget reste
// en place LATE_TOKEN_MS de plus ; un jeton reçu entre-temps est donné à onLate(jeton, { ms }) au lieu d'être perdu.
// Emplacement (demande de Milan du 15/12/2026) : token({ conteneur }) rend le widget dans l'élément donné (panneau P, sous
// « Envoyer le rapport » ; boîte d'erreur de l'écran de chargement), dans le flux, cliquable ; sans conteneur (renvoi de
// la file en arrière-plan) : en bas à droite de l'écran, comme avant.
// win, doc, wait et now fournis : tests/rapport-envoi.test.js (navigateur factice).
import { TURNSTILE_SCRIPT } from './ReportRelay.js';

const TOKEN_TIMEOUT = 30_000;   // ms
export const MAX_WIDGET_ERRORS = 2;   // codes d'erreur du widget avant l'échec (essais automatiques de Turnstile entre deux)
// Valeurs non relues (décision de Milan du 21/12/2026, US-172) : bogue WebKit 220621 (requêtes annulées pendant une
// demande de téléchargement : réussies avec 2,5 s d'attente dans le rapport du bogue)
export const LOAD_TIMEOUT = 15_000;              // ms, non relu
export const LOAD_RETRY_DELAYS = [2000, 5000];   // ms avant chaque nouvel essai du script coupé, non relus
// Attente d'un jeton tardif après le délai (non relu : durée de résolution d'un défi lent en vol inconnue ; jeton à usage
// unique valable 300 s selon Cloudflare, « Widget configurations »)
export const LATE_TOKEN_MS = 120_000;

function failure(code, cause, message, detail = message, extra = {}) {
    return Object.assign(new Error(message), { code, cause, detail, ...extra });
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createTurnstile({ win = globalThis.window, doc = globalThis.document, src = TURNSTILE_SCRIPT, siteKey, timeoutMs = TOKEN_TIMEOUT,
    loadTimeoutMs = LOAD_TIMEOUT, retryDelays = LOAD_RETRY_DELAYS, lateMs = LATE_TOKEN_MS, wait = pause, now = () => Date.now() }) {
    let loading = null;
    let requests = 0;   // balises <script> posées (tests)

    // Un essai de chargement du script : window.turnstile, ou erreur { code: 'chargement', cause, essaisScript }
    function attempt(n) {
        return new Promise((resolve, reject) => {
            const script = doc.createElement('script');
            let settled = false;
            const end = (fn) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                fn();
            };
            const failed = (cause, message) => end(() => {
                script.onload = script.onerror = null;
                script.remove();
                reject(failure('chargement', cause, message, message, { essaisScript: n }));
            });
            const timer = setTimeout(() => failed('delai', `script Turnstile sans réponse en ${Math.round(loadTimeoutMs / 1000)} s`), loadTimeoutMs);
            script.src = src;
            script.async = true;
            script.onload = () => (win.turnstile ? end(() => resolve(win.turnstile)) : failed('sans-turnstile', 'script Turnstile chargé sans turnstile'));
            script.onerror = () => failed('onerror', 'script Turnstile injoignable (onerror)');
            requests++;
            doc.head.append(script);
        });
    }

    // Script chargé (promesse gardée tant qu'elle n'a pas échoué) : nouveaux essais après un onerror seulement
    function load() {
        if (win.turnstile) return Promise.resolve(win.turnstile);
        if (!loading) {
            const current = (async () => {
                for (let n = 1; ; n++) {
                    try {
                        return await attempt(n);
                    } catch (error) {
                        if (error.cause !== 'onerror' || n > retryDelays.length) throw error;
                        await wait(retryDelays[n - 1]);
                        if (win.turnstile) return win.turnstile;
                    }
                }
            })();
            loading = current;
            current.catch(() => { if (loading === current) loading = null; });
        }
        return loading;
    }

    async function token({ conteneur = null, onLate = null } = {}) {
        const t0 = now();
        const elapsed = () => Math.round(now() - t0);
        let api;
        try {
            api = await load();
        } catch (error) {
            // (copie : la même erreur est partagée par tous les envois qui attendaient ce chargement)
            throw failure(error.code ?? 'chargement', error.cause ?? 'inconnue', error.message, error.detail ?? error.message,
                { essaisScript: error.essaisScript ?? 0, ms: elapsed() });
        }
        const box = doc.createElement('div');
        box.className = 'turnstile-rapport';
        if (conteneur) {
            Object.assign(box.style, { display: 'block', margin: '6px 0 0', pointerEvents: 'auto' });
            conteneur.append(box);
        } else {
            Object.assign(box.style, { position: 'fixed', right: '8px', bottom: '8px', zIndex: '1000' });
            doc.body.append(box);
        }
        return new Promise((resolve, reject) => {
            let id = null;
            let done = false;      // promesse réglée
            let late = false;      // délai dépassé, widget gardé pour un jeton tardif (onLate)
            let lateTimer = null;
            const codes = [];   // codes d'erreur du widget reçus
            const vus = () => (codes.length ? ` ; codes ${codes.join(', ')}` : '');
            const removeWidget = () => {
                clearTimeout(lateTimer);
                late = false;
                try { if (id !== null) api.remove(id); } catch { /* widget déjà retiré */ }
                box.remove();
            };
            const finish = (error, value, { keep = false } = {}) => {
                if (done) {
                    // Après le délai : jeton tardif donné à onLate ; toute autre fin (erreur, expiration) retire le widget
                    if (!late) return;
                    removeWidget();
                    if (!error) { try { onLate(value, { ms: elapsed() }); } catch { /* (envoi tardif : jamais bloquant) */ } }
                    return;
                }
                done = true;
                clearTimeout(timer);
                if (keep) {
                    late = true;
                    lateTimer = setTimeout(removeWidget, lateMs);
                } else removeWidget();
                if (error) reject(Object.assign(error, { ms: elapsed(), codes: codes.slice() }));
                else resolve(value);
            };
            const echec = (cause, message, detail) => failure('verification', cause, message, detail);
            const timer = setTimeout(() => finish(echec('sans-jeton', 'pas de jeton turnstile dans le délai',
                `pas de jeton en ${Math.round(timeoutMs / 1000)} s${vus()}`), undefined, { keep: typeof onLate === 'function' && lateMs > 0 }), timeoutMs);
            try {
                id = api.render(box, {
                    sitekey: siteKey, action: 'rapport', appearance: 'interaction-only', 'response-field': false,
                    retry: 'auto', 'retry-interval': 2000,
                    callback: (value) => finish(null, value),
                    // (rendre true dirait l'erreur traitée : plus d'essai automatique de Turnstile)
                    'error-callback': (code) => {
                        codes.push(String(code ?? '?').slice(0, 12));
                        if (codes.length >= MAX_WIDGET_ERRORS) finish(echec('codes', `turnstile ${codes.join(', ')}`, `Turnstile en erreur${vus()}`));
                    },
                    'expired-callback': () => finish(echec('expire', 'jeton turnstile expiré', `jeton Turnstile expiré${vus()}`)),
                    'timeout-callback': () => finish(echec('case-sans-reponse', 'turnstile : délai dépassé', `case Turnstile sans réponse${vus()}`)),
                });
            } catch (error) {
                finish(echec('widget-impossible', String(error?.message ?? error), `widget Turnstile impossible : ${String(error?.message ?? error).slice(0, 80)}`));
            }
        });
    }

    return { token, load, get requests() { return requests; } };
}
