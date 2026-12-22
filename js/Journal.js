// Journal persistant des sessions (localStorage 'esme-journal') : survit au rechargement de la page. Sur iPhone / iPad,
// WebKit tue sans prévenir l'onglet qui dépasse sa limite de mémoire (aucune erreur JavaScript, aucun événement : la page
// est rechargée, puis « Un problème est survenu de manière répétée »). Le journal est donc écrit AVANT : à chaque
// changement d'étape (chargement et sa sous-étape, menu, carte, aérodrome, hangar, départ, vol, crash…), toutes les
// quelques secondes en vol (mémoire de l'inventaire, MemoryInventory.js), à chaque perte ou restauration du contexte
// WebGL. Une session fermée proprement (pagehide) le note ; au démarrage suivant, une session jamais fermée est un arrêt
// brutal : sa dernière étape et sa mémoire disent où et à combien la page a été tuée. Lisible dans esmeFreezes().journal,
// dans le panneau P (touche P) et copiable (bouton du panneau, ou esmeJournal() dans la console).
// Pur : le stockage et l'horloge sont fournis (tests/journal.test.js).

const KEY = 'esme-journal';
const MAX_SESSIONS = 4;      // sessions gardées (la courante comprise)
const MAX_STAGES = 24;       // étapes gardées par session (les dernières)
const MAX_EVENTS = 24;       // événements gardés par session (pertes de contexte, rechargements…)
const MAX_ANOMALIES = 16;    // anomalies gardées par session (diagnostic en temps réel, AnomalyMonitor.js)
const MAX_BYTES = 48_000;    // au-delà, les plus vieilles sessions sont retirées

class Journal {
    constructor({ storage = null, now = () => Date.now(), key = KEY } = {}) {
        this.storage = storage;
        this.now = now;
        this.key = key;
        this.sessions = [];
        this.current = null;
        this.previous = null;
    }

    _read() {
        try {
            const data = JSON.parse(this.storage?.getItem(this.key) ?? '[]');
            return Array.isArray(data) ? data.filter((s) => s && typeof s === 'object') : [];
        } catch {
            return [];
        }
    }

    _write() {
        if (!this.storage) return;
        let sessions = this.sessions.slice(-MAX_SESSIONS);
        let text = JSON.stringify(sessions);
        while (text.length > MAX_BYTES && sessions.length > 1) {
            sessions = sessions.slice(1);
            text = JSON.stringify(sessions);
        }
        this.sessions = sessions;
        try { this.storage.setItem(this.key, text); } catch { /* stockage plein ou refusé : le jeu continue */ }
    }

    _iso() {
        return new Date(this.now()).toISOString();
    }

    // Début d'une session. info : { version, appareil, carte, ua… }. Rend la session précédente, avec sa fin :
    // 'propre' (page fermée ou quittée), 'rechargement' (rechargement voulu par le jeu), 'arret-brutal' (jamais fermée :
    // onglet tué, plantage) ou 'arriere-plan' (jamais fermée, mais cachée à sa dernière écriture : iOS ferme souvent un
    // onglet en arrière-plan, pas forcément une faute de mémoire)
    begin(info = {}) {
        this.sessions = this._read();
        const last = this.sessions.at(-1) ?? null;
        if (last && !last.fin) last.fin = { raison: last.cache ? 'arriere-plan' : 'arret-brutal', constatee: this._iso() };
        this.previous = last;
        this.current = {
            // (sans Math.random : le tirage du jeu, à graine en mode test, reste le même)
            id: `${this.now().toString(36)}-${(this.sessions.length + 1).toString(36)}`,
            debut: this._iso(), info, etape: null, etapes: [], memoire: null, pic: null,
            contexte: { pertes: 0, restaurations: 0 }, evenements: [], cache: false, ecrit: this._iso(), fin: null,
        };
        this.sessions.push(this.current);
        this._write();
        return this.previous;
    }

    // Changement d'étape : noté (avec l'heure) seulement s'il change ; detail : précision (sous-étape du chargement, appareil…)
    stage(name, detail = '') {
        const s = this.current;
        if (!s) return false;
        const label = detail ? `${name} (${detail})` : name;
        if (s.etape === label) return false;
        s.etape = label;
        s.etapes.push({ etape: label, le: this._iso() });
        if (s.etapes.length > MAX_STAGES) s.etapes.splice(0, s.etapes.length - MAX_STAGES);
        this._touch();
        return true;
    }

    // Mémoire de l'inventaire (Mo par poste, voir MemoryInventory.inventoryMB) ; le pic garde le plus haut total
    memory(mb, { write = true } = {}) {
        const s = this.current;
        if (!s || !mb) return;
        s.memoire = { ...mb, etape: s.etape, le: this._iso() };
        if (!s.pic || (mb.total ?? 0) > (s.pic.total ?? 0)) s.pic = { ...s.memoire };
        if (write) this._touch();
    }

    // Événement daté (type : 'contexte-perdu', 'contexte-rendu', 'rechargement'…)
    event(type, detail = '') {
        const s = this.current;
        if (!s) return;
        if (type === 'contexte-perdu') s.contexte.pertes++;
        if (type === 'contexte-rendu') s.contexte.restaurations++;
        s.evenements.push({ type, detail: String(detail).slice(0, 160), etape: s.etape, le: this._iso() });
        if (s.evenements.length > MAX_EVENTS) s.evenements.splice(0, s.evenements.length - MAX_EVENTS);
        this._touch();
    }

    // Anomalie relevée par le diagnostic en temps réel (AnomalyMonitor.js) : type, gravité, valeurs et contexte (version,
    // appareil, carte, appareil volé, réglages principaux, position), datée ; répétitions comptées dans la même entrée
    anomaly(entry) {
        const s = this.current;
        if (!s || !entry) return;
        s.anomalies ??= [];
        const c = entry.contexte ?? {};
        const short = JSON.stringify(entry.valeurs ?? {}).slice(0, 200);
        const known = s.anomalies.find((a) => a.ref === entry);
        if (known) {
            known.fois = entry.fois;
        } else {
            s.anomalies.push({
                type: entry.type, gravite: entry.gravite, fois: entry.fois, le: entry.le ?? this._iso(), valeurs: short,
                contexte: { version: c.version, appareil: c.appareil, carte: c.carte, avion: c.avion, phase: c.phase,
                    reglages: c.reglages?.preset, qualite: c.reglages?.qualite ?? undefined, position: c.position, kt: c.kt, ft: c.ft },
            });
            Object.defineProperty(s.anomalies.at(-1), 'ref', { value: entry, enumerable: false });
            if (s.anomalies.length > MAX_ANOMALIES) s.anomalies.splice(0, s.anomalies.length - MAX_ANOMALIES);
        }
        this._touch();
    }

    // Page cachée (changement d'appli, écran verrouillé) / revenue
    hidden(on) {
        if (!this.current || this.current.cache === on) return;
        this.current.cache = on;
        this._touch();
    }

    // Fin propre de la session (pagehide) ; raison : 'propre' ou 'rechargement'. Une page restaurée du cache du
    // navigateur (pageshow persisted) rouvre sa session : reopen
    close(raison = 'propre') {
        if (!this.current) return;
        this.current.fin = { raison, le: this._iso() };
        this._touch();
    }

    reopen() {
        if (!this.current) return;
        this.current.fin = null;
        this._touch();
    }

    _touch() {
        if (this.current) this.current.ecrit = this._iso();
        this._write();
    }

    // Texte à copier pour un rapport (sessions de la plus récente à la plus ancienne)
    report() {
        const lines = [`Journal ESME (${this.sessions.length} session(s))`];
        for (const s of this.sessions.slice().reverse()) {
            lines.push('', describe(s, s === this.current));
            if (s.etapes?.length) lines.push(`  étapes : ${s.etapes.map((e) => `${e.etape} ${e.le.slice(11, 19)}`).join(' > ')}`);
            for (const e of s.evenements ?? []) lines.push(`  ${e.le.slice(11, 19)} ${e.type}${e.detail ? ` : ${e.detail}` : ''} (${e.etape ?? '?'})`);
            for (const a of s.anomalies ?? []) {
                const c = a.contexte ?? {};
                lines.push(`  ${a.le?.slice(11, 19) ?? '?'} ANOMALIE ${a.type} (${a.gravite}${a.fois > 1 ? `, ${a.fois} fois` : ''}) ${a.valeurs}`
                    + ` — ${c.avion ?? '?'}, ${c.carte ?? '?'}, ${c.phase ?? '?'}, ${c.qualite ? `qualité : ${c.qualite}` : (c.reglages ?? '?')}${c.position ? `, position ${c.position.join(' ')}` : ''}`);
            }
        }
        return lines.join('\n');
    }
}

const FIN = { propre: 'fermée proprement', rechargement: 'rechargée par le jeu', 'arret-brutal': 'ARRÊT BRUTAL (onglet tué ou plantage)',
    'arriere-plan': "arrêtée en arrière-plan (onglet fermé par le système pendant qu'il était caché)" };

function mbLine(m) {
    if (!m) return 'mémoire inconnue';
    const parts = [['textures', 'textures'], ['geometries', 'géom.'], ['renderTargets', 'RT'], ['drawingBuffer', 'affichage'],
        ['canvas2d', 'canvas'], ['audio', 'sons'], ['voices', 'voix']].filter(([k]) => m[k] > 0).map(([k, l]) => `${l} ${Math.round(m[k])}`);
    return `${Math.round(m.total ?? 0)} Mo (${parts.join(' · ')})`;
}

// Résumé d'une session en une ou deux lignes
function describe(s, current = false) {
    const info = s.info ?? {};
    const head = `${current ? 'Session en cours' : 'Session'} du ${s.debut?.replace('T', ' ').slice(0, 19)} : v${info.version ?? '?'}, ${info.appareil ?? '?'}, carte ${info.carte ?? '?'}`;
    const end = current ? '' : ` — ${FIN[s.fin?.raison] ?? 'fin inconnue'}`;
    const ctx = s.contexte ? `, contexte WebGL perdu ${s.contexte.pertes} fois (rendu ${s.contexte.restaurations})` : '';
    const peak = s.pic && s.pic.total !== s.memoire?.total ? `, pic ${mbLine(s.pic)} à « ${s.pic.etape ?? '?'} »` : '';
    return `${head}${end}\n  dernière étape « ${s.etape ?? '?'} » (écrit ${s.ecrit?.slice(11, 19) ?? '?'}), mémoire ${mbLine(s.memoire)}${peak}${ctx}`;
}

export { Journal, describe, mbLine, KEY as JOURNAL_KEY };
