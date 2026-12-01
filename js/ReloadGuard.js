// Rechargements automatiques du jeu (contexte WebGL perdu ou non restauré, affichage bloqué : recoverFromFreeze dans
// simulator.js) comptés dans le stockage de l'onglet (pur, stockage donné). Audit du 01/12/2026 : sans plafond, un appareil
// dont le menu même fait perdre le contexte (iPhone à la limite de sa mémoire, pilote instable) rechargeait la page toutes
// les 5 à 10 s sans fin, sans même laisser ouvrir les Paramètres. Au plus MAX_RELOADS en RELOAD_WINDOW, puis message
export const RELOADS_KEY = 'esme-rechargements';
export const MAX_RELOADS = 3;
export const RELOAD_WINDOW = 10 * 60 * 1000;   // ms

const recent = (storage, now) => {
    let list;
    try { list = JSON.parse(storage().getItem(RELOADS_KEY) ?? '[]'); } catch { list = []; }
    return Array.isArray(list) ? list.filter((t) => typeof t === 'number' && now - t < RELOAD_WINDOW && t <= now) : [];
};

// Rechargement automatique permis ? Oui : compté (à faire juste avant de recharger). Stockage refusé : permis (comme avant)
export function allowReload(storage, now = Date.now()) {
    const list = recent(storage, now);
    if (list.length >= MAX_RELOADS) return false;
    list.push(now);
    try { storage().setItem(RELOADS_KEY, JSON.stringify(list)); } catch { /* stockage indisponible */ }
    return true;
}

// Rechargement demandé par le joueur (bouton du message) : compte remis à zéro
export function resetReloads(storage) {
    try { storage().removeItem(RELOADS_KEY); } catch { /* stockage indisponible */ }
}
