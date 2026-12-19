// Travail de fond étalé entre les images : tout ce qui se charge pendant le menu principal (relief, aérodromes, avions
// garés, maisons, rochers, fleurs, arbres...) est fait par tranches, et rend la main au navigateur entre elles.
// Avant (relevé du 26/11/2026, RTX 5070 Ti, qualité Haut) : des tranches de 25 à 120 ms, souvent plusieurs d'affilée
// entre deux images, faisaient des images de 60 à 400 ms pendant les 3 s qui suivent l'affichage du menu.
// Règle : une tranche s'arrête dès qu'elle dépasse SLICE_MS (overBudget) ; nextSlice() reprend dans une nouvelle tâche,
// et attend l'image suivante quand il s'est passé plus de FRAME_MS depuis le début de la dernière image : tout ce qui a
// tourné depuis compte (dessin compris, et le travail qui ne passe pas par ici : lecture des modèles 3D, réseau...) ; il
// reste toujours du temps pour la prochaine image. afterFrame() : reprise au début de l'image suivante, pour un morceau
// qui ne se découpe pas (il a alors l'intervalle entier pour lui). Page cachée (pas d'images) : on ne les attend pas.
// Pur côté logique (horloge et attentes injectables) : voir tests/frame-budget.test.js
const SLICE_MS = 5;     // ms de travail d'affilée au plus (une tranche)
const FRAME_MS = 8;     // ms après le début d'une image : au-delà, la tranche suivante attend l'image d'après
const CALM_GAP_MS = 50; // ms entre deux images : au-delà, la page n'est plus calme (voir calmFor ; choisi au banc, US-149)

class FrameBudget {
    // now : horloge (ms) ; nextTask(fn) : fn dans une nouvelle tâche ; nextFrame(fn) : fn après la prochaine image ;
    // hidden() : vrai quand la page n'a pas d'images (onglet caché)
    // Tranches chronométrées (US-149) : onSlice(début, fin), appelé à la fin de chaque tranche (nextSlice, afterFrame,
    // oneByFrame) faite d'un seul tenant depuis sa reprise : aucune image entre les deux, et sameTask() vrai (marque de
    // tâche posée à la reprise, pas encore passée : le travail n'a pas attendu autre chose entre-temps). Voir OffFrameWork.js
    constructor({ now, nextTask, nextFrame, hidden = () => false, onSlice = null, taskMark = null } = {}) {
        this.now = now;
        this.nextTask = nextTask;
        this.nextFrame = nextFrame;
        this.hidden = hidden;
        this.sliceStart = now();
        this.frameAt = -Infinity;   // début de la dernière image
        this.calmSince = now();     // (voir calmFor)
        this.frames = 0;            // images vues (pour les tests)
        this._turns = [];           // (voir oneByFrame)
        this.spread = true;         // (voir oneByFrame, setSpread)
        this.onSlice = onSlice;
        this.taskMark = taskMark;   // () => fonction qui dit si l'on est encore dans la tâche de la reprise
        this._slice = null;         // { frames, sameTask } de la tranche en cours, depuis sa reprise
    }

    // Reprise d'une tranche (sliceStart vient d'être posé)
    _resumed() {
        if (this.onSlice) this._slice = { frames: this.frames, sameTask: this.taskMark?.() ?? (() => true) };
    }

    // Fin de la tranche en cours (avant une attente) : chronométrée si elle a été faite d'un seul tenant
    _endSlice() {
        const slice = this._slice;
        this._slice = null;
        if (slice && slice.frames === this.frames && slice.sameTask()) this.onSlice(this.sliceStart, this.now());
    }

    // Début d'une image (requestAnimationFrame)
    frame() {
        const now = this.now();
        if (now - this.frameAt >= CALM_GAP_MS) this.calmSince = now;
        this.frameAt = now;
        this.frames++;
    }

    // Depuis combien de temps (ms) la page est calme : images d'affilée à moins de CALM_GAP_MS l'une de l'autre (US-149 :
    // envoi des canvas par la minuterie du journal, pas pendant les rafales du chargement)
    calmFor() {
        return this.now() - this.calmSince;
    }

    // Vrai quand la tranche en cours a assez duré : la finir par await nextSlice()
    overBudget() {
        return this.now() - this.sliceStart > SLICE_MS;
    }

    // Fin de la tranche : reprise dans une nouvelle tâche, ou après la prochaine image s'il s'est passé plus de FRAME_MS
    // depuis le début de la dernière
    // (vérifié aussi à la reprise : plusieurs travaux de fond se partagent l'image ; quand c'est son tour, il peut s'être
    // passé plus de FRAME_MS, à cause des autres : alors l'image d'après. Mesuré le 29/11/2026 : cinq travaux repris
    // chacun peu après le début de l'image, 39 ms d'affilée)
    nextSlice() {
        this._endSlice();
        if (this._late()) return this._resume((fn) => this._frameStart(fn));
        return new Promise((resolve) => this.nextTask(() => {
            const go = () => {
                this.sliceStart = this.now();
                this._resumed();
                resolve();
            };
            if (this._late()) this._frameStart(go);
            else go();
        }));
    }

    _late() {
        return this.now() - this.frameAt >= FRAME_MS && !this.hidden();
    }

    // fn au début d'un intervalle entre deux images : après la prochaine image, et si d'autres tâches (fins de décodage,
    // réseau) ont pris plus de FRAME_MS avant son tour, après celle d'après (trois images au plus : rien n'attend toujours)
    _frameStart(fn, tries = 0) {
        this.nextFrame(() => {
            if (tries < 3 && this._late()) this._frameStart(fn, tries + 1);
            else fn();
        });
    }

    // Reprise au début de l'image suivante (morceau qui ne se découpe pas)
    afterFrame() {
        this._endSlice();
        return this._resume(this.hidden() ? this.nextTask : (fn) => this._frameStart(fn));
    }

    // Une reprise par image, dans l'ordre d'arrivée : pour lancer des décodages (images, sons) dont la fin coûte chacune
    // quelques ms au fil principal ; lancés tous ensemble, ces fins s'entassaient entre deux images (relevé du
    // 29/11/2026 : une douzaine de 3 à 6 ms, une image de 64 ms)
    // Seulement tant que spread est vrai (menu principal) : ensuite, plus d'attente (setSpread(false) libère la file : en
    // vol, une texture attendue ne doit pas arriver des secondes plus tard sur une machine lente)
    oneByFrame() {
        if (!this.spread) return Promise.resolve();
        this._endSlice();
        return new Promise((resolve) => {
            this._turns.push(resolve);
            if (this._turns.length === 1) this._nextTurn();
        });
    }

    setSpread(on) {
        this.spread = on;
        if (!on) for (const resolve of this._turns.splice(0)) resolve();
    }

    _nextTurn() {
        this.afterFrame().then(() => {
            this._turns.shift()?.();
            if (this._turns.length) this._nextTurn();
        });
    }

    // Tranche finie seulement si elle a assez duré (dans les boucles : await budget.pause())
    pause() {
        return this.overBudget() ? this.nextSlice() : null;
    }

    _resume(wait) {
        return new Promise((resolve) => wait(() => {
            this.sliceStart = this.now();
            this._resumed();
            resolve();
        }));
    }
}

// Instance de la page : horloge performance.now, nouvelle tâche par MessageChannel (sans le délai de 4 ms des
// setTimeout imbriqués), image suivante par requestAnimationFrame (au plus 100 ms : rien ne reste en attente si les
// images s'arrêtent), puis une tâche (le travail reprend après le dessin, pas avant)
// (hors navigateur, tests Node : nouvelle tâche par setTimeout, pas d'images)
function pageBudget() {
    if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') {
        const later = (fn) => setTimeout(fn, 0);
        return new FrameBudget({ now: () => performance.now(), nextTask: later, nextFrame: later });
    }
    const queue = [];
    const channel = new MessageChannel();
    channel.port1.onmessage = () => queue.shift()?.();
    const nextTask = (fn) => {
        queue.push(fn);
        channel.port2.postMessage(0);
    };
    // Marque de tâche (US-149, tranches chronométrées) : un message posé à la reprise ; tant qu'il n'est pas passé, on est
    // encore dans la tâche de la reprise (ou dans une qui l'a précédé : majorant sans importance, aucune image entre-temps)
    const marks = new MessageChannel();
    let marksPosted = 0, marksSeen = 0;
    marks.port1.onmessage = () => { marksSeen++; };
    const taskMark = () => {
        const mark = ++marksPosted;
        marks.port2.postMessage(0);
        return () => marksSeen < mark;
    };
    const budget = new FrameBudget({
        now: () => performance.now(),
        taskMark,
        nextTask,
        nextFrame: (fn) => {
            let done = false;
            const go = () => {
                if (done) return;
                done = true;
                nextTask(fn);
            };
            requestAnimationFrame(go);
            setTimeout(go, 100);
        },
        hidden: () => document.hidden,
    });
    const tick = () => {
        budget.frame();
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return budget;
}

const frameBudget = pageBudget();

export { FrameBudget, frameBudget, SLICE_MS, FRAME_MS, CALM_GAP_MS };
