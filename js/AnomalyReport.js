// Rapports d'anomalies (diagnostic en temps réel, 03/12/2026). Deux usages :
//  - « Envoyer le rapport » (panneau P) : un fichier JSON téléchargé, avec tout (anomalies, journal, instantanés et
//    leurs images), aussi envoyé sans les images au relais des rapports, qui en fait une issue GitHub (ReportRelay.js) ;
//  - envoi automatique (réglage « Rapports d'anomalies automatiques », désactivé par défaut, proposé une fois) : chaque
//    anomalie, réduite aux données techniques, publiée sur un sujet MQTT non annoncé des relais publics, en message
//    retenu (le relais le garde jusqu'à ce que tools/rapports.mjs le récupère). Ni pseudo, ni code de partie, ni
//    identifiant de joueur, ni adresse IP (le relais voit l'adresse de connexion, le message ne la porte pas), ni image.
//    Identifiant de session tiré au hasard à chaque chargement : deux rapports d'une même page se regroupent, rien ne
//    relie deux visites.
// Pur : aucune dépendance au navigateur (tests/anomalies.test.js).

export const REPORT_TOPIC = 'esme-fs/rapports-k7q2m9x4';   // sujets : <REPORT_TOPIC>/<version>/<identifiant du rapport>
export const REPORT_FORMAT = 1;
export const MAX_REPORT_BYTES = 4096;
export const MAX_SENT = 10;            // rapports envoyés au plus par session (un par type d'anomalie)

// Contexte gardé dans un rapport envoyé : liste fermée de champs techniques
const CONTEXT_FIELDS = ['version', 'appareil', 'gpu', 'navigateur', 'carte', 'avion', 'phase', 'vue', 'reglages', 'position', 'kt', 'ft', 'meteo', 'multijoueur'];
const SETTING_FIELDS = ['qualite', 'preset', 'auto', 'resolution', 'antialias', 'taa', 'shadows', 'clouds', 'cloudRender', 'lighting', 'sky', 'fps', 'flightModel'];

// Navigateur et système en clair, sans le reste de l'agent utilisateur (version précise, extensions)
export function browserName(ua = '') {
    const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'autre';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'autre';
    const major = ua.match(/(?:Edg|Firefox|Chrome|Version)\/(\d+)/)?.[1];
    return `${browser}${major ? ` ${major}` : ''} / ${os}`;
}

// Valeur sans texte libre de plus de 160 caractères ni objet imbriqué profond
function clip(value, depth = 0) {
    if (typeof value === 'string') return value.slice(0, 160);
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
    if (Array.isArray(value)) return depth > 2 ? null : value.slice(0, 8).map((v) => clip(v, depth + 1));
    if (value && typeof value === 'object') {
        if (depth > 2) return null;
        const out = {};
        for (const [k, v] of Object.entries(value).slice(0, 24)) out[k] = clip(v, depth + 1);
        return out;
    }
    return null;
}

// Adresse d'un fichier : chemin du site seulement (pas d'hôte ni de paramètres)
function cleanUrl(url) {
    return String(url ?? '').replace(/^[a-z]+:\/\/[^/]+\//i, '').replace(/[?#].*$/, '').slice(0, 120);
}

// Anomalie réduite aux données techniques
export function anonymize(entry) {
    const context = {};
    for (const key of CONTEXT_FIELDS) if (entry.contexte?.[key] !== undefined) context[key] = clip(entry.contexte[key]);
    if (context.reglages && typeof context.reglages === 'object') {
        const settings = {};
        for (const key of SETTING_FIELDS) if (key in context.reglages) settings[key] = context.reglages[key];
        context.reglages = settings;
    }
    const values = clip(entry.valeurs ?? {}) ?? {};
    if ('url' in values) values.url = cleanUrl(values.url);
    if ('dernier' in values && typeof values.dernier === 'string') values.dernier = cleanUrl(values.dernier);
    return { type: entry.type, famille: entry.famille, gravite: entry.gravite, fois: entry.fois, t: entry.t, le: entry.le, valeurs: values, contexte: context };
}

// Message envoyé : { format, session, rapport } ; null s'il dépasse MAX_REPORT_BYTES une fois réduit
export function reportPayload(entry, session) {
    let report = anonymize(entry);
    let text = JSON.stringify({ format: REPORT_FORMAT, session, rapport: report });
    if (text.length > MAX_REPORT_BYTES) {
        report = { ...report, valeurs: { tronque: true } };
        text = JSON.stringify({ format: REPORT_FORMAT, session, rapport: report });
    }
    return text.length > MAX_REPORT_BYTES ? null : text;
}

// Sujet d'un rapport : <REPORT_TOPIC>/<version>/<identifiant>
export function reportTopic(version, id) {
    return `${REPORT_TOPIC}/${String(version).replace(/[^0-9a-z.]/gi, '')}/${id}`;
}

// Identifiant au hasard (session, rapport) : random() fourni (Math.random en jeu ; pas le tirage à graine du jeu)
export function randomId(random, length = 12) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < length; i++) out += chars[Math.floor(random() * chars.length)];
    return out;
}

// Rapports reçus (tools/rapports.mjs) -> groupes par anomalie, appareil et version, du plus fréquent au plus rare
export function groupReports(messages) {
    const groups = new Map();
    for (const m of messages) {
        const r = m?.rapport;
        if (!r || typeof r.type !== 'string') continue;
        const key = [r.type, r.contexte?.appareil ?? '?', r.contexte?.version ?? '?'].join(' | ');
        const g = groups.get(key) ?? { type: r.type, appareil: r.contexte?.appareil ?? '?', version: r.contexte?.version ?? '?', gravite: r.gravite,
            rapports: 0, fois: 0, sessions: new Set(), cartes: new Set(), avions: new Set(), gpus: new Set(), exemple: r };
        g.rapports++;
        g.fois += r.fois ?? 1;
        if (m.session) g.sessions.add(m.session);
        if (r.contexte?.carte) g.cartes.add(r.contexte.carte);
        if (r.contexte?.avion) g.avions.add(r.contexte.avion);
        if (r.contexte?.gpu) g.gpus.add(r.contexte.gpu);
        groups.set(key, g);
    }
    return [...groups.values()].map((g) => ({ ...g, sessions: g.sessions.size, cartes: [...g.cartes], avions: [...g.avions], gpus: [...g.gpus] }))
        .sort((a, b) => b.sessions - a.sessions || b.fois - a.fois);
}
