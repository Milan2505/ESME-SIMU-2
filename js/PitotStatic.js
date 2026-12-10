// Circuit Pitot-statique du Cessna 172P (lot 11, étape 1c) : pressions vues par l'anémomètre, l'altimètre et le
// variomètre quand une prise est bouchée ou quand la prise statique de secours est ouverte. Module pur (ni three.js ni
// DOM), avancé au pas de la physique par InstrumentReadings.js (simulator.js, systemsTick). Testé par
// tests/pitot-static.test.js. Plan et sources : docs/lot-11-pannes.md, docs/lot-11-sources.md (sections 1.7 et 1.8).
//
// CONTOURNEMENT : sans panne `pitot` ni `static` et prise de secours fermée, aucun calcul : les lectures rendues sont
// null, « lecture = valeur d'aujourd'hui » (IAS du modèle, Atmosphere.altimeterReading, vitesse verticale du jeu), que
// les lecteurs prennent telles quelles (au bit près, exigé par les tests). Sinon, chaque lecture touchée vient des
// pressions :
// - Pitot bouché, entrée et purge (PHAK FAA-H-8083-25 p. 8-10/8-11, fig. 8-10 ; IFH FAA-H-8083-15B p. 5-3, relu : « the
//   ASI operates like an altimeter ») : pression totale piégée à l'instant de la panne ; l'anémomètre lit
//   P_totale piégée − P_statique : monte en montée, baisse en descente, fixe en palier ;
// - statique bouchée (PHAK p. 8-11, fig. 8-11 ; IFH p. 5-3, relu) : pression statique piégée ; altimètre figé (il suit
//   encore le calage), vario vers 0 (avec son retard), anémomètre trop bas au-dessus de l'altitude du blocage, trop haut
//   en dessous ;
// - prise statique de secours (switches.altStatic : air de la cabine, POH 172P p. 7-32, OCR ManualsLib, scan non relu ;
//   procédure p. 3-8, OCR) : la cabine est en légère dépression ; l'écart de pression est tiré de la table d'étalonnage
//   de l'anémomètre sur prise de secours du POH (fig. 5-1 feuille 2, p. 5-9, OCR ManualsLib, scan non relu :
//   correspondance des colonnes et des conditions déduite de l'ordre des en-têtes), chauffage et aérations fermés,
//   fenêtres fermées (condition du vol normal du jeu). Même écart pour l'altimètre (un peu plus haut : IFH p. 5-3, relu,
//   sens seul ; aucune table de l'altimètre dans le POH lu : valeur non relue) et le vario (brève montée à l'ouverture).
// Anémomètre : l'erreur de position (table fig. 5-1 feuille 1, Cessna172.js) est une erreur de la prise statique ; la
// lecture en panne est l'IAS vraie du modèle plus l'écart de pression différentielle dû à la panne, lu sur l'échelle de
// l'anémomètre (casFromImpact) : sans écart, IAS du modèle.
// Unités SI : m/s, m, Pa ; QNH et calage en hPa ; volets 0 -> 1 (comme FlightModel.flaps).

import { staticPressure, pressureToAltitude, casFromImpact, impactFromCas, P_STD } from './Atmosphere.js';

const KT = 0.514444;   // m/s par nœud
// Retard du variomètre (s) quand sa lecture vient des pressions (prise bouchée ou de secours) : fuite calibrée de sa
// capsule, constante de temps du premier ordre (non relu ; la cabine ajoute son propre lissage, Cockpit.js)
const VSI_TAU = 2;

// POH 172P fig. 5-1 feuille 2 p. 5-9 (OCR ManualsLib, scan non relu) : « Airspeed calibration, alternate static
// source », chauffage et aérations fermés, fenêtres fermées. KIAS prise normale -> KIAS prise de secours, par cran de
// volets (flaps : 0, 10°, 30° sur 30°). Table choisie comme l'étalonnage normal (Atmosphere.iasFromCas) : la plus proche
// des volets. Hors de la table : sous le premier point, écart proportionnel à la vitesse (nul à l'arrêt) ; au-delà du
// dernier, écart du dernier point (prolongements non relus)
const ALTERNATE_STATIC = [
    { flaps: 0, normal: [50, 60, 70, 80, 90, 100, 110, 120, 130, 140], alternate: [51, 61, 71, 82, 91, 101, 111, 121, 131, 141] },
    { flaps: 1 / 3, normal: [40, 50, 60, 70, 80, 90, 100, 110], alternate: [40, 51, 61, 71, 81, 90, 99, 108] },
    { flaps: 1, normal: [40, 50, 60, 70, 80, 85], alternate: [38, 50, 60, 70, 79, 83] },
];

// KIAS lue sur prise de secours pour une KIAS sur prise normale (kias) et les volets (0 -> 1)
function alternateKias(kias, flaps = 0) {
    let table = ALTERNATE_STATIC[0];
    for (const candidate of ALTERNATE_STATIC) if (Math.abs(candidate.flaps - flaps) < Math.abs(table.flaps - flaps)) table = candidate;
    const xs = table.normal, ys = table.alternate, n = xs.length;
    if (!(kias > 0)) return 0;
    if (kias <= xs[0]) return kias + (ys[0] - xs[0]) * kias / xs[0];
    if (kias >= xs[n - 1]) return kias + ys[n - 1] - xs[n - 1];
    let i = 1;
    while (kias > xs[i]) i++;
    const t = (kias - xs[i - 1]) / (xs[i] - xs[i - 1]);
    return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
}

// Dépression de la cabine (Pa, > 0 : cabine plus basse que dehors) vue par la prise de secours : écart de pression
// différentielle de l'anémomètre entre les deux prises d'après la table du POH, à l'IAS vraie (m/s) et aux volets
function cabinSuction(ias, flaps) {
    return impactFromCas(alternateKias(ias / KT, flaps) * KT) - impactFromCas(ias);
}

const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

class PitotStatic {
    constructor() {
        this.reset();
    }

    // Nouveau vol : rien de piégé, lectures = valeurs vraies
    reset() {
        this._total = null;    // pression totale piégée (Pa), Pitot bouché
        this._static = null;   // pression statique piégée (Pa), prise statique bouchée
        this._case = null;     // altitude-pression (m) de la capsule du vario (retard), lecture des pressions
        this.bypass = true;
        this.readings = { ias: null, altimeter: null, verticalSpeed: null };
    }

    // Un pas (s ; 0 : rien n'avance, lectures recalculées). truth : valeurs vraies du pas { cas, ias (m/s : vitesses
    // corrigée et indiquée du modèle), altitude (m, celle de l'altimètre), qnh, setting (hPa), deltaT (K), flaps (0 -> 1),
    // verticalSpeed (m/s) } ; state : { pitot, static (prises bouchées), altStatic (prise de secours ouverte) }. Rend
    // { ias, altimeter, verticalSpeed } (m/s, m, m/s), null pour chaque lecture que rien ne touche (valeur vraie)
    update(dt, truth, { pitot = false, static: blocked = false, altStatic = false } = {}) {
        const r = this.readings;
        if (!pitot) this._total = null;
        if (!blocked) this._static = null;
        if (!pitot && !blocked && !altStatic) {
            // (contournement : aucun calcul, aucune pression)
            this._case = null;
            this.bypass = true;
            r.ias = r.altimeter = r.verticalSpeed = null;
            return r;
        }
        this.bypass = false;
        const cas = finite(truth.cas), ias = finite(truth.ias), flaps = finite(truth.flaps);
        const outside = staticPressure(finite(truth.altitude), finite(truth.qnh, P_STD), finite(truth.deltaT));
        const impact = impactFromCas(cas);
        // Pressions piégées à l'instant où la panne commence
        if (pitot && this._total === null) this._total = outside + impact;
        if (blocked && this._static === null) this._static = outside;
        // Source statique des instruments : cabine (prise de secours ouverte, même si la prise normale est bouchée),
        // pression piégée, ou dehors
        const source = altStatic ? outside - cabinSuction(ias, flaps) : blocked ? this._static : outside;
        const total = pitot ? this._total : outside + impact;
        // Écart de pression différentielle de l'anémomètre dû à la panne (Pa), ajouté à celle de l'IAS vraie
        const deviation = (total - source) - impact;
        r.ias = casFromImpact(impactFromCas(ias) + deviation);
        if (blocked || altStatic) {
            const setting = finite(truth.setting, P_STD);
            r.altimeter = pressureToAltitude(source, setting);
            // Vario : dérivée de l'altitude-pression (indépendante du calage) à travers la fuite de sa capsule ; à
            // l'entrée, capsule réglée pour lire la vitesse verticale vraie (aucun saut de l'aiguille)
            const h = pressureToAltitude(source, P_STD);
            if (this._case === null) this._case = pressureToAltitude(outside, P_STD) - finite(truth.verticalSpeed) * VSI_TAU;
            if (dt > 0) this._case += (h - this._case) * (1 - Math.exp(-dt / VSI_TAU));
            r.verticalSpeed = (h - this._case) / VSI_TAU;
        } else {
            this._case = null;
            r.altimeter = r.verticalSpeed = null;
        }
        return r;
    }
}

export { PitotStatic, alternateKias, cabinSuction, ALTERNATE_STATIC, VSI_TAU };
