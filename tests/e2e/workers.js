// Nombre de simulateurs (workers Playwright) en parallèle (06/12/2026, chantier outillage-rapide).
// Défaut inchangé (01/12/2026, PC utilisable pendant les tests) : au plus 3, jamais plus du quart des cœurs logiques.
// ESME_E2E_WORKERS=N : N simulateurs (entier de 1 à 16), sans la limite du quart des cœurs (ex. la nuit, poste libre).
// Valeur invalide : défaut, avec un avertissement.
export function e2eWorkers(env = process.env, cores = 1, warn = console.warn) {
    const fallback = Math.min(3, Math.max(1, Math.floor(cores / 4)));
    const raw = env.ESME_E2E_WORKERS;
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 16) return n;
    warn(`[e2e] ESME_E2E_WORKERS=${raw} invalide (entier de 1 à 16) : ${fallback} simulateurs`);
    return fallback;
}
