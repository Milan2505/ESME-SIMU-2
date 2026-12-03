// Envoi automatique et anonyme des anomalies (réglage « Rapports d'anomalies automatiques », désactivé par défaut ;
// voir AnomalyReport.js pour le contenu). Une connexion courte aux relais MQTT publics du multijoueur (ou au relais
// local des tests), une publication retenue (QoS 1) par rapport, puis déconnexion. Au plus MAX_SENT rapports par
// session et un par type d'anomalie ; jamais en mode test sans relais local.
import mqtt from 'mqtt';
import { MAX_SENT, randomId, reportPayload, reportTopic } from './AnomalyReport.js';

const CONNECT_TIMEOUT = 10000;   // ms

class ReportSender {
    constructor({ brokers = [], version = 0 } = {}) {
        this.brokers = brokers;
        this.version = version;
        this.session = randomId(Math.random);
        this.sentTypes = new Set();
        this.sent = 0;
        this.failed = 0;
        this.log = [];               // [{ type, ok, relais }] (panneau P, tests)
    }

    // Rend vrai si le rapport part (au moins un relais l'a accepté)
    async send(entry) {
        if (!this.brokers.length || this.sent >= MAX_SENT || this.sentTypes.has(entry.type)) return false;
        const payload = reportPayload(entry, this.session);
        if (!payload) return false;
        this.sentTypes.add(entry.type);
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
