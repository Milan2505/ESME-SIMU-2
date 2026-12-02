// Ligne d'aide des armes (« Clic gauche ou → : tirer… », WeaponHud.js), 02/12/2026 : gardée, masquable par une touche
// (F1, voir simulator.js), et masquée d'elle-même après HELP_FLIGHTS vols où elle a été montrée (F-15 armé). Le choix du
// joueur (F1) l'emporte ensuite sur le compte. Pur : l'état est un objet, rangé dans localStorage par simulator.js
// (clé esme-aide-armes).
export const HELP_FLIGHTS = 5;
export const HELP_KEY = 'esme-aide-armes';

// État lu (texte JSON ou rien) : { flights : vols où l'aide a été montrée, choice : true / false (F1) ou null }
export function readHelp(text) {
    try {
        const s = JSON.parse(text ?? 'null');
        return {
            flights: Number.isFinite(s?.flights) && s.flights >= 0 ? Math.floor(s.flights) : 0,
            choice: typeof s?.choice === 'boolean' ? s.choice : null,
        };
    } catch {
        return { flights: 0, choice: null };
    }
}

// Aide montrée : choix du joueur, sinon pendant les HELP_FLIGHTS premiers vols
export function helpVisible(state) {
    return state.choice ?? state.flights < HELP_FLIGHTS;
}

// Un vol de plus où l'aide des armes est à l'écran (compté une fois par vol par l'appelant) ; rend le nouvel état
export function countHelpFlight(state) {
    return { ...state, flights: Math.min(state.flights + 1, 1000) };
}

// F1 : montrée <-> masquée, choix gardé ; rend le nouvel état
export function toggleHelp(state) {
    return { ...state, choice: !helpVisible(state) };
}
