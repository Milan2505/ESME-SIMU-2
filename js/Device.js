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
// quelle que soit l'orientation). Même interface tactile qu'une tablette, en plus compact (voir html.telephone dans style.css)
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
    return (navigator.maxTouchPoints ?? 0) > 1 && /Macintosh|iPad|iPhone/.test(navigator.userAgent);
}

// Mémoire comptée : iPhone et iPad seulement (WebKit tue sans erreur l'onglet qui dépasse sa limite de mémoire, voir
// MemoryInventory.js). Ces appareils seulement : voix neuronales non préchargées, sons de la météo décodés à la demande,
// ciel étoilé chargé la nuit seulement, render targets plafonnés (voir simulator.js). Ordinateurs, tablettes et
// téléphones Android : inchangés
function memoryLimited() {
    return isIOS();
}

// iPhone (iOS et petit écran) : en plus, planches du tableau, sol des parkings et textures des modèles réduites (Panel172,
// Airport, F-15 dans simulator.js)
function memoryLimitedPhone() {
    return isIOS() && isPhone();
}

export { isTablet, isPhone, isStandalone, isIOS, memoryLimited, memoryLimitedPhone };
