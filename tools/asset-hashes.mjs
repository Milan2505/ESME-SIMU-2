// Empreintes du contenu des fichiers du site lus par le jeu (asset/, data/ ; sauf asset/blender/, sources Blender non
// publiées au jeu) -> js/AssetHashes.js (généré : ne pas modifier à la main). Lancé par tools/version.sh avant chaque
// commit. js/Net.js ajoute l'empreinte à l'adresse de chaque fichier (?h=…) : une page ne reçoit jamais d'un cache un
// fichier d'une autre version sous la même adresse, et un fichier inchangé garde son adresse (pas retéléchargé).
// Les préchargements d'index.html (<link rel="preload" href="asset/…">) reçoivent la même empreinte (withPreloadHashes).
// Modules du jeu (US-173, 21/12/2026) : chaque module de js/ et simulator.js reçoit aussi l'empreinte de son contenu dans
// l'adresse que lui donne index.html (carte d'import « ./js/X.js » -> « ./js/X.js?h=… » et mêmes adresses dans les
// <link rel="modulepreload">, withModuleHashes), et la version du jeu est écrite dans <meta name="esme-version"> (filet
// du mélange de versions, js/VersionMix.js). Après une mise en ligne, une page rechargée ne peut plus exécuter l'ancienne
// copie d'un module gardée par le navigateur (WebKit garde en mémoire les modules préchargés : mélange de la v1095,
// docs/recherches/US-173-melange-versions.md) : la nouvelle version a une autre adresse. Le service worker (sw.js) vérifie
// l'empreinte de chaque module reçu.
//   node tools/asset-hashes.mjs [--verifier]   (--verifier : échoue si js/AssetHashes.js ou index.html n'est pas à jour ;
//   sinon, « index.html réécrit » quand ses préchargements, sa carte d'import ou sa version ont changé : tools/version.sh
//   l'ajoute alors au commit)
//   node tools/asset-hashes.mjs --resoudre     (rebase ou cherry-pick arrêté sur un conflit d'index.html : les conflits
//   qui ne portent que sur des lignes générées (carte d'import des modules, préchargements des modules, version) sont
//   résolus, puis tout est régénéré ; ensuite git add index.html js/AssetHashes.js et git rebase --continue. Autre
//   conflit : échec, rien d'écrit. Le train de fusion le fait seul, tools/train.mjs)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isPublished } from './publication.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = [/^asset\/blender\//, /\.blend1?$/, /(^|\/)\./];
export const sha10 = (bytes) => createHash('sha1').update(bytes).digest('hex').slice(0, 10);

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
        hashes[path] = sha10(readFileSync(join(root, path)));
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

// --- Modules du jeu (US-173) ------------------------------------------------------------------------------------------

// Empreinte de chaque module publié : simulator.js et tout fichier .js de js/ (chemins du site, triés)
export function moduleHashes(root = ROOT) {
    const paths = existsSync(join(root, 'simulator.js')) ? ['simulator.js'] : [];
    if (existsSync(join(root, 'js'))) {
        for (const file of walk(join(root, 'js'))) {
            const path = relative(root, file).split(sep).join('/');
            if (path.endsWith('.js')) paths.push(path);
        }
    }
    const present = new Set(paths);
    const hashes = {};
    for (const path of paths.filter((p) => !SKIP.some((re) => re.test(p)) && isPublished(p, present)).sort()) {
        hashes[path] = sha10(readFileSync(join(root, path)));
    }
    return hashes;
}

// Version du jeu écrite par tools/version.sh dans js/Version.js (null sans fichier)
export function gameVersion(root = ROOT) {
    const file = join(root, 'js', 'Version.js');
    return existsSync(file) ? Number(/VERSION\s*=\s*(\d+)/.exec(readFileSync(file, 'utf8'))?.[1]) || null : null;
}

const IMPORT_MAP = /(<script type="importmap">\s*\{\s*"imports"\s*:\s*\{)([\s\S]*?)(\n[ \t]*\}\s*\}\s*<\/script>)/;
const MODULE_KEY = /^\.\/(?:js\/.+|simulator)\.js$/;
const META = /<meta name="esme-version" content="\d*">/;

// Carte d'import (une entrée par ligne : un conflit de fusion ne porte que sur les modules changés), préchargements des
// modules et version : réécrits d'après les empreintes ; idempotent ; le reste de la page n'est pas touché
export function withModuleHashes(html, hashes, version = null) {
    let out = html;
    const map = IMPORT_MAP.exec(out);
    if (map) {
        // (entrées lues une à une, sans JSON.parse : la carte peut sortir d'une résolution de conflit avec une virgule en trop)
        const pairs = [...map[2].matchAll(/"([^"]+)"\s*:\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]);
        const kept = pairs.filter(([key]) => !MODULE_KEY.test(key));
        const indent = /\n([ \t]*)"/.exec(map[2])?.[1] ?? '\t\t\t  ';
        const entries = [...kept, ...Object.entries(hashes).map(([path, hash]) => [`./${path}`, `./${path}?h=${hash}`])];
        const body = entries.map(([key, value], i) => `\n${indent}${JSON.stringify(key)}: ${JSON.stringify(value)}${i < entries.length - 1 ? ',' : ''}`).join('');
        out = out.replace(IMPORT_MAP, (all, head, _old, tail) => `${head}${body}${tail}`);
    }
    // (module d'entrée : l'attribut src d'un <script> est une adresse, que la carte d'import ne réécrit pas)
    out = out.replace(/<script\b[^>]*\btype="module"[^>]*>/g, (tag) => tag.replace(
        /(\bsrc=")((?:\.\/)?)((?:js\/[^"?#]+|simulator)\.js)(?:\?h=[0-9a-f]*)?"/,
        (src, start, dot, path) => (hashes[path] ? `${start}${dot}${path}?h=${hashes[path]}"` : src)));
    out = out.replace(/<link\b[^>]*\brel="modulepreload"[^>]*>/g, (link) => link.replace(
        /(\bhref=")((?:\.\/)?)((?:js\/[^"?#]+|simulator)\.js)(?:\?h=[0-9a-f]*)?"/,
        (href, start, dot, path) => (hashes[path] ? `${start}${dot}${path}?h=${hashes[path]}"` : href)));
    if (version !== null && META.test(out)) out = out.replace(META, `<meta name="esme-version" content="${version}">`);
    return out;
}

// Ligne générée (carte d'import des modules, préchargement d'un module, version) : sa clé ; 'vide' ; null pour une autre
function generatedKey(line) {
    if (!line.trim()) return 'vide';
    let m = /^\s*"(\.\/(?:js\/[^"]+|simulator)\.js)"\s*:\s*"[^"]*",?\s*$/.exec(line);
    if (m) return `carte:${m[1]}`;
    m = /^\s*<link rel="modulepreload" href="(?:\.\/)?((?:js\/[^"?]+|simulator)\.js)(?:\?h=[0-9a-f]*)?">\s*$/.exec(line);
    if (m) return `prechargement:${m[1]}`;
    if (/^\s*<meta name="esme-version" content="\d*">\s*$/.test(line)) return 'version';
    if (/^\s*<script type="module" src="simulator\.js(?:\?h=[0-9a-f]*)?"[^>]*><\/script>\s*$/.test(line)) return 'entree';
    return null;
}

// Conflits de fusion (marqueurs <<<<<<< ======= >>>>>>>, style diff3 compris) qui ne portent que sur des lignes générées :
// remplacés par l'union des deux côtés (une ligne par clé, la nôtre d'abord ; empreintes et virgules refaites ensuite par
// withModuleHashes). Rend le texte sans conflit, ou null s'il reste un conflit sur une autre ligne (à résoudre à la main)
export function resolveGeneratedConflicts(text) {
    const lines = text.split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith('<<<<<<< ')) { out.push(lines[i]); continue; }
        const ours = [], theirs = [];
        let part = ours, j = i + 1;
        for (; j < lines.length && !lines[j].startsWith('>>>>>>> '); j++) {
            if (lines[j].startsWith('||||||| ')) part = null;
            else if (lines[j] === '=======') part = theirs;
            else part?.push(lines[j]);
        }
        if (j >= lines.length) return null;
        const merged = new Map();
        for (const line of [...ours, ...theirs]) {
            const key = generatedKey(line);
            if (key === null) return null;
            if (key !== 'vide' && !merged.has(key)) merged.set(key, line);
        }
        out.push(...merged.values());
        i = j;
    }
    return out.join('\n');
}

// Tout refait dans la copie root : js/AssetHashes.js, préchargements, carte d'import, version d'index.html. Rend ce qui
// a changé ({ assets, index }) ; write: false : rien d'écrit (vérification)
export function regenerate(root = ROOT, { write = true } = {}) {
    const hashes = assetHashes(root);
    const text = render(hashes);
    const target = join(root, 'js', 'AssetHashes.js');
    const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
    // (js/AssetHashes.js écrit avant de calculer l'empreinte des modules : il en est un)
    if (write && current !== text && existsSync(join(root, 'js'))) writeFileSync(target, text);
    const page = join(root, 'index.html');
    const html = existsSync(page) ? readFileSync(page, 'utf8') : '';
    let modules = moduleHashes(root);
    if (!write && current !== text && modules['js/AssetHashes.js']) modules = { ...modules, 'js/AssetHashes.js': sha10(Buffer.from(text)) };
    const newHtml = html && withModuleHashes(withPreloadHashes(html, hashes), modules, gameVersion(root));
    if (write && html !== newHtml) writeFileSync(page, newHtml);
    return { assets: current !== text, index: html !== newHtml };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.includes('--resoudre')) {
        const page = join(ROOT, 'index.html');
        const resolved = resolveGeneratedConflicts(readFileSync(page, 'utf8'));
        if (resolved === null) {
            console.error('index.html : conflit hors des lignes générées (carte d\'import, préchargements, version) : à résoudre à la main, puis node tools/asset-hashes.mjs');
            process.exit(1);
        }
        writeFileSync(page, resolved);
        regenerate(ROOT);
        console.log('index.html : conflits des lignes générées résolus, empreintes refaites (git add index.html js/AssetHashes.js)');
    } else if (process.argv.includes('--verifier')) {
        const changed = regenerate(ROOT, { write: false });
        if (changed.assets) { console.error('js/AssetHashes.js pas à jour : lancer sh tools/version.sh'); process.exit(1); }
        if (changed.index) { console.error('préchargements, carte d\'import ou version d\'index.html pas à jour : lancer sh tools/version.sh'); process.exit(1); }
        console.log('js/AssetHashes.js et index.html à jour');
    } else {
        const changed = regenerate(ROOT);
        console.log('js/AssetHashes.js à jour');
        if (changed.index) console.log('index.html réécrit (préchargements, carte d\'import, version)');
    }
}
