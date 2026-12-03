// Relais MQTT local pour les tests multijoueur (tests/e2e/multijoueur-hostile.spec.js) : MQTT 3.1.1 sur WebSocket, le
// strict nécessaire pour le jeu (connexion, abonnements avec + et #, publication QoS 0 et 1, messages retenus, ping). Bibliothèques déjà là
// pour le client mqtt (ws, mqtt-packet : dépendances de mqtt, versions épinglées par package-lock.json)
import { WebSocketServer } from 'ws';
import mqttPacket from 'mqtt-packet';

const matches = (filter, topic) => {
    const f = filter.split('/'), t = topic.split('/');
    for (let i = 0; i < f.length; i++) {
        if (f[i] === '#') return true;
        if (i >= t.length || (f[i] !== '+' && f[i] !== t[i])) return false;
    }
    return f.length === t.length;
};

// Lance le relais sur un port libre ; rend { url, close() }. Réseau simulé (tests/e2e/multijoueur-fluide.spec.js) :
// chaque publication retransmise après latency ms plus un tirage de 0 à jitter ms (l'ordre peut changer), ou perdue
// (drop : part des publications, tirage à graine)
export function startRelay({ latency = 0, jitter = 0, drop = 0, seed = 1 } = {}) {
    let state = seed >>> 0;
    const random = () => {   // (mulberry32, comme js/Random.js)
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const timers = new Set();
    const retained = new Map();   // sujet -> message retenu (rapports d'anomalies : js/ReportSender.js, tools/rapports.mjs)
    return new Promise((resolve) => {
        const clients = new Set();
        const server = new WebSocketServer({ port: 0, handleProtocols: (protocols) => (protocols.has('mqtt') ? 'mqtt' : false) });
        server.on('connection', (socket) => {
            const client = { socket, filters: new Set() };
            clients.add(client);
            const send = (packet) => { if (socket.readyState === 1) socket.send(mqttPacket.generate(packet)); };
            const parser = mqttPacket.parser({ protocolVersion: 4 });
            parser.on('packet', (packet) => {
                switch (packet.cmd) {
                case 'connect': send({ cmd: 'connack', returnCode: 0, sessionPresent: false }); break;
                case 'subscribe':
                    for (const s of packet.subscriptions) client.filters.add(s.topic);
                    send({ cmd: 'suback', messageId: packet.messageId, granted: packet.subscriptions.map(() => 0) });
                    for (const [topic, payload] of retained) {
                        if (packet.subscriptions.some((s) => matches(s.topic, topic))) send({ cmd: 'publish', topic, payload, qos: 0, retain: true, dup: false });
                    }
                    break;
                case 'unsubscribe':
                    for (const t of packet.unsubscriptions) client.filters.delete(t);
                    send({ cmd: 'unsuback', messageId: packet.messageId });
                    break;
                case 'publish':
                    if (packet.qos > 0) send({ cmd: 'puback', messageId: packet.messageId });
                    if (packet.retain) {
                        if (packet.payload?.length) retained.set(packet.topic, packet.payload);
                        else retained.delete(packet.topic);
                    }
                    for (const other of clients) {
                        if (![...other.filters].some((f) => matches(f, packet.topic)) || other.socket.readyState !== 1) continue;
                        const out = mqttPacket.generate({ cmd: 'publish', topic: packet.topic, payload: packet.payload, qos: 0, retain: false, dup: false });
                        if (!latency && !jitter && !drop) { other.socket.send(out); continue; }
                        if (random() < drop) continue;
                        const timer = setTimeout(() => {
                            timers.delete(timer);
                            if (other.socket.readyState === 1) other.socket.send(out);
                        }, latency + random() * jitter);
                        timers.add(timer);
                    }
                    break;
                case 'pingreq': send({ cmd: 'pingresp' }); break;
                case 'disconnect': socket.close(); break;
                }
            });
            parser.on('error', () => socket.close());
            socket.on('message', (data) => parser.parse(Buffer.from(data)));
            socket.on('close', () => clients.delete(client));
            socket.on('error', () => {});
        });
        server.on('listening', () => resolve({
            url: `ws://localhost:${server.address().port}`,
            retained,
            close: () => new Promise((done) => {
                for (const t of timers) clearTimeout(t);
                for (const c of clients) c.socket.terminate();
                server.close(() => done());
            }),
        }));
    });
}
