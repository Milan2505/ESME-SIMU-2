// Fenêtre « Commandes > Pannes » (lot 11, étape 3a ; sur le modèle de DevicesWindow.js) : pannes programmables de
// l'appareil piloté (catalogue de Failures.js), groupées (électricité, moteur, instruments…). Pour chacune : état (armée,
// active depuis…), Remettre en état, Procédure ; un appui sur son nom déplie ses réglages : paramètres (côté, palier,
// instrument, cause, circuit, rallumage ; volets dissymétriques : « volet figé : gauche / droit »), déclencheur
// (maintenant, après N s, à N ft en passant au-dessus / au-dessous, à N kt en accélérant / en ralentissant, aléatoire de
// moyenne N min) et Armer. Ligne « Une panne au hasard » : tirée à l'armement parmi toutes celles de l'appareil, gardée
// secrète jusqu'à ce qu'elle parte. « Tout remettre en état » en bas.
// Leçon en cours : tout grisé sauf Procédure (la leçon pilote ses pannes). Hors vol (menu, hangar, choix du départ) :
// grisé aussi (les pannes se programment pour le vol en cours, remises à zéro à chaque départ). Multijoueur : n'agit
// que sur son propre avion (aucune liste de joueurs, rien d'envoyé).
// Procédure : petite fenêtre déplaçable (Draggable.js) posée sur l'écran de vol, lisible en vol (ProcedurePanel).
// Bilingue (FR / EN, choix gardé dans le navigateur). DOM seul, aucune texture (budget mémoire de l'iPhone).
import { procedureFor, READING_LABELS } from './FailureProcedures.js';
import { makeDraggable } from './Draggable.js';

const s = (fr, en) => ({ fr, en });
const LANG_KEY = 'esme-pannes-langue';
const RANDOM_ROW = 'random';
const REFRESH_MS = 500;
const AIRCRAFT_LABELS = { c172: 'Cessna 172P', f15: 'F-15C', r44: 'Robinson R44 II' };

const TEXT = {
    title: s('Pannes', 'Failures'),
    intro: s('Pannes de votre appareil seulement : en ligne, rien n\'est envoyé aux autres joueurs. Hauteur : au-dessus du terrain de départ ; vitesse : vitesse indiquée vraie (pas celle d\'un anémomètre en panne). Appuyez sur une panne pour la programmer.',
        'Failures of your own aircraft only: online, nothing is sent to other players. Height: above the departure field; speed: true indicated airspeed (not a failed airspeed indicator\'s). Tap a failure to set it.'),
    lesson: s('Leçon en cours : la leçon pilote ses pannes. Fenêtre en lecture seule.', 'Lesson in progress: the lesson drives its own failures. Read only.'),
    noFlight: s('Choisissez un départ : les pannes se programment pour le vol en cours (remises à zéro à chaque départ).',
        'Choose a departure first: failures are set for the current flight (cleared at each departure).'),
    empty: s('Aucune panne proposée pour cet appareil.', 'No failure available for this aircraft.'),
    random: s('Une panne au hasard', 'A random failure'), randomGroup: s('Au hasard', 'Random'),
    randomHint: s('tirée à l\'armement parmi toutes celles de l\'appareil, gardée secrète jusqu\'à ce qu\'elle parte',
        'drawn when armed among all of this aircraft\'s failures, kept secret until it happens'),
    arm: s('Armer', 'Arm'), disarm: s('Désarmer', 'Disarm'), repair: s('Remettre en état', 'Repair'),
    repairAll: s('Tout remettre en état', 'Repair all'), procedure: s('Procédure', 'Procedure'), close: s('Fermer', 'Close'),
    trigger: s('Déclencheur', 'Trigger'), direction: s('Sens', 'Direction'),
    none: s('—', '—'), armed: s('armée', 'armed'), active: s('ACTIVE depuis', 'ACTIVE for'),
    armedRandom: (n) => s(`${n} panne${n > 1 ? 's' : ''} au hasard armée${n > 1 ? 's' : ''}`, `${n} random failure${n > 1 ? 's' : ''} armed`),
    badValue: s('Valeur à corriger : un nombre positif.', 'Please enter a positive number.'),
    armedOk: s('Panne armée.', 'Failure armed.'), triggeredOk: s('Panne active.', 'Failure active.'),
    repairedAll: s('Tout est remis en état.', 'Everything repaired.'),
    procedureTitle: s('Procédure', 'Procedure'),
    notPublic: s('Pas de procédure publique : le manuel de vol du F-15 (T.O. 1F-15A-1) n\'est pas public. Conseil du jeu, non relu :',
        'No public procedure: the F-15 flight manual (T.O. 1F-15A-1) is not public. Game advice, not checked:'),
    source: s('Source', 'Source'),
};
const KINDS = {
    now: s('maintenant', 'now'), delay: s('après un délai', 'after a delay'), altitude: s('à une hauteur', 'at a height'),
    speed: s('à une vitesse', 'at a speed'), random: s('aléatoire', 'random'),
};
const UNITS = { delay: 's', altitude: 'ft', speed: 'kt', random: s('min (moyenne)', 'min (mean)') };
const DEFAULT_VALUES = { delay: 60, altitude: 500, speed: 60, random: 5 };
const DIRECTIONS = {
    altitude: { above: s('en passant au-dessus de', 'climbing through'), below: s('en passant au-dessous de', 'descending through') },
    speed: { above: s('en accélérant au-delà de', 'accelerating through'), below: s('en ralentissant sous', 'slowing through') },
};
const GROUPS = {
    electricite: s('Électricité', 'Electrical'), vide: s('Dépression', 'Vacuum'), moteur: s('Moteur', 'Engine'),
    instruments: s('Instruments', 'Instruments'), volets: s('Volets', 'Flaps'), radio: s('Radio', 'Radio'),
    hydraulique: s('Hydraulique', 'Hydraulics'), transmission: s('Transmission', 'Drive system'),
};
const PARAM_NAMES = {
    side: s('Côté', 'Side'), level: s('Palier', 'Level'), instrument: s('Instrument', 'Instrument'), cause: s('Cause', 'Cause'),
    circuit: s('Circuit', 'Circuit'), relight: s('Rallumage', 'Relight'),
};
const PARAM_VALUES = {
    gauche: s('gauche', 'left'), droite: s('droite', 'right'),
    legere: s('légère (75 % de la puissance)', 'light (75 % power)'), forte: s('forte (50 % de la puissance)', 'severe (50 % power)'),
    glace: s('glace (la réchauffe Pitot la dégage)', 'ice (pitot heat clears it)'), insectes: s('insectes (rien ne la dégage)', 'insects (nothing clears it)'),
    asi: s('anémomètre', 'airspeed indicator'), alt: s('altimètre', 'altimeter'), vsi: s('variomètre', 'vertical speed indicator'),
    ai: s('horizon artificiel', 'attitude indicator'), dg: s('conservateur de cap', 'heading indicator'), tach: s('compte-tours', 'tachometer'),
    pc1: s('PC-1', 'PC-1'), pc2: s('PC-2', 'PC-2'), utility: s('UTILITY', 'UTILITY'), all: s('tous (commandes quasi perdues)', 'all (controls nearly lost)'),
    false: s('après remise en état', 'after repair'), true: s('permis pendant la panne', 'allowed during the failure'),
};
// Libellés propres à une panne : volets dissymétriques, côté du volet FIGÉ (Systems.flapJammedSide)
const PARAM_OVERRIDES = {
    flapsSplit: { side: { name: s('Volet figé', 'Jammed flap'), values: { gauche: s('gauche', 'left'), droite: s('droit', 'right') } } },
    jetEngine: { side: { name: s('Réacteur éteint', 'Dead engine') } },
};
// Précisions sous le nom d'une panne
const HINTS = {
    carbIce: s('givrage le plus sévère quelle que soit la météo : sans réchauffe, moteur arrêté vers 15 min', 'most severe icing whatever the weather: without carb heat, the engine stops after about 15 min'),
    jetEngine: s('le modèle n\'a pas de lacet de poussée dissymétrique', 'the model has no asymmetric thrust yaw'),
};

// --- Parties pures (testées par tests/failures-window.test.js) ---------------------------------------------------

// Déclencheur de Failures.arm d'après les champs de la fenêtre ; null si la valeur n'est pas un nombre positif
function buildTrigger(kind, value, direction = 'above') {
    if (kind === 'now') return { kind };
    const v = Number(String(value).replace(',', '.'));
    if (!KINDS[kind] || String(value).trim() === '' || !Number.isFinite(v) || v < 0) return null;
    if (kind === 'delay') return { kind, seconds: v };
    if (kind === 'random') return { kind, meanMinutes: v };
    const dir = direction === 'below' ? 'below' : 'above';
    return kind === 'altitude' ? { kind, feet: v, direction: dir } : { kind, knots: v, direction: dir };
}

// Durée (s) en texte court : « 45 s », « 2 min 05 s », « 1 h 02 min »
function formatDuration(seconds) {
    const t = Math.max(0, Math.floor(seconds));
    if (t < 60) return `${t} s`;
    const m = Math.floor(t / 60);
    if (m < 60) return `${m} min ${String(t % 60).padStart(2, '0')} s`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// État d'une panne armée en texte (time : temps de vol du module)
function describeArmed(armed, time, lang = 'fr') {
    const t = armed.trigger;
    const n = (v) => String(Math.round(v * 10) / 10).replace('.', lang === 'fr' ? ',' : '.');
    let what;
    if (t.kind === 'delay') what = lang === 'fr' ? `dans ${formatDuration((armed.due ?? time) - time)}` : `in ${formatDuration((armed.due ?? time) - time)}`;
    else if (t.kind === 'random') what = lang === 'fr' ? `aléatoire, moyenne ${n(t.meanMinutes)} min` : `random, mean ${n(t.meanMinutes)} min`;
    else if (t.kind === 'altitude') what = `${DIRECTIONS.altitude[t.direction][lang]} ${n(t.feet)} ft`;
    else if (t.kind === 'speed') what = `${DIRECTIONS.speed[t.direction][lang]} ${n(t.knots)} kt`;
    else what = KINDS[t.kind]?.[lang] ?? t.kind;
    return `${TEXT.armed[lang]} : ${what}`;
}

// Libellés d'un paramètre de panne (nom, valeur) dans la langue
function paramName(id, name, lang) {
    return (PARAM_OVERRIDES[id]?.[name]?.name ?? PARAM_NAMES[name] ?? s(name, name))[lang];
}
function paramValue(id, name, value, lang) {
    return (PARAM_OVERRIDES[id]?.[name]?.values?.[String(value)] ?? PARAM_VALUES[String(value)] ?? s(String(value), String(value)))[lang];
}

// --- Procédure : petite fenêtre déplaçable sur l'écran de vol ------------------------------------------------------
class ProcedurePanel {
    // node : <div id="pannes-procedure"> (entête .carte-entete, titre, × ; corps) ; controls : commandes du jeu proposées
    // sous une procédure, { nom: { label(lang) -> texte, run() } } ; shownWhen() : faux -> refermée (hors vol : menu,
    // hangar, choix du départ ; vérifié deux fois par seconde tant qu'elle est montrée)
    constructor(node, { controls = {}, shownWhen = () => true } = {}) {
        this.node = node;
        this.controls = controls;
        this.shownWhen = shownWhen;
        this._timer = 0;
        this.titleNode = node.querySelector('#pannes-procedure-titre');
        this.bodyNode = node.querySelector('#pannes-procedure-corps');
        this.current = null;
        node.querySelector('#pannes-procedure-fermer').addEventListener('click', () => this.hide());
        makeDraggable(node, node.querySelector('.carte-entete'), 'esme-fenetre-procedure');
    }

    get shown() {
        return !this.node.hidden;
    }

    show(aircraft, id, lang) {
        const p = procedureFor(aircraft, id);
        if (!p) return false;
        this.current = { aircraft, id, lang };
        this.titleNode.textContent = p.title[lang];
        const parts = [];
        if (!p.publicProcedure) {
            const warn = document.createElement('p');
            warn.className = 'pannes-avis';
            warn.textContent = TEXT.notPublic[lang];
            parts.push(warn);
        }
        const list = document.createElement('ol');
        for (const step of p.steps) {
            const item = document.createElement('li');
            item.textContent = step[lang];
            list.append(item);
        }
        parts.push(list);
        for (const name of p.controls) {
            const control = this.controls[name];
            if (!control) continue;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'pannes-commande';
            button.textContent = control.label(lang);
            button.addEventListener('click', () => { control.run(); button.textContent = control.label(lang); });
            parts.push(button);
        }
        const source = document.createElement('p');
        source.className = 'pannes-source';
        source.textContent = `${TEXT.source[lang]} : ${p.source} · ${READING_LABELS[p.reading][lang]}`;
        parts.push(source);
        this.bodyNode.replaceChildren(...parts);
        this.node.hidden = false;
        clearInterval(this._timer);
        this._timer = setInterval(() => { if (!this.shownWhen()) this.hide(); }, REFRESH_MS);
        return true;
    }

    hide() {
        clearInterval(this._timer);
        this._timer = 0;
        this.node.hidden = true;
        this.current = null;
    }
}

// --- Fenêtre ------------------------------------------------------------------------------------------------------
class FailuresWindow {
    // dialog : <dialog id="pannes-dialog"> ; failures : Failures (module du vol en cours) ; aircraft() : type piloté ;
    // lang : 'fr' | 'en' (sinon : choix gardé) ; onChange(action, id) : après chaque geste de la fenêtre ;
    // lessonActive() : leçon en cours (fenêtre grisée) ; inFlight() : un vol en cours (sinon grisée) ; procedure :
    // ProcedurePanel
    constructor({ dialog, failures, aircraft = () => failures.aircraft, lang = null, onChange = () => {}, lessonActive = () => false,
        inFlight = () => true, procedure = null }) {
        this.dialog = dialog;
        this.failures = failures;
        this.aircraft = aircraft;
        this.onChange = onChange;
        this.lessonActive = lessonActive;
        this.inFlight = inFlight;
        this.procedure = procedure;
        let saved = null;
        try { saved = localStorage.getItem(LANG_KEY); } catch { /* stockage indisponible */ }
        this.lang = lang ?? (saved === 'en' ? 'en' : 'fr');
        this.listNode = dialog.querySelector('#pannes-liste');
        this.noticeNode = dialog.querySelector('#pannes-avis');
        this.messageNode = dialog.querySelector('#pannes-message');
        this.expanded = null;          // panne dont les réglages sont dépliés
        this._hidden = new Set();      // pannes armées « au hasard » : gardées secrètes
        this._renderedFor = null;
        this._timer = 0;
        this._rows = new Map();        // id -> { row, state, buttons… }

        dialog.querySelector('#pannes-fermer').addEventListener('click', () => this.close());
        dialog.querySelector('#pannes-tout-reparer').addEventListener('click', () => this.repairAll());
        dialog.addEventListener('close', () => { clearInterval(this._timer); this._timer = 0; });
        for (const button of dialog.querySelectorAll('[data-pannes-langue]')) {
            button.addEventListener('click', () => this.setLanguage(button.dataset.pannesLangue));
        }
    }

    get isOpen() {
        return this.dialog.open;
    }

    get locked() {
        return this.lessonActive() || !this.inFlight();
    }

    open() {
        this._say('');
        if (!this.dialog.open) this.dialog.showModal();
        this.render();
        clearInterval(this._timer);
        this._timer = setInterval(() => this.refresh(), REFRESH_MS);
    }

    close() {
        if (this.dialog.open) this.dialog.close();
    }

    setLanguage(lang) {
        this.lang = lang === 'en' ? 'en' : 'fr';
        try { localStorage.setItem(LANG_KEY, this.lang); } catch { /* stockage indisponible */ }
        this.render();
        if (this.procedure?.current) this.procedure.show(this.procedure.current.aircraft, this.procedure.current.id, this.lang);
    }

    // Tout remis en état, déclencheurs retirés (bouton et fonction des périphériques) ; refusé pendant une leçon
    repairAll() {
        if (this.locked) return false;
        this.failures.repairAll();
        this._hidden.clear();
        this._say(TEXT.repairedAll[this.lang]);
        this.onChange('repairAll', null);
        this.refresh();
        return true;
    }

    _say(text, error = false) {
        if (!this.messageNode) return;
        this.messageNode.textContent = text;
        this.messageNode.classList.toggle('erreur', error);
    }

    // Construction complète (ouverture, autre appareil, autre vol, autre langue)
    render() {
        const lang = this.lang;
        const catalog = this.inFlight() ? this.failures.catalog : [];
        this._renderedFor = `${this.failures.aircraft}|${lang}|${catalog.length}`;
        for (const button of this.dialog.querySelectorAll('[data-pannes-langue]')) button.classList.toggle('actif', button.dataset.pannesLangue === lang);
        this.dialog.querySelector('#pannes-titre').textContent = `${TEXT.title[lang]} · ${AIRCRAFT_LABELS[this.failures.aircraft] ?? AIRCRAFT_LABELS[this.aircraft()] ?? ''}`;
        this.dialog.querySelector('#pannes-intro').textContent = TEXT.intro[lang];
        this.dialog.querySelector('#pannes-tout-reparer').textContent = TEXT.repairAll[lang];
        this.dialog.querySelector('#pannes-fermer').textContent = TEXT.close[lang];
        this._rows.clear();
        const parts = [];
        if (this.inFlight() && !catalog.length) {
            const empty = document.createElement('p');
            empty.className = 'pannes-vide';
            empty.textContent = TEXT.empty[lang];
            parts.push(empty);
        }
        let group = null;
        for (const entry of catalog) {
            if (entry.group !== group) {
                group = entry.group;
                const title = document.createElement('h4');
                title.className = 'pannes-groupe';
                title.textContent = (GROUPS[group] ?? s(group, group))[lang];
                parts.push(title);
            }
            parts.push(this._row(entry));
        }
        if (catalog.length) {
            const title = document.createElement('h4');
            title.className = 'pannes-groupe';
            title.textContent = TEXT.randomGroup[lang];
            parts.push(title, this._row({ id: RANDOM_ROW, label: TEXT.random, hint: TEXT.randomHint }));
        }
        this.listNode.replaceChildren(...parts);
        this.refresh();
    }

    _row(entry) {
        const lang = this.lang, id = entry.id;
        const row = document.createElement('div');
        row.className = 'pannes-ligne';
        row.dataset.panne = id;

        const head = document.createElement('div');
        head.className = 'pannes-tete';
        const name = document.createElement('button');
        name.type = 'button';
        name.className = 'pannes-nom';
        name.textContent = entry.label[lang];
        const hint = entry.hint ?? HINTS[id];
        if (hint?.[lang]) {
            const small = document.createElement('small');
            small.textContent = hint[lang];
            name.append(small);
        }
        name.addEventListener('click', () => {
            this.expanded = this.expanded === id ? null : id;
            for (const [other, r] of this._rows) {
                r.settings.hidden = other !== this.expanded;
                r.name.setAttribute('aria-expanded', String(other === this.expanded));
            }
        });
        const state = document.createElement('span');
        state.className = 'pannes-etat';
        const repair = document.createElement('button');
        repair.type = 'button';
        repair.className = 'pannes-reparer';
        repair.textContent = TEXT.repair[lang];
        repair.addEventListener('click', () => {
            if (this.locked) return;
            this.failures.repair(id);
            this.onChange('repair', id);
            this.refresh();
        });
        head.append(name, state, repair);
        if (id !== RANDOM_ROW) {
            const proc = document.createElement('button');
            proc.type = 'button';
            proc.className = 'pannes-procedure pannes-secondaire';
            proc.textContent = TEXT.procedure[lang];
            proc.title = lang === 'fr' ? 'Afficher la procédure sur l\'écran de vol (fenêtre déplaçable)' : 'Show the procedure over the flight view (movable window)';
            proc.addEventListener('click', () => {
                if (!this.procedure?.show(this.failures.aircraft, id, this.lang)) return;
                this.close();   // (procédure lisible en vol : la fenêtre des pannes se referme)
            });
            head.append(proc);
        }

        // Réglages dépliés : paramètres, déclencheur, valeur, sens, Armer / Désarmer
        const settings = document.createElement('div');
        settings.className = 'pannes-reglages';
        settings.hidden = this.expanded !== id;
        name.setAttribute('aria-expanded', String(this.expanded === id));
        const selects = {};
        for (const [param, values] of Object.entries(entry.params ?? {})) {
            const field = this._select(`${paramName(id, param, lang)}`, values.map((v) => [String(v), paramValue(id, param, v, lang)]));
            field.select.name = param;
            selects[param] = { select: field.select, values };
            settings.append(field.label);
        }
        const kind = this._select(TEXT.trigger[lang], Object.entries(KINDS).map(([k, label]) => [k, label[lang]]));
        kind.select.name = 'declencheur';
        const valueLabel = document.createElement('label');
        const value = document.createElement('input');
        value.type = 'text';
        value.inputMode = 'decimal';
        value.name = 'valeur';
        value.autocomplete = 'off';
        value.size = 5;
        const unit = document.createElement('span');
        valueLabel.append(value, unit);
        const direction = this._select(TEXT.direction[lang], []);
        direction.select.name = 'sens';
        const showKind = () => {
            const k = kind.select.value;
            valueLabel.hidden = k === 'now';
            direction.label.hidden = k !== 'altitude' && k !== 'speed';
            if (k !== 'now') {
                value.value = String(DEFAULT_VALUES[k]);
                unit.textContent = typeof UNITS[k] === 'string' ? UNITS[k] : UNITS[k][lang];
            }
            if (DIRECTIONS[k]) {
                const was = direction.select.value || 'above';
                direction.select.replaceChildren(...Object.entries(DIRECTIONS[k]).map(([d, label]) => new Option(label[lang], d)));
                direction.select.value = was;
            }
        };
        kind.select.addEventListener('change', showKind);
        showKind();
        const arm = document.createElement('button');
        arm.type = 'button';
        arm.className = 'pannes-armer';
        arm.textContent = TEXT.arm[lang];
        arm.addEventListener('click', () => this._arm(id, kind.select.value, value.value, direction.select.value, selects));
        const disarm = document.createElement('button');
        disarm.type = 'button';
        disarm.className = 'pannes-desarmer pannes-secondaire';
        disarm.textContent = TEXT.disarm[lang];
        disarm.addEventListener('click', () => {
            if (this.locked) return;
            const ids = id === RANDOM_ROW ? [...this._hidden] : [id];
            for (const one of ids) { this.failures.disarm(one); this._hidden.delete(one); }
            this.onChange('disarm', id);
            this.refresh();
        });
        settings.append(kind.label, direction.label, valueLabel, arm, disarm);
        row.append(head, settings);
        this._rows.set(id, { row, name, state, repair, settings, arm, disarm, inputs: [...settings.querySelectorAll('select, input')] });
        return row;
    }

    _select(text, options) {
        const label = document.createElement('label');
        const select = document.createElement('select');
        for (const [value, shown] of options) select.append(new Option(shown, value));
        label.append(`${text} `, select);
        return { label, select };
    }

    _arm(id, kind, value, direction, selects) {
        if (this.locked) return;
        const trigger = buildTrigger(kind, value, direction);
        if (!trigger) {
            this._say(TEXT.badValue[this.lang], true);
            return;
        }
        const params = {};
        for (const [param, { select, values }] of Object.entries(selects)) {
            params[param] = values.find((v) => String(v) === select.value) ?? values[0];
        }
        let ok;
        if (id === RANDOM_ROW) {
            const before = new Set(this.failures.armed.map((a) => a.id));
            const activeBefore = new Set(this.failures.active.map((a) => a.id));
            ok = this.failures.arm('random', trigger, {});
            // (la panne tirée reste secrète tant qu'elle est armée ; « maintenant » : active tout de suite, montrée)
            for (const a of this.failures.armed) if (!before.has(a.id)) this._hidden.add(a.id);
            if (trigger.kind === 'now') ok = ok && this.failures.active.some((a) => !activeBefore.has(a.id));
        } else {
            ok = this.failures.arm(id, trigger, params);
            this._hidden.delete(id);
        }
        this._say(ok ? (trigger.kind === 'now' ? TEXT.triggeredOk : TEXT.armedOk)[this.lang] : '', !ok);
        this.onChange('arm', id);
        this.refresh();
    }

    // Mise à jour des états et des boutons (écrit seulement ce qui change) ; reconstruit si le vol ou l'appareil a changé
    refresh() {
        if (!this.dialog.open) return;
        const lang = this.lang;
        const catalogLength = this.inFlight() ? this.failures.catalog.length : 0;
        if (this._renderedFor !== `${this.failures.aircraft}|${lang}|${catalogLength}`) {
            this.render();
            return;
        }
        const locked = this.locked;
        const notice = this.lessonActive() ? TEXT.lesson[lang] : !this.inFlight() ? TEXT.noFlight[lang] : '';
        if (this.noticeNode.textContent !== notice) this.noticeNode.textContent = notice;
        if (this.noticeNode.hidden !== !notice) this.noticeNode.hidden = !notice;
        this.dialog.classList.toggle('pannes-verrou', locked);
        const time = this.failures.time;
        const active = new Map(this.failures.active.map((a) => [a.id, a]));
        const armed = new Map(this.failures.armed.map((a) => [a.id, a]));
        for (const id of [...this._hidden]) if (!armed.has(id)) this._hidden.delete(id);
        for (const [id, r] of this._rows) {
            let text = TEXT.none[lang], isActive = false, isArmed = false;
            if (id === RANDOM_ROW) {
                isArmed = this._hidden.size > 0;
                if (isArmed) text = TEXT.armedRandom(this._hidden.size)[lang];
            } else if (active.has(id)) {
                isActive = true;
                text = `${TEXT.active[lang]} ${formatDuration(time - active.get(id).since)}`;
            } else if (armed.has(id) && !this._hidden.has(id)) {
                isArmed = true;
                text = describeArmed(armed.get(id), time, lang);
            }
            if (r.state.textContent !== text) r.state.textContent = text;
            r.state.classList.toggle('vide', !isActive && !isArmed);
            r.row.classList.toggle('active', isActive);
            r.row.classList.toggle('armee', isArmed);
            setDisabled(r.repair, locked || !isActive);
            r.repair.hidden = !isActive;
            setDisabled(r.arm, locked);
            setDisabled(r.disarm, locked || !isArmed);
            for (const input of r.inputs) setDisabled(input, locked);
        }
        setDisabled(this.dialog.querySelector('#pannes-tout-reparer'), locked || (!active.size && !armed.size));
    }
}
function setDisabled(node, disabled) {
    if (node && node.disabled !== disabled) node.disabled = disabled;
}

export { FailuresWindow, ProcedurePanel, buildTrigger, formatDuration, describeArmed, paramName, paramValue, TEXT, KINDS };
