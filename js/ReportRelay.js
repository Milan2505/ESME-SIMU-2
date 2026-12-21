// Envoi du rapport au relais des rapports (épique « Rapports vers les issues GitHub », 13/12/2026), depuis le panneau P
// ou depuis la boîte d'erreur de l'écran de chargement (bouton « Envoyer le rapport », origine « erreur »).
// « Envoyer le rapport » du panneau P envoie le rapport, sans les images, au Worker Cloudflare esme-rapports (relais/), qui
// en fait une issue du dépôt privé des rapports (ou un commentaire sur l'issue de même signature), puis enregistre le
// fichier complet (images comprises) **après** la réponse du relais (US-172, décision de Milan du 21/12/2026 : sur iOS, une
// demande de téléchargement en attente fait annuler les requêtes, bogue WebKit 220621 ; sur iOS, fichier sur un bouton
// séparé « Enregistrer le fichier »). Un jeton Turnstile neuf par envoi (js/Turnstile.js, script demandé à l'ouverture
// du panneau P). Hors ligne, vérification ratée, relais indisponible ou trop de rapports : rapport gardé dans une file
// bornée (localStorage, QUEUE_MAX rapports, QUEUE_DAYS jours ; un seul par session de jeu : le plus récent), renvoyé au
// prochain passage au menu principal ou au lancement suivant une fois le menu atteint, jamais en vol (flushAllowed).
// Chaque vérification ratée est notée dans le rapport gardé (champ « envoi » : cause, durée, contexte), la durée
// jusqu'au jeton dans le rapport envoyé.
// Rien d'ajouté au contenu du fichier : origine (« panneau-p » ou « erreur »), classe d'appareil (« ordinateur »…) et message d'erreur
// affiché, s'il y en a un, champ « envoi » (durée jusqu'au jeton, vérifications ratées) ; pseudos des autres joueurs
// retirés du journal (événements « coup-refuse »). Ni identifiant de joueur ni de session dans le rapport : rien ne
// relie deux rapports, sauf leur contenu (la session de jeu n'est notée que dans la file, sur l'appareil).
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
export const ENVOI_RESERVE = 1500;           // octets gardés sous MAX_BODY_BYTES pour le champ « envoi » (échecs notés)
export const ENVOI_ECHECS_MAX = 5;           // échecs de vérification gardés dans le rapport (les plus récents)
const SEND_TIMEOUT = 20_000;                 // ms

// Quand demander le script de Turnstile, quand renvoyer la file (US-172, décision de Milan du 21/12/2026) ; phase :
// S.gamePhase() (js/sim/FreezeRecorder.js). Script : à l'ouverture du panneau P, hors chargement et hors vol (menu,
// choix de la carte, de l'aérodrome, hangar), jamais quand l'envoi n'est pas permis. File : au menu principal seulement
// (passage au menu, lancement une fois le menu atteint, retour du réseau au menu), jamais en vol.
const PRELOAD_PHASES = new Set(['menu', 'carte', 'aerodrome', 'hangar']);
export function preloadAllowed({ relayEnabled, phase }) {
    return Boolean(relayEnabled) && PRELOAD_PHASES.has(phase);
}
export function flushAllowed({ relayEnabled, phase }) {
    return Boolean(relayEnabled) && phase === 'menu';
}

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

// Corps JSON du POST, MAX_BODY_BYTES - ENVOI_RESERVE au plus (place gardée pour le champ « envoi », withEnvoi)
const BODY_TARGET = MAX_BODY_BYTES - ENVOI_RESERVE;
export function relayBody(report, extra = {}) {
    const r = structuredClone(relayReport(report, extra));
    let text = JSON.stringify(r);
    for (const step of SHRINK) {
        if (bytes(text) <= BODY_TARGET) return text;
        step(r);
        text = JSON.stringify(r);
    }
    if (bytes(text) <= BODY_TARGET) return text;
    const { version, versionDate, date, carte, origine, appareil, message, resume } = r;
    return JSON.stringify({ version, versionDate, date, carte, origine, appareil, message, resume });
}

// Champ « envoi » du corps (JSON) : patch(ancien) -> nouveau ; corps rendu tel quel s'il n'est pas un objet JSON ou si le
// résultat dépasserait MAX_BODY_BYTES (rien de perdu : seulement la note de l'envoi)
export function withEnvoi(body, patch) {
    let r;
    try { r = JSON.parse(body); } catch { return body; }
    if (!r || typeof r !== 'object' || Array.isArray(r)) return body;
    r.envoi = patch(r.envoi && typeof r.envoi === 'object' ? r.envoi : {});
    const text = JSON.stringify(r);
    return bytes(text) <= MAX_BODY_BYTES ? text : body;
}
// Vérifications ratées déjà notées dans un corps
export function envoiFailures(body) {
    try {
        const list = JSON.parse(body)?.envoi?.echecs;
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}
// Corps avec une vérification ratée de plus (les ENVOI_ECHECS_MAX plus récentes)
export function withFailure(body, failure) {
    return failure ? withEnvoi(body, (e) => ({ ...e, echecs: [...(Array.isArray(e.echecs) ? e.echecs : []), failure].slice(-ENVOI_ECHECS_MAX) })) : body;
}

// File des rapports pas encore partis : [{ id, le, body, session? }] dans localStorage (storage fourni ; absent ou plein :
// rien n'est gardé, sans erreur). session : session de jeu (une par chargement de la page, jamais envoyée) : un seul
// rapport par session, le plus récent (US-172 : deux appuis ratés laissaient deux rapports presque identiques, issues
// #5 et #6). lastDropped : rapports d'autres sessions retirés par le dernier add() parce que la file était pleine.
export class ReportQueue {
    constructor(storage, { now = Date.now, key = QUEUE_KEY, max = QUEUE_MAX, days = QUEUE_DAYS } = {}) {
        this.storage = storage;
        this.now = now;
        this.key = key;
        this.max = max;
        this.maxAge = days * 24 * 3600 * 1000;
        this.counter = 0;
        this.lastDropped = 0;
        this.lastId = null;     // identifiant du dernier rapport gardé par add()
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

    // Vrai si le rapport est gardé : celui de la même session remplacé, le plus ancien retiré au-delà de max (lastDropped)
    add(body, { session = null } = {}) {
        this.lastDropped = 0;
        this.lastId = null;
        if (!this.storage || typeof body !== 'string' || bytes(body) > MAX_BODY_BYTES) return false;
        const at = this.now();
        const id = `${at}-${++this.counter}`;
        const list = [...this.items().filter((x) => !session || x.session !== session),
            { id, le: new Date(at).toISOString(), body, ...(session ? { session } : {}) }];
        const dropped = Math.max(0, list.length - this.max);
        const ok = this._write(list.slice(-this.max));
        if (ok) {
            this.lastDropped = dropped;
            this.lastId = id;
        }
        return ok;
    }

    // Corps d'un rapport gardé remplacé (vérification ratée notée au renvoi de la file)
    update(id, body) {
        if (!this.storage || typeof body !== 'string' || bytes(body) > MAX_BODY_BYTES) return;
        this._write(this.items().map((x) => (x.id === id ? { ...x, body } : x)));
    }

    remove(id) {
        if (!this.storage) return;
        this._write(this.items().filter((x) => x.id !== id));
    }
}

// États d'un envoi : gardés dans la file (passagers) ou non
const TEMPORARY = new Set(['hors-ligne', 'verification', 'trop', 'indisponible']);

export class RelaySender {
    // fetch, token() (jeton Turnstile neuf, erreur { code: 'chargement' | 'verification', cause, ms, essaisScript, codes }),
    // queue (ReportQueue), online() (navigator.onLine), onSent(résultat) : rapport de la file parti
    // onVerification(résultat) : vérification anti-robot ratée (résultat.verification : cause, durée, contexte) -> journal
    // onToken({ jetonMs, essai }) : jeton obtenu -> journal ; context() : contexte noté avec chaque vérification ratée
    // (phase, enLigne, reseau, ecranAccueil, telechargement : js/sim/Diagnostic.js) ; session : session de jeu (file)
    constructor({ fetch, token, queue, online = () => true, url = RELAY_URL, timeoutMs = SEND_TIMEOUT, onSent = null, onVerification = null,
        onToken = null, onPostFailure = null, context = () => ({}), now = () => Date.now(), session = null }) {
        Object.assign(this, { fetch, token, queue, online, url, timeoutMs, onSent, onVerification, onToken, onPostFailure, context, now, session });
        this.flushing = false;
        this.log = [];               // [{ etat, issue?, motif?, file? }] (tests)
    }

    // Un essai : { etat: 'envoye', issue, regroupe } | { etat: 'hors-ligne' | 'verification' | 'trop' | 'indisponible' |
    // 'refuse', motif } ; vérification ratée : verification = { cause, ms, essai, essaisScript?, codes?, le, ...contexte }
    // options.conteneur : élément où rendre la case de Turnstile (bouton du joueur) ; sans : en bas à droite (file)
    async post(body, options = {}) {
        if (!this.online()) return { etat: 'hors-ligne' };
        const essai = envoiFailures(body).length + 1;   // (essais de ce rapport : bouton, puis renvois de la file)
        const t0 = this.now();
        let jeton;
        try {
            jeton = await this.token(options);
        } catch (error) {
            let context = {};
            try { context = this.context() ?? {}; } catch { /* (contexte : jamais bloquant) */ }
            const verification = { cause: String(error?.cause ?? error?.code ?? 'inconnue').slice(0, 30),
                ms: Math.round(Number.isFinite(error?.ms) ? error.ms : this.now() - t0), essai,
                ...(error?.essaisScript ? { essaisScript: error.essaisScript } : {}),
                ...(Array.isArray(error?.codes) && error.codes.length ? { codes: error.codes.slice(0, 4).map((c) => String(c).slice(0, 12)) } : {}),
                le: new Date().toISOString(), ...context };
            const result = { etat: 'verification', motif: error?.code ?? 'verification',
                detail: String(error?.detail ?? error?.message ?? 'inconnu').slice(0, 120), verification };
            try { this.onVerification?.(result); } catch { /* (journal : jamais bloquant) */ }
            return result;
        }
        return this.postWith(body, jeton, { jetonMs: Math.round(this.now() - t0), essai });
    }

    // POST au relais avec un jeton déjà obtenu (tardif : arrivé après l'échec « sans-jeton » du même appui)
    async postWith(body, jeton, { jetonMs, essai, tardif = false }) {
        try { this.onToken?.({ jetonMs, essai, ...(tardif ? { tardif } : {}) }); } catch { /* (journal : jamais bloquant) */ }
        const sent = withEnvoi(body, (e) => ({ ...e, jetonMs, essai }));
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
        let response;
        const t1 = this.now();
        try {
            response = await this.fetch(this.url, { method: 'POST', body: sent, credentials: 'omit', cache: 'no-store', mode: 'cors',
                headers: { 'Content-Type': 'application/json', 'X-Turnstile-Jeton': jeton }, signal: controller?.signal });
        } catch (error) {
            // POST qui n'a pas abouti avec un jeton en main (US-172 : requête annulée par iOS, délai, CORS) : noté au journal
            // avec son nom d'erreur et sa durée ; jusque-là, rien ne le distinguait d'un appareil hors ligne
            const post = { erreur: String(error?.name ?? 'Error').slice(0, 30), ms: Math.round(this.now() - t1), ...(tardif ? { tardif } : {}) };
            try { this.onPostFailure?.(post); } catch { /* (journal : jamais bloquant) */ }
            return { etat: 'hors-ligne', post };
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

    // Rapport mis de côté sans essai (autre envoi en cours) : résultat 'en-file' (garde, retire)
    keep(body) {
        const garde = this.queue.add(body, { session: this.session });
        return { etat: 'en-file', garde, retire: garde ? this.queue.lastDropped : 0 };
    }

    // Envoi du bouton : passager -> gardé dans la file (résultat.garde ; vérification ratée notée dans le rapport gardé ;
    // résultat.retire : rapports plus anciens retirés de la file pleine, signalés au joueur)
    // Jeton tardif (js/Turnstile.js, onLate : défi résolu après le délai) : le rapport de cet appui, gardé dans la file,
    // part avec lui tout de suite au lieu d'attendre le prochain passage au menu (US-172 : à 20 h le 20/12/2026, défi
    // résolu, jeton jeté, aucune requête au relais) ; rien si le renvoi de la file est en cours (il partira avec son
    // propre jeton) ou si le rapport n'est plus dans la file.
    async send(body, options = {}) {
        const late = { t0: this.now(), essai: envoiFailures(body).length + 1, ready: false, jeton: null, id: null, body: null };
        const onLate = (jeton) => {
            late.jeton = jeton;
            if (late.ready) this.sendLate(late);
        };
        const result = await this.post(body, { ...options, onLate });
        if (TEMPORARY.has(result.etat)) {
            const kept = withFailure(body, result.verification);
            result.garde = this.queue.add(kept, { session: this.session });
            result.retire = result.garde ? this.queue.lastDropped : 0;
            Object.assign(late, result.garde ? { id: this.queue.lastId } : { body: kept });
        }
        this.log.push({ ...result });
        late.ready = true;
        if (late.jeton) this.sendLate(late);
        return result;
    }

    async sendLate(late) {
        if (late.done || (!late.id && !late.body)) return;
        late.done = true;
        const item = late.id ? this.queue.items().find((x) => x.id === late.id) : null;
        const body = late.id ? item?.body : late.body;
        if (!body || this.flushing) return;
        this.flushing = true;
        try {
            const result = await this.postWith(body, late.jeton, { jetonMs: Math.round(this.now() - late.t0), essai: late.essai, tardif: true });
            this.log.push({ ...result, tardif: true });
            if (late.id && !TEMPORARY.has(result.etat)) this.queue.remove(late.id);
            if (result.etat === 'envoye') this.onSent?.({ ...result, tardif: true });
        } catch { /* (envoi tardif : le rapport reste dans la file) */ } finally {
            this.flushing = false;
        }
    }

    // Renvoi de la file, du plus ancien au plus récent, un jeton chacun ; arrêté au premier échec passager (vérification
    // ratée notée dans le rapport gardé) ; refusés retirés (inutile de réessayer). Rend le nombre de rapports partis.
    // Quand : décidé par l'appelant (flushAllowed : au menu principal seulement)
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
                if (TEMPORARY.has(result.etat)) {
                    if (result.verification) this.queue.update(item.id, withFailure(item.body, result.verification));
                    break;
                }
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

// Messages au joueur (demande de Milan du 15/12/2026) : en phrases simples, au « vous », sans technique, chacun dit ce qui
// s'est passé, si le rapport est perdu ou non, et ce que le joueur doit faire (souvent : rien). US-172 (21/12/2026,
// textes à valider par Milan : carte US-172 de docs/backlog.md) : un rapport qui n'est pas parti le dit en tête
// (« Votre rapport n'est pas encore parti »), dit qu'il est gardé sur l'appareil et quand il partira (prochain passage au
// menu principal ou prochain lancement du jeu : la file n'est jamais renvoyée en vol) ; aucun détail technique (cause
// exacte : journal et champ « envoi » du rapport).
// fichier : true si le rapport est enregistré dans un fichier après l'envoi (panneau P, ordinateur et Android), 'bouton'
// s'il peut l'être par « Enregistrer le fichier » (panneau P sur iOS), false sinon (boîte d'erreur du chargement : envoi
// seul). Numéro : celui de l'issue créée chez les développeurs.
const numero = (result) => (result.issue ? ` (n° ${result.issue})` : '');
function sansEnvoi(fichier) {
    if (fichier === 'bouton') return 'Vous pouvez l\'enregistrer avec le bouton « Enregistrer le fichier » et l\'envoyer vous-même aux développeurs.';
    return fichier
        ? 'Le rapport est enregistré dans votre dossier Téléchargements : vous pouvez l\'envoyer vous-même aux développeurs.'
        : 'Vous pouvez réessayer avec le bouton « Envoyer le rapport ».';
}
export const RELAY_LATER = 'Il est gardé sur cet appareil et partira tout seul au prochain passage au menu principal ou au prochain lancement du jeu.';
const CAUSES = {
    'hors-ligne': () => 'pas de connexion internet',
    verification: () => 'la vérification anti-robot n\'a pas abouti',
    trop: (result) => (result.motif === 'trop-de-rapports' ? 'trop de rapports ont été envoyés d\'affilée'
        : 'les développeurs ont reçu trop de rapports aujourd\'hui'),
    indisponible: () => 'le service des rapports ne répond pas pour le moment',
};
// Rapports plus anciens retirés de la file pleine pour faire de la place (ils ne partiront pas)
function retires(result) {
    if (!result.retire) return '';
    return result.retire === 1
        ? ' Pour lui faire de la place, le plus ancien des rapports en attente a été retiré : celui-là ne partira pas.'
        : ` Pour lui faire de la place, les ${result.retire} plus anciens rapports en attente ont été retirés : ceux-là ne partiront pas.`;
}
export function relayMessage(result, { fichier = false } = {}) {
    // Rapport à garder mais impossible à mettre de côté (stockage du navigateur absent ou plein) : il ne partira pas
    // tout seul, il faut le dire
    const pasGarde = `Il n'a pas pu être gardé sur cet appareil et ne partira donc pas tout seul. ${sansEnvoi(fichier)}`;
    const cause = CAUSES[result.etat];
    if (cause) {
        return result.garde === false
            ? `Votre rapport n'est pas parti : ${cause(result)}. ${pasGarde}`
            : `Votre rapport n'est pas encore parti : ${cause(result)}. ${RELAY_LATER} Rien à faire.${retires(result)}`;
    }
    switch (result.etat) {
    case 'envoye': return `Rapport envoyé, merci !${numero(result)}`;
    case 'refuse': return `Votre rapport n'est pas parti : le service des rapports l'a refusé, il ne sera pas renvoyé. ${sansEnvoi(fichier)}`;
    case 'en-file': return result.garde
        ? 'Votre rapport n\'est pas encore parti : un autre rapport est en train de partir. Le vôtre est gardé sur cet appareil et partira tout seul '
            + `juste après si vous êtes au menu principal, sinon au prochain passage au menu principal ou au prochain lancement du jeu. Rien à faire.${retires(result)}`
        : `Votre rapport n'est pas parti : un autre rapport est en train de partir. ${pasGarde}`;
    case 'desactive': return 'Envoi coupé dans ce navigateur piloté par un programme : le rapport est seulement enregistré dans un fichier.';
    default: return `Votre rapport n'est pas parti : une erreur imprévue l'en a empêché. ${sansEnvoi(fichier)}`;
    }
}

// Texte du bouton « Envoyer le rapport » du panneau P après un envoi : coche seulement pour un rapport parti (US-172)
export function relayButtonText(result) {
    if (result.etat === 'envoye') return `Rapport envoyé ✓${numero(result)}`;
    return result.garde ? 'Rapport pas encore parti (gardé)' : 'Rapport non envoyé';
}

// Ligne du journal pour une vérification ratée (événement « rapport-verification », 160 caractères au plus dans
// Journal.js : forme courte, le détail complet est dans le champ « envoi » du rapport gardé) : motif et cause, durée
// depuis la demande, essai de ce rapport, essais du script, étape du jeu, réseau, écran d'accueil, téléchargement, codes
// de Turnstile (US-172 : ces relevés auraient tranché l'enquête tout de suite)
export function verificationJournal(result) {
    const v = result.verification ?? {};
    const ouiNon = (x) => (x === true ? 'oui' : x === false ? 'non' : '?');
    return [
        `${result.motif ?? 'verification'} ${v.cause ?? '?'}`, `${v.ms ?? '?'} ms`, `essai ${v.essai ?? '?'}`,
        ...(v.essaisScript ? [`script ×${v.essaisScript}`] : []),
        `étape ${v.phase ?? '?'}`, `en ligne ${ouiNon(v.enLigne)}`, `réseau ${v.reseau ?? 'inconnu'}`, `accueil ${ouiNon(v.ecranAccueil)}`,
        `téléchargement ${v.telechargement ? 'en cours' : 'non'}${Number.isFinite(v.telechargementMs) ? ` (il y a ${v.telechargementMs} ms)` : ''}`,
        ...(v.codes?.length ? [`codes ${v.codes.join(' ')}`] : []),
    ].join(', ');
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
