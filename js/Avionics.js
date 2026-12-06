// Radios et réglages du tableau de bord du Cessna 172 : boîte de mélange audio (KMA 26), deux NAV/COM (KX 155),
// DME (KN 62), transpondeur (KT 76), ADF, horloge / thermomètre / voltmètre (Davtron M803), calage altimétrique,
// curseur de cap et recalage du conservateur de cap, réglage de la maquette de l'horizon.
// Les fréquences sont en kHz (entiers) pour éviter les arrondis : 118300 = 118,300 MHz.
// L'état est lu par la cabine (Panel172.js) ; simulator.js relie les radios au contrôle aérien et aux balises.

const COM = { min: 118000, max: 136975, step: 25 };
const NAV = { min: 108000, max: 117950, step: 50 };
const XPDR_MODES = ['OFF', 'SBY', 'ON', 'ALT', 'TST'];
const DME_MODES = ['RMT', 'FREQ', 'GS/T'];
const DAVTRON_TOP = ['E', 'F', 'C'];             // volts, °F, °C
const DAVTRON_BOTTOM = ['UT', 'LT', 'FT', 'ET']; // heure UTC, heure locale, temps de vol, chronomètre
const AUDIO_BUTTONS = ['com1', 'com2', 'nav1', 'nav2', 'dme', 'mkr', 'adf', 'spkr'];
const DG_DRIFT = 0.004;                          // dérive du conservateur de cap (°/s : ~3,5° en 15 min)
// ADF Bendix/King KR 87 (KR 87 Pilot's Guide p. 27-30) : fréquence active à gauche, en attente à droite (affichage FRQ),
// de 200 à 1799 kHz par pas de 1 kHz. Bouton FRQ : échange ; bouton ADF enfoncé : mode ADF (aiguille vers la balise),
// relâché : mode ANT (écoute seule, aiguille garée à 90°). Fréquences à la mise en route : NDB d'ESME (EM 344, fictif)
// et d'Aix-les-Milles (ALM 413) : mêmes valeurs que les balises de AIRPORTS (Airport.js)
const ADF = { min: 200, max: 1799 };
const ADF_DEFAULT = { active: 344, standby: 413 };
const ADF_MODES = ['ADF', 'ANT'];

const formatCom = (khz) => (khz / 1000).toFixed(3);
const formatNav = (khz) => (khz / 1000).toFixed(2);
const parseFrequency = (text) => Math.round(Number(text) * 1000);
const wrap360 = (d) => ((d % 360) + 360) % 360;

// Bouton double concentrique : l'extérieur change les MHz, l'intérieur les kHz (sans retenue sur les MHz)
function tune(khz, range, outer, step) {
    let mhz = Math.floor(khz / 1000), rest = khz - mhz * 1000;
    const minMhz = Math.floor(range.min / 1000), maxMhz = Math.floor(range.max / 1000);
    if (outer) mhz = mhz + step > maxMhz ? minMhz : mhz + step < minMhz ? maxMhz : mhz + step;
    else rest = (rest + step * range.step + 1000) % 1000;
    return Math.min(range.max, Math.max(range.min, mhz * 1000 + rest));
}

// KR 87 : le bouton extérieur change les centaines et les milliers (2 à 17, en boucle), l'intérieur les dizaines et les
// unités (0 à 99, en boucle, sans retenue)
function tuneAdf(khz, outer, step) {
    let hundreds = Math.floor(khz / 100), rest = khz - hundreds * 100;
    const low = Math.floor(ADF.min / 100), high = Math.floor(ADF.max / 100);
    if (outer) hundreds = low + (((hundreds - low + step) % (high - low + 1)) + (high - low + 1)) % (high - low + 1);
    else rest = ((rest + step) % 100 + 100) % 100;
    return Math.min(ADF.max, Math.max(ADF.min, hundreds * 100 + rest));
}

// Relèvement relatif de la balise (degrés, 0 = droit devant, sens horaire), pour l'aiguille de l'ADF.
// aircraftPos : { x, z } (Vector3 ou non) ; headingDeg : cap vrai de l'avion ; ndb : { position ({ x, z }), range (m) }
// ou null (aucune balise sur la fréquence affichée) ; mode : 'ADF' ou 'ANT'. Mode ANT : aiguille garée à 90°.
// null : pas de signal (pas de balise, ou hors de portée) : l'aiguille reste où elle est
function adfBearing(aircraftPos, headingDeg, ndb, mode = 'ADF') {
    if (mode === 'ANT') return 90;
    if (!ndb) return null;
    const p = ndb.position ?? ndb;
    const dx = p.x - aircraftPos.x, dz = p.z - aircraftPos.z;
    if (ndb.range !== undefined && Math.hypot(dx, dz) > ndb.range) return null;
    const bearing = Math.atan2(dx, -dz) * 180 / Math.PI;   // nord = -z, est = +x
    return wrap360(bearing - headingDeg);
}

class Avionics extends EventTarget {
    constructor() {
        super();
        this.reset();
    }

    // cold : avion éteint au parking (conservateur de cap à recaler, chronomètre à zéro)
    reset(cold = false) {
        this.com1 = { active: 118300, standby: 121500 };
        this.com2 = { active: 124550, standby: 121500 };
        this.nav1 = { active: 113500, standby: 110300 };
        this.nav2 = { active: 113500, standby: 108000 };
        this.adf = { ...ADF_DEFAULT, mode: 'ADF' };                  // KR 87 (kHz)
        this.units = { navcom1: true, navcom2: true, dme: true, adf: true };    // boutons marche des appareils
        this.xpdr = { code: '7000', mode: cold ? 'SBY' : 'ALT', identUntil: 0 };
        this.dme = { mode: 'RMT' };
        this.audio = { mic: 'com1', com1: true, com2: false, nav1: false, nav2: false, dme: false, mkr: false, adf: false, spkr: true };
        this.davtron = { top: 0, bottom: 0, flightStart: null, timerStart: null };
        this.baro = 1013;            // calage de l'altimètre (hPa)
        this.hdgBug = 0;             // curseur de cap (°)
        this.dgOffset = cold ? (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 10) : 0;   // écart du conservateur
        this._driftSign = Math.random() < 0.5 ? -1 : 1;
        this.aiOffset = 0;           // maquette de l'horizon (mm, + = vers le haut)
        this.obs2 = 0;               // route sélectionnée sur le VOR 2
        this.adfCard = 0;            // rose mobile de l'ADF
        this._changed();
    }

    // Appareils alimentés (barres avionique, disjoncteurs, boutons marche) d'après les systèmes de l'avion ; com1 / com2 :
    // partie COM de la NAV/COM, qui émet et reçoit (panne de COM, lot 11 : le récepteur NAV, le VOR, l'ILS et le mode NAV
    // du KAP 140 restent ; décision, IFH p. 11-8 relu pour la procédure) ; xpdr : transpondeur (panne : lampe REPLY éteinte)
    powered(systems) {
        const bus1 = systems.avionicsPowered, bus2 = systems.avionics2Powered, b = systems.breakers;
        const failed = (id) => systems.failures?.failed(id) ?? false;
        const navcom1 = bus1 && b.navcom1 && this.units.navcom1, navcom2 = bus2 && b.navcom2 && this.units.navcom2;
        return {
            navcom1, navcom2,
            com1: navcom1 && !failed('com1'),
            com2: navcom2 && !failed('com2'),
            xpdr: bus1 && b.xpdr && this.xpdr.mode !== 'OFF' && !failed('transponder'),
            dme: bus2 && b.dme && this.units.dme,
            adf: bus2 && b.adf && this.units.adf,
            autopilot: bus1 && b.autopilot,   // KAP 140 : barre avionique 1, disjoncteur AUTO PILOT
        };
    }

    // COM qui émet (sélecteur micro de la boîte audio)
    get micCom() {
        return this[this.audio.mic];
    }

    // Une commande cliquée : step -1 / +1 (côté cliqué ou molette) ; fine : Maj (pas plus grand)
    use(id, step, fine = false) {
        const [unit, part] = id.split(':');
        if (unit === 'com1' || unit === 'com2' || unit === 'nav1' || unit === 'nav2') {
            const radio = this[unit], range = unit.startsWith('com') ? COM : NAV;
            if (part === 'swap') [radio.active, radio.standby] = [radio.standby, radio.active];
            else radio.standby = tune(radio.standby, range, part === 'outer', step);
        } else if (unit === 'power') this.units[part] = !this.units[part];
        else if (unit === 'xpdr') {
            if (part === 'mode') this.xpdr.mode = XPDR_MODES[Math.max(0, Math.min(4, XPDR_MODES.indexOf(this.xpdr.mode) + step))];
            else if (part === 'ident') this.xpdr.identUntil = performance.now() + 18000;
            else {
                const i = Number(part.slice(1)), digits = [...this.xpdr.code];
                digits[i] = String((Number(digits[i]) + step + 8) % 8);
                this.xpdr.code = digits.join('');
            }
        } else if (unit === 'dme') this.dme.mode = DME_MODES[(DME_MODES.indexOf(this.dme.mode) + (step > 0 ? 1 : 2)) % 3];
        else if (unit === 'audio') {
            if (part === 'mic') this.audio.mic = this.audio.mic === 'com1' ? 'com2' : 'com1';
            else this.audio[part] = !this.audio[part];
        } else if (unit === 'davtron') {
            const d = this.davtron;
            if (part === 'select') d.top = (d.top + 1) % DAVTRON_TOP.length;
            else if (DAVTRON_BOTTOM[d.bottom] === 'ET' && step > 0) d.timerStart = d.timerStart === null ? performance.now() : null;
            else d.bottom = (d.bottom + 1) % DAVTRON_BOTTOM.length;
        } else if (unit === 'baro') this.baro = Math.max(950, Math.min(1050, this.baro + step * (fine ? 10 : 1)));
        else if (unit === 'hdgBug') this.hdgBug = wrap360(this.hdgBug + step * (fine ? 10 : 1));
        else if (unit === 'dg') this.dgOffset += step * (fine ? 10 : 1);
        else if (unit === 'ai') this.aiOffset = Math.max(-6, Math.min(6, this.aiOffset + step * 0.5));
        else if (unit === 'obs2') this.obs2 = wrap360(Math.round(this.obs2) + step * (fine ? 10 : 1));
        else if (unit === 'kr87') {
            const adf = this.adf;
            if (part === 'adf') adf.mode = adf.mode === 'ADF' ? 'ANT' : 'ADF';
            else if (part === 'frq') [adf.active, adf.standby] = [adf.standby, adf.active];
            else if (part === 'outer') adf.standby = tuneAdf(adf.standby, true, step);
            else if (part === 'inner') adf.standby = tuneAdf(adf.standby, false, step * (fine ? 10 : 1));
            else return false;
        } else if (unit === 'adf') this.adfCard = wrap360(this.adfCard + step * (fine ? 10 : 1));
        else return false;
        this._changed();
        return true;
    }

    // Une COM affiche une autre fréquence (changement fait depuis la fenêtre Tour) : l'ancienne passe en attente
    showOnCom(com, khz) {
        if (this[com].active === khz) return;
        this[com].standby = this[com].active;
        this[com].active = khz;
        this._changed();
    }

    // ILS (touche I, bouton en vue extérieure) : affiche la fréquence ILS sur la NAV 1, ou revient à la précédente
    toggleNav1(khz) {
        const nav = this.nav1;
        if (nav.active === khz) [nav.active, nav.standby] = [nav.standby, nav.active];
        else [nav.active, nav.standby] = [khz, nav.active];
        this._changed();
    }

    // delta (s) ; onGround / running : temps de vol (Davtron FT) ; vacuum : le conservateur dérive
    update(delta, { airborne, vacuum }) {
        const d = this.davtron;
        if (airborne && d.flightStart === null) d.flightStart = performance.now();
        if (vacuum) this.dgOffset += this._driftSign * DG_DRIFT * delta;
    }

    _changed() {
        this.dispatchEvent(new Event('change'));
    }
}

export { Avionics, XPDR_MODES, DME_MODES, DAVTRON_TOP, DAVTRON_BOTTOM, AUDIO_BUTTONS, ADF_MODES, ADF_DEFAULT, formatCom, formatNav,
    parseFrequency, adfBearing, tuneAdf };
