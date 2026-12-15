// Envoi du rapport au relais des rapports (épique « Rapports vers les issues GitHub », 13/12/2026), depuis le panneau P
// ou depuis la boîte d'erreur de l'écran de chargement (bouton « Envoyer le rapport », origine « erreur »).
// « Envoyer le rapport » du panneau P enregistre toujours le fichier complet (images comprises) ; il envoie aussi le rapport, sans les
// images, au Worker Cloudflare esme-rapports (relais/), qui en fait une issue du dépôt privé des rapports (ou un
// commentaire sur l'issue de même signature). Un jeton Turnstile neuf par envoi (js/Turnstile.js, script chargé au
// premier envoi seulement). Hors ligne, relais indisponible ou trop de rapports : rapport gardé dans une file bornée
// (localStorage, QUEUE_MAX rapports, QUEUE_DAYS jours), renvoyé au retour du réseau ou au lancement suivant.
// Rien d'ajouté au contenu du fichier : origine (« panneau-p » ou « erreur »), classe d'appareil (« ordinateur »…) et message d'erreur
// affiché, s'il y en a un ; pseudos des autres joueurs retirés du journal (événements « coup-refuse »). Ni identifiant
// de joueur ni de session : rien ne relie deux rapports, sauf leur contenu.
// Pur (réseau, jeton et stockage fournis) : tests/rapport-envoi.test.js.

export const RELAY_URL = 'https://esme-rapports.milan-eliayan.workers.dev/rapport';
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGt-23DlEfd0wpyY';   // widget « ESME-SIMU-2 rapports » (Managed depuis le 15/12/2026), domaine milan2505.github.io
export const TURNSTILE_TEST_KEY = '1x00000000000000000000AA';   // clé de test officielle de Turnstile : toujours acceptée
export const PUBLIC_HOST = 'milan2505.github.io';
export const MAX_BODY_BYTES = 60_000;        // le relais refuse au-delà de 64 Ko (relais/src/rapport.js TAILLE_MAX)
export const QUEUE_KEY = 'esme-rapports-attente';
export const QUEUE_MAX = 3;
export const QUEUE_DAYS = 7;
const SEND_TIMEOUT = 20_000;                 // ms

// Envoi au relais permis ? Navigateur piloté hors du mode test (bancs de tools/) : jamais ; mode test : seulement avec
// ?envoiRapport=1 (tests/e2e/rapport-relais.spec.js, relais simulé) ; sinon sur le site publié seulement (ailleurs, le
// relais refuse l'origine : le rapport serait gardé et renvoyé pour rien pendant QUEUE_DAYS jours).
export function relayAllowed({ hostname, testMode, automated, envoiRapport }) {
    if (automated) return false;
    return testMode ? envoiRapport === '1' : hostname === PUBLIC_HOST;
}

// Message d'erreur affiché au joueur (boîte #chargement-erreur de l'écran de chargement, index.html), '' s'il n'y en a pas
export function displayedError(doc) {
    const screen = doc?.getElementById?.('chargement');
    const box = doc?.getElementById?.('chargement-erreur');
    if (!screen || screen.hidden || !box || box.hidden) return '';
    return String(doc.getElementById('chargement-erreur-texte')?.textContent ?? '').trim();
}

// Clé de site : celle du widget sur le site publié, clé de test ailleurs (localhost, mode test : domaine non autorisé)
export function siteKeyFor(hostname, testMode) {
    return hostname === PUBLIC_HOST && !testMode ? TURNSTILE_SITE_KEY : TURNSTILE_TEST_KEY;
}

const bytes = (text) => new TextEncoder().encode(text).length;

// Pseudo d'un autre joueur dans les événements « coup-refuse » du journal (js/sim/Combat.js : `${name} : ${reason} (n)`)
function scrubJournal(text) {
    return String(text).replace(/(coup-refuse : )[^\n]*?( : )/g, '$1…$2');
}

// Rapport envoyé : celui du fichier, sans images ni journal des envois MQTT, listes et journal à la taille que garde le
// relais ; extra : { origine, message, appareil } (champs facultatifs reconnus par le relais). Ne modifie pas `report`.
export function relayReport(report, { origine, message, appareil } = {}) {
    const out = { ...report };
    delete out.instantanes;
    delete out.envoyes;
    if (typeof out.journal === 'string') out.journal = scrubJournal(out.journal).slice(0, 12_000);
    if (Array.isArray(out.anomalies)) out.anomalies = out.anomalies.slice(0, 50);
    if (Array.isArray(out.erreurs)) out.erreurs = out.erreurs.slice(-20);
    if (Array.isArray(out.aCoups)) out.aCoups = out.aCoups.slice(-40);
    if (origine) out.origine = String(origine).slice(0, 30);
    if (appareil) out.appareil = String(appareil).slice(0, 40);
    if (typeof message === 'string' && message.trim()) out.message = message.trim().slice(0, 500);
    return out;
}

const without = (object, key) => {
    if (!object || typeof object !== 'object') return object;
    const copy = { ...object };
    delete copy[key];
    return copy;
};

// Réductions successives tant que le corps dépasse MAX_BODY_BYTES (rapport rare : journal très long, anomalies en masse)
const SHRINK = [
    (r) => { delete r.aCoups; },
    (r) => { delete r.reseau; },
    (r) => { if (Array.isArray(r.erreurs)) r.erreurs = r.erreurs.map((e) => without(e, 'pile')); },
    (r) => { if (typeof r.journal === 'string') r.journal = r.journal.slice(0, 4000); },
    (r) => { if (r.reglages) delete r.reglages.valeurs; },
    (r) => { if (Array.isArray(r.anomalies)) r.anomalies = r.anomalies.slice(0, 20).map((a) => without(a, 'valeurs')); },
    (r) => { delete r.journal; delete r.erreurs; delete r.poste; },
];

// Corps JSON du POST, MAX_BODY_BYTES au plus
export function relayBody(report, extra = {}) {
    const r = structuredClone(relayReport(report, extra));
    let text = JSON.stringify(r);
    for (const step of SHRINK) {
        if (bytes(text) <= MAX_BODY_BYTES) return text;
        step(r);
        text = JSON.stringify(r);
    }
    if (bytes(text) <= MAX_BODY_BYTES) return text;
    const { version, versionDate, date, carte, origine, appareil, message, resume } = r;
    return JSON.stringify({ version, versionDate, date, carte, origine, appareil, message, resume });
}

// File des rapports pas encore partis : [{ id, le, body }] dans localStorage (storage fourni ; absent ou plein : rien
// n'est gardé, sans erreur)
export class ReportQueue {
    constructor(storage, { now = Date.now, key = QUEUE_KEY, max = QUEUE_MAX, days = QUEUE_DAYS } = {}) {
        this.storage = storage;
        this.now = now;
        this.key = key;
        this.max = max;
        this.maxAge = days * 24 * 3600 * 1000;
        this.counter = 0;
    }

    items() {
        let list;
        try { list = JSON.parse(this.storage?.getItem(this.key) ?? '[]'); } catch { return []; }
        if (!Array.isArray(list)) return [];
        const limit = this.now() - this.maxAge;
        return list.filter((x) => x && typeof x.body === 'string' && typeof x.id === 'string' && Date.parse(x.le) >= limit);
    }

    get size() { return this.items().length; }

    _write(list) {
        try {
            if (list.length) this.storage.setItem(this.key, JSON.stringify(list));
            else this.storage.removeItem(this.key);
            return true;
        } catch {
            return false;
        }
    }

    // Vrai si le rapport est gardé (le plus ancien retiré au-delà de max)
    add(body) {
        if (!this.storage || typeof body !== 'string' || bytes(body) > MAX_BODY_BYTES) return false;
        const at = this.now();
        const list = [...this.items(), { id: `${at}-${++this.counter}`, le: new Date(at).toISOString(), body }].slice(-this.max);
        return this._write(list);
    }

    remove(id) {
        if (!this.storage) return;
        this._write(this.items().filter((x) => x.id !== id));
    }
}

// États d'un envoi : gardés dans la file (passagers) ou non
const TEMPORARY = new Set(['hors-ligne', 'verification', 'trop', 'indisponible']);

export class RelaySender {
    // fetch, token() (jeton Turnstile neuf, erreur { code: 'chargement' | 'verification' }), queue (ReportQueue),
    // online() (navigator.onLine), onSent(résultat) : rapport de la file parti
    // onVerification(résultat) : vérification anti-robot ratée (détail : codes Turnstile) -> journal
    constructor({ fetch, token, queue, online = () => true, url = RELAY_URL, timeoutMs = SEND_TIMEOUT, onSent = null, onVerification = null }) {
        Object.assign(this, { fetch, token, queue, online, url, timeoutMs, onSent, onVerification });
        this.flushing = false;
        this.log = [];               // [{ etat, issue?, motif?, file? }] (tests)
    }

    // Un essai : { etat: 'envoye', issue, regroupe } | { etat: 'hors-ligne' | 'verification' | 'trop' | 'indisponible' |
    // 'refuse', motif }
    // options.conteneur : élément où rendre la case de Turnstile (bouton du joueur) ; sans : en bas à droite (file)
    async post(body, options = {}) {
        if (!this.online()) return { etat: 'hors-ligne' };
        let jeton;
        try {
            jeton = await this.token(options);
        } catch (error) {
            const result = { etat: 'verification', motif: error?.code ?? 'verification',
                detail: String(error?.detail ?? error?.message ?? 'inconnu').slice(0, 120) };
            try { this.onVerification?.(result); } catch { /* (journal : jamais bloquant) */ }
            return result;
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
        let response;
        try {
            response = await this.fetch(this.url, { method: 'POST', body, credentials: 'omit', cache: 'no-store', mode: 'cors',
                headers: { 'Content-Type': 'application/json', 'X-Turnstile-Jeton': jeton }, signal: controller?.signal });
        } catch {
            return { etat: 'hors-ligne' };
        } finally {
            clearTimeout(timer);
        }
        const data = await response.json().catch(() => ({}));
        if (response.status === 202 || response.ok) return { etat: 'envoye', issue: Number(data.issue) || null, regroupe: Boolean(data.regroupe) };
        const motif = typeof data.erreur === 'string' ? data.erreur.slice(0, 40) : `http-${response.status}`;
        if (response.status === 429) return { etat: 'trop', motif };
        if (response.status >= 500) return { etat: 'indisponible', motif };
        return { etat: 'refuse', motif };
    }

    // Envoi du bouton : passager -> gardé dans la file (résultat.garde)
    async send(body, options = {}) {
        const result = await this.post(body, options);
        if (TEMPORARY.has(result.etat)) result.garde = this.queue.add(body);
        this.log.push({ ...result });
        return result;
    }

    // Renvoi de la file, du plus ancien au plus récent, un jeton chacun ; arrêté au premier échec passager ; refusés
    // retirés (inutile de réessayer). Rend le nombre de rapports partis.
    async flush() {
        if (this.flushing || !this.online()) return 0;
        const items = this.queue.items();
        if (!items.length) return 0;
        this.flushing = true;
        let sent = 0;
        try {
            for (const item of items) {
                const result = await this.post(item.body);
                this.log.push({ ...result, file: true });
                if (TEMPORARY.has(result.etat)) break;
                this.queue.remove(item.id);
                if (result.etat === 'envoye') {
                    sent++;
                    this.onSent?.(result);
                }
            }
        } finally {
            this.flushing = false;
        }
        return sent;
    }
}

// Messages au joueur (demande de Milan du 15/12/2026) : en phrases simples, sans technique, chacun dit ce qui s'est
// passé, si le rapport est perdu ou non, et ce que le joueur doit faire (souvent : rien).
// fichier : vrai si le rapport a aussi été enregistré dans un fichier (panneau P), faux sinon (boîte d'erreur du
// chargement : envoi seul). Numéro : celui de l'issue créée chez les développeurs.
const numero = (result) => (result.issue ? ` (n° ${result.issue})` : '');
function sansEnvoi(fichier) {
    return fichier
        ? 'Le rapport est enregistré dans votre dossier Téléchargements : vous pouvez l\'envoyer vous-même aux développeurs.'
        : 'Vous pouvez réessayer avec le bouton « Envoyer le rapport ».';
}
export function relayMessage(result, { fichier = false } = {}) {
    // Rapport à garder mais impossible à mettre de côté (stockage du navigateur absent ou plein) : il ne partira pas
    // tout seul, il faut le dire
    const pasGarde = `Il n'a pas pu être gardé sur cet appareil et ne partira donc pas tout seul. ${sansEnvoi(fichier)}`;
    // cause, puis la suite si le rapport est bien gardé
    const garde = (cause, suite) => (result.garde === false ? `${cause} ${pasGarde}` : `${cause} ${suite}`);
    switch (result.etat) {
    case 'envoye': return `Rapport envoyé, merci !${numero(result)}`;
    case 'hors-ligne': return garde('Pas de connexion internet.', 'Votre rapport est gardé sur cet appareil et partira tout seul quand la connexion reviendra. Rien à faire.');
    case 'verification': return garde(`La vérification anti-robot de Cloudflare n'a pas abouti (${result.detail ?? 'réseau ou bloqueur de publicités'}).`, 'Votre rapport est gardé sur cet appareil et repartira tout seul au prochain lancement du jeu. Rien à faire.');
    case 'trop': return result.motif === 'trop-de-rapports'
        ? garde('Trop de rapports envoyés d\'affilée.', 'Votre rapport est gardé sur cet appareil et repartira tout seul dans une minute. Rien à faire.')
        : garde('Les développeurs ont reçu trop de rapports aujourd\'hui.', 'Votre rapport est gardé sur cet appareil et repartira tout seul au prochain lancement du jeu. Rien à faire.');
    case 'indisponible': return garde('Le service des rapports ne répond pas pour le moment.', 'Votre rapport est gardé sur cet appareil et repartira tout seul au prochain lancement du jeu. Rien à faire.');
    case 'refuse': return `Le service des rapports a refusé ce rapport (${result.motif}) : il ne sera pas renvoyé. ${sansEnvoi(fichier)}`;
    case 'en-file': return result.garde
        ? 'Un autre rapport est en train de partir. Le vôtre attend son tour et partira tout seul dans quelques secondes. Rien à faire.'
        : `Un autre rapport est en train de partir. ${pasGarde}`;
    case 'desactive': return 'Envoi coupé dans ce navigateur piloté par un programme : le rapport est seulement enregistré dans un fichier.';
    default: return `L'envoi du rapport a échoué${result.detail ? ` (${result.detail})` : ''}. ${sansEnvoi(fichier)}`;
    }
}

// Rapport gardé plus tôt, parti tout seul (renvoi de la file)
export function relayQueueSentMessage(result) {
    return `Un rapport qui n'avait pas pu partir plus tôt vient d'être envoyé${numero(result)}. Rien à faire.`;
}

// À côté du bouton du panneau P : rapports gardés qui attendent de partir ('' : aucun)
export function relayPendingText(count) {
    if (!count) return '';
    return count === 1 ? '1 rapport en attente d\'envoi' : `${count} rapports en attente d'envoi`;
}
