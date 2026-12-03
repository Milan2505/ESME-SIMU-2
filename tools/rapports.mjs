// Rapports d'anomalies envoyés automatiquement par les joueurs qui l'ont accepté (js/ReportSender.js, js/AnomalyReport.js) :
//   node tools/rapports.mjs [--duree=15] [--relais=ws://…] [--version=544] [--effacer]
// Se connecte aux relais publics du multijoueur (ou au relais donné), reçoit les rapports retenus du sujet des rapports
// pendant --duree secondes (ceux qui arrivent pendant ce temps compris), les regroupe par anomalie, appareil et version,
// affiche le tableau et enregistre tout dans test-results/rapports/rapports.json. --effacer : rapports retirés des relais
// une fois lus (message retenu vide). Les relais publics gardent les messages retenus quelques jours au mieux : à lancer
// régulièrement.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mqtt from 'mqtt';
import { REPORT_TOPIC, groupReports } from '../js/AnomalyReport.js';
import { BROKERS } from '../js/Relays.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Rapports retenus et reçus pendant seconds s sur chaque relais (doublons d'un relais à l'autre retirés)
export async function collect({ brokers = BROKERS, seconds = 15, version = null, erase = false } = {}) {
    const seen = new Map();   // sujet -> message
    const filter = version ? `${REPORT_TOPIC}/${version}/#` : `${REPORT_TOPIC}/#`;
    await Promise.all(brokers.map((url) => new Promise((done) => {
        const client = mqtt.connect(url, { connectTimeout: 10000, reconnectPeriod: 0 });
        const topics = [];
        const stop = setTimeout(() => {
            for (const t of erase ? topics : []) client.publish(t, '', { qos: 1, retain: true });
            setTimeout(() => { client.end(true); done(); }, erase ? 1000 : 0);
        }, seconds * 1000);
        client.on('connect', () => client.subscribe(filter, { qos: 1 }));
        client.on('message', (topic, payload) => {
            if (!payload.length) return;
            topics.push(topic);
            if (seen.has(topic)) return;
            try { seen.set(topic, { ...JSON.parse(payload.toString()), sujet: topic }); } catch { /* message illisible : ignoré */ }
        });
        client.on('error', () => { clearTimeout(stop); client.end(true); done(); });
    })));
    return [...seen.values()];
}

// Tableau lisible des groupes
export function table(groups) {
    const lines = [`${groups.length} groupe(s)`];
    for (const g of groups) {
        lines.push(`${String(g.sessions).padStart(4)} session(s) ${String(g.fois).padStart(5)} fois  ${g.gravite.padEnd(6)} ${g.type.padEnd(24)} v${g.version}  ${g.appareil}`
            + `  [${g.cartes.join(', ')}] [${g.avions.join(', ')}]${g.gpus.length ? `  ${g.gpus.slice(0, 2).join(' ; ')}` : ''}`);
    }
    return lines.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const args = process.argv.slice(2);
    const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    const relay = option('relais');
    const messages = await collect({ brokers: relay ? [relay] : BROKERS, seconds: Number(option('duree') ?? 15), version: option('version') ?? null, erase: args.includes('--effacer') });
    const groups = groupReports(messages);
    console.log(`${messages.length} rapport(s) reçu(s)`);
    console.log(table(groups));
    const out = resolve(ROOT, 'test-results/rapports');
    mkdirSync(out, { recursive: true });
    writeFileSync(resolve(out, 'rapports.json'), JSON.stringify({ date: new Date().toISOString(), groupes: groups, rapports: messages }, null, 1));
    console.log(`Enregistré : ${resolve(out, 'rapports.json')}`);
}
