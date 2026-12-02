// Bibliothèques servies par le site lui-même (chargement robuste, 02/12/2026) : three.js et mqtt, aux versions
// épinglées dans package.json, copiées de node_modules dans lib/<nom>@<version>/ (même arborescence que le paquet).
// Avant, chargées depuis le CDN jsdelivr : une panne ou une lenteur du CDN faisait échouer le démarrage, hors de notre
// portée. (ez-tree reste sur les CDN, voir Scenery.js : servi par le site, son fichier de 4 Mo d'une seule ligne faisait
// échouer les mises en ligne GitHub Pages ; et il ne bloque jamais le chargement, décor sans arbres au pire.) Pour three.js, seuls les modules du jeu et ce qu'ils importent (fermeture
// des imports relatifs) sont copiés, pas les ~600 fichiers de examples/jsm.
//   node tools/vendor.mjs            copie (refaite à chaque montée de version d'une bibliothèque dans package.json)
//   node tools/vendor.mjs --verifier échoue si lib/ ne correspond pas à node_modules (tests/import-map.test.js)
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = (name) => pkg.devDependencies[name];

// Points d'entrée (chemins dans chaque paquet) ; three : modules du jeu (import map, three/addons/…)
export const ENTRIES = {
    three: ['build/three.module.js', 'build/three.core.js',
        ...['geometries/RoundedBoxGeometry.js', 'loaders/GLTFLoader.js', 'loaders/MTLLoader.js', 'loaders/OBJLoader.js',
            'math/ImprovedNoise.js', 'objects/Sky.js', 'postprocessing/EffectComposer.js', 'postprocessing/OutputPass.js',
            'postprocessing/Pass.js', 'postprocessing/RenderPass.js', 'postprocessing/UnrealBloomPass.js',
            'utils/BufferGeometryUtils.js'].map((p) => `examples/jsm/${p}`)],
    mqtt: ['dist/mqtt.esm.js'],
};
export const libDir = (name) => `lib/${name.split('/').pop()}@${version(name)}`;

// Fichiers d'un paquet : points d'entrée et leurs imports relatifs (les imports « three » passent par l'import map)
export function files(name) {
    const base = join(ROOT, 'node_modules', name);
    const seen = new Set(), todo = [...ENTRIES[name]];
    while (todo.length) {
        const file = todo.pop();
        if (seen.has(file)) continue;
        seen.add(file);
        const text = readFileSync(join(base, file), 'utf8');
        for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
            todo.push(posix.normalize(posix.join(posix.dirname(file), spec)));
        }
    }
    return [...seen].sort();
}

function run(verify) {
    let problems = 0;
    for (const name of Object.keys(ENTRIES)) {
        const from = join(ROOT, 'node_modules', name), to = join(ROOT, libDir(name));
        if (!verify) rmSync(to, { recursive: true, force: true });
        for (const file of files(name)) {
            const source = readFileSync(join(from, file));
            const target = join(to, file);
            if (verify) {
                if (!existsSync(target) || !readFileSync(target).equals(source)) {
                    console.error(`${libDir(name)}/${file} absent ou différent de node_modules`);
                    problems++;
                }
                continue;
            }
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, source);
        }
        console.log(`${libDir(name)} : ${files(name).length} fichiers`);
    }
    if (problems) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(process.argv.includes('--verifier'));
