// Types d'anomalie du jeu contre ceux du dernier déploiement noté du relais des rapports (US-172, 21/12/2026) :
//   node tools/relais-types.mjs          écart entre js/AnomalyThresholds.js (KINDS) et relais/deploiement.json ; code 1 s'il
//                                        y en a un (relais à redéployer : npx wrangler deploy dans relais/, fait par Milan)
//   node tools/relais-types.mjs noter    après un déploiement : relais/deploiement.json réécrit avec les types du jeu, la
//                                        date du jour et le commit en cours (à committer)
// Le relais lit les types dans js/AnomalyThresholds.js au moment où il est assemblé (relais/src/rapport.js TYPES_CONNUS) :
// un type ajouté au jeu reste « type-inconnu » pour le Worker déployé tant qu'il n'est pas redéployé (gel et
// cadence-basse, déployé le 13/12/2026 : enquête US-172). Aucun appel réseau, aucun déploiement ici.
// Testé par tests/relais-rapports.test.js (qui signale aussi l'écart à chaque npm test, sans échouer).
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KINDS } from '../js/AnomalyThresholds.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEPLOIEMENT = resolve(ROOT, 'relais', 'deploiement.json');

// { absents : types du jeu inconnus du relais déployé, retires : types du relais déployé que le jeu n'envoie plus }
export function ecartTypes(jeu, deploye) {
    const d = new Set(deploye);
    const j = new Set(jeu);
    return { absents: [...j].filter((t) => !d.has(t)), retires: [...d].filter((t) => !j.has(t)) };
}

export function lireDeploiement(fichier = DEPLOIEMENT) {
    return JSON.parse(readFileSync(fichier, 'utf8'));
}

export const typesDuJeu = () => Object.keys(KINDS);

// Phrase lisible ('' : aucun écart)
export function messageEcart({ absents, retires }, deploiement) {
    const parts = [];
    if (absents.length) parts.push(`types inconnus du relais déployé : ${absents.join(', ')} (rapports classés « type-inconnu »)`);
    if (retires.length) parts.push(`types du relais déployé que le jeu n'envoie plus : ${retires.join(', ')}`);
    if (!parts.length) return '';
    return `Relais des rapports à redéployer (dernier déploiement noté : ${deploiement.date}, commit ${deploiement.commit}) : ${parts.join(' ; ')}. `
        + 'Redéploiement par Milan : cd relais && npx wrangler deploy (secrets inchangés), puis node tools/relais-types.mjs noter.';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    if (process.argv[2] === 'noter') {
        const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
        const ancien = lireDeploiement();
        const nouveau = { note: ancien.note, date: new Date().toISOString().slice(0, 10), commit,
            source: 'noté par node tools/relais-types.mjs noter après npx wrangler deploy', types: typesDuJeu() };
        writeFileSync(DEPLOIEMENT, `${JSON.stringify(nouveau, null, 2)}\n`);
        console.log(`relais/deploiement.json : ${nouveau.types.length} types, ${nouveau.date}, commit ${commit} (à committer)`);
    } else {
        const deploiement = lireDeploiement();
        const texte = messageEcart(ecartTypes(typesDuJeu(), deploiement.types), deploiement);
        console.log(texte || `Relais à jour : mêmes types que le dernier déploiement noté (${deploiement.date}, commit ${deploiement.commit}).`);
        process.exitCode = texte ? 1 : 0;
    }
}
