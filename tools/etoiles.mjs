// Génère js/data/Stars.js : étoiles du Yale Bright Star Catalogue (5e édition révisée, Hoffleit et Warren 1991,
// domaine public), jusqu'à la magnitude 4,5 (~900 étoiles), dans l'ordre RA, Dec (degrés, J2000), magnitude V,
// température (K).
// Source : copie JSON du catalogue (https://github.com/brettonw/YaleBrightStarCatalog, bsc5-short.json), rangée hors du
// dépôt dans ESME-SIMU-2-sources/etoiles/.
// Usage : node tools/etoiles.mjs <bsc5-short.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_MAGNITUDE = 4.5;
const source = process.argv[2];
if (!source) {
    console.error('Usage : node tools/etoiles.mjs <bsc5-short.json>');
    process.exit(1);
}

// "02h 31m 48.7s" -> degrés ; "+89° 15′ 51″" -> degrés
function rightAscension(text) {
    const [h, m, s] = text.match(/[\d.]+/g).map(Number);
    return 15 * (h + m / 60 + s / 3600);
}
function declination(text) {
    const [d, m, s] = text.match(/[\d.]+/g).map(Number);
    return (text.trim().startsWith('-') ? -1 : 1) * (d + m / 60 + s / 3600);
}

const catalog = JSON.parse(readFileSync(source, 'utf8'));
const stars = catalog
    .filter((star) => star.RA && star.Dec && star.V !== undefined && Number(star.V) <= MAX_MAGNITUDE)
    .map((star) => [
        Number(rightAscension(star.RA).toFixed(2)),
        Number(declination(star.Dec).toFixed(2)),
        Number(Number(star.V).toFixed(2)),
        Math.round(Number(star.K || 5800) / 100) * 100,
    ])
    .sort((a, b) => a[2] - b[2]);

const lines = [];
for (let i = 0; i < stars.length; i += 8) lines.push('    ' + stars.slice(i, i + 8).flat().join(',') + ',');
const output = `// Généré par tools/etoiles.mjs : ne pas modifier à la main.
// Yale Bright Star Catalogue, 5e édition révisée (Hoffleit et Warren 1991, domaine public), étoiles jusqu'à la
// magnitude ${MAX_MAGNITUDE} : ${stars.length} étoiles, quatre nombres par étoile : ascension droite et déclinaison (degrés,
// J2000), magnitude V, température (K), de la plus brillante à la plus faible.
export const STAR_FIELDS = 4;
export const STARS = new Float32Array([
${lines.join('\n')}
]);
`;
const target = fileURLToPath(new URL('../js/data/Stars.js', import.meta.url));
writeFileSync(target, output);
console.log(`${stars.length} étoiles -> ${target}`);
