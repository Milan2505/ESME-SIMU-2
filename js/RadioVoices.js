// Voix de la radio (pilote et contrôleurs). Voix réalistes : modèles neuronaux Piper (enregistrés à partir de
// vraies voix, licences libres : https://huggingface.co/rhasspy/piper-voices), calculés dans le navigateur avec
// ONNX Runtime, dans un fil séparé (VoiceWorker.js : le simulateur ne se fige pas) ; téléchargés une seule fois
// (gardés dans le cache du navigateur). Le son passe par un filtre
// radio (bande étroite, saturation légère, souffle). Si les voix réalistes sont indisponibles : voix de
// l'ordinateur (synthèse vocale du navigateur). Chaque rôle garde toujours la même voix.
//
// Voix réalistes indisponibles (04/12/2026 ; tests/radio-voices.test.js) : réseau coupé, CDN en panne, modèle introuvable,
// fil de calcul qui échoue. Le fil de calcul réessaie lui-même un téléchargement raté (3 essais, VoiceWorker.js) ; un
// modèle encore en échec n'est plus jamais redemandé de la session (_unavailable : pas de nouvel essai à chaque message,
// à chaque ouverture de la fenêtre radio). Si aucune voix réaliste n'a encore parlé, elles
// sont abandonnées pour la session (_abandon) : tous les messages suivants passent par la voix de l'ordinateur, une
// seule anomalie « cdn-indisponible » (gravité : voiceFailureGravity), un seul avertissement dans la console (pas
// d'erreur : le repli est prévu). Si elles ont déjà parlé, seuls les rôles du modèle en échec prennent la voix de
// l'ordinateur (chacun garde ainsi une seule voix). Pas de retour automatique aux voix réalistes en cours de session
// (un rôle changerait de voix) : seulement à la partie suivante, ou si le joueur les choisit de nouveau (setMode).

import { sharedAudioContext, audioOutput } from './AudioUnlock.js';
import { wait, timeScale } from './TimeScale.js';   // attentes au temps de jeu (accéléré en mode test)
import { signalCdnFailure } from './AnomalyMonitor.js';
import { voiceModelBytes } from './MemoryInventory.js';

const VOICES_URL = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/';
const MODELS = {
    'fr_FR-tom-medium': 'fr/fr_FR/tom/medium/fr_FR-tom-medium',
    'fr_FR-siwis-medium': 'fr/fr_FR/siwis/medium/fr_FR-siwis-medium',
    'fr_FR-upmc-medium': 'fr/fr_FR/upmc/medium/fr_FR-upmc-medium',
    'en_GB-alan-medium': 'en/en_GB/alan/medium/en_GB-alan-medium',
    'en_GB-jenny_dioco-medium': 'en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium',
    'en_GB-northern_english_male-medium': 'en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium',
    'en_GB-alba-medium': 'en/en_GB/alba/medium/en_GB-alba-medium',
    'en_GB-semaine-medium': 'en/en_GB/semaine/medium/en_GB-semaine-medium',
};
// Distribution des voix : le pilote (toujours la même), un contrôleur différent par fréquence, l'ATIS lu plus lentement.
// lengthScale < 1 : débit plus rapide (phraséologie radio)
const CAST = {
    fr: {
        pilot:    { model: 'fr_FR-tom-medium', lengthScale: 0.9 },
        tower:    { model: 'fr_FR-siwis-medium', lengthScale: 0.85 },
        info:     { model: 'fr_FR-siwis-medium', lengthScale: 0.9, rate: 0.92 },    // Siwis, voix plus grave
        ground:   { model: 'fr_FR-upmc-medium', speaker: 0, lengthScale: 0.85 },     // Jessica
        approach: { model: 'fr_FR-upmc-medium', speaker: 1, lengthScale: 0.85 },     // Pierre (pas d'approche en Initiation)
        atis:     { model: 'fr_FR-siwis-medium', lengthScale: 1 },
        // Mode Initiation : le moniteur garde la voix du pilote (niveau 1, c'est lui qui fait la radio) ; niveau 2, l'élève
        // fait la radio avec une autre voix (Pierre)
        instructor: { model: 'fr_FR-tom-medium', lengthScale: 1.02 },
        student:  { model: 'fr_FR-upmc-medium', speaker: 1, lengthScale: 0.9 },
    },
    en: {
        pilot:    { model: 'en_GB-alan-medium', lengthScale: 0.9 },
        tower:    { model: 'en_GB-jenny_dioco-medium', lengthScale: 0.85 },
        info:     { model: 'en_GB-alba-medium', lengthScale: 0.9, rate: 0.92 },
        ground:   { model: 'en_GB-northern_english_male-medium', lengthScale: 0.85 },
        approach: { model: 'en_GB-alba-medium', lengthScale: 0.85 },
        atis:     { model: 'en_GB-jenny_dioco-medium', lengthScale: 1 },
        instructor: { model: 'en_GB-alan-medium', lengthScale: 1.02 },
        student:  { model: 'en_GB-semaine-medium', speaker: 2, lengthScale: 0.9 },   // Obadiah
    },
};
// Mémoire comptée (iPhone, iPad : setLowMemory) : un seul modèle par langue, à plusieurs voix (speaker), pour tous les
// rôles. Chaque modèle chargé dans ONNX Runtime (WebAssembly, même processus que la page) coûte ~400 Mo qui ne sont
// jamais rendus : les trois modèles français préparés dès l'ouverture (+1,2 Go mesurés dans WebKit) faisaient tuer
// l'onglet par iOS. Rien n'est non plus préparé au lancement : le modèle est chargé au premier message
const LOW_MEMORY_CAST = {
    fr: Object.fromEntries(Object.entries({ pilot: 1, tower: 0, info: 0, ground: 0, approach: 1, atis: 0, instructor: 1, student: 0 })
        .map(([role, speaker]) => [role, { ...CAST.fr[role], model: 'fr_FR-upmc-medium', speaker }])),
    en: Object.fromEntries(Object.entries({ pilot: 1, tower: 0, info: 3, ground: 2, approach: 3, atis: 0, instructor: 1, student: 2 })
        .map(([role, speaker]) => [role, { ...CAST.en[role], model: 'en_GB-semaine-medium', speaker }])),
};
const ROLE_ORDER = ['pilot', 'ground', 'tower', 'approach', 'atis'];
// Voix des pilotes : un même modèle, plus ou moins grave selon le joueur (voir _pilotRate)
const PILOT_RATES = [1, 0.93, 1.07, 0.89, 1.11];
// Alphabet OACI prononcé à la française (sinon "Mike" est lu "mik", "Juliett" "juliète"…)
const PHONETIC_FR = {
    Alpha: 'Alfa', Charlie: 'Tcharli', Echo: 'Écho', Foxtrot: 'Foxtrotte', Hotel: 'Hôtel', India: 'Indiya',
    Juliett: 'Djouliette', Mike: 'Maïk', November: 'Novèmbeur', Quebec: 'Kébèk', Romeo: 'Roméo', Sierra: 'Siéra',
    Uniform: 'Iouniforme', Whiskey: 'Ouiski', 'X-ray': 'Ixe-rè', Yankee: 'Yanki', Zulu: 'Zoulou',
};
const MALE_VOICE = /paul|henri|claude|thomas|david|mark|george|guy|daniel|ryan|male|homme/i;

// Gravité de l'anomalie « cdn-indisponible » d'après la cause de l'échec (erreur du fil de calcul : kind, status) et le
// repli (fallback : voix de l'ordinateur disponible). Logique d'AnomalyThresholds.js : 'alerte' = à regarder par les
// développeurs (voyant, rapport envoyé), 'info' = notée seulement. Voix réalistes facultatives dont le repli marche :
// - réseau injoignable ou CDN en panne (5xx, 408, 429) : 'info' (joueur hors ligne ou réseau filtrant, panne passagère
//   chez l'hébergeur ; rien à corriger chez nous, le joueur entend la voix de l'ordinateur) ;
// - réponse 4xx (adresse ou version du modèle qui n'existe plus) ou échec du calcul (ONNX Runtime, fil de calcul) :
//   'alerte' (à corriger chez nous) ;
// - pas de voix de l'ordinateur non plus (messages seulement écrits) : 'alerte'.
export function voiceFailureGravity({ kind = 'calcul', status = 0 } = {}, { fallback = true } = {}) {
    if (!fallback) return 'alerte';
    if (kind === 'reseau') return 'info';
    if (kind === 'http' && (status >= 500 || status === 408 || status === 429)) return 'info';
    return 'alerte';
}

// Démarrage des voix réalistes selon l'appareil (branché par js/sim/AtcWindow.js ; tests/device.test.js) :
// - preload : préparées dès la sortie du menu principal (enterGame ; prêtes au premier message ; avant le 22/12/2026,
//   dès l'ouverture de la page, US-183), sauf en économie de mémoire
//   (memorySaving de Device.js : iPhone, iPad, appareils de 4 Go ou moins, Android sans deviceMemory ; chaque modèle
//   préparé garde ~400 Mo, mesurés dans WebKit) ou de données (saveData : ~200 Mo de modèles téléchargés sans rien
//   avoir demandé) ; elles sont alors préparées à l'ouverture de la fenêtre radio, ou au premier message ;
// - lowMemory : un seul modèle à plusieurs voix (LOW_MEMORY_CAST) sur iPhone / iPad (memoryLimited) et sur les
//   appareils qui annoncent 2 Go ou moins (memoryGB : navigator.deviceMemory, null si non annoncé) ;
// - systemDefault : voix de l'ordinateur par défaut, iPhone / iPad seulement (ailleurs : voix réalistes, comme avant).
// Ordinateur bien doté : préparées d'avance (à la sortie du menu), trois modèles, voix réalistes par défaut
export function voiceStartup({ memoryLimited = false, memorySaving = false, memoryGB = null, saveData = false } = {}) {
    return {
        preload: !memorySaving && !saveData,
        lowMemory: memoryLimited || (memoryGB !== null && memoryGB <= 2),
        systemDefault: memoryLimited,
    };
}

class RadioVoices extends EventTarget {
    constructor() {
        super();
        this.mode = 'neural';          // 'neural' (voix réalistes), 'system' (voix de l'ordinateur) ou 'silent' (mode test :
                                       // aucune voix, chaque message dure son temps de lecture, accéléré avec le temps)
        this.lang = 'fr';
        this.status = { state: 'idle', progress: 0 };   // idle | loading | ready | error
        this._models = new Map();      // modèle -> Promise<{ session, config }>
        this._loaded = new Set();
        this._bytes = new Map();       // modèle -> { loaded, total } (progression du téléchargement)
        this._systemVoices = new Map();   // rôle -> voix de l'ordinateur choisie une fois pour toutes
        this._playing = new Set();        // lectures en cours (terminées d'un coup par stop())
        this._cast = CAST;
        this.lowMemory = false;
        this._unavailable = new Map();    // modèle -> erreur (téléchargement ou préparation en échec : plus redemandé)
        this._signalled = false;          // anomalie « cdn-indisponible » déjà signalée (une par session)
        // Partie en cours (US-183, V2, 22/12/2026) : au menu principal (leaveGame), rien n'est préparé et le fil de calcul
        // est arrêté (aucune phrase n'y est dite ; ~530 Mo réels pour les trois modèles français) ; à la sortie du menu
        // (enterGame), voix préparées si preloadInGame (voiceStartup.preload, AtcWindow.js). Vrai à la création (bancs)
        this.inGame = true;
        this.preloadInGame = true;
        this._spoken = false;             // une phrase calculée par le fil de calcul en cours (coût réel, voir loadedBytes)
    }

    // Sortie du menu principal pour une partie (choix de l'aérodrome, hangar, départ, leçon) : voix préparées d'avance
    enterGame() {
        this.inGame = true;
        if (this.preloadInGame) this.preload();
    }

    // Retour au menu principal : radio coupée, fil de calcul arrêté et ses modèles rendus (relus depuis le cache du
    // navigateur à la partie suivante, ~2 s par modèle) ; pas un abandon : ni anomalie, voix réalistes gardées (sauf déjà
    // abandonnées pour la session)
    leaveGame() {
        this.inGame = false;
        this.stop();
        this.stopInstructor();
        this._release();
        if (this.status.state !== 'error' && this.status.state !== 'idle') {
            this.status = { state: 'idle', progress: 0 };
            this._emit();
        }
    }

    // Mémoire comptée (voir LOW_MEMORY_CAST) : un seul modèle par langue
    setLowMemory(on) {
        this.lowMemory = Boolean(on);
        this._cast = this.lowMemory ? LOW_MEMORY_CAST : CAST;
    }

    // Mémoire des voix réalistes (poste « voix » de l'inventaire) : coût réel des modèles préparés dans le fil de calcul
    // (MemoryInventory.voiceModelBytes ; avant le 22/12/2026, la taille des fichiers, 2,7 fois moins : US-183, V4) ; 0 sans
    // fil de calcul
    loadedBytes() {
        if (!this._voiceWorker) return 0;
        return voiceModelBytes({ files: [...this._loaded].map((model) => this._bytes.get(model)?.total || 70e6), spoken: this._spoken });
    }

    setMode(mode) {
        const before = this.mode;
        this.mode = mode === 'system' || mode === 'silent' ? mode : 'neural';
        // Voix réalistes quittées : fil de calcul libéré (chaque modèle préparé y garde ~400 Mo) ; rechoisies, les modèles
        // sont relus depuis le cache du navigateur
        if (this.mode !== 'neural' && before === 'neural') this._release();
        // Voix réalistes choisies de nouveau par le joueur après un abandon : nouvel essai (seul retour prévu en cours de
        // session : c'est lui qui change de voix)
        if (this.mode === 'neural' && before !== 'neural' && this.status.state === 'error') {
            this._unavailable.clear();
            this.status = { state: 'idle', progress: 0 };
        }
        if (this.mode === 'neural') this.preload();
        this._emit();
    }

    setLanguage(lang) {
        this.lang = lang === 'en' ? 'en' : 'fr';
        this._systemVoices.clear();
        // (mémoire comptée : rien de préparé d'avance, le modèle de l'autre langue n'est chargé qu'à son premier message)
        if (this.status.state !== 'idle' && !this.lowMemory) this.preload();
    }

    // Télécharge et prépare toutes les voix de la langue (pilote d'abord)
    // (abandonnées pour la session : rien ; déjà en cours pour ces modèles : rien, avant le 04/12/2026 un second
    // téléchargement en parallèle et deux échecs signalés au lieu d'un, setLanguage suivant de près l'ouverture)
    preload() {
        // (menu principal : rien de préparé, voir enterGame)
        if (!this.inGame || this.mode !== 'neural' || this.status.state === 'error') return;
        const models = [...new Set(ROLE_ORDER.map((role) => this._cast[this.lang][role].model))]
            .filter((m) => !this._unavailable.has(m));
        const key = models.join(',');
        if (models.every((m) => this._loaded.has(m))) {
            this.status = { state: 'ready', progress: 1 };
            this._emit();
            return;
        }
        if (this.status.state === 'loading' && this._preloading === key) return;
        this._preloading = key;
        this.status = { state: 'loading', progress: this._progress(models) };
        this._emit();
        (async () => {
            try {
                for (const model of models) await this._load(model);
                if (this._preloading !== key || this.status.state === 'error') return;
                this.status = { state: 'ready', progress: 1 };
                this._emit();
            } catch {
                // (échec déjà traité par _load : abandon pour la session ou rôles repliés sur la voix de l'ordinateur)
                if (this._preloading === key && this.status.state === 'loading') {
                    this.status = { state: 'ready', progress: 1 };
                    this._emit();
                }
            } finally {
                if (this._preloading === key) this._preloading = null;
            }
        })();
    }

    // Joueur local (multijoueur : son identifiant) : sa voix de pilote, la même que celle que les autres entendent
    setPlayerId(id) {
        this.playerId = id || '';
    }

    // Voix attitrée d'un pilote : même modèle pour tous, voix plus grave ou plus aiguë selon l'identifiant du joueur
    // (calculée pareil chez tout le monde : un joueur s'entend comme les autres l'entendent). Solo : voix normale
    _pilotRate(seed) {
        if (!seed) return 1;
        const hash = [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
        return PILOT_RATES[hash % PILOT_RATES.length];
    }

    // Prépare un message (calcul de la voix pendant que l'autre parle) ; renvoie un objet { play(), cancel() } (cancel :
    // lecture arrêtée, morceaux suivants compris).
    // Autre joueur (multijoueur) : role 'otherPilot', seed = son identifiant, lang = la langue de son message.
    // Chaque rôle garde toujours la même voix : voix réaliste dans toutes les langues ; un calcul raté est refait
    // (pas de voix de l'ordinateur pour un seul message) ; la voix de l'ordinateur ne sert que si les voix réalistes
    // sont abandonnées pour toute la session, ou choisies dans les réglages
    // ids : liste où noter les numéros des calculs demandés (cancelRequests les annule, même pas encore commencés)
    // remote : message d'un autre joueur (multijoueur) ; son échec ne compte pas pour abandonner la voix réaliste (avant le
    // 01/12/2026, trois messages vides ou illisibles d'un autre joueur la coupaient pour toute la session)
    async prepare(text, role, { lang = this.lang, seed = '', ids = null, remote = false } = {}) {
        const language = this._cast[lang] ? lang : this.lang;
        if (this.mode === 'silent') return this._silent(text);
        const spoken = language === 'fr' ? text.replace(/\b(Alpha|Charlie|Echo|Foxtrot|Hotel|India|Juliett|Mike|November|Quebec|Romeo|Sierra|Uniform|Whiskey|X-ray|Yankee|Zulu)\b/g, (w) => PHONETIC_FR[w]) : text;
        const pilot = role === 'pilot' || role === 'otherPilot';
        const cast = pilot ? this._cast[language][role === 'pilot' && this.student ? 'student' : 'pilot'] : this._cast[language][role] ?? this._cast[language].tower;
        // (modèle de ce rôle en échec : voix de l'ordinateur pour ce rôle, toujours la même ; voir en tête)
        if (this.mode === 'neural' && this.status.state !== 'error' && !this._unavailable.has(cast.model)) {
            // Voix pas encore téléchargée (premier lancement) : message muet, le temps de le lire (sous-titre et journal) ;
            // la radio n'attend pas la fin du téléchargement. Même voix pour ce rôle dès qu'elle est là
            if (!this._loaded.has(cast.model)) {
                this._load(cast.model).catch(() => {});
                return this._silent(spoken);
            }
            const rate = pilot ? this._pilotRate(role === 'pilot' ? this.playerId : seed) : cast.rate ?? 1;
            // Pilote : message découpé aux virgules, la suite se calcule pendant qu'il parle (il commence tout de
            // suite) ; ATIS : phrase par phrase ; contrôleurs : message entier (calculé pendant leur temps de réaction)
            const parts = pilot ? this._chunks(spoken) : role === 'atis' ? spoken.split(/(?<=[.])\s+/) : [spoken];
            const audios = parts.map((part) => this._synthesizeRetry(cast, part, ids, role === 'atis' ? 0 : 1));
            audios.forEach((a) => a.catch(() => {}));
            try {
                await audios[0];
            } catch (error) {
                if (remote) {
                    console.warn('Voix réaliste : message d\'un autre joueur perdu', error);
                    return { play: () => wait(300), cancel: () => {} };
                }
                this._failed(error);
                if (this.status.state !== 'error') return { play: () => wait(300), cancel: () => {} };   // message perdu, voix inchangée
            }
            // (voix réalistes abandonnées pendant le calcul de ce message, avant qu'aucune n'ait parlé : il passe par la
            // voix de l'ordinateur comme tous les suivants ; avant le 05/12/2026, il sortait encore avec la voix réaliste
            // et le rôle changeait de voix au message suivant)
            if (this.status.state !== 'error') {
                let cancelled = false;
                return {
                    play: async () => {
                        // (stop() coupe aussi la suite du message : avant, seul le morceau en cours s'arrêtait, et les
                        // phrases suivantes de l'ATIS ou d'un long appel du pilote étaient dites après R ou la voix
                        // coupée, par-dessus les nouveaux messages ; le moniteur a son propre arrêt)
                        const generation = this._stopGeneration ?? 0;
                        const stopped = () => cancelled || (role !== 'instructor' && (this._stopGeneration ?? 0) !== generation);
                        for (const audio of audios) {
                            const data = await audio.catch(() => null);   // morceau perdu : on passe au suivant, même voix
                            if (stopped()) return;
                            if (data) await this._play(data, role, audio === audios[audios.length - 1], rate);
                        }
                    },
                    cancel: () => {
                        cancelled = true;
                        this._stopRole(role);
                    },
                };
            }
        }
        return { play: () => this._speakSystem(spoken, role === 'otherPilot' ? 'pilot' : role, language), cancel: () => window.speechSynthesis?.cancel() };
    }

    // Calculs demandés pour un message abandonné (ATIS coupé) : retirés de la file du fil de calcul
    cancelRequests(ids) {
        if (ids?.length && this._voiceWorker) this._voiceWorker.postMessage({ type: 'cancel', ids });
    }

    // Message sans voix : durée de lecture du texte (arrêtable)
    _silent(text) {
        let finish = null;
        return {
            play: () => new Promise((resolve) => {
                finish = resolve;
                setTimeout(resolve, (0.8 + text.length * 0.065) * 1000 / timeScale.value);
            }),
            cancel: () => finish?.(),
        };
    }

    // Lectures en cours d'un rôle arrêtées (ATIS coupé, voir ATC.skipAtis)
    _stopRole(role) {
        for (const finish of [...this._playing]) {
            if (finish.role !== role) continue;
            try { finish.source.stop(); } catch { /* déjà arrêtée */ }
            finish();
        }
    }

    // Calcul refait jusqu'à deux fois (le fil de calcul planté est recréé entre-temps)
    async _synthesizeRetry(cast, text, ids = null, priority = 1) {
        for (let attempt = 0; ; attempt++) {
            try {
                return await this._synthesize(cast, text, ids, priority);
            } catch (error) {
                // (pas de nouvel essai d'un calcul annulé, ni après l'abandon : il recréerait le fil de calcul libéré)
                if (attempt >= 2 || /annulé/.test(error.message) || error.kind === 'abandon' || this.status.state === 'error') throw error;
                await wait(300);
            }
        }
    }

    // (voix d'alarme du F-15 : plus calculée ici depuis le 22/12/2026, fichiers son, voir js/F15Phrases.js ; US-183, V1)

    // --- Voix réalistes ---------------------------------------------------------------------------
    // Morceaux coupés après une virgule ou un point : le premier court (~30 caractères, prêt en ~1,5 s), puis chacun
    // deux fois plus long que le précédent (calculé pendant que le précédent est dit, le calcul va ~2,5 fois plus vite
    // que la parole) : peu de coupures, sans attente
    _chunks(text) {
        const pieces = text.split(/(?<=[,.])\s+/);
        const chunks = [];
        let current = '', target = 30;
        for (const piece of pieces) {
            current = current ? `${current} ${piece}` : piece;
            if (current.length >= target) {
                chunks.push(current);
                target = current.length * 2;
                current = '';
            }
        }
        if (current) {
            if (chunks.length && current.length < 20) chunks[chunks.length - 1] += ` ${current}`;
            else chunks.push(current);
        }
        return chunks;
    }

    _progress(models) {
        let loaded = 0, total = 0;
        for (const model of models) {
            const b = this._bytes.get(model);
            if (this._loaded.has(model)) { loaded += b?.total || 1; total += b?.total || 1; continue; }
            loaded += b?.loaded ?? 0;
            total += b?.total || 70e6;
        }
        return total ? loaded / total : 0;
    }

    // Fil de calcul des voix (créé à la première demande)
    _worker() {
        if (!this._voiceWorker) {
            const worker = this._voiceWorker = new Worker(new URL('./VoiceWorker.js', import.meta.url), { type: 'module' });
            this._requests = new Map();
            this._nextId ??= 1;   // (numéros jamais réutilisés d'un fil de calcul à l'autre)
            this._voiceWorker.onmessage = ({ data }) => {
                if (this._voiceWorker !== worker) return;   // (fil libéré ou remplacé : réponse tardive ignorée)
                if (data.type === 'progress') {
                    this._bytes.set(data.model, { loaded: data.loaded, total: data.total });
                    if (this.status.state === 'loading') {
                        this.status.progress = this._progress([...new Set(ROLE_ORDER.map((role) => this._cast[this.lang][role].model))]);
                        this._emit();
                    }
                    return;
                }
                const request = this._requests.get(data.id);
                if (!request) return;
                this._requests.delete(data.id);
                if (data.type === 'error') request.reject(Object.assign(new Error(data.message), { kind: data.kind ?? 'calcul', status: data.status ?? 0 }));
                else request.resolve(data);
            };
            this._voiceWorker.onerror = (event) => {
                event.preventDefault?.();   // (échec traité ici : pas d'erreur dans la console en plus)
                if (this._voiceWorker !== worker) return;
                for (const request of this._requests.values()) request.reject(new Error(event.message || 'voix : erreur du fil de calcul'));
                this._requests.clear();
                // Fil planté : recréé à la prochaine demande (modèles relus depuis le cache du navigateur)
                this._voiceWorker.terminate();
                this._voiceWorker = null;
                this._models.clear();
                this._spoken = false;
            };
        }
        return this._voiceWorker;
    }

    _ask(message, ids = null) {
        let worker;
        try {
            worker = this._worker();
        } catch (error) {   // (fil de calcul impossible à créer : navigateur sans worker de module, politique de sécurité)
            this._voiceWorker = null;
            return Promise.reject(Object.assign(new Error(`voix : fil de calcul impossible (${error?.message ?? error})`), { kind: 'calcul' }));
        }
        const id = this._nextId++;
        ids?.push(id);
        return new Promise((resolve, reject) => {
            this._requests.set(id, { resolve, reject });
            worker.postMessage({ ...message, id });
        });
    }

    // Modèle téléchargé et préparé ; en échec (le fil de calcul a déjà réessayé) : plus redemandé de la session
    _load(model) {
        if (this._unavailable.has(model)) return Promise.reject(this._unavailable.get(model));
        if (!this._models.has(model)) {
            const promise = this._ask({ type: 'load', model, base: VOICES_URL + MODELS[model] }).then(() => { this._loaded.add(model); });
            promise.catch((error) => {
                this._models.delete(model);
                if (error.kind === 'abandon') return;   // (fil de calcul libéré exprès : pas une panne du modèle)
                this._unavailable.set(model, error);
                // Aucune voix réaliste n'a encore parlé : abandon pour la session (toutes les voix de l'ordinateur) ;
                // sinon, seuls les rôles de ce modèle passent à la voix de l'ordinateur
                if (!this._worked) this._abandon(error);
                else this._signal(error);
            });
            this._models.set(model, promise);
        }
        return this._models.get(model);
    }

    // Voix réalistes abandonnées pour la session : voix de l'ordinateur pour tous les messages suivants, une anomalie
    _abandon(error) {
        if (this.status.state !== 'error') {
            this.status = { state: 'error', progress: 0 };
            this._emit();
        }
        this._signal(error);
        this._release();
    }

    // Fil de calcul arrêté et ses modèles rendus (abandon des voix réalistes, voix de l'ordinateur choisie) : avant le
    // 05/12/2026, il gardait jusqu'à la fin de la session les modèles déjà préparés (~400 Mo chacun) sans plus jamais
    // servir. Demandes en cours : rejetées (kind 'abandon' : ni anomalie, ni nouvel essai, ni message dans la console)
    _release() {
        if (!this._voiceWorker) return;
        const worker = this._voiceWorker, requests = this._requests;
        this._voiceWorker = null;
        this._requests = new Map();
        try { worker.terminate(); } catch { /* déjà arrêté */ }
        this._models.clear();
        this._loaded.clear();
        this._spoken = false;
        this._preloading = null;
        for (const request of requests.values()) request.reject(Object.assign(new Error('voix : fil de calcul libéré'), { kind: 'abandon' }));
    }

    // Une anomalie et un avertissement par session (pas d'erreur dans la console : le repli est prévu)
    _signal(error) {
        if (this._signalled) return;
        this._signalled = true;
        const fallback = typeof globalThis.window?.speechSynthesis?.speak === 'function';
        console.warn(`Voix réalistes indisponibles (${error?.message ?? error}) : voix de l'ordinateur`);
        signalCdnFailure('voix', error, voiceFailureGravity(error, { fallback }));
    }

    // Les calculs passent un par un dans le fil de calcul, par priorité (moniteur 2, radio 1, ATIS 0)
    // ids : liste où noter le numéro de la demande (pour l'annuler, voir stopInstructor et cancelRequests)
    async _synthesize(cast, text, ids = null, priority = 1) {
        const { samples, sampleRate } = await this._ask({ type: 'synth', model: cast.model, base: VOICES_URL + MODELS[cast.model],
            text, speaker: cast.speaker ?? 0, lengthScale: cast.lengthScale ?? 1, priority }, ids);
        // (résultat arrivé après l'abandon : il n'est pas joué, voir prepare ; la voix réaliste n'a donc pas « marché »)
        if (this.status.state === 'error') return { samples, sampleRate };
        this._loaded.add(cast.model);
        this._spoken = true;
        this._failures = 0;
        this._worked = true;
        return { samples, sampleRate };
    }

    // Lecture par le filtre radio : contrôleurs en bande étroite (300-2800 Hz), saturés et avec du souffle ;
    // le pilote s'entend dans son casque (un peu moins filtré)
    _play({ samples, sampleRate }, role, last = true, rate = 1) {
        const ctx = this._context();
        const instructor = role === 'instructor';
        const radio = role !== 'pilot' && !instructor;
        // Entre deux morceaux d'un même message : pause courte (celle de fin de phrase est raccourcie)
        const length = last ? samples.length : Math.max(1, samples.length - Math.round(sampleRate * 0.1));
        const buffer = ctx.createBuffer(1, length, sampleRate);
        buffer.copyToChannel(samples.subarray(0, length), 0);
        const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
        const highpass = new BiquadFilterNode(ctx, { type: 'highpass', frequency: radio ? 320 : 220, Q: 0.7 });
        const lowpass = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: radio ? 2800 : 4200, Q: 0.7 });
        const presence = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1700, Q: 1, gain: radio ? 5 : 2 });
        const shaper = new WaveShaperNode(ctx, { curve: this._clipCurve(radio ? 2.2 : 1.3) });
        const gain = new GainNode(ctx, { gain: radio ? 0.9 : 0.8 });
        // Moniteur : voix directe dans la cabine (pas de casque ni de radio), juste un peu adoucie
        if (instructor) source.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 7000 })).connect(new GainNode(ctx, { gain: 0.95 })).connect(audioOutput());
        else source.connect(highpass).connect(lowpass).connect(presence).connect(shaper).connect(gain).connect(audioOutput());
        let hiss = null;
        if (radio) {
            hiss = new AudioBufferSourceNode(ctx, { buffer: this._noise(ctx), loop: true });
            const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2000, Q: 0.6 });
            hiss.connect(band).connect(new GainNode(ctx, { gain: 0.018 })).connect(audioOutput());
            hiss.start();
        }
        return new Promise((resolve) => {
            const finish = () => {
                this._playing.delete(finish);
                try { hiss?.stop(); } catch { /* contexte déjà fermé */ }
                resolve();
            };
            finish.role = role;
            finish.source = source;
            this._playing.add(finish);
            source.onended = finish;
            source.start();
        });
    }

    // Échec d'un calcul (déjà refait deux fois) : la voix réaliste n'est abandonnée, pour toute la session et tous les
    // rôles à la fois, qu'après trois échecs de suite ; jamais de changement de voix message par message
    _failed(error) {
        if (error?.kind === 'abandon') return;   // (fil de calcul libéré exprès, voir _release)
        console.error('Voix réaliste en échec (calcul refait, voix inchangée) :', error);
        this._failures = (this._failures ?? 0) + 1;
        // Une fois qu'une voix réaliste a parlé, on ne change plus jamais de voix en cours de session : un message raté
        // est perdu (ou sauté), jamais dit par la voix de l'ordinateur
        if (this._failures >= 3 && !this._worked) {
            this.status = { state: 'error', progress: 0 };
            this._emit();
        }
    }

    // --- Moniteur (mode Initiation) ---------------------------------------------------------------
    // Sa voix n'est téléchargée qu'en Initiation : dès le début de la leçon, pendant que le premier texte s'affiche
    // student : l'élève fait lui-même la radio (niveau 2) -> sa voix de pilote n'est pas celle du moniteur
    preloadInstructor(lang = this.lang, student = false) {
        this.student = student;
        if (this.mode !== 'neural' || this.status.state === 'error') return;
        const cast = this._cast[this._cast[lang] ? lang : this.lang];
        this._load(cast.instructor.model).catch(() => {});
        if (student) this._load(cast.student.model).catch(() => {});
    }

    // Dit un texte avec la voix du moniteur ; renvoie une promesse résolue à la fin (ou à l'interruption). Toujours la
    // même voix : la voix réaliste (au premier lancement, il parle quand elle est téléchargée ; son texte est affiché)
    async speakInstructor(text) {
        this.stopInstructor();
        const token = this._instructorToken = {};
        const spoken = text.replace(/«|»/g, '');
        // Mode muet (mode test) : la consigne dure son temps de lecture ; stopInstructor l'interrompt
        if (this.mode === 'silent') {
            await new Promise((resolve) => {
                this._silentInstructor = resolve;
                setTimeout(resolve, (0.8 + spoken.length * 0.065) * 1000 / timeScale.value);
            });
            if (token === this._instructorToken) this._silentInstructor = null;
            return;
        }
        if (this.mode === 'neural' && this.status.state !== 'error' && !this._unavailable.has(this._cast[this.lang].instructor.model)) {
            // Voix du moniteur pas encore téléchargée : il se tait, sa consigne reste affichée (la leçon continue)
            if (!this._loaded.has(this._cast[this.lang].instructor.model)) {
                this._load(this._cast[this.lang].instructor.model).catch(() => {});
                return;
            }
            try {
                const cast = this._cast[this.lang].instructor;
                token.ids = [];
                const audios = this._chunks(spoken).map((part) => this._synthesizeRetry(cast, part, token.ids, 2));
                audios.forEach((a) => a.catch(() => {}));
                let spokenAny = false;
                for (const audio of audios) {
                    const data = await audio.catch((error) => {
                        if (token === this._instructorToken) this._failed(error);
                        return null;
                    });
                    if (token !== this._instructorToken) return;
                    // (abandon pendant le calcul, rien encore dit : voix de l'ordinateur, comme pour la radio)
                    if (!spokenAny && this.status.state === 'error') break;
                    if (!data) continue;   // morceau perdu : sauté, même voix pour la suite
                    spokenAny = true;
                    await this._play(data, 'instructor', audio === audios[audios.length - 1]);
                    if (token !== this._instructorToken) return;
                }
                // Rien n'a pu être calculé et la voix réaliste n'a encore jamais marché : voix de l'ordinateur (sinon silence,
                // le texte reste affiché)
                if (spokenAny || this._worked || this.status.state !== 'error') return;
            } catch (error) {
                if (token !== this._instructorToken) return;   // interrompu : pas un échec
                this._failed(error);
                if (this._worked) return;
            }
        }
        if (token !== this._instructorToken) return;
        this._instructorUtterance = true;
        await this._speakSystem(spoken, 'instructor');
        this._instructorUtterance = false;
    }

    stopInstructor() {
        // Calculs de la phrase interrompue pas encore faits : annulés (sinon la radio attendait derrière eux)
        const ids = this._instructorToken?.ids;
        if (ids?.length && this._voiceWorker) this._voiceWorker.postMessage({ type: 'cancel', ids });
        this._instructorToken = null;
        this._silentInstructor?.();
        this._silentInstructor = null;
        for (const finish of [...this._playing]) {
            if (finish.role !== 'instructor') continue;
            try { finish.source.stop(); } catch { /* déjà arrêtée */ }
            finish();
        }
        if (this._instructorUtterance) {
            window.speechSynthesis?.cancel();
            this._instructorUtterance = false;
        }
    }

    _context() {
        this._ctx ??= sharedAudioContext();
        if (this._ctx.state === 'suspended') this._ctx.resume();
        return this._ctx;
    }

    _clipCurve(drive) {
        const curve = new Float32Array(1024);
        for (let i = 0; i < curve.length; i++) {
            const x = (i / (curve.length - 1)) * 2 - 1;
            curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
        }
        return curve;
    }

    _noise(ctx) {
        if (!this._noiseBuffer) {
            this._noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
            const data = this._noiseBuffer.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        return this._noiseBuffer;
    }

    // --- Voix de l'ordinateur (repli) -------------------------------------------------------------
    // Choisies une fois par rôle : voix "naturelles" en ligne d'abord (Edge : Denise, Henri… ; Chrome : Google),
    // une voix d'homme pour le pilote, une voix différente par fréquence
    _systemVoice(role, lang = this.lang) {
        const key = `${lang}:${role}`;
        if (this._systemVoices.has(key)) return this._systemVoices.get(key);
        const synth = window.speechSynthesis;
        const all = synth?.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang)) ?? [];
        if (!all.length) return null;
        const score = (v) => (/natural|neural/i.test(v.name) ? 4 : 0) + (/online|google/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
        const voices = [...all].sort((a, b) => score(b) - score(a));
        const used = new Set(this._systemVoices.values());
        const pick = (list) => list.find((v) => !used.has(v)) ?? list[0];
        const voice = role === 'pilot' || role === 'otherPilot' || role === 'instructor'
            ? pick(voices.filter((v) => MALE_VOICE.test(v.name))) ?? pick(voices)
            : pick(voices.filter((v) => !MALE_VOICE.test(v.name) || role === 'ground')) ?? pick(voices);
        this._systemVoices.set(key, voice);
        return voice;
    }

    _speakSystem(text, role, lang = this.lang) {
        const synth = window.speechSynthesis;
        const estimate = 0.8 + text.length * 0.065;
        if (!synth) return wait(estimate * 1000);
        return new Promise((resolve) => {
            const utterance = new SpeechSynthesisUtterance(text);
            const voice = this._systemVoice(role, lang);
            if (voice) utterance.voice = voice;
            utterance.lang = lang === 'fr' ? 'fr-FR' : 'en-GB';
            utterance.rate = role === 'instructor' ? 1.02 : role === 'atis' ? 1.05 : role === 'pilot' ? 1.1 : 1.15;
            let done = false;
            const timer = setTimeout(() => finish(), estimate * 2000 + 3000);
            const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve();
            };
            utterance.onend = utterance.onerror = finish;
            synth.speak(utterance);
        });
    }

    // Coupe la radio (nouveau départ, voix coupée) ; le moniteur continue de parler
    stop() {
        this._stopGeneration = (this._stopGeneration ?? 0) + 1;   // (messages en cours : leur suite n'est pas dite)
        if (!this._instructorUtterance) window.speechSynthesis?.cancel();
        for (const finish of [...this._playing]) {
            if (finish.role === 'instructor') continue;
            try { finish.source.stop(); } catch { /* déjà arrêtée */ }
            finish();
        }
    }

    _emit() {
        this.dispatchEvent(new Event('status'));
    }
}

export { RadioVoices };
