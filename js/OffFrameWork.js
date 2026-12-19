// Travail du jeu fait hors des images, chronométré et nommé (US-149, 19/12/2026). L'enregistreur d'à-coups
// (js/sim/FreezeRecorder.js) ne mesure que le rappel d'image du jeu : un trou « hors image » de plus de 100 ms ne disait
// pas ce qui l'avait rempli (rapport v725 de l'iPad : 220 et 189 ms, Safari sans tâches longues). Chaque travail du jeu
// fait entre deux images et chronométré ici à WORK_MS ou plus est gardé (nom, début, fin) ; l'à-coup dont le trou le
// contient le nomme dans ses `parts` (« minuterie du journal 267 ms »), gardées dans le rapport envoyé.
// Travaux chronométrés : minuterie du journal et envoi des canvas (FreezeRecorder), son (simulator.js : contexte audio),
// préchauffage du menu et tranches de fond (FrameBudget : tranche de plus de WORK_MS, nommée d'après son appelant),
// chargeurs (OBJ lus dans le fil principal : Utils3d ; décor ; construction des modèles), premier usage du programme de la
// table du ciel (AtmosphereRenderer.prepare : « préchauffage table du ciel »).
// Un travail chronométré dans un autre n'est noté qu'une fois, sous le nom du premier (le plus large).
// Classe pure (horloge fournie) : tests/acoups-chargement.test.js.
import { frameBudget } from './FrameBudget.js';

export const WORK_MS = 50;   // ms : travail gardé et nommé
const KEEP = 200;            // derniers travaux gardés

export class OffFrameWork {
    constructor({ now, minMs = WORK_MS, keep = KEEP } = {}) {
        this.now = now;
        this.minMs = minMs;
        this.keep = keep;
        this.works = [];   // { nom, debut, fin, ms } (ms de l'horloge, performance.now)
        this.depth = 0;
    }

    // Travail fait de start à end (ms) : gardé s'il a duré minMs ou plus
    note(name, start, end) {
        const ms = end - start;
        if (!(ms >= this.minMs)) return;
        this.works.push({ nom: name, debut: start, fin: end, ms });
        if (this.works.length > this.keep) this.works.splice(0, this.works.length - this.keep);
    }

    // fn() chronométré sous ce nom (rend son résultat ; dans un autre travail chronométré : compté dans celui-là)
    run(name, fn) {
        if (this.depth) return fn();
        this.depth++;
        const start = this.now();
        try {
            return fn();
        } finally {
            this.depth--;
            this.note(name, start, this.now());
        }
    }

    // Fonction enveloppée : chaque appel chronométré sous ce nom (rappels des chargeurs, minuteries)
    wrap(name, fn) {
        const self = this;
        return function (...args) {
            return self.run(name, () => fn.apply(this, args));
        };
    }

    // Travaux faits tout entiers entre from et to (ms)
    within(from, to) {
        return this.works.filter((w) => w.debut >= from - 1 && w.fin <= to + 1);
    }

    // Relevé (esmeFreezes().travaux) : ms arrondies
    list() {
        return this.works.map((w) => ({ nom: w.nom, debut: Math.round(w.debut), fin: Math.round(w.fin), ms: Math.round(w.ms) }));
    }
}

// Nom d'une tranche de fond d'après son appelant (pile d'appels : première fonction hors de FrameBudget et d'ici) :
// « préchauffage » (menu : Warmup.js ; écran de chargement : WorldLoading.js), sinon « chargeur <fichier> <fonction> »
// (construction des modèles, du relief, du décor). Formats de Chromium (« at f (…/Scenery.js:12:3) ») et de WebKit
// (« f@…/Scenery.js:12:3 »)
export function sliceName(stack) {
    for (const line of String(stack ?? '').split('\n')) {
        const match = line.match(/(?:at\s+(?:async\s+)?([^\s(]*)\s*\()?(?:([^\s@(]*)@)?[^\s(@]*\/([\w.-]+\.m?js)(?:\?[^:)]*)?:\d+/);
        if (!match) continue;
        const file = match[3];
        if (/^(FrameBudget|OffFrameWork)\.js$/.test(file)) continue;
        if (/^(Warmup|WorldLoading)\.js$/.test(file)) return 'préchauffage';
        const fn = (match[1] || match[2] || '').replace(/^(?:async\s+)?(?:Object\.|new\s+)?/, '').split('.').pop();
        return `chargeur ${file}${fn ? ` ${fn}` : ''}`;
    }
    return 'tranche de fond';
}

// Instance de la page (horloge performance.now)
export const offFrameWork = new OffFrameWork({ now: () => performance.now() });
// Tranches de fond de FrameBudget faites d'un seul tenant : gardées à WORK_MS ou plus, nommées d'après leur appelant
// (pile lue seulement pour celles-là) ; pas dans un travail déjà chronométré (compté dans celui-là)
frameBudget.onSlice = (start, end) => {
    if (end - start < offFrameWork.minMs || offFrameWork.depth) return;
    offFrameWork.note(sliceName(new Error().stack), start, end);
};
