// Envoi automatique et anonyme des anomalies (réglage « Rapports d'anomalies automatiques », désactivé par défaut ;
// voir AnomalyReport.js pour le contenu). Une connexion courte aux relais MQTT publics du multijoueur (ou au relais
// local des tests), une publication retenue (QoS 1) par rapport, puis déconnexion. Au plus MAX_SENT rapports par
// session et un par type d'anomalie (sauf un gel plus long que le dernier envoyé, ou une entrée plus grave que celles déjà
// envoyées de son type : US-155, cadence-basse grave après son alerte) ; jamais en mode test sans relais local.
import mqtt from 'mqtt';
import { MAX_SENT, randomId, reportPayload, reportTopic } from './AnomalyReport.js';

const CONNECT_TIMEOUT = 10000;   // ms
const RANKS = { info: 0, alerte: 1, grave: 2 };

class ReportSender {
    constructor({ brokers = [], version = 0 } = {}) {
        this.brokers = brokers;
        this.version = version;
        this.session = randomId(Math.random);
        this.sentTypes = new Set();
        this.longestFreeze = 0;      // ms du plus long gel envoyé
        this.sentGravity = new Map(); // type -> rang de la gravité la plus haute envoyée (US-155)
        this.sent = 0;
        this.failed = 0;
        this.log = [];               // [{ type, ok, relais }] (panneau P, tests)
    }

    // Rend vrai si le rapport part (au moins un relais l'a accepté)
    // (gel, US-135 : un gel plus long que le plus long déjà envoyé part aussi ; rapport v767 : seul le premier, de 59 ms,
    // était parti, pas le gel de 13 s qui a suivi)
    async send(entry) {
        const longerFreeze = entry.type === 'gel' && entry.valeurs?.ms > this.longestFreeze;
        // (US-155 : une cadence-basse grave part même si son alerte est déjà partie ; rapport du 16/12/2026)
        const graver = (RANKS[entry.gravite] ?? 0) > (this.sentGravity.get(entry.type) ?? -1);
        if (!this.brokers.length || this.sent >= MAX_SENT || (this.sentTypes.has(entry.type) && !longerFreeze && !graver)) return false;
        const payload = reportPayload(entry, this.session);
        if (!payload) return false;
        if (entry.type === 'gel') this.longestFreeze = Math.max(this.longestFreeze, entry.valeurs.ms);
        this.sentTypes.add(entry.type);
        this.sentGravity.set(entry.type, Math.max(RANKS[entry.gravite] ?? 0, this.sentGravity.get(entry.type) ?? -1));
        this.sent++;
        const topic = reportTopic(this.version, randomId(Math.random, 10));
        const results = await Promise.all(this.brokers.map((url) => publishOnce(url, topic, payload)));
        const ok = results.some(Boolean);
        if (!ok) this.failed++;
        this.log.push({ type: entry.type, ok, relais: results.filter(Boolean).length });
        return ok;
    }
}

function publishOnce(url, topic, payload) {
    return new Promise((resolve) => {
        let done = false;
        const client = mqtt.connect(url, { connectTimeout: CONNECT_TIMEOUT, reconnectPeriod: 0, clean: true,
            clientId: `esme-r-${randomId(Math.random, 10)}` });
        const finish = (ok) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            client.end(true);
            resolve(ok);
        };
        const timer = setTimeout(() => finish(false), CONNECT_TIMEOUT + 2000);
        client.on('connect', () => client.publish(topic, payload, { qos: 1, retain: true }, (error) => finish(!error)));
        client.on('error', () => finish(false));
        client.on('close', () => finish(false));
    });
}

export { ReportSender };
