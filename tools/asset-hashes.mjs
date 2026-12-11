// Empreintes du contenu des fichiers du site lus par le jeu (asset/, data/ ; sauf asset/blender/, sources Blender non
// publiées au jeu) -> js/AssetHashes.js (généré : ne pas modifier à la main). Lancé par tools/version.sh avant chaque
// commit. js/Net.js ajoute l'empreinte à l'adresse de chaque fichier (?h=…) : une page ne reçoit jamais d'un cache un
// fichier d'une autre version sous la même adresse, et un fichier inchangé garde son adresse (pas retéléchargé).
// Les préchargements d'index.html (<link rel="preload" href="asset/…">) reçoivent la même empreinte (withPreloadHashes).
//   node tools/asset-hashes.mjs [--verifier]   (--verifier : échoue si js/AssetHashes.js ou index.html n'est pas à jour ;
//   sinon, « index.html réécrit » quand ses préchargements ont changé : tools/version.sh l'ajoute alors au commit)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isPublished } from './publication.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = [/^asset\/blender\//, /\.blend1?$/, /(^|\/)\./];

function* walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(full);
        else yield full;
    }
}

// (fichiers publiés seulement, lot 8 : tools/publication.mjs, règle appliquée aux fichiers présents sur le disque, ajoutés
// à git ou non ; sons d'origine et sources non publiés absents de la table, que chaque joueur télécharge)
export function assetHashes(root = ROOT) {
    const hashes = {};
    const paths = [];
    for (const top of ['asset', 'data']) {
        if (!existsSync(join(root, top))) continue;
        for (const file of walk(join(root, top))) paths.push(relative(root, file).split(sep).join('/'));
    }
    const present = new Set(paths);
    for (const path of paths) {
        if (SKIP.some((re) => re.test(path)) || !isPublished(path, present)) continue;
        hashes[path] = createHash('sha1').update(readFileSync(join(root, path))).digest('hex').slice(0, 10);
    }
    return Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function render(hashes) {
    const lines = Object.entries(hashes).map(([path, hash]) => `    ${JSON.stringify(path)}: '${hash}',`);
    return `// Généré par tools/asset-hashes.mjs (tools/version.sh, avant chaque commit) : ne pas modifier à la main.\n// Empreinte du contenu de chaque fichier de asset/ et data/ (voir js/Net.js)\nexport const ASSET_HASHES = {\n${lines.join('\n')}\n};\n`;
}

// Préchargements d'index.html (<link rel="preload" href="asset/…">) : même adresse que celle que demande js/Net.js
// (?h=<empreinte>, versionedUrl). Le navigateur ne reconnaît un préchargement qu'à son adresse exacte : sans empreinte,
// le fichier partait deux fois (le Cessna, 3,4 à 4 Mo, du 02/12 au 11/12/2026). Fichier inconnu : href inchangé
// (tests/preload-empreintes.test.js le refuse)
export function withPreloadHashes(html, hashes) {
    return html.replace(/<link\b[^>]*\brel="preload"[^>]*>/g, (link) => link.replace(
        /(\bhref=")((?:asset|data)\/[^"?#]+)(?:\?h=[0-9a-f]*)?"/,
        (href, start, path) => (hashes[path] ? `${start}${path}?h=${hashes[path]}"` : href)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const hashes = assetHashes();
    const text = render(hashes);
    const target = join(ROOT, 'js', 'AssetHashes.js');
    const page = join(ROOT, 'index.html');
    const html = readFileSync(page, 'utf8');
    const newHtml = withPreloadHashes(html, hashes);
    if (process.argv.includes('--verifier')) {
        const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
        if (current !== text) { console.error('js/AssetHashes.js pas à jour : lancer sh tools/version.sh'); process.exit(1); }
        if (html !== newHtml) { console.error('préchargements d\'index.html pas à jour : lancer sh tools/version.sh'); process.exit(1); }
        console.log('js/AssetHashes.js à jour');
    } else {
        writeFileSync(target, text);
        console.log('js/AssetHashes.js à jour');
        if (html !== newHtml) {
            writeFileSync(page, newHtml);
            console.log('index.html réécrit (préchargements)');
        }
    }
}
