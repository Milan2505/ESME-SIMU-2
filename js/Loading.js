import { ImageLoader, NoColorSpace, Texture } from 'three';
import { frameBudget } from './FrameBudget.js';
import { memoryLimited } from './Device.js';
import { lastNetActivity, summary as netSummary } from './Net.js';

// Écran de chargement à l'entrée d'une partie (Vol libre, Multijoueur, Initiation).
// Les fichiers (avion, aérodromes, terrain, décor, sons...) commencent à se charger dès l'ouverture de la page, pendant
// le menu principal. Chaque élément nécessaire au vol est inscrit ici (track) avec la promesse de sa fin ; la barre de
// progression ne compte que ce qui est vraiment chargé et prêt. L'écran ne se ferme qu'une fois tout prêt, les shaders
// compilés et quelques images déjà dessinées derrière lui (préchauffage, voir simulator.js) : la première image visible
// du vol est fluide. La partie s'ouvre alors d'elle-même (le son est débloqué par les clics du menu).
// Un élément en échec (réseau) se relance de lui-même (LOT_ATTEMPTS essais en tout, délai croissant LOT_DELAYS ; chaque
// fichier a déjà ses propres essais, voir Net.js), puis affiche un message qui dit quel fichier manque et « Réessayer »
// (qui relance seulement ce qui a échoué) ; un élément qui ne progresse plus pendant STALL_SECONDS, sans aucun octet reçu
// du réseau entre-temps, est traité comme un échec : jamais d'attente sans fin, mais un gros fichier lent qui arrive
// n'est pas pris pour un blocage (avant le 02/12/2026 : 45 s sans avancement de l'élément suffisaient, un fichier de
// 7 Mo en 4G partagé avec dix autres déclenchait le message).

// Étapes affichées, dans l'ordre (libellé de l'étape en cours : la première pas encore finie) ; nom court de la liste
const SHORT = { avion: 'Avion', aerodromes: 'Aérodromes', terrain: 'Terrain', decor: 'Décor', ciel: 'Ciel et nuages',
    sons: 'Sons', instruments: 'Instruments', shaders: 'Shaders', prechauffage: 'Préchauffage' };
const STEPS = {
    avion:        "Chargement de l'avion",
    aerodromes:   'Chargement des aérodromes',
    terrain:      'Chargement du terrain',
    decor:        'Chargement du décor (forêts, villages)',
    ciel:         'Chargement du ciel et des nuages',
    sons:         'Chargement des sons',
    instruments:  'Préparation des instruments',
    shaders:      'Compilation des shaders',
    prechauffage: "Préchauffage de l'image",
};
const STALL_SECONDS = 45;
export const LOT_ATTEMPTS = 3;
export const LOT_DELAYS = [1500, 4000];   // ms avant le 2e, puis le 3e essai d'un élément
let onLotEvent = null;   // (journal : voir setLoadingJournal)
export function setLoadingJournal(callback) { onLotEvent = callback; }

const items = [];        // { step, name, weight, fraction, state: 'loading' | 'done' | 'failed', error, retry, since }
const listeners = new Set();

function notify() {
    for (const listener of listeners) listener();
}

// Inscrit un élément. work : promesse, ou fonction qui la rend (refaite par « Réessayer » si elle échoue).
// retry : autre fonction à appeler pour réessayer (par défaut work, si c'est une fonction). Rend la promesse de work
function track(step, name, work, { weight = 1, retry } = {}) {
    const item = { step, name, weight, fraction: 0, state: 'loading', error: null, since: performance.now(), attempts: 1 };
    item.retry = retry ?? (typeof work === 'function' ? work : null);
    items.push(item);
    notify();
    const promise = watch(item, typeof work === 'function' ? work() : work);
    promise.item = item;   // (pour progress)
    return promise;
}

function watch(item, promise) {
    item.skipped = false;   // (nouvel essai : compte de nouveau)
    item.state = 'loading';
    item.error = null;
    item.since = performance.now();
    return Promise.resolve(promise).then((value) => {
        item.state = 'done';
        item.fraction = 1;
        notify();
        return value;
    }, (error) => {
        // Nouvel essai automatique tant qu'il en reste (élément qui sait se refaire) : l'écran n'affiche rien
        if (item.retry && item.attempts < LOT_ATTEMPTS && !item.manual) {
            const delay = LOT_DELAYS[item.attempts - 1] ?? LOT_DELAYS.at(-1);
            item.attempts++;
            item.since = performance.now() + delay;
            onLotEvent?.('lot-essai', { name: item.name, attempt: item.attempts, error: describeError(error) });
            setTimeout(() => watch(item, item.retry()).catch(() => {}), delay);
            throw error;
        }
        item.state = 'failed';
        item.error = error;
        onLotEvent?.('lot-echec', { name: item.name, attempts: item.attempts, error: describeError(error) });
        console.error(`Chargement : ${item.name}`, error);
        notify();
        throw error;
    });
}

// Fichier en cause d'un échec (Net.js : adresse, code HTTP, essais), sinon le message
function describeError(error) {
    if (!error?.url) return String(error?.message ?? error ?? '').slice(0, 160);
    const details = [error.status > 0 ? `HTTP ${error.status}` : null, `${error.attempts ?? 1} essais`].filter(Boolean).join(', ');
    return `${error.url} (${details})`;
}

// Avancement partiel d'un élément long (0 -> 1) : la barre avance pendant qu'il se construit ; sub : sous-étape en cours
// (US-173 : « générateur d'arbres », « maisons »… ; dite par le message de blocage, au journal et dans le rapport)
function progress(item, fraction, sub = null) {
    item.fraction = Math.max(item.fraction, Math.min(1, fraction));
    if (sub) item.sub = sub;
    item.since = performance.now();
    notify();
}

// Élément et sa sous-étape, pour le joueur et le rapport : « Forêts et villages (arbres générés) » ->
// « décor : générateur d'arbres, 30 % »
function describeItem(item) {
    const where = item.sub ? `${(SHORT[item.step] ?? item.step).toLowerCase()} : ${item.sub}` : null;
    return { name: item.name, step: item.step, sub: where, fraction: Math.round((item.fraction ?? 0) * 100) / 100,
        state: item.state, idle: Math.round(performance.now() - item.since) };
}

// Message de la boîte d'erreur (US-173). Éléments sans avancement ni octet reçu depuis STALL_SECONDS : connexion lente si
// un téléchargement est en cours ou en file (Net.js), sinon bloqués dans le jeu (attente sans fin d'une étape du jeu :
// décor de la v1095, « La connexion est peut-être très lente » affiché après 162 s sans aucun téléchargement) ; rend
// { text, blocked } (blocked : « Recharger » à la place de « Réessayer »)
function problemMessage({ failed, stalled }, problems, net = { active: 0, queued: 0 }) {
    const names = problems.slice(0, 4).map((item) => item.name).join(', ') + (problems.length > 4 ? '…' : '');
    if (failed.length) {
        // (fichier qui manque : adresse, code HTTP et essais, voir Net.js)
        const files = failed.slice(0, 3).map((item) => (item.error?.url ? describeError(item.error) : item.name)).join(' ; ');
        return { text: `Impossible de charger : ${files || names}. Vérifiez la connexion Internet, puis réessayez.`, blocked: false };
    }
    if (net.active > 0 || net.queued > 0) return { text: `Le chargement ne progresse plus (${names}). La connexion est peut-être très lente.`, blocked: false };
    const subs = stalled.map((item) => describeItem(item).sub).filter(Boolean);
    return { text: `Le chargement de « ${names} » est bloqué dans le jeu${subs.length ? ` (${subs.join(' ; ')})` : ''}, sans téléchargement en cours : `
        + 'votre connexion n\'y est pour rien. Rechargez le simulateur ; si cela recommence, envoyez le rapport.', blocked: true };
}

// Élément dont l'avancement est donné au fur et à mesure (rend { item, done, fail, progress })
function task(step, name, options) {
    let done, fail;
    const promise = new Promise((resolve, reject) => { done = resolve; fail = reject; });
    const item = { step, name, weight: options?.weight ?? 1, fraction: 0, state: 'loading', error: null, since: performance.now(), retry: null };
    items.push(item);
    watch(item, promise).catch(() => {});
    return { item, done, fail, progress: (f) => progress(item, f) };
}

// Texture chargée comme TextureLoader.load (rendue tout de suite, image remplie à l'arrivée), suivie par l'écran de
// chargement ; un nouvel essai recharge l'image dans la même texture (les matériaux qui l'utilisent n'en savent rien).
// L'image est décodée hors du fil principal avant d'être donnée à la texture (voir fetchBitmap) ; sans createImageBitmap,
// ou s'il échoue : chargée comme avant (<img>)
function loadTexture(step, url, configure) {
    const loader = new ImageLoader();
    const texture = new Texture();
    const asImage = () => new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, () => reject(new Error(`${url} introuvable`)));
    });
    const attempt = () => (canBitmap() ? fetchBitmap(url, texture).catch(asImage) : asImage()).then((image) => {
        texture.image = image;
        texture.needsUpdate = true;
        return texture;
    });
    const first = attempt();
    configure?.(texture);
    track(step, url.split('/').pop(), first, { retry: attempt }).catch(() => {});
    return texture;
}

// Images décodées hors du fil principal (fichier lu en Blob puis createImageBitmap) : une <img> était décodée d'un coup
// à son envoi à la carte graphique, au premier rendu qui la montre (~6 ms par image de 1 024 px, pendant le menu
// principal : relevé du 26/11/2026 ; image.decode() n'y change rien, createImageBitmap d'une <img> non plus : décodée
// dans le fil principal). WebGL ignore pour une ImageBitmap le retournement, la prémultiplication et la conversion de
// couleurs demandés à l'envoi : ils sont faits au décodage, comme three.js les demande pour une <img> (même image)
// (Safari avant 17 et Firefox avant 98 ignorent ces options : image retournée ou couleurs fausses ; même règle que le
// GLTFLoader de three.js, qui y revient alors aux <img>)
let bitmapOk = null;
function canBitmap() {
    if (bitmapOk === null) {
        const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
        const safari = /^((?!chrome|android).)*safari/i.test(agent), safariVersion = Number(agent.match(/Version\/(\d+)/)?.[1] ?? -1);
        const firefoxVersion = Number(agent.match(/Firefox\/(\d+)\./)?.[1] ?? -1);
        // (iPhone / iPad, memoryLimited : <img> comme avant ; une ImageBitmap garde son image décodée en mémoire tant que la
        // texture vit, WebKit ne peut plus la rendre sous la contrainte de mémoire, voir Device.js)
        bitmapOk = typeof createImageBitmap === 'function' && typeof fetch === 'function' && !memoryLimited()
            && !(safari && safariVersion < 17) && !(firefoxVersion >= 0 && firefoxVersion < 98);
    }
    return bitmapOk;
}
// (un décodage lancé par image, voir FrameBudget.oneByFrame : la fin de chacun coûte 3 à 6 ms au fil principal)
function fetchBitmap(url, texture) {
    return fetch(url).then((response) => {
        if (!response.ok) throw new Error(`${url} : ${response.status}`);
        return response.blob();
    }).then(async (blob) => (await frameBudget.oneByFrame(), blob)).then((blob) => createImageBitmap(blob, {
        imageOrientation: texture.flipY ? 'flipY' : 'none',
        premultiplyAlpha: texture.premultiplyAlpha ? 'premultiply' : 'none',
        colorSpaceConversion: texture.colorSpace === NoColorSpace ? 'none' : 'default',
    }));
}
// Image déjà chargée dans la page sous forme de données (data:, blob: ; textures des arbres EZ-Tree) -> la même, décodée
// hors du fil principal ; toute autre image : telle quelle
function decodedImage(texture, image) {
    if (!canBitmap() || typeof HTMLImageElement === 'undefined' || !(image instanceof HTMLImageElement) || !/^(data|blob):/.test(image.src)) {
        return Promise.resolve(image);
    }
    return fetchBitmap(image.src, texture).catch(() => image);
}

function summary() {
    let total = 0, done = 0;
    for (const item of items) {
        total += item.weight;
        done += item.weight * (item.state === 'done' ? 1 : item.fraction);
    }
    const pending = items.filter((item) => item.state !== 'done');
    const failed = items.filter((item) => item.state === 'failed');
    const now = performance.now();
    // (octets reçus du réseau depuis : pas bloqué, voir Net.js)
    const lastBytes = lastNetActivity();
    const stalled = pending.filter((item) => item.state === 'loading' && now - Math.max(item.since, lastBytes) > STALL_SECONDS * 1000);
    const current = Object.keys(STEPS).find((step) => pending.some((item) => item.step === step));
    return { total, done, ratio: total ? done / total : 1, pending, failed, stalled, current,
        count: items.length, doneCount: items.length - pending.length };
}

// Nouvel essai de ce qui a échoué ; ce qui ne progresse plus (encore en cours) reçoit seulement plus de temps : le
// relancer faisait le travail en double (avant le 01/12/2026 : routes de Provence, tour ou aérogare posées deux fois)
function retryFailed() {
    const { failed, stalled } = summary();
    for (const item of failed) {
        if (item.retry) {
            item.attempts = 1;   // (« Réessayer » : de nouveau LOT_ATTEMPTS essais)
            watch(item, item.retry()).catch(() => {});
        }
        else item.since = performance.now();   // rien à relancer : on lui laisse encore du temps
    }
    for (const item of stalled) item.since = performance.now();
    notify();
}

// Écran (index.html, #chargement)
class LoadingScreen {
    constructor(element) {
        this.element = element;
        this.bar = element.querySelector('#chargement-barre');
        this.stepLabel = element.querySelector('#chargement-etape');
        this.detail = element.querySelector('#chargement-detail');
        this.steps = element.querySelector('#chargement-etapes');
        this.errorBox = element.querySelector('#chargement-erreur');
        this.errorText = element.querySelector('#chargement-erreur-texte');
        this.active = false;
        this._shown = 0;
        this._stepRows = new Map(Object.entries(STEPS).map(([step, label]) => {
            const row = document.createElement('li');
            row.textContent = SHORT[step] ?? label;
            this.steps.append(row);
            return [step, row];
        }));
        this.retryButton = element.querySelector('#chargement-reessayer');
        this.retryButton.addEventListener('click', () => retryFailed());
        // (élément bloqué dans le jeu : le relancer ne sert à rien, seul un rechargement repart de zéro)
        this.reloadButton = element.querySelector('#chargement-recharger');
        this.reloadButton?.addEventListener('click', () => location.reload());
        element.querySelector('#chargement-continuer').addEventListener('click', () => {
            this._skipFailures = true;
            // (choix retenu pour ces éléments : avant le 01/12/2026, l'écran et l'erreur revenaient à chaque nouvelle
            // partie ; un nouvel essai réussi ou un nouvel échec d'un autre élément les fait de nouveau compter)
            const s = summary();
            for (const item of [...s.failed, ...s.stalled]) item.skipped = true;
            this._render();
        });
        listeners.add(() => { if (this.active) this._render(); });
        // Vérifie aussi les éléments bloqués (aucun événement ne le signale)
        setInterval(() => { if (this.active) this._render(); }, 1000);
    }

    // Tout est-il prêt (hors préchauffage) ?
    get ready() {
        return summary().pending.every((item) => item.skipped);
    }

    // Affiche l'écran jusqu'à ce que tout soit prêt, puis lance prepare() (shaders, préchauffage : inscrits à leur
    // tour), puis reveal() (entrée dans la partie et ses premières images, encore derrière l'écran). Rend une promesse
    // résolue à l'effacement de l'écran : la partie s'ouvre d'elle-même (le son est déjà autorisé par les clics du
    // menu, voir unlockSounds dans simulator.js)
    async open(prepare, reveal) {
        this.active = true;
        this._skipFailures = false;
        this._shown = 0;
        // (écran du lancement encore affiché, voir menuCover dans simulator.js : il devient celui de la partie)
        this.element.classList.remove('demarrage');
        this.element.querySelector('#chargement-titre').textContent = 'Préparation du vol';
        this.element.hidden = false;
        this._render();
        try {
            await this._waitReady();
            await prepare?.();
            await this._waitReady();
            await reveal?.();
        } finally {
            this.active = false;
            this.element.hidden = true;
        }
    }

    _waitReady() {
        return new Promise((resolve) => {
            const check = () => {
                const s = summary();
                const blocking = s.pending.filter((item) => !item.skipped && !(this._skipFailures && (item.state === 'failed' || s.stalled.includes(item))));
                if (blocking.length) return;
                listeners.delete(check);
                clearInterval(timer);
                resolve();
            };
            listeners.add(check);
            const timer = setInterval(check, 1000);
            check();
        });
    }

    _render() {
        const s = summary();
        // La barre ne recule jamais (un élément peut s'inscrire en cours de route : le total grandit)
        this._shown = Math.max(this._shown, s.ratio);
        this.bar.value = this._shown;
        const percent = Math.floor(this._shown * 100);
        this.bar.textContent = `${percent} %`;
        this.stepLabel.textContent = s.current ? `${STEPS[s.current]}…` : 'Finalisation…';
        this.detail.textContent = `${percent} % · ${s.doneCount} / ${s.count} éléments prêts`;
        for (const [step, row] of this._stepRows) {
            const own = items.filter((item) => item.step === step);
            row.className = !own.length || own.every((item) => item.state === 'done') ? (own.length ? 'fait' : '')
                : own.some((item) => item.state === 'failed' || s.stalled.includes(item)) ? 'echec'
                : step === s.current ? 'encours' : '';
        }
        const problems = [...new Set([...s.failed, ...s.stalled])].filter((item) => !item.skipped);
        this.errorBox.hidden = !problems.length || this._skipFailures;
        if (problems.length) {
            const { text, blocked } = problemMessage(s, problems, netSummary());
            this.errorText.textContent = text;
            this.retryButton.hidden = blocked;
            if (this.reloadButton) this.reloadButton.hidden = !blocked;
            // (au journal, une fois par élément bloqué : nom, sous-étape, avancement ; le rapport porte le journal)
            for (const item of blocked ? s.stalled : []) {
                if (item.blockedNoted) continue;
                item.blockedNoted = true;
                onLotEvent?.('lot-bloque', describeItem(item));
            }
        }
    }
}

// Éléments en attente, décrits pour le rapport (sous-étape et avancement compris)
function pendingReport() {
    return summary().pending.map(describeItem);
}

export { track, task, progress, loadTexture, decodedImage, summary, retryFailed, LoadingScreen, STEPS, describeError, problemMessage, describeItem, pendingReport };
