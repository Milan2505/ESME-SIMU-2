// Tablette (iPad, tablette Android) : écran tactile comme pointeur principal. iPadOS se présente comme un Mac dans son
// user agent (« Macintosh », site en version ordinateur, réglage par défaut de Safari) : on le reconnaît à son écran
// tactile (aucun Mac n'en a). En version mobile (Chrome, Firefox, réglage de Safari), il dit « iPad ». Un ordinateur
// portable à écran tactile garde la souris ou le pavé comme pointeur principal : ce n'est pas une tablette.
function isTablet() {
    const touchPoints = navigator.maxTouchPoints ?? 0;
    if (touchPoints > 1 && /Macintosh|iPad|Android/.test(navigator.userAgent)) return true;
    return touchPoints > 0 && (matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches);
}

// Téléphone (iPhone, Android) : tablette par son écran tactile, mais petit écran (moins de 600 px de petit côté,
// quelle que soit l'orientation). Même interface tactile qu'une tablette, en plus compact (voir html.telephone dans css/)
function isPhone() {
    return isTablet() && Math.min(screen.width, screen.height) < 600;
}

// Site ouvert depuis l'écran d'accueil (appli web) : déjà en plein écran, sans barre du navigateur
function isStandalone() {
    return navigator.standalone === true || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
}

// iPad / iPhone (tous navigateurs : sur iOS, ce sont tous des Safari déguisés) : écran tactile et « Macintosh », « iPad »
// ou « iPhone » dans l'user agent. Le plein écran du navigateur y est inutilisable (voir simulator.js)
function isIOS() {
    return iosFor(navigator);
}
function iosFor(nav) {
    return (nav?.maxTouchPoints ?? 0) > 1 && /Macintosh|iPad|iPhone/.test(nav?.userAgent ?? '');
}

// Mémoire comptée : iPhone et iPad seulement (WebKit tue sans erreur l'onglet qui dépasse sa limite de mémoire, voir
// MemoryInventory.js). Ces appareils seulement : voix de l'ordinateur par défaut, sons de la météo décodés à la demande,
// ciel étoilé chargé la nuit seulement, render targets plafonnés (voir simulator.js). Ordinateurs, tablettes et
// téléphones Android : inchangés (voix réalistes non préparées d'avance : voir memorySaving, plus bas)
function memoryLimited() {
    return isIOS();
}

// iPhone (iOS et petit écran) : en plus, planches du tableau, sol des parkings et textures des modèles réduites (Panel172,
// Airport, F-15 dans simulator.js)
function memoryLimitedPhone() {
    return isIOS() && isPhone();
}

// Mémoire annoncée par le navigateur (navigator.deviceMemory, en Go : Chrome, Edge, Opera ; null : non annoncée,
// Safari et Firefox). Chrome l'arrondit à une puissance de 2, entre 0,25 et 8 : 8 veut dire « 8 Go ou plus »
function deviceMemoryFor(nav) {
    return typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null;
}

// Économie de données demandée par le joueur (navigator.connection.saveData : réglage « Économiseur de données » de
// Chrome Android, ou en-tête Save-Data) ; false si le navigateur ne le dit pas
function saveDataFor(nav) {
    return nav?.connection?.saveData === true;
}

// Économie de mémoire (11/12/2026, optimisation pour les appareils modestes) : ce qui coûte beaucoup de mémoire sans
// rien changer à l'image n'est pas fait d'avance (voix réalistes non préparées à l'ouverture de la page, voir
// AtcWindow.js). Appareils visés : iPhone et iPad, appareils qui annoncent 4 Go ou moins (téléphones et tablettes
// Android, Chromebooks, petits ordinateurs), Android qui n'annonce rien (Firefox Android). Chrome arrondit deviceMemory :
// une tablette de 6 Go annonce 4 et en fait partie (on n'y perd qu'une préparation d'avance). Un ordinateur qui annonce
// 8 Go, ou qui n'annonce rien (Firefox, Safari sur Mac), n'est pas concerné.
// Évaluée une seule fois, à l'import du module (memorySaving() rend toujours la même valeur pendant la partie : elle
// pourra choisir des variantes de modèles qui sont des constantes de module). memoryLimited() ne change pas : il
// commande aussi les plafonds du rendu et le rechargement à la perte du contexte WebGL (simulator.js)
function memorySavingFor(nav) {
    if (!nav) return false;
    if (iosFor(nav)) return true;
    const memory = deviceMemoryFor(nav);
    if (memory !== null) return memory <= 4;
    return /Android/.test(nav.userAgent ?? '');
}
const MEMORY_SAVING = memorySavingFor(typeof navigator === 'undefined' ? undefined : navigator);
function memorySaving() {
    return MEMORY_SAVING;
}

export {
    isTablet, isPhone, isStandalone, isIOS, memoryLimited, memoryLimitedPhone,
    memorySaving, memorySavingFor, deviceMemoryFor, saveDataFor,
};
