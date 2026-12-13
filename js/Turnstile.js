// Jeton Turnstile (Cloudflare) pour l'envoi du rapport au relais (js/ReportRelay.js). Le script de Turnstile n'est chargé
// qu'au premier envoi (rien au lancement du jeu), en rendu explicite ; chaque jeton : un widget rendu dans un petit
// conteneur (invisible avec la clé du site publié ; la clé de test peut l'afficher un instant), retiré dès le jeton reçu.
// Erreurs : { code: 'chargement' } (script injoignable : réseau, bloqueur ; balise retirée, nouvel essai au jeton
// suivant) ou { code: 'verification' } (widget en erreur, ou pas de jeton dans le délai).
// win et doc fournis : tests/rapport-envoi.test.js (navigateur factice).
import { TURNSTILE_SCRIPT } from './ReportRelay.js';

const TOKEN_TIMEOUT = 30_000;   // ms

function failure(code, message) {
    return Object.assign(new Error(message), { code });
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
                script.onerror = () => failed('script turnstile injoignable');
                doc.head.append(script);
            });
        }
        return loading;
    }

    async function token() {
        const api = await load();
        const box = doc.createElement('div');
        box.className = 'turnstile-rapport';
        Object.assign(box.style, { position: 'fixed', right: '8px', bottom: '8px', zIndex: '1000' });
        doc.body.append(box);
        return new Promise((resolve, reject) => {
            let id = null;
            let done = false;
            const finish = (error, value) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                try { if (id !== null) api.remove(id); } catch { /* widget déjà retiré */ }
                box.remove();
                if (error) reject(error);
                else resolve(value);
            };
            const timer = setTimeout(() => finish(failure('verification', 'pas de jeton turnstile dans le délai')), timeoutMs);
            try {
                id = api.render(box, {
                    sitekey: siteKey, action: 'rapport', appearance: 'interaction-only', 'response-field': false,
                    callback: (value) => finish(null, value),
                    'error-callback': (code) => { finish(failure('verification', `turnstile ${code ?? ''}`.trim())); return true; },
                    'expired-callback': () => finish(failure('verification', 'jeton turnstile expiré')),
                    'timeout-callback': () => finish(failure('verification', 'turnstile : délai dépassé')),
                });
            } catch (error) {
                finish(failure('verification', String(error?.message ?? error)));
            }
        });
    }

    return { token, load };
}
