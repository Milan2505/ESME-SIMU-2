// Qualité de la liaison avec chaque joueur (lot 10, point 4, 03/12/2026), affichée dans la liste « En ligne ». D'après
// les messages reçus de lui sur les 10 dernières secondes : pertes (trous dans ses numéros de message), gigue (écart du
// délai réception - envoi au plus court, horloges comprises : seule la variation compte), silence depuis le dernier.
// Seuils (non relus, aucune source : réglés sur ce que le tampon des avions distants absorbe, SnapshotBuffer.js, retard
// de 0,2 s, allongé jusqu'à 0,4 s selon la gigue, pour des messages toutes les 0,15 s) : bonne jusqu'à 5 % de pertes et 120 ms de gigue, moyenne jusqu'à 20 %
// et 400 ms, mauvaise au-delà (ou plus de 3 s sans message). Pur.

const WINDOW = 10000;    // ms
const LEVELS = [
    { level: 'bonne', loss: 0.05, jitter: 120, silence: 1500 },
    { level: 'moyenne', loss: 0.2, jitter: 400, silence: 3000 },
];

class LinkStats {
    constructor() {
        this.messages = [];   // [réception (ms), numéro, envoi (ms) ou NaN]
    }

    record(receivedAt, n, sent) {
        if (!Number.isFinite(receivedAt) || !Number.isFinite(n)) return;
        this.messages.push([receivedAt, n, Number.isFinite(sent) ? sent : NaN]);
        while (this.messages.length && this.messages[0][0] < receivedAt - WINDOW) this.messages.shift();
    }

    // { loss (0 -> 1), jitter (ms), silence (ms), level : 'bonne' | 'moyenne' | 'mauvaise' }, ou null sans assez de messages
    summary(now) {
        const m = this.messages.filter(([at]) => at >= now - WINDOW);
        const silence = this.messages.length ? now - this.messages[this.messages.length - 1][0] : Infinity;
        if (m.length < 3) return silence > LEVELS[1].silence && this.messages.length ? { loss: 1, jitter: 0, silence, level: 'mauvaise' } : null;
        const numbers = m.map((x) => x[1]);
        const expected = Math.max(...numbers) - Math.min(...numbers) + 1;
        const loss = Math.max(0, 1 - m.length / expected);
        const delays = m.map(([at, , sent]) => at - sent).filter(Number.isFinite).sort((a, b) => a - b);
        // (gigue : 90e centile moins le plus court ; sans instant d'envoi, ancienne version du jeu : non mesurée)
        const jitter = delays.length >= 3 ? delays[Math.floor(0.9 * (delays.length - 1))] - delays[0] : 0;
        const level = LEVELS.find((l) => loss <= l.loss && jitter <= l.jitter && silence <= l.silence)?.level ?? 'mauvaise';
        return { loss, jitter, silence, level };
    }
}

export { LinkStats };
