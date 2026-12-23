// Réglages de qualité visuelle (menu Paramètres) : préréglages + réglages détaillés,
// mémorisés dans le navigateur (localStorage) d'une visite à l'autre.

const STORAGE_KEY = 'esme-fs-reglages';
const VERSION = 6;   // 2 : style du décor « Réaliste » / « Anciens assets » (plus de « Mixte ») ; 3 : modèle de vol réaliste par défaut ;
                     // 4 : douceur des commandes « Très vive » par défaut ; 5 : douceur « Vive » par défaut ;
                     // 6 : choix « Auto (recommandé) » (US-175), téléphones et tablettes repassés une fois en Auto

// Chaque réglage : libellé, explication courte et choix possibles [valeur, libellé]
const OPTIONS = {
    fps:        { label: 'Images par seconde (max)', hint: '30 : moins de chauffe, batterie économisée',
                  choices: [[30, '30'], [60, '60'], [0, 'Maximum de l\'écran']] },
    resolution: { label: 'Résolution', hint: 'Automatique : baisse toute seule si les i/s chutent',
                  choices: [['auto', 'Automatique'], [0.5, '50 %'], [0.75, '75 %'], [1, '100 %'], [1.5, '150 %'], [2, '200 % (écran HD)']] },
    antialias:  { label: 'Anticrénelage', hint: 'Lisse les bords en escalier',
                  choices: [[0, 'Désactivé'], [2, 'MSAA 2x'], [4, 'MSAA 4x']] },
    // Lissage temporel (TemporalAA.js, 01/12/2026) : ce que le MSAA ne lisse pas (feuillages, reflets fins, lignes au loin,
    // bords des ombres, grain des nuages)
    taa:        { label: 'Lissage temporel (TAA)', hint: "Mêle chaque image aux précédentes, décalées d'une fraction de pixel : feuillages, reflets, lignes au loin, bords des ombres et grain des nuages ne scintillent plus. Image un peu plus douce",
                  choices: [[false, 'Désactivé'], [true, 'Activé']] },
    shadows:    { label: 'Ombres', hint: 'Finesse des ombres de l\'avion et du décor',
                  choices: [[0, 'Désactivées'], [1024, 'Basses'], [2048, 'Moyennes'], [4096, 'Hautes']] },
    clouds:     { label: 'Nuages', hint: 'Très coûteux en brouillard et en tempête',
                  choices: [[0, 'Désactivés'], [0.5, 'Légers'], [1, 'Complets']] },
    cloudRender: { label: 'Rendu des nuages', hint: 'Volumiques : vrais nuages en volume, éclairés par le soleil, ombres au sol ; Léger : nuages plats éclairés par le soleil, ombres au sol ; Simple : nuages d’origine. Mêmes nuages pour tous les joueurs',
                  choices: [['coupe', 'Simple'], ['leger', 'Léger'], ['complet', 'Volumiques']] },
    cloudLayer: { label: 'Couche nuageuse', hint: 'Plafond continu des météos Nuageux et Tempête',
                  choices: [[false, 'Désactivée'], [true, 'Activée']] },
    terrain:    { label: 'Détail du sol', hint: 'Finesse du relief (collines, montagnes)',
                  choices: [[128, 'Bas'], [256, 'Moyen'], [384, 'Haut'], [512, 'Très haut']] },
    visibility: { label: 'Distance de vue', hint: 'Jusqu’où porte le regard avant la brume (par beau temps). Le relief lointain reste simplifié : peu coûteux',
                  choices: [[3000, 'Proche (3 km)'], [4500, 'Moyenne (4,5 km)'], [6000, 'Lointaine (6 km)']] },
    decor:      { label: 'Arbres et décor', hint: 'Part des arbres, fleurs, rochers affichés',
                  choices: [[0.25, '25 %'], [0.5, '50 %'], [1, '100 %']] },
    decorStyle: { label: 'Style du décor', hint: "Réaliste : forêts, villages, rochers et fleurs ; Anciens assets : arbres, fleurs et rochers stylisés d'origine",
                  choices: [['realiste', 'Réaliste'], ['classique', 'Anciens assets']] },
    sky:        { label: 'Ciel et atmosphère', hint: 'Diffusion de la lumière dans l’air : ciel, soleil, brume, lointains bleutés, coucher de soleil. Léger : calcul simplifié (téléphones) ; Simple : ciel et brume d’origine',
                  choices: [['coupe', 'Simple'], ['leger', 'Léger'], ['complet', 'Complet']] },
    lighting:   { label: 'Éclairage', hint: 'Lumière du ciel sur les surfaces et reflets (IBL), exposition automatique ; Complet : occlusion ambiante et ombre du relief au loin. Simple : éclairage d’origine',
                  choices: [['coupe', 'Simple'], ['leger', 'Léger'], ['complet', 'Complet']] },
    bloom:      { label: 'Halo lumineux', hint: 'Lueur autour des feux, éclairs, explosion',
                  choices: [[false, 'Désactivé'], [true, 'Activé']] },
    perf:       { label: 'Afficher la fluidité', hint: 'Images par seconde et résolution, en haut à gauche de l\'écran (touche P)',
                  choices: [[false, 'Non'], [true, 'Oui']] },
    // Modèle de vol du Cessna (feuille de route, lot 1) : réaliste par défaut depuis le 21/11/2026 (version 3), simplifié au choix
    flightModel:     { group: 'Pilotage', label: 'Modèle de vol (Cessna)', hint: "Réaliste (par défaut) : avion à 6 axes par forces et moments (oscillations amorties, lacet inverse aux ailerons, décrochage avec aile qui tombe). Simplifié : le modèle d'origine, très stable. Pris en compte au prochain départ ; la carte Mer garde le simplifié",
                       choices: [['realiste', 'Réaliste'], ['simplifie', 'Simplifié']] },
    controlRamp:     { group: 'Pilotage', label: 'Douceur des commandes (clavier, tactile)', hint: "Modèle réaliste : une touche braque la gouverne progressivement, comme une main qui tire de plus en plus sur le manche (profondeur quatre fois plus lentement à basse vitesse, sous 60 kt). Vive (par défaut) : profondeur et ailerons à fond en 1 s ; très vive : 0,5 s ; normale : 2 s ; douce : 3 s",
                       choices: [[0.25, 'Très vive'], [0.5, 'Vive'], [1, 'Normale'], [1.5, 'Douce']] },
    // Effets de l'atmosphère et du moteur ajoutés au lot 3 (turbulence de Dryden, thermiques, givrage du carburateur) :
    // doux par défaut (demande du 21/11/2026 : l'avion était trop secoué)
    atmosphere:      { group: 'Pilotage', label: "Effets de l'atmosphère", hint: "Vent, turbulence (selon la météo), thermiques par beau temps, givrage du carburateur. Doux : vent jamais plus fort que la météo annoncée, rafales et sautes de direction moitié moindres, vent à peine plus fort en altitude, moitié moins de turbulence et de thermiques, givrage trois fois plus lent ; réaliste : valeurs des normes et des abaques ; aucun : vent régulier, air calme, pas de givrage",
                       choices: [['doux', 'Doux'], ['realiste', 'Réaliste'], ['aucun', 'Aucun']] },
    // Aides au pilotage : désactivées par défaut (pilotage réaliste)
    rotationAuto:    { group: 'Pilotage', label: 'Rotation automatique', hint: 'Au sol, le trim lève le nez tout seul au décollage',
                       choices: [[false, 'Désactivée'], [true, 'Activée']] },
    stallProtection: { group: 'Pilotage', label: 'Protection décrochage', hint: 'Manche tiré à fond, l\'aile s\'arrête juste avant le décrochage',
                       choices: [[false, 'Désactivée'], [true, 'Activée']] },
    smoothLiftoff:   { group: 'Pilotage', label: 'Envol en douceur', hint: 'Après l\'envol, manche relâché, le nez se rend progressivement',
                       choices: [[false, 'Désactivé'], [true, 'Activé']] },
    // Check-list du Cessna (lot 12) : le moniteur lit l'élément suivant
    checklistVoice:  { group: 'Pilotage', label: 'Check-list lue par le moniteur', hint: "Check-list du Cessna (F2) : le moniteur lit à voix haute l'élément suivant quand un élément est coché, et le titre d'une liste d'urgence qui s'ouvre (jamais pendant une leçon)",
                       choices: [[false, 'Non'], [true, 'Oui']] },
    // Palonnier automatique (25/11/2026) : au clavier, sans palonnier, le lacet inverse des ailerons faisait déraper l'avion
    // (15° pour une touche tenue 0,5 s) et osciller l'inclinaison (roulis hollandais) ; activé par défaut
    autoRudder:      { group: 'Pilotage', label: 'Palonnier automatique', hint: "Modèle réaliste : en vol, sans action sur le palonnier, la direction accompagne les ailerons comme les pieds d'un pilote (virages coordonnés, bille au milieu). Désactivé : lacet inverse et dérapage à corriger au palonnier. Coupé d'office quand un axe de direction est affecté à un périphérique (palonnier, torsion du manche, stick)",
                       choices: [[true, 'Activé'], [false, 'Désactivé']] },
    crosswind:       { group: 'Pilotage', label: 'Correction de dérive', hint: "Vent de travers : après l'envol, le nez se met tout seul face au vent et la trajectoire reste dans l'axe (sinon, au pilote de corriger la dérive)",
                       choices: [[false, 'Désactivée'], [true, 'Activée']] },
    heliStability:   { group: 'Pilotage', label: 'Hélicoptère : aide au stationnaire', hint: "R44 : le cyclique commande l'assiette (tenue manche lâché, glissade arrêtée près du stationnaire) et les palonniers la rotation (cap tenu). Désactivée : commandes directes, comme le vrai (très difficile au clavier)",
                       choices: [[true, 'Activée'], [false, 'Désactivée']] },
    hud:             { group: 'Pilotage', label: 'Infos de vol (vue extérieure)', hint: 'Vitesse, moteur, carburant, volets, trim, altitude, vario et cap sur l\'écran',
                       choices: [[true, 'Affichées'], [false, 'Masquées']] },
    // Multijoueur
    labels:          { group: 'Multijoueur', label: 'Étiquettes des joueurs', hint: 'Pseudo, distance et altitude au-dessus des autres avions',
                       choices: [[true, 'Affichées'], [false, 'Masquées']] },
    radioVolume:     { group: 'Multijoueur', label: 'Volume de la radio', hint: 'Voix des autres joueurs (parler : maintenir N)',
                       choices: [[0, 'Coupée'], [0.5, '50 %'], [1, '100 %'], [1.5, '150 %']] },
    // Diagnostic en temps réel (AnomalyMonitor.js, 03/12/2026)
    anomalyIndicator: { group: 'Diagnostic', label: 'Signaler les anomalies', hint: "Petit voyant en bas à gauche quand le jeu relève une anomalie (image figée, erreur, fichier en échec…) ; la liste est dans le panneau de fluidité (touche P). Les anomalies sont relevées dans tous les cas",
                       choices: [[true, 'Voyant affiché'], [false, 'Voyant masqué']] },
    anomalyReports:   { group: 'Diagnostic', label: "Rapports d'anomalies automatiques", hint: "Envoie chaque anomalie relevée, anonyme (données techniques seulement : version, appareil, carte, réglages, position dans le jeu ; ni pseudo, ni partie, ni image) aux développeurs, par les relais du multijoueur",
                       choices: [[false, 'Non'], [true, 'Oui, anonymes']] },
};
const FLIGHT_DEFAULTS = { flightModel: 'realiste', controlRamp: 0.5, atmosphere: 'doux', hud: true, rotationAuto: false, stallProtection: false, smoothLiftoff: false, autoRudder: true, crosswind: false, heliStability: true, labels: true, radioVolume: 1, anomalyIndicator: true, anomalyReports: false, checklistVoice: false };

const PRESETS = {
    // Très bas : pour les téléphones qui ferment la page (mémoire dépassée) : décor d'origine (pas de forêts ni de villages
    // générés, le plus gros poste de mémoire du décor), pas de nuages
    tresbas: { label: 'Très bas', fps: 30, resolution: 'auto', antialias: 0, taa: false, shadows: 0, clouds: 0, cloudLayer: false, terrain: 128, visibility: 3000, decor: 0.25, decorStyle: 'classique', bloom: false, sky: 'coupe', lighting: 'coupe', cloudRender: 'coupe' },
    bas:   { label: 'Bas',   fps: 30, resolution: 'auto', antialias: 0, taa: false, shadows: 0,    clouds: 0.5, cloudLayer: false, terrain: 128, visibility: 3000, decor: 0.25, decorStyle: 'realiste', bloom: false, sky: 'leger', lighting: 'leger', cloudRender: 'leger' },
    moyen: { label: 'Moyen', fps: 60, resolution: 'auto', antialias: 2, taa: true, shadows: 1024, clouds: 0.5, cloudLayer: true,  terrain: 256, visibility: 6000, decor: 0.5,  decorStyle: 'realiste', bloom: true, sky: 'complet', lighting: 'complet', cloudRender: 'complet' },
    haut:  { label: 'Haut',  fps: 60, resolution: 'auto', antialias: 4, taa: true, shadows: 2048, clouds: 1,   cloudLayer: true,  terrain: 384, visibility: 6000, decor: 1,    decorStyle: 'realiste', bloom: true, sky: 'complet', lighting: 'complet', cloudRender: 'complet' },
    ultra: { label: 'Ultra', fps: 0,  resolution: 'auto', antialias: 4, taa: true, shadows: 4096, clouds: 1,   cloudLayer: true,  terrain: 512, visibility: 6000, decor: 1,    decorStyle: 'realiste', bloom: true, sky: 'complet', lighting: 'complet', cloudRender: 'complet' },
};
const DEFAULT_PRESET = 'haut';
// iPhone (Device.memoryLimitedPhone) : préréglage plafonné (maxPreset), à Haut le 06/12/2026 (rapports v640 : en Ultra choisi à
// la main, 410 Mo pour un budget de 400 Mo et des images de 0,5 à 1 s), à Moyen depuis US-184 (décision de Milan du
// 23/12/2026 : cibles de rendu sous 32 Mo, voir Graphics.deviceGraphicsOptions). Les préréglages au-dessus du plafond restent
// dans la liste, avec une mention (CAP_MENTION) ; choisis, ils donnent les réglages du plafond, avec un mot sous la liste
// (capNotice). Valeurs propres aux préréglages au-dessus du plafond ramenées à celles du plafond, y compris en
// « Personnalisé » (CAPPED_VALUES : celles qui pèsent en mémoire ; images par seconde libres)
const PRESET_RANK = ['tresbas', 'bas', 'moyen', 'haut', 'ultra'];
const CAPPED_VALUES = {
    haut: { shadows: { 4096: 2048 }, terrain: { 512: 384 } },
    moyen: { antialias: { 4: 2 }, shadows: { 2048: 1024, 4096: 1024 }, clouds: { 1: 0.5 }, terrain: { 384: 256, 512: 256 }, decor: { 1: 0.5 } },
};
const capMention = (max) => ` (limité à ${PRESETS[max].label} sur votre téléphone)`;
export const capNotice = (requested, applied) => `« ${PRESETS[requested].label} » est limité à ${PRESETS[applied].label} sur votre téléphone `
    + `(mémoire) : réglages de ${PRESETS[applied].label} appliqués`;
const CUSTOM = 'perso';
// Choix « Auto (recommandé) » de la liste Qualité (US-175, 20/12/2026) : préréglage choisi par le jeu (Settings.auto), repris
// par le joueur quand il veut ; la ligne montre le préréglage du moment (« Auto : Bas »)
const AUTO = 'auto';
export const AUTO_LABEL = 'Auto (recommandé)';
// Téléphone ou tablette dont la sauvegarde avait Auto éteint, au premier lancement de la version 6 : Auto remis une fois
// (décision de Milan du 20/12/2026 : « une fois, sur téléphone »), réglages d'avant gardés derrière « Personnalisé »
export const AUTO_SWITCH_NOTICE = 'La qualité graphique est passée en « Auto (recommandé) » : le jeu choisit le préréglage '
    + 'adapté à votre appareil et le baisse si les images ralentissent. Pour retrouver vos réglages d\'avant, choisissez '
    + '« Personnalisé » dans Paramètres > Qualité.';

// Valeurs d'un préréglage, sans son libellé
function presetValues(preset) {
    const values = { ...preset };
    delete values.label;
    return values;
}
// Réglages de qualité (ceux des préréglages)
const QUALITY_KEYS = Object.keys(presetValues(PRESETS.haut));

class Settings extends EventTarget {
    // defaultPreset : préréglage tant que le joueur n'a rien choisi (tablette : « moyen »)
    // (simulator.js : préréglage choisi d'après l'appareil, voir QualityAuto.pickPreset)
    // mobile : téléphone ou tablette (passage unique en Auto, voir _load) ; persist : réglages écrits dans localStorage (faux
    // en mode test, dès la construction : le passage en Auto est écrit tout de suite, pour n'avoir lieu qu'une fois)
    constructor({ defaultPreset = DEFAULT_PRESET, maxPreset = null, mobile = false, persist = true } = {}) {
        super();
        this.maxPreset = PRESETS[maxPreset] ? maxPreset : null;
        this.mobile = mobile;
        this.persist = persist;   // false : réglages jamais écrits dans localStorage (mode test, voir simulator.js)
        this.notice = '';   // (mot affiché sous le préréglage : Ultra refusé sur iPhone)
        // Message au joueur, à montrer une fois au menu principal (simulator.js) : passage unique en Auto ; sinon ''
        this.switchedToAutoNotice = '';
        // Derniers réglages de qualité « Personnalisé » du joueur (repris en choisissant « Personnalisé ») ; null : aucun
        this.customValues = null;
        defaultPreset = this._cap(defaultPreset);
        const preset = PRESETS[defaultPreset] ? defaultPreset : DEFAULT_PRESET;
        this.preset = preset;
        this.defaultPreset = preset;
        this.values = { ...PRESETS[preset], perf: false, ...FLIGHT_DEFAULTS };
        delete this.values.label;
        // auto : préréglage choisi par le jeu (premier lancement, puis baisse en vol si les i/s restent bas : FpsGovernor).
        // Faux dès que le joueur choisit un préréglage ou change un réglage de qualité : le jeu n'y touche plus
        this.auto = true;
        // crashLowered : préréglage baissé par le jeu après un plantage au chargement (simulator.js, LoadMark), pas choisi par
        // le joueur ; enregistré (« baisse: 'plantage' ») et jamais remis en Auto par le passage unique (décision de Milan du
        // 22/12/2026) ; effacé dès que le joueur choisit un préréglage, Auto, Personnalisé ou un réglage de qualité
        this.crashLowered = false;
        this._selects = {};
        this._load();
        if (this.switchedToAutoNotice) this._save();
    }

    // Construit le formulaire dans container
    buildForm(container) {
        this._presetSelect = this._row(container, 'preset', { label: 'Qualité', hint: 'Préréglage : ajuste tous les réglages ci-dessous. Auto : choisi par le jeu d\'après votre appareil, baissé si les images ralentissent', choices: this.presetChoices() },
            this.menuValue(), (value) => this.choose(value));
        this._presetSelect.parentElement.classList.add('reglage-principal');
        this._noticeEl = document.createElement('small');
        this._noticeEl.className = 'reglage-avis';
        this._noticeEl.textContent = this.notice;
        this._presetSelect.parentElement.append(this._noticeEl);

        let group = null;
        for (const [key, option] of Object.entries(OPTIONS)) {
            if (option.group && option.group !== group) {
                group = option.group;
                const title = document.createElement('h4');
                title.className = 'reglages-groupe';
                title.textContent = group;
                container.append(title);
            }
            this._selects[key] = this._row(container, key, { ...option, choices: this.choicesOf(key) }, this.values[key], (value) => this.set(key, value));
        }
    }

    // Choix de la liste Qualité : Auto, les préréglages (au-dessus du plafond de l'appareil : avec la mention, US-184), Personnalisé
    presetChoices() {
        return [[AUTO, this.autoLabel()],
            ...Object.entries(PRESETS).map(([key, p]) => [key, this._cap(key) === key ? p.label : p.label + capMention(this.maxPreset)]), [CUSTOM, 'Personnalisé']];
    }

    // Choix d'un réglage : valeurs ramenées par le plafond de l'appareil avec la mention (US-184)
    choicesOf(key) {
        return OPTIONS[key].choices.map(([value, label]) => [value, this._capValue(key, value) === value ? label : label + capMention(this.maxPreset)]);
    }

    // Choix du joueur dans la liste Qualité : « Auto (recommandé) » (le jeu choisit), un préréglage, ou « Personnalisé »
    // (ses derniers réglages personnalisés, s'il en a ; Auto coupé dans tous les cas)
    choose(value) {
        if (value === AUTO) this.applyPreset(this.defaultPreset, { auto: true });
        else if (value === CUSTOM) this.applyCustom();
        else this.applyPreset(value, { auto: false });
    }

    // « Personnalisé » choisi : Auto coupé, derniers réglages personnalisés repris (sinon réglages du moment gardés)
    applyCustom() {
        this.notice = '';
        this.auto = false;
        this.crashLowered = false;
        if (this.customValues) Object.assign(this.values, this.customValues);
        this.preset = this._matchingPreset();
        this._changed();
    }

    // auto : vrai quand c'est le jeu qui choisit (appareil, i/s trop bas), faux quand c'est le joueur ; absent : inchangé
    // afterCrash : baisse du jeu après un plantage au chargement (Auto éteint, marque crashLowered) ; sinon marque effacée
    applyPreset(name, { auto = this.auto, afterCrash = false } = {}) {
        if (!PRESETS[name]) return;
        this._keepCustom();
        const capped = this._cap(name);
        this.notice = capped !== name ? capNotice(name, capped) : '';
        name = capped;
        this.preset = name;
        this.auto = auto;
        this.crashLowered = afterCrash;
        Object.assign(this.values, presetValues(PRESETS[name]));
        this._changed();
    }

    // Valeur de la liste Qualité : « auto » quand le jeu choisit, sinon le préréglage (ou « perso »)
    menuValue() {
        return this.auto ? AUTO : this.preset;
    }

    // Libellé du choix Auto : préréglage du moment quand Auto est actif (« Auto : Bas »), sinon « Auto (recommandé) »
    autoLabel() {
        return this.auto && PRESETS[this.preset] ? `Auto : ${PRESETS[this.preset].label}` : AUTO_LABEL;
    }

    // Qualité en clair pour le journal et les rapports : « auto (bas) » ou « choisie (personnalisé) »
    qualityText() {
        const name = (PRESETS[this.preset]?.label ?? 'Personnalisé').toLowerCase();
        return `${this.auto ? 'auto' : 'choisie'} (${name})`;
    }

    // Réglages « Personnalisé » du joueur gardés avant qu'un préréglage les remplace (repris par applyCustom)
    _keepCustom() {
        if (this.preset === CUSTOM) this.customValues = this._qualityValues();
    }

    _qualityValues() {
        return Object.fromEntries(QUALITY_KEYS.map((key) => [key, this.values[key]]));
    }

    set(key, value) {
        value = this._capValue(key, value);
        // (valeur ramenée par le plafond et déjà en place : la liste remontre la valeur appliquée)
        if (this._selects[key]) this._selects[key].value = JSON.stringify(value);
        if (this.values[key] === value) return;
        this.values[key] = value;
        // Réglage de qualité changé par le joueur : le jeu ne touche plus au préréglage
        if (Object.hasOwn(PRESETS.haut, key)) {
            this.auto = false;
            this.crashLowered = false;
        }
        // Modifier un réglage de qualité passe en "Personnalisé" (les autres réglages n'y changent rien)
        this.preset = this._matchingPreset();
        this._changed();
    }

    // Préréglage permis sur cet appareil (au-delà de maxPreset : maxPreset)
    _cap(name) {
        if (!this.maxPreset || !PRESETS[name]) return name;
        return PRESET_RANK.indexOf(name) > PRESET_RANK.indexOf(this.maxPreset) ? this.maxPreset : name;
    }

    _capValue(key, value) {
        const cap = CAPPED_VALUES[this.maxPreset]?.[key];
        return cap && Object.hasOwn(cap, value) ? cap[value] : value;
    }

    _matchingPreset() {
        for (const [name, preset] of Object.entries(PRESETS)) {
            if (Object.entries(presetValues(preset)).every(([key, value]) => this.values[key] === value)) return name;
        }
        return CUSTOM;
    }

    _changed() {
        for (const [key, select] of Object.entries(this._selects)) select.value = JSON.stringify(this.values[key]);
        if (this._noticeEl) this._noticeEl.textContent = this.notice;
        if (this._presetSelect) {
            this._presetSelect.options[0].textContent = this.autoLabel();
            this._presetSelect.value = JSON.stringify(this.menuValue());
        }
        this._save();
        this.dispatchEvent(new CustomEvent('change', { detail: this.values }));
    }

    _save() {
        if (!this.persist) return;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, preset: this.preset, auto: this.auto, values: this.values,
                ...(this.crashLowered ? { baisse: 'plantage' } : {}), ...(this.customValues ? { perso: this.customValues } : {}) }));
        } catch { /* stockage indisponible : réglages valables pour cette visite seulement */ }
    }

    _load() {
        let saved = null;
        try {
            saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        } catch { /* stockage indisponible ou illisible */ }
        if (!saved?.values) return;
        // Préréglage choisi par le jeu (sauvegarde d'avant le choix d'après l'appareil, 29/11/2026 : préréglage par défaut
        // d'alors, enregistré sans être forcément choisi -> choisi par le jeu) : remplacé par celui de l'appareil
        this.auto = saved.auto ?? ['haut', 'moyen', 'bas'].includes(saved.preset);
        // Téléphone ou tablette, Auto éteint, sauvegarde d'avant la version 6 (US-175) : Auto remis une fois, réglages du
        // joueur gardés derrière « Personnalisé » ; ordinateurs inchangés ; sauvegarde de la version 6 : plus jamais
        // Sauf préréglage baissé par le jeu après un plantage au chargement (décision de Milan du 22/12/2026) : marqué dans la
        // sauvegarde ; sauvegarde d'avant la version 6, sans marque possible : la baisse d'alors donnait « Bas » ou
        // « Très bas », Auto éteint ; plus bas que le préréglage de l'appareil, Auto le remonterait et la page risquerait de
        // replanter : gardé (un tel préréglage choisi par le joueur est gardé aussi, indiscernable)
        this.crashLowered = !this.auto && saved.baisse === 'plantage';
        const legacyCrashLowered = !this.auto && (saved.version ?? 1) < 6 && ['bas', 'tresbas'].includes(saved.preset)
            && PRESET_RANK.indexOf(saved.preset) < PRESET_RANK.indexOf(this.defaultPreset);
        const switchToAuto = !this.auto && this.mobile && (saved.version ?? 1) < 6 && !this.crashLowered && !legacyCrashLowered;
        if (this.auto) saved = { ...saved, preset: this.defaultPreset, values: { ...saved.values, ...presetValues(PRESETS[this.defaultPreset]) } };
        // Réglage absent de la sauvegarde (ajouté depuis) : celui du préréglage enregistré
        if (PRESETS[saved.preset]) {
            Object.assign(this.values, presetValues(PRESETS[this._cap(saved.preset)]));
        }
        // Préréglage enregistré au-dessus du plafond de l'appareil (iPhone en Haut ou Ultra avant US-184) : réglages de qualité
        // du plafond (Moyen), pas ceux de la sauvegarde (sinon, une sauvegarde en Ultra gardait ses images par seconde au maximum
        // de l'écran et passait en « Personnalisé »)
        const aboveCap = Boolean(PRESETS[saved.preset]) && this._cap(saved.preset) !== saved.preset;
        // Ne reprend que des valeurs encore proposées (le menu peut évoluer)
        for (const [key, option] of Object.entries(OPTIONS)) {
            // Sauvegarde d'avant la version 2 : style du décor non repris (« Classique » était le défaut des préréglages
            // Bas et Moyen, « Mixte » n'existe plus) -> décor réaliste ; les anciens assets se choisissent exprès
            if (key === 'decorStyle' && (saved.version ?? 1) < 2) continue;
            // Sauvegarde d'avant la version 3 : le modèle simplifié était le défaut (enregistré avec les autres réglages, pas
            // forcément choisi) -> modèle réaliste ; le simplifié se choisit exprès
            if (key === 'flightModel' && (saved.version ?? 1) < 3) continue;
            // Sauvegarde d'avant la version 4 (22/11/2026) : douceur des commandes enregistrée avec les autres réglages
            // (« Normale » était le défaut) -> « Très vive », le nouveau défaut ; les autres se choisissent exprès
            // Sauvegarde d'avant la version 5 (25/11/2026) : « Très vive », défaut des versions 4, enregistré sans être forcément
            // choisi -> « Vive », le nouveau défaut (avec « Très vive », touche tenue 0,5 s à 100 kt : 2,9 g, inclinaison
            // dépassée de 10 à 20° au joueur ; mesures du 25/11/2026)
            if (key === 'controlRamp' && (saved.version ?? 1) < 5) continue;
            if (aboveCap && QUALITY_KEYS.includes(key)) continue;
            const value = saved.values[key];
            if (option.choices.some(([choice]) => choice === value)) this.values[key] = this._capValue(key, value);
        }
        this.preset = this._matchingPreset();
        // Derniers réglages « Personnalisé » (valeurs encore proposées seulement ; il en manque : non repris)
        const custom = saved.perso && QUALITY_KEYS.every((key) => OPTIONS[key].choices.some(([choice]) => choice === saved.perso[key]))
            ? Object.fromEntries(QUALITY_KEYS.map((key) => [key, this._capValue(key, saved.perso[key])])) : null;
        if (custom) this.customValues = custom;
        if (switchToAuto) {
            this.customValues = this._qualityValues();
            this.auto = true;
            Object.assign(this.values, presetValues(PRESETS[this.defaultPreset]));
            this.preset = this._matchingPreset();
            this.switchedToAutoNotice = AUTO_SWITCH_NOTICE;
        }
    }

    _row(container, key, option, value, onChange) {
        const row = document.createElement('label');
        row.className = 'reglage';
        const text = document.createElement('span');
        text.className = 'reglage-nom';
        text.textContent = option.label;
        const hint = document.createElement('small');
        hint.textContent = option.hint;
        text.append(hint);

        const select = document.createElement('select');
        select.name = key;
        for (const [choice, label] of option.choices) {
            const item = document.createElement('option');
            item.value = JSON.stringify(choice);
            item.textContent = label;
            select.append(item);
        }
        select.value = JSON.stringify(value);
        select.addEventListener('change', () => onChange(JSON.parse(select.value)));
        row.append(text, select);
        container.append(row);
        return select;
    }
}

export { Settings, PRESETS, OPTIONS };
