// Relais MQTT local pour les tests multijoueur (tests/e2e/multijoueur-hostile.spec.js) : MQTT 3.1.1 sur WebSocket, le
// strict nécessaire pour le jeu (connexion, abonnements avec + et #, publication QoS 0, ping). Bibliothèques déjà là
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

// Lance le relais sur un port libre ; rend { url, close() }
export function startRelay() {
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
                    break;
                case 'unsubscribe':
                    for (const t of packet.unsubscriptions) client.filters.delete(t);
                    send({ cmd: 'unsuback', messageId: packet.messageId });
                    break;
                case 'publish':
                    for (const other of clients) {
                        if ([...other.filters].some((f) => matches(f, packet.topic)) && other.socket.readyState === 1) {
                            other.socket.send(mqttPacket.generate({ cmd: 'publish', topic: packet.topic, payload: packet.payload, qos: 0, retain: false, dup: false }));
                        }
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
            close: () => new Promise((done) => { for (const c of clients) c.socket.terminate(); server.close(() => done()); }),
        }));
    });
}
