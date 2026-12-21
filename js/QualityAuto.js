// Préréglage de qualité choisi par le jeu (chantier « rendu réaliste ») : au premier lancement, d'après l'appareil (carte
// graphique annoncée par WebGL, mémoire, téléphone ou tablette) ; ensuite, un cran plus bas si les images par seconde
// restent trop basses en vol alors que la résolution automatique est déjà à son plancher. Le joueur garde la main : dès
// qu'il choisit un préréglage ou un réglage dans Paramètres, le jeu ne change plus rien (voir Settings.auto), jusqu'à ce
// qu'il reprenne « Auto (recommandé) » en tête de la liste Qualité (US-175, Settings.choose).
// Module pur (sans DOM ni WebGL) : tests/quality-auto.test.js.

// Ordre des préréglages, du plus léger au plus riche (clés de PRESETS dans Settings.js)
export const PRESET_ORDER = ['tresbas', 'bas', 'moyen', 'haut', 'ultra'];

// Classe de la carte graphique d'après le nom que donne WebGL (WEBGL_debug_renderer_info, ou renderer masqué) :
// 'logiciel' (rendu sans carte graphique), 'integree', 'dediee', 'haut-de-gamme' ; 'inconnue' si le nom ne dit rien
export function gpuClass(name = '') {
    const n = String(name).toLowerCase();
    if (!n) return 'inconnue';
    if (/swiftshader|llvmpipe|softpipe|basic render|microsoft basic|software/.test(n)) return 'logiciel';
    // NVIDIA : RTX 3060 et plus, 40xx, 50xx ; AMD : RX 6700 et plus, 7xxx, 9xxx
    const rtx = n.match(/rtx\s*(?:a)?(\d{4})/);
    if (rtx) {
        const model = Number(rtx[1]);
        const series = Math.floor(model / 1000), tier = Math.floor((model % 1000) / 10);
        if (series >= 4 && tier >= 6) return 'haut-de-gamme';
        if (series === 3 && tier >= 7) return 'haut-de-gamme';
        if (series >= 5 && tier >= 5) return 'haut-de-gamme';
        return 'dediee';
    }
    const rx = n.match(/rx\s*(\d{4})/);
    if (rx) {
        const model = Number(rx[1]);
        if (model >= 7700 || (model >= 6700 && model < 7000) || model >= 9000) return 'haut-de-gamme';
        return 'dediee';
    }
    if (/geforce|quadro|nvidia|radeon pro|radeon rx|arc\(tm\) a\d|arc a\d|intel\(r\) arc a/.test(n)) return 'dediee';
    if (/apple m\d (max|ultra)/.test(n)) return 'haut-de-gamme';
    if (/apple m\d pro/.test(n)) return 'dediee';
    if (/intel|uhd|iris|radeon\(tm\) graphics|radeon graphics|vega|apple m\d|apple gpu|mali|adreno|powervr/.test(n)) return 'integree';
    return 'inconnue';
}

// Préréglage du premier lancement. device : { renderer (nom WebGL), phone, tablet, memoryGB (navigator.deviceMemory,
// absent sur Safari et Firefox) }. Téléphone : « Bas » (préréglage mobile : mémoire de l'iPhone, voir Device.js) ;
// tablette : « Moyen » ; ordinateur selon la carte graphique ; 4 Go de mémoire ou moins : « Bas » au plus
export function pickPreset({ renderer = '', phone = false, tablet = false, memoryGB } = {}) {
    if (phone) return 'bas';
    if (tablet) return 'moyen';
    const byGpu = { logiciel: 'tresbas', integree: 'moyen', dediee: 'haut', 'haut-de-gamme': 'ultra', inconnue: 'haut' }[gpuClass(renderer)];
    if (memoryGB !== undefined && memoryGB <= 4) return lower(byGpu, 'bas');
    return byGpu;
}

// Le plus léger des deux préréglages
export function lower(a, b) {
    return PRESET_ORDER[Math.min(PRESET_ORDER.indexOf(a), PRESET_ORDER.indexOf(b))];
}

// Préréglage juste en dessous (null : déjà au plus bas)
export function stepDown(preset) {
    const i = PRESET_ORDER.indexOf(preset);
    return i > 0 ? PRESET_ORDER[i - 1] : null;
}

// Baisse du préréglage pendant le vol : i/s moyens de chaque seconde (sample), jugés seulement en vol et résolution
// automatique au plancher (sinon c'est elle qui s'adapte d'abord, voir Graphics.adaptResolution). WINDOW secondes de suite
// sous LOW × i/s visés (10 s confirmées) : un cran plus bas, puis plus rien pendant HOLD secondes (au plus un changement
// par minute : chaque changement refait des cibles de rendu et des textures ; aucun programme recompilé depuis US-134 :
// ombres masquées, cubemap du ciel gardée, voir Graphics.setShadows). Jamais vers le haut en vol ; jamais sous
// « Bas » (« Très bas » retire le décor : réservé à la page qui se ferme au chargement, voir simulator.js). Annoncé à
// l'écran (js/sim/SettingsUi.js, graphics.onSecond).
// Plafond d'images du préréglage suivant (lot 13a, 11/12/2026) : pas de baisse tant que les i/s moyennes de la fenêtre
// restent au moins à KEEP_ABOVE_CAP × ce plafond. Bas plafonne à 30 i/s : un appareil entre 37,5 et 45 i/s en Moyen y
// perdait des images en plus de l'image. Plus bas, la baisse reste (Bas plafonné à 30 est plus régulier qu'un Moyen sans
// marge). presetFps : plafond d'images de chaque préréglage (0 : aucun ; fps des PRESETS de Settings.js, passé par
// SettingsUi.js pour garder ce module pur) ; absent : aucun plafond connu, comme avant
export class FpsGovernor {
    static WINDOW = 10;
    static LOW = 0.75;
    static HOLD = 60;
    static FLOOR = 'bas';
    static KEEP_ABOVE_CAP = 1.25;

    constructor({ presetFps = {} } = {}) {
        this.presetFps = presetFps;
        this.lowSeconds = 0;
        this.lowSum = 0;          // (somme des i/s des secondes basses de suite)
        this.holdUntil = 0;
        this.time = 0;
    }

    // Une seconde de jeu : rend le préréglage à prendre, ou null. state : { fps, target, preset, auto, flying, atFloor }
    sample({ fps, target, preset, auto, flying, atFloor }) {
        this.time++;
        if (!auto || !flying || !atFloor || this.time < this.holdUntil) {
            this.lowSeconds = this.lowSum = 0;
            return null;
        }
        const low = fps < FpsGovernor.LOW * target;
        this.lowSeconds = low ? this.lowSeconds + 1 : 0;
        this.lowSum = low ? this.lowSum + fps : 0;
        if (this.lowSeconds < FpsGovernor.WINDOW) return null;
        const mean = this.lowSum / this.lowSeconds;
        this.lowSeconds = this.lowSum = 0;
        if (PRESET_ORDER.indexOf(preset) <= PRESET_ORDER.indexOf(FpsGovernor.FLOOR)) return null;
        const next = stepDown(preset), cap = this.presetFps[next] ?? 0;
        if (cap > 0 && mean >= FpsGovernor.KEEP_ABOVE_CAP * cap) return null;   // (plafond du suivant : images perdues)
        this.holdUntil = this.time + FpsGovernor.HOLD;
        return PRESET_ORDER.indexOf(next) < PRESET_ORDER.indexOf(preset) ? next : null;   // (jamais vers le haut)
    }
}
