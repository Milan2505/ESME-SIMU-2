// Radios de navigation : VOR, ILS, DME, voyants d'émission, panneaux VOR et ILS (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : nav.<nom>).
import { vorIndicator } from '../Cockpit.js';
import { VOR } from '../VOR.js';
import { ILS } from '../ILS.js';
import { adfBearing, parseFrequency } from '../Avionics.js';

export function installNavRadios(S) {
    // Émission en cours (voyants T / R des NAV/COM)
    const radioTransmit = { pilot: false, other: false };
    S.atc.addEventListener('transmit', ({ from, on }) => {
        if (from === 'pilot') radioTransmit.pilot = on;
        else radioTransmit.other = on;
    });

    // Radionavigation : NAV 1 / NAV 2 (VOR ou ILS selon la fréquence affichée), DME (sur la NAV 1), ADF (balise NDB
    // fixe au milieu des pistes, rose réglée au bouton HDG)
    // Chaque aérodrome a son VOR et son ILS (fréquences : voir AIRPORTS dans Airport.js) ; l'ADF pointe la balise NDB
    // de l'aérodrome le plus proche
    const vorByKhz = new Map(S.airport.vors.map((station) => [parseFrequency(station.frequency), station]));
    const ilsByKhz = new Map(S.airport.list.filter((a) => a.ilsFrequency).map((a) => [parseFrequency(a.ilsFrequency), a.ilsFrequency]));
    const nearestAirport = () => S.airport.nearest(S.aircraft.position.x, S.aircraft.position.z);
    const nearestIlsKhz = () => parseFrequency(nearestAirport().ilsFrequency);
    const dmeTrack = { distance: null, kt: 0 };
    function navReceiver(khz, powered, receiver, glide) {
        if (!powered) return { available: false };
        if (vorByKhz.has(khz) && receiver.station === vorByKhz.get(khz)) {
            const s = receiver.state;
            return { available: s.available && !s.overhead, deviation: s.deviation, to: s.to, glide: false, distance: s.distance };
        }
        if (ilsByKhz.has(khz) && ils.state.available && ils.state.frequency === ilsByKhz.get(khz)) {
            const s = ils.state;
            return { available: true, deviation: s.localizer, to: null, glide: glide && s.distance > 0, glideslope: s.glideslope, distance: s.distance };
        }
        return { available: false };
    }
    function navInstruments() {
        const powered = S.avionics.powered(S.systems);
        const nav1 = navReceiver(S.avionics.nav1.active, powered.navcom1, vor, true);
        const nav2 = navReceiver(S.avionics.nav2.active, powered.navcom2, vor2, false);
        let dme = null;
        if (powered.dme && nav1.available && dmeTrack.distance !== null) {
            const nm = nav1.distance / 1852;
            dme = { nm, kt: dmeTrack.kt, min: dmeTrack.kt > 30 ? nm / dmeTrack.kt * 60 : 999 };
        }
        // ADF : balise accordée sur le KR 87 (fréquence active), à portée ; mode ANT ou pas de signal : aiguille à 90°
        const adfNdb = S.airport.ndbByKhz(S.avionics.adf.active, S.aircraft.position.x, S.aircraft.position.z);
        const adf = (powered.adf ? adfBearing(S.aircraft.position, S.controls.getHeading(), adfNdb, S.avionics.adf.mode) : null) ?? 90;
        return {
            nav1, nav2, dme, adf, obs1: vor.course, adfNdb,
            navcom1Powered: powered.navcom1, navcom2Powered: powered.navcom2, dmePowered: powered.dme, xpdrPowered: powered.xpdr,
            com1Powered: powered.com1, com2Powered: powered.com2,   // (partie COM seule : panne de COM, lot 11)
        };
    }
    // Vitesse sol du DME : variation de la distance à la balise (lissée)
    function updateDme(delta) {
        const nav1 = navReceiver(S.avionics.nav1.active, true, vor, false);
        if (!nav1.available || delta <= 0) {
            dmeTrack.distance = null;
            return;
        }
        if (dmeTrack.distance !== null) {
            const kt = Math.abs(nav1.distance - dmeTrack.distance) / delta * 3600 / 1852;
            // (téléportation : touche R, départ de leçon ; avant le 01/12/2026, 999 kt affichés plusieurs secondes)
            if (kt > 1000) dmeTrack.kt = 0;
            else dmeTrack.kt += (kt - dmeTrack.kt) * (1 - Math.exp(-delta / 2));
        }
        dmeTrack.distance = nav1.distance;
    }

    // ILS : disponible près de la piste, dans l'axe d'approche. Bouton sur le tableau de bord en cabine,
    // bouton à l'écran en vue extérieure, touche I dans les deux cas.
    const ils = new ILS(S.airport.allRunways, S.airport.runwayLength);

    // VOR (NAV1) : balise de l'aérodrome. Indicateur au tableau de bord ; en vue extérieure, touche O.
    // OBS : J / K (Maj : 10° par appui), H : centrer l'aiguille sur la route directe vers la balise
    const vor = new VOR(S.airport.vor);
    const vor2 = new VOR(S.airport.vor);       // NAV 2 (même balise, son propre OBS)
    const vorPanel = document.getElementById('vor-panneau');
    const vorCanvas = document.getElementById('vor-canvas');
    let vorShown = false, vorTimer = 0;
    // Indicateurs VOR et ILS en vue extérieure : affichés ou masqués ensemble par le bouton « VOR / ILS » (menu Commandes,
    // commandes tactiles : sur tablette, sans clavier, le VOR n'était accessible qu'avec la touche O) ; touche O : VOR seul.
    // L'ILS n'apparaît que réglé sur la NAV 1 (bouton « ILS disponible », touche I)
    let ilsShown = true;
    const navPanelsButton = document.getElementById('nav-panneaux');
    // État du bouton : celui du VOR (masqué au départ ; l'ILS, lui, s'affiche d'office dès qu'il est réglé)
    function updateNavPanelsButton() {
        const shown = vorShown;
        navPanelsButton.textContent = `VOR / ILS : ${shown ? 'affichés' : 'masqués'}`;
        navPanelsButton.classList.toggle('actif', shown);
        document.querySelector('[data-tactile="nav"]')?.classList.toggle('allume', shown);
    }
    function toggleNavPanels() {
        const show = !vorShown;
        vorShown = ilsShown = show;
        vorTimer = ilsTimer = 0;
        updateNavPanelsButton();
    }
    navPanelsButton.addEventListener('click', (event) => {
        toggleNavPanels();
        event.currentTarget.blur(); // garde le clavier pour le pilotage
    });
    window.addEventListener('keydown', (event) => {
        if (S.mainMenuUi.isTypingTarget(event.target)) return;
        if (event.code === 'KeyJ' || event.code === 'KeyK') vor.turnCourse((event.code === 'KeyJ' ? -1 : 1) * (event.shiftKey ? 10 : 1));
        if (event.code === 'KeyH' && !event.repeat) vor.centerTo();
        if (event.code === 'KeyO' && !event.repeat) {
            vorShown = !vorShown;
            updateNavPanelsButton();
        }
    });

    // Boutons du panneau VOR en vue extérieure
    for (const [id, action] of [['vor-moins', () => vor.turnCourse(-1)], ['vor-plus', () => vor.turnCourse(1)], ['vor-to', () => vor.centerTo()]]) {
        document.getElementById(id).addEventListener('click', (event) => {
            action();
            vorTimer = 0;
            event.currentTarget.blur();
        });
    }

    function updateVor(delta) {
        // Balise reçue : celle de la fréquence affichée sur chaque NAV (sinon la dernière)
        vor.station = vorByKhz.get(S.avionics.nav1.active) ?? vor.station;
        vor2.station = vorByKhz.get(S.avionics.nav2.active) ?? vor2.station;
        vor.update(S.aircraft.position);
        vor2.setCourse(S.avionics.obs2);
        vor2.update(S.aircraft.position);
        S.avionics.update(delta, { airborne: !S.controls.isOnGround(), vacuum: S.systems.vacuum });
        updateDme(delta);
        S.setHidden(vorPanel, !(S.chaseView && vorShown));
        if (vorPanel.hidden || (vorTimer -= delta) > 0) return;
        vorTimer = 0.1;
        const ctx = vorCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#25272b';
        ctx.fillRect(0, 0, vorCanvas.width, vorCanvas.height);
        vorIndicator(ctx, vorCanvas.width / 2, 112, 92, vor.state);
    }
    const ilsButton = document.getElementById('ils-bouton');
    const ilsPanel = document.getElementById('ils-panneau');
    const ilsCanvas = document.getElementById('ils-canvas');
    const ilsText = document.getElementById('ils-texte');
    let ilsTimer = 0;

    // ILS : affiché sur la NAV 1 (fréquence 110.30) ; touche I et bouton en vue extérieure : y passer ou en revenir
    function toggleIls() {
        // (aérodrome sans ILS, LFMA : la NAV 1 n'est pas réglée sur 0,00)
        if (!nearestAirport().ilsFrequency) {
            S.showViewLabel('Pas d’ILS sur cet aérodrome');
            return;
        }
        S.avionics.toggleNav1(nearestIlsKhz());
        ilsTimer = 0;
        updateIls(0, true);
    }

    // État de l'ILS (aiguilles, disponibilité) : au pas de la physique, avant le pilote automatique (controls.beforeTick),
    // sur l'état du calcul ; ILS affiché sur la NAV 1, sinon celui de l'aérodrome le plus proche (bouton « ILS disponible »)
    function ilsTick() {
        const tuned = ilsByKhz.get(S.avionics.nav1.active);
        const state = ils.update(S.aircraft.position, tuned ?? nearestAirport().ilsFrequency);
        ils.active = state.available && Boolean(tuned) && S.avionics.powered(S.systems).navcom1;
        return state;
    }
    // Bouton et indicateur de l'ILS, à chaque image (et au réglage de la NAV 1 : état recalculé tout de suite)
    function updateIls(delta = 0, fresh = false) {
        const state = fresh ? ilsTick() : ils.state;
        const showButton = S.chaseView && state.available && !S.controls.isCrashed();
        S.setHidden(ilsButton, !showButton);
        ilsButton.classList.toggle('actif', ils.active);
        if (showButton) S.setText(ilsButton, ils.active ? `ILS ${state.runway} ✓` : `ILS ${state.runway} disponible`);

        S.setHidden(ilsPanel, !(S.chaseView && ils.active && ilsShown));
        if (ilsPanel.hidden || (ilsTimer -= delta) > 0) return;
        ilsTimer = 0.1;
        // Même indicateur que le VOR (touche O), route de la piste en haut, aiguille de pente en plus
        const ctx = ilsCanvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#25272b';
        ctx.fillRect(0, 0, ilsCanvas.width, ilsCanvas.height);
        vorIndicator(ctx, ilsCanvas.width / 2, 112, 92, { ...state, ils: true, glide: state.distance > 0 });
        // Unités aéronautiques : distance en milles nautiques, hauteurs en pieds
        ilsText.textContent = `Piste ${state.runway} · ${(state.distance / 1852).toFixed(1)} NM\n`
            + `Hauteur ${Math.round(state.height / 0.3048)} ft (idéal ${Math.round(state.glideHeight / 0.3048)} ft)\n${ils.advice()}`;
    }

    ilsButton.addEventListener('click', (event) => {
        toggleIls();
        event.currentTarget.blur(); // garde le clavier pour le pilotage
    });
    window.addEventListener('keydown', (event) => {
        if (event.code === 'KeyI' && !event.repeat && !S.mainMenuUi.isTypingTarget(event.target)) toggleIls();
    });
    return {
        radioTransmit,
        ilsByKhz,
        navReceiver,
        navInstruments,
        ils,
        vor,
        get vorShown() { return vorShown; },
        updateNavPanelsButton,
        toggleNavPanels,
        updateVor,
        toggleIls,
        ilsTick,
        updateIls,
    };
}
