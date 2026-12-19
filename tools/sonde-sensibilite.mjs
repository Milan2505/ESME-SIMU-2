// Sensibilité de l'alerte « scintillement » avant et après US-157 (docs/recherches/US-155-cadence-basse.md, § sensibilité) :
// vraie sonde et vrai moniteur de 3afa912 contre ceux de la branche, sur le faux contexte WebGL de
// tests/helpers/sonde-salves.js, sans navigateur. Par taux de relecture de l'ancienne sonde : images relues sur 300, plus
// courte salve d'alternance alertée, décalages alertés pour 11 à 14 images, rang de l'image qui déclenche l'alerte d'une
// alternance qui dure (et alerte, lecture comprise). Après : chaque image jugée, une sur 2, une sur 3 (flickerEvery).
// Usage : node tools/sonde-sensibilite.mjs [nom du régime…] (95, 96, 99, toutes, mesure-vol ; tous par défaut)
import { decalages, delais, relues, lagTous } from '../tests/helpers/sonde-salves.js';

const range = (n) => Array.from({ length: n }, (_, k) => k);
const span = (list) => `${Math.min(...list)} à ${Math.max(...list)}`;
// (lagTous(K) : l'ancienne sonde saute une image toutes les 4K + 1 ; décalages : une période entière)
const REGIMES = {
    95: { nom: '95 % relues (une image sautée sur 21)', lag: lagTous(5), offsets: range(21), start: 31 },
    96: { nom: '96 % relues (une image sautée sur 25)', lag: lagTous(6), offsets: range(25), start: 31 },
    99: { nom: '99 % relues (une image sautée sur 101)', lag: lagTous(25), offsets: range(101), start: 31 },
    toutes: { nom: 'toutes relues', lag: 0, offsets: range(12) },
    'mesure-vol': { nom: '2 images sur 3 relues (mesure-vol)', lag: 2, offsets: range(12) },
};
const VARIANTES = [['avant', { kind: 'avant' }], ['chaque image', { kind: 'apres', every: 1 }],
    ['une sur 2', { kind: 'apres', every: 2 }], ['une sur 3', { kind: 'apres', every: 3 }]];

const which = process.argv.slice(2);
for (const [key, regime] of Object.entries(REGIMES)) {
    if (which.length && !which.includes(key)) continue;
    console.log(`${regime.nom} (${regime.offsets.length} décalages)`);
    for (const [label, variante] of VARIANTES) {
        const v = { ...variante, ...regime };
        let min = null;
        const table = [];
        for (let n = 1; n <= 80 && (min === null || n <= Math.max(min, 14)); n++) {
            const count = (await decalages(v, n)).length;
            if (count && min === null) min = n;
            if (n >= 11 && n <= 14) table.push(`${n} : ${count}`);
            if (min !== null && n >= min && n > 14 && table.length < 8) table.push(`${n} : ${count}`);
        }
        const d = await delais(v);
        console.log(`  ${label.padEnd(12)} relues ${await relues(v)}/300 ; plus courte ${min} ; alertées ${table.join(', ')} ; `
            + `image jugée ${span(d.jugee)}, alerte ${span(d.alerte)}`);
    }
}
