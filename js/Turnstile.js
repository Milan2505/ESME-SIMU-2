// Jeton Turnstile (Cloudflare) pour l'envoi du rapport au relais (js/ReportRelay.js). Le script de Turnstile n'est chargé
// qu'au premier envoi (rien au lancement du jeu), en rendu explicite ; chaque jeton : un widget rendu dans un petit
// conteneur (widget « Managed » côté Cloudflare depuis le 15/12/2026, appearance « interaction-only » : invisible, sauf si
// Cloudflare demande une case à cocher ; la clé de test peut l'afficher un instant), retiré dès le jeton reçu.
// Erreurs : { code: 'chargement' } (script injoignable : réseau, bloqueur ; balise retirée, nouvel essai au jeton
// suivant) ou { code: 'verification' } (widget en erreur, ou pas de jeton dans le délai), avec detail : codes d'erreur de
// Turnstile reçus (600xxx, 110xxx…) et cause (P0 du 15/12/2026, rapport iPhone v891 non envoyé sans aucun code relevé).
// Erreur du widget : Turnstile réessaie seul (retry « auto », error-callback ne rend pas true) ; échec au 2e code
// d'erreur ou au délai.
// Emplacement (demande de Milan du 15/12/2026) : token({ conteneur }) rend le widget dans l'élément donné (panneau P, sous
// « Envoyer le rapport » ; boîte d'erreur de l'écran de chargement), dans le flux, cliquable ; sans conteneur (renvoi de
// la file en arrière-plan) : en bas à droite de l'écran, comme avant.
// win et doc fournis : tests/rapport-envoi.test.js (navigateur factice).
import { TURNSTILE_SCRIPT } from './ReportRelay.js';

const TOKEN_TIMEOUT = 30_000;   // ms
export const MAX_WIDGET_ERRORS = 2;   // codes d'erreur du widget avant l'échec (essais automatiques de Turnstile entre deux)

function failure(code, message, detail = message) {
    return Object.assign(new Error(message), { code, detail });
}

export function createTurnstile({ win = globalThis.window, doc = globalThis.document, src = TURNSTILE_SCRIPT, siteKey, timeoutMs = TOKEN_TIMEOUT }) {
    let loading = null;

    function load() {
        if (win.turnstile) return Promise.resolve(win.turnstile);
        if (!loading) {
            loading = new Promise((resolve, reject) => {
                const script = doc.createElement('script');
                const failed = (message) => {
                    script.remove();
                    loading = null;
                    reject(failure('chargement', message));
                };
                script.src = src;
                script.async = true;
                script.onload = () => (win.turnstile ? resolve(win.turnstile) : failed('turnstile absent après chargement'));
                script.onerror = () => failed('script Turnstile injoignable (réseau ou bloqueur)');
                doc.head.append(script);
            });
        }
        return loading;
    }

    async function token({ conteneur = null } = {}) {
        const api = await load();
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
            let done = false;
            const codes = [];   // codes d'erreur du widget reçus
            const vus = () => (codes.length ? ` ; codes ${codes.join(', ')}` : '');
            const finish = (error, value) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                try { if (id !== null) api.remove(id); } catch { /* widget déjà retiré */ }
                box.remove();
                if (error) reject(error);
                else resolve(value);
            };
            const timer = setTimeout(() => finish(failure('verification', 'pas de jeton turnstile dans le délai',
                `pas de jeton en ${Math.round(timeoutMs / 1000)} s${vus()}`)), timeoutMs);
            try {
                id = api.render(box, {
                    sitekey: siteKey, action: 'rapport', appearance: 'interaction-only', 'response-field': false,
                    retry: 'auto', 'retry-interval': 2000,
                    callback: (value) => finish(null, value),
                    // (rendre true dirait l'erreur traitée : plus d'essai automatique de Turnstile)
                    'error-callback': (code) => {
                        codes.push(String(code ?? '?').slice(0, 12));
                        if (codes.length >= MAX_WIDGET_ERRORS) finish(failure('verification', `turnstile ${codes.join(', ')}`, `Turnstile en erreur${vus()}`));
                    },
                    'expired-callback': () => finish(failure('verification', 'jeton turnstile expiré', `jeton Turnstile expiré${vus()}`)),
                    'timeout-callback': () => finish(failure('verification', 'turnstile : délai dépassé', `case Turnstile sans réponse${vus()}`)),
                });
            } catch (error) {
                finish(failure('verification', String(error?.message ?? error), `widget Turnstile impossible : ${String(error?.message ?? error).slice(0, 80)}`));
            }
        });
    }

    return { token, load };
}
