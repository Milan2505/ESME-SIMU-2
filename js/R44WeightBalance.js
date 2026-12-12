// Masse et centrage du Robinson R44 II (lot 14, étape E7 ; module pur, sans fenêtre ni modèle de vol). Sources : POH R44 II
// (RTR 462, PDF de l'éditeur, docs/lot-14-sources.md § 2 et § 6) :
// - p. 6-4 (révisée 26 janv. 2024, relue sur la page rendue) : bras longitudinaux (station, in en arrière de la référence)
//   et latéraux (in, + = à droite) de chaque poste ;
// - p. 6-6 (26 janv. 2024, relue) : exemple de chargement (masse à vide de base 1 510 lb à 106,5 / +0,2 in ; carburant à
//   6 lb/gal ; 2 217,5 lb à 92,9 in sans carburant utilisable, 2 496,5 lb à 94,2 / -0,3 in au décollage) ;
// - p. 6-1 et 6-5 (relues) : le carburant brûlé avance le centrage ; le chargement doit être dans les limites au
//   décollage ET sans carburant utilisable ;
// - p. 2-3 (21 fév. 2014, relue) : masse de 1 600 à 2 500 lb ; 300 lb par siège bagages sous le siège compris ; 50 lb par
//   soute (une sous chaque siège) ;
// - p. 2-4 (21 fév. 2014, abaque, lecture ±0,2 in et ±20 lb) : enveloppe longitudinale et latérale ;
// - p. 2-6 (7 mai 2018, relue) : carburant utilisable, principal 29,5 gal, auxiliaire 17,0 gal.
// Masse à vide de l'appareil du jeu : celle de l'exemple p. 6-6 (décision D15 ; aucune pesée d'un appareil réel ; le site
// de l'éditeur donne ~1 505 lb, non approuvé). Unités du POH (lb, in, gal US) dans les calculs ; le chargement du jeu
// est en kg (occupants, bagages) et en gal (carburant, comme R44Systems).
//
// Lien avec le modèle de vol (HeliModel) : le chargement par défaut (R44_DEFAULT_LOAD : pilote et passager avant de
// 172,5 lb, carburant à 70 % comme R44Systems.reset) pèse 2 050,3 lb (929,998 kg) à 96,72 in selon le POH ; R44_HELI (930 kg,
// centre de gravité R44_HELI.cg) est ce chargement, et le modèle reçoit la masse, le centrage et l'inertie de tout autre
// chargement en ÉCART à celui-ci (r44ModelLoad) : chargement par défaut, vol identique au bit près (décision du plan, E7).
// Depuis D46 (décidé par Milan le 12/12/2026), R44_HELI.cg est le centre de gravité du POH à ce chargement (station
// 96,72 in, bras latéral -0,064 in ; axe du mât à la station 100, p. 1-7 et 2-4) ; avant, ~98,7 in (~2 in en arrière,
// centrage d'avant le lot 14, non relu ; docs/lot-14-r44.md, notes d'E7 et D46).

const LB = 0.45359237;          // kg par lb
const IN = 0.0254;              // m par in
const FUEL_LB_PER_GAL = 6;      // p. 6-6 (relu)
const FUEL_MAIN = 29.5;         // gal US utilisables, réservoir principal (p. 2-6, relu)
const FUEL_AUX = 17.0;          // gal US utilisables, réservoir auxiliaire (p. 2-6, relu ; avant le lot 14 : 17,2, le total)

// Masse à vide de base (exemple p. 6-6, relu ; D15) : lb, station (in), bras latéral (in, + = à droite)
const EMPTY = [1510, 106.5, 0.2];
// Bras de chaque poste (p. 6-4, relue) : [station (in), bras latéral (in, + = à droite)]
const ARMS = {
    pilot: [49.5, 12.2],             // pilote, siège avant droit
    copilot: [49.5, -10.4],          // passager avant gauche
    rearRight: [79.5, 12.2],         // passagers arrière (et bagages sous les sièges arrière)
    rearLeft: [79.5, -12.2],
    baggageFrontRight: [44.0, 11.5], // bagages sous les sièges avant
    baggageFrontLeft: [44.0, -11.5],
    baggageRearRight: [79.5, 12.2],  // bagages sous les sièges arrière (bras des passagers arrière)
    baggageRearLeft: [79.5, -12.2],
    fuelMain: [106.0, -13.5],        // carburant principal
    fuelAux: [102.0, 13.0],          // auxiliaire
    // (postes de l'exemple p. 6-6, sans curseur dans le jeu : portes, commandes amovibles, barres d'accessoires)
    doorFront: [49.4, 24.0],         // porte avant, 7,5 lb chacune (± selon le côté)
    doorRear: [75.4, 23.0],          // porte arrière, 7,0 lb chacune
    controls: [31.0, -13.0],         // commandes amovibles de la place gauche, 2,0 lb
    accessory: [25.0, 14.0],         // barres d'accessoires (± selon le côté)
};
const LIMITS = {
    minLb: 1600, maxLb: 2500,        // p. 2-3 (relu)
    seatLb: 300,                     // par siège, bagages sous le siège compris (p. 2-3, relu)
    compartmentLb: 50,               // par soute (p. 2-3, relu)
    fuelMain: FUEL_MAIN, fuelAux: FUEL_AUX,
};
// Enveloppe longitudinale (p. 2-4, abaque ±0,2 in / ±20 lb) : [station (in), masse (lb)], sens horaire
const ENVELOPE = [[92.0, 1600], [92.0, 2300], [93.0, 2500], [98.0, 2500], [102.5, 2100], [102.5, 1600]];
// Enveloppe latérale (p. 2-4, abaque ±0,3 in) : ±3,0 in jusqu'à la station 100, puis en ligne droite jusqu'à ~±1,5 in à
// la station 102,5
const LATERAL = { full: 3.0, until: 100, aft: 1.5, aftStation: 102.5 };

// Chargement par défaut : 930 kg et centrage du modèle d'avant le lot 14 (voir l'en-tête) ; occupants de 172,5 lb (78,2 kg),
// carburant à 70 % (R44Systems.reset)
const DEFAULT_LOAD = {
    pilot: 172.5 * LB, copilot: 172.5 * LB, rearRight: 0, rearLeft: 0,
    baggageFront: 0, baggageRear: 0,
    fuelMain: FUEL_MAIN * 0.7, fuelAux: FUEL_AUX * 0.7,
};

// Somme de postes [lb, station (in), bras latéral (in)] : masse (lb), moments (in·lb), centrage (in)
function sum(items) {
    let lb = 0, moment = 0, lateralMoment = 0;
    for (const [w, arm, lat] of items) {
        lb += w;
        moment += w * arm;
        lateralMoment += w * lat;
    }
    return { lb, moment, lateralMoment, arm: lb > 0 ? moment / lb : 0, lateral: lb > 0 ? lateralMoment / lb : 0, kg: lb * LB };
}

// Postes du chargement du jeu (kg et gal) en unités du POH. Bagages : partagés à parts égales entre les soutes gauche et
// droite (avant : sous les sièges avant ; arrière : sous les sièges arrière) ; fuel : part du carburant comptée (0 : sans
// carburant utilisable, point « carburant vide » de p. 6-5)
function items(load, fuel = 1) {
    const kg = (v) => (Number(v) || 0) / LB;
    const front = kg(load.baggageFront) / 2, rear = kg(load.baggageRear) / 2;
    return [
        EMPTY,
        [kg(load.pilot), ...ARMS.pilot], [kg(load.copilot), ...ARMS.copilot],
        [kg(load.rearRight), ...ARMS.rearRight], [kg(load.rearLeft), ...ARMS.rearLeft],
        [front, ...ARMS.baggageFrontRight], [front, ...ARMS.baggageFrontLeft],
        [rear, ...ARMS.baggageRearRight], [rear, ...ARMS.baggageRearLeft],
        [(Number(load.fuelMain) || 0) * FUEL_LB_PER_GAL * fuel, ...ARMS.fuelMain],
        [(Number(load.fuelAux) || 0) * FUEL_LB_PER_GAL * fuel, ...ARMS.fuelAux],
    ];
}

// Masse et centrage d'un chargement du jeu (fuel : part du carburant comptée)
function compute(load, fuel = 1) {
    return sum(items(load, fuel));
}

// Limites de centrage (in) à une masse (lb) : avant, arrière (p. 2-4)
function longitudinalLimits(lb) {
    const forward = lb <= 2300 ? 92.0 : 92.0 + (lb - 2300) / 200 * (93.0 - 92.0);
    const aft = lb <= 2100 ? 102.5 : 102.5 + (lb - 2100) / 400 * (98.0 - 102.5);
    return { forward, aft };
}
// Écart latéral permis (in, de part et d'autre de l'axe) à une station (in) (p. 2-4)
function lateralLimit(arm) {
    if (arm <= LATERAL.until) return LATERAL.full;
    const t = Math.min(1, (arm - LATERAL.until) / (LATERAL.aftStation - LATERAL.until));
    return LATERAL.full + (LATERAL.aft - LATERAL.full) * t;
}
// Point (station in, masse lb, bras latéral in) dans l'enveloppe ; bords compris (tolérance de 0,01)
function insideEnvelope(arm, lb, lateral = 0) {
    if (lb < LIMITS.minLb - 0.01 || lb > LIMITS.maxLb + 0.01) return false;
    const { forward, aft } = longitudinalLimits(Math.min(LIMITS.maxLb, Math.max(LIMITS.minLb, lb)));
    return arm >= forward - 0.01 && arm <= aft + 0.01 && Math.abs(lateral) <= lateralLimit(arm) + 0.01;
}

const kgText = (lb) => `${Math.round(lb * LB)} kg (${Math.round(lb)} lb)`;
// Vérification du chargement (p. 2-3, 2-4, 6-5) : au décollage et sans carburant utilisable. Rend les deux points et la
// liste des problèmes (textes de la fenêtre ; vide : dans les limites)
function check(load) {
    const takeoff = compute(load), zeroFuel = compute(load, 0);
    const problems = [];
    if (takeoff.lb > LIMITS.maxLb + 0.05) problems.push(`Masse maximale dépassée de ${Math.round((takeoff.lb - LIMITS.maxLb) * LB)} kg (2 500 lb, POH p. 2-3)`);
    if (zeroFuel.lb < LIMITS.minLb - 0.05) problems.push(`Masse minimale : ${kgText(LIMITS.minLb)} (POH p. 2-3)`);
    const kg = (v) => (Number(v) || 0) / LB;
    for (const [label, seat, baggage] of [['Pilote', load.pilot, load.baggageFront], ['Passager avant', load.copilot, load.baggageFront],
        ['Passager arrière droit', load.rearRight, load.baggageRear], ['Passager arrière gauche', load.rearLeft, load.baggageRear]]) {
        if (kg(seat) + kg(baggage) / 2 > LIMITS.seatLb + 0.05) problems.push(`${label} : ${kgText(LIMITS.seatLb)} au plus par siège, bagages sous le siège compris (POH p. 2-3)`);
    }
    for (const [label, baggage] of [['avant', load.baggageFront], ['arrière', load.baggageRear]]) {
        if (kg(baggage) / 2 > LIMITS.compartmentLb + 0.05) problems.push(`Bagages ${label} : ${kgText(2 * LIMITS.compartmentLb)} au plus (50 lb par soute, POH p. 2-3)`);
    }
    if (load.fuelMain > FUEL_MAIN + 1e-6 || load.fuelAux > FUEL_AUX + 1e-6) problems.push('Carburant : 29,5 gal (principal) et 17,0 gal (auxiliaire) au plus (POH p. 2-6)');
    for (const [name, point] of [['au décollage', takeoff], ['sans carburant', zeroFuel]]) {
        const lb = Math.min(LIMITS.maxLb, Math.max(LIMITS.minLb, point.lb));
        if (point.lb > LIMITS.maxLb + 0.05 || point.lb < LIMITS.minLb - 0.05) continue;   // (masse déjà signalée)
        const { forward, aft } = longitudinalLimits(lb);
        if (point.arm < forward - 0.01) problems.push(`Centrage trop avant ${name} (${point.arm.toFixed(1)} in, limite ${forward.toFixed(1)} in ; POH p. 2-4)`);
        else if (point.arm > aft + 0.01) problems.push(`Centrage trop arrière ${name} (${point.arm.toFixed(1)} in, limite ${aft.toFixed(1)} in ; POH p. 2-4)`);
        const side = lateralLimit(point.arm);
        if (Math.abs(point.lateral) > side + 0.01) problems.push(`Centrage latéral hors limites ${name} (${point.lateral.toFixed(1)} in, ±${side.toFixed(1)} in ; POH p. 2-4)`);
    }
    return { takeoff, zeroFuel, problems };
}

// Inertie (kg·m²) des postes ponctuels autour du centre de gravité du chargement : tangage (x), lacet (y), roulis (z), repère
// du modèle (x à droite, y en haut, z vers l'arrière). Hauteur des postes inconnue (le POH ne donne pas de bras vertical) :
// tous à la hauteur du centre de gravité (non relu) ; inertie propre des postes négligée
function pointInertia(list, cg) {
    let x = 0, y = 0, z = 0;
    for (const [w, arm, lat] of list) {
        const m = w * LB, dz = (arm - cg.arm) * IN, dx = (lat - cg.lateral) * IN;
        x += m * dz * dz;
        y += m * (dx * dx + dz * dz);
        z += m * dx * dx;
    }
    return { x, y, z };
}

// Ce que reçoit le modèle de vol (HeliModel.setLoad) : écarts au chargement par défaut. massShift (kg), cgShift (m, repère du
// modèle : x à droite, z vers l'arrière ; les stations croissent vers l'arrière comme z), inertiaShift (kg·m², théorème de
// Huygens sur les postes et la masse à vide placée en son centre de gravité). Chargement par défaut : écarts exactement nuls.
// out : objet réutilisé (appel à chaque pas de la physique, sans allocation de résultat)
const DEFAULT_ITEMS = items(DEFAULT_LOAD);
const DEFAULT_SUM = sum(DEFAULT_ITEMS);
const DEFAULT_INERTIA = pointInertia(DEFAULT_ITEMS, DEFAULT_SUM);
function modelLoad(load, out = { massShift: 0, cgShift: { x: 0, y: 0, z: 0 }, inertiaShift: { x: 0, y: 0, z: 0 } }) {
    const list = items(load), s = sum(list), inertia = pointInertia(list, s);
    out.massShift = (s.lb - DEFAULT_SUM.lb) * LB;
    out.cgShift.x = (s.lateral - DEFAULT_SUM.lateral) * IN;
    out.cgShift.y = 0;
    out.cgShift.z = (s.arm - DEFAULT_SUM.arm) * IN;
    out.inertiaShift.x = inertia.x - DEFAULT_INERTIA.x;
    out.inertiaShift.y = inertia.y - DEFAULT_INERTIA.y;
    out.inertiaShift.z = inertia.z - DEFAULT_INERTIA.z;
    return out;
}

export {
    LB as R44_LB, IN as R44_IN, FUEL_LB_PER_GAL as R44_FUEL_LB_PER_GAL, FUEL_MAIN as R44_FUEL_MAIN, FUEL_AUX as R44_FUEL_AUX,
    EMPTY as R44_EMPTY, ARMS as R44_ARMS, LIMITS as R44_LIMITS, ENVELOPE as R44_ENVELOPE, LATERAL as R44_LATERAL,
    DEFAULT_LOAD as R44_DEFAULT_LOAD,
    sum as r44Sum, items as r44Items, compute as r44Compute, check as r44Check, longitudinalLimits as r44LongitudinalLimits,
    lateralLimit as r44LateralLimit, insideEnvelope as r44InsideEnvelope, modelLoad as r44ModelLoad,
};
