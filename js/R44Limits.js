// Limites de vitesse du Robinson R44 II (lot 14, étape E4) : module pur, ni DOM ni three (testé par
// tests/r44-limits.test.js). Source : POH R44 II (RTR 462), section 2, relue (docs/lot-14-sources.md § 2) :
// - p. 2-1 (21 fév. 2014) : Vne 130 KIAS jusqu'à 2 200 lb, 120 KIAS au-delà, autorotation 100 KIAS ; réductions avec
//   l'altitude et la température : plaque p. 2-9 ;
// - p. 2-9 (3 oct. 2002), plaque relue sur la page rendue : Vne (KIAS) à 2 200 lb et moins, par altitude-pression (ft)
//   et température extérieure (°C) ; « au-delà de 2 200 lb : -10 KIAS ; en autorotation : -30 KIAS » ; cases vides :
//   vol interdit ;
// - p. 2-7 (21 oct. 2016) : badin, hachures rouges à 100 KIAS (Vne moteur coupé), trait rouge à 130.
// Lecture du jeu (docs/lot-14-r44.md, décisions D9 et D38) :
// - entre les cases : interpolation linéaire en altitude et en température (le POH ne dit pas d'interpoler ; la case la
//   plus prudente serait l'autre choix, D9) ; une case vide prise dans l'interpolation (poids non nul) : vol interdit
//   (prudent : la limite entre la dernière case chiffrée et la première case vide n'est pas dite) ;
// - hors de la plaque : sous 0 ft, ligne de 0 ft ; sous -30 °C, colonne de -30 °C (la Vne monte quand il fait plus
//   froid : garder -30 °C est prudent) ; au-dessus de 14 000 ft ou de +40 °C : vol interdit (pas de ligne, pas de
//   colonne ; non relu au-delà de la plaque) ;
// - moteur coupé (autorotation) : valeur de la plaque moins 30 KIAS, quelle que soit la masse (D38 : p. 2-1 donne
//   « autorotation 100 KIAS » sans condition de masse, 130 - 30 au niveau de la mer ; les deux réductions de la plaque
//   ne sont pas cumulées).

export const LB = 0.45359237;   // kg par livre

// Plaque Vne p. 2-9 (KIAS, 2 200 lb et moins) ; null : vol interdit
export const VNE_PLATE = {
    hp: [0, 2000, 4000, 6000, 8000, 10000, 12000, 14000],
    oat: [-30, -20, -10, 0, 10, 20, 30, 40],
    cells: [
        [130, 130, 130, 130, 130, 130, 130, 130],
        [130, 130, 130, 130, 130, 130, 127, 123],
        [130, 130, 130, 130, 126, 122, 118, 114],
        [130, 130, 126, 122, 117, 113, 108, 103],
        [126, 122, 117, 112, 107, 101, 96, 91],
        [117, 112, 106, 101, 95, 90, 85, null],
        [107, 101, 95, 89, null, null, null, null],
        [95, 89, null, null, null, null, null, null],
    ],
};
export const VNE_HEAVY_LB = 2200;              // au-delà : -10 KIAS (p. 2-1, p. 2-9)
export const VNE_HEAVY_REDUCTION = 10;
export const VNE_ENGINE_OFF_REDUCTION = 30;    // autorotation (p. 2-1 : 100 KIAS ; p. 2-9 : -30 KIAS)

// Indice et part (0 -> 1) d'une valeur entre deux graduations d'un axe croissant ; null au-delà du bout de l'axe
function locate(axis, v) {
    if (v > axis[axis.length - 1]) return null;
    const x = Math.max(axis[0], v);
    let i = 0;
    while (i < axis.length - 2 && x > axis[i + 1]) i++;
    return [i, (x - axis[i]) / (axis[i + 1] - axis[i])];
}

// Vne de la plaque (KIAS, 2 200 lb et moins, moteur en marche) ; null : vol interdit
export function plateVne(pressureAltitudeFt, oatC) {
    if (!Number.isFinite(pressureAltitudeFt) || !Number.isFinite(oatC)) return null;
    const { hp, oat, cells } = VNE_PLATE;
    const row = locate(hp, pressureAltitudeFt), col = locate(oat, oatC);
    if (!row || !col) return null;
    const [i, u] = row, [j, w] = col;
    let sum = 0;
    for (const [a, wa] of [[i, 1 - u], [i + 1, u]]) {
        for (const [b, wb] of [[j, 1 - w], [j + 1, w]]) {
            const k = wa * wb;
            if (k === 0) continue;
            const cell = cells[a][b];
            if (cell === null) return null;
            sum += k * cell;
        }
    }
    return sum;
}

// Vne du jour (KIAS) : altitude-pression (ft), température extérieure (°C), masse (lb), moteur coupé (autorotation) ;
// null : vol interdit (case vide de la plaque, ou hors de la plaque)
export function r44Vne({ pressureAltitudeFt, oatC, massLb, engineOff = false }) {
    const plate = plateVne(pressureAltitudeFt, oatC);
    if (plate === null) return null;
    if (engineOff) return plate - VNE_ENGINE_OFF_REDUCTION;
    return plate - (massLb > VNE_HEAVY_LB ? VNE_HEAVY_REDUCTION : 0);
}

// Repères du badin du HUD et du carnet : Vne moteur en marche (power), moteur coupé (engineOff), celle qui s'applique
// (vne : moteur coupé si le moteur n'entraîne plus le rotor) ; null : vol interdit. massKg : masse de l'appareil (kg)
export function r44SpeedLimits({ pressureAltitudeFt, oatC, massKg, engineOff = false }) {
    const conditions = { pressureAltitudeFt, oatC, massLb: massKg / LB };
    const power = r44Vne(conditions), off = r44Vne({ ...conditions, engineOff: true });
    return { power, engineOff: off, vne: engineOff ? off : power, autorotation: Boolean(engineOff) };
}

// Le moteur entraîne-t-il encore le rotor ? Non (autorotation, p. 2-1 et 2-9) quand il est arrêté ou que les aiguilles
// du double compte-tours se séparent (régime du moteur sous celui du rotor : roue libre, autorotation d'entraînement
// poignée réduite, POH p. 4-11). Marge de 2 % (critère du jeu, non relu) : moteur entraînant, le rotor tourne ~0,5 % sous
// le moteur (glissement des courroies)
export function r44Autorotating({ running, enginePercent, rotorPercent }) {
    return !running || enginePercent < rotorPercent - 2;
}
