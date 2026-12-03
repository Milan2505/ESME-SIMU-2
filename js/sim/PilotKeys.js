// Touches du pilote : trim et volets (suivi), mixture, réchauffe carburateur, R44, éclairage du tableau (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : pilotKeys.<nom>).


export function installPilotKeys(S) {
    let lastTrim = S.controls.getTrim(), trimTravel = 0, lastFlaps = 0, flapsMoving = false;
    // Mixture au clavier : U enrichit (pousse), Y appauvrit (tire), tant que la touche est tenue (course entière en ~2,5 s)
    const MIXTURE_RATE = 0.4;
    const mixtureKeys = { KeyU: 0, KeyY: 0 };
    window.addEventListener('keydown', (event) => {
        if (event.code in mixtureKeys && !S.mainMenuUi.isTypingTarget(event.target)) mixtureKeys[event.code] = 1;
        // Touches propres à l'appareil (AIRCRAFT_LOOP, key : train et aérofrein du F-15, interrupteurs du R44)
        if (event.repeat || S.mainMenuUi.isTypingTarget(event.target) || S.game.choosingSpawn || S.controls.isCrashed()) return;
        S.aircraftLoop().key?.(event);
    });
    window.addEventListener('keyup', (event) => {
        if (event.code in mixtureKeys) mixtureKeys[event.code] = 0;
    });
    // Réchauffe carburateur (Cessna) : tirette CARB HEAT à gauche de la manette des gaz, touche ² (Backquote) ou périphérique
    // (CarbIcing.js : air chaud moins dense, chute de ~100 tr/min ; fond la glace du carburateur)
    function toggleCarbHeat() {
        if (!S.aircraftLoop().carbHeat || S.game.choosingSpawn || S.controls.isCrashed()) return;
        S.systems.toggle('carbHeat');
        S.sounds.click(0.5);
        S.showViewLabel(S.systems.switches.carbHeat ? 'Réchauffe carburateur : tirée (CARB HEAT)' : 'Réchauffe carburateur : repoussée');
    }
    window.addEventListener('keydown', (event) => {
        if (event.code === 'Backquote' && !event.repeat && !S.mainMenuUi.isTypingTarget(event.target)) toggleCarbHeat();
        // A/P DISC (bouton rouge du manche) : touche ù (Quote)
        if (event.code === 'Quote' && !event.repeat && !S.mainMenuUi.isTypingTarget(event.target)) S.kap.press('disc', S.autopilotSensors());
    });
    window.addEventListener('blur', () => { mixtureKeys.KeyU = mixtureKeys.KeyY = 0; panelLightsKey = 0; });
    // R44 au clavier (en plus des commandes du cockpit, à la souris) : Y / U ferment / ouvrent la poignée des gaz (voir
    // updateHeli) ; T embraye ou débraye le rotor (CLUTCH), Maj + T : MASTER BATT ; G : régulateur (GOVERNOR), Maj + G :
    // alternateur ; X tourne la clé vers START (démarreur), Maj + X en arrière (portes : clic sur leur poignée).
    // (W / X, trim des avions, et G / T, volets : sans objet sur le R44 ; écoute du clavier : AIRCRAFT_LOOP, key)
    function heliKey(event) {
        const name = event.code === 'KeyT' ? (event.shiftKey ? 'masterBat' : 'clutch')
            : event.code === 'KeyG' ? (event.shiftKey ? 'alternator' : 'governor') : event.code === 'KeyX' ? 'key' : null;
        if (name) heliCommand(name, event.shiftKey ? -1 : 1);
    }
    // Commandes du R44 (clavier, tablette) : interrupteurs (masterBat, clutch, alternator, governor, nav, strobe, land),
    // clé (key, step : +1 vers START, -1 vers OFF), mixture ; message affiché, déclic
    function heliCommand(name, step = 1) {
        const sys = S.heliSystems;
        let text;
        if (name === 'key') {
            sys.turnMagnetos(step);
            text = `Clé : ${['OFF', 'R', 'L', 'BOTH', 'START'][sys.key]}${sys.key === 4 ? ' (démarreur)' : ''}`;
        } else if (name === 'mixture') {
            sys.setMixture(sys.mixture > 0.5 ? 0 : 1);
            text = `Mixture : ${sys.mixture > 0.5 ? 'riche (poussée)' : 'coupée (tirée)'}`;
        } else {
            sys.toggle(name);
            const on = sys.switches[name];
            text = {
                masterBat: `MASTER BATT : ${on ? 'marche' : 'arrêt'}`,
                clutch: on ? 'CLUTCH : embrayage (tension des courroies ~20 s)' : 'CLUTCH : débrayage',
                alternator: `Alternateur (ALT) : ${on ? 'marche' : 'arrêt'}`,
                governor: on ? 'Régulateur (GOVERNOR) : marche (actif au-dessus de 80 %)' : 'Régulateur (GOVERNOR) : arrêt',
            }[name] ?? null;
        }
        S.r44Sound.play('click', S.chaseView ? 0.4 : 0.8);
        if (text) S.showViewLabel(text);
    }
    // Éclairage des instruments au clavier : L éclaircit, Maj + L assombrit, tant que la touche est tenue (course entière en ~2 s)
    const PANEL_LIGHTS_RATE = 0.5;
    let panelLightsKey = 0, panelLightsTravel = 0;
    window.addEventListener('keydown', (event) => {
        if (event.code === 'KeyL' && !S.mainMenuUi.isTypingTarget(event.target)) panelLightsKey = event.shiftKey ? -1 : 1;
    });
    window.addEventListener('keyup', (event) => {
        if (event.code === 'KeyL') panelLightsKey = 0;
    });
    return {
        get lastTrim() { return lastTrim; }, set lastTrim(v) { lastTrim = v; },
        get trimTravel() { return trimTravel; }, set trimTravel(v) { trimTravel = v; },
        get lastFlaps() { return lastFlaps; }, set lastFlaps(v) { lastFlaps = v; },
        get flapsMoving() { return flapsMoving; }, set flapsMoving(v) { flapsMoving = v; },
        MIXTURE_RATE,
        mixtureKeys,
        toggleCarbHeat,
        heliKey,
        heliCommand,
        PANEL_LIGHTS_RATE,
        get panelLightsKey() { return panelLightsKey; },
        get panelLightsTravel() { return panelLightsTravel; }, set panelLightsTravel(v) { panelLightsTravel = v; },
    };
}
