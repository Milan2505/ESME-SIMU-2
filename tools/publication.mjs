// Copie publiée du site (lot 8, 11/12/2026) : ce que GitHub Pages sert, filtré de ce que git suit. Aucune étape de
// construction : les fichiers publiés sont ceux du dépôt, à l'octet près ; seuls sont retirés ceux que le jeu ne lit
// jamais (sources Blender et d'aérodromes, outils, tests, documentation, réglages des éditeurs et de l'outillage, images
// de travail) et les sons d'origine dont la copie compressée est publiée (tools/sons.mjs).
// Utilisé par la publication (.github/workflows/publication.yml), la mesure du poids (tools/mesure-poids.mjs) et
// tests/publication.test.js (tout fichier que le jeu nomme est publié).
//   node tools/publication.mjs                 poids publié (total, par dossier), comparé à tout ce que git suit
//   node tools/publication.mjs --copie=_site   écrit la copie publiée dans le dossier (vidé d'abord)
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Dossiers jamais publiés (préfixes de chemin)
export const EXCLUDED_DIRS = [
    '.claude/', '.githooks/', '.github/', '.vscode/', 'docs/', 'tests/', 'tools/', 'mesures/',
    'relais/',                 // (Worker Cloudflare des rapports : déployé à part par wrangler, relais/LISEZMOI.md)
    'asset/blender/',          // (sources Blender : modèles exportés en GLB à côté)
    'asset/airport/source/',   // (sources AC3D et leurs textures : modèles exportés en GLB dans asset/airport/)
];
// Fichiers jamais publiés : outillage (package.json ne sert qu'aux vérifications), documentation, images de travail
// (horizon_*.png, Maquette.png : planches de dessin de l'horizon, lues par aucun fichier du site)
export const EXCLUDED_FILES = [
    'CLAUDE.md', 'README.md', 'package.json', 'package-lock.json', 'eslint.config.js', '.gitattributes', '.gitignore',
    '.gitmessage', 'Maquette.png', 'horizon_back.png', 'horizon_circle.png', 'horizon_frame.png', 'horizon_mech.png',
];
const EXCLUDED_PATTERNS = [ /^playwright(\.[a-z]+)?\.config\.js$/ ];

// Sons d'origine (tools/sons.mjs) : WAV jamais publié quand une copie existe (Opus et AAC, ou FLAC des sons gardés sans
// perte, js/SoundFormats.js) ; FLAC publié seulement sans copie Opus et AAC
const ORIGINAL_SOUND = /^(asset\/.+)\.(wav|flac)$/;
const COMPRESSED = [ 'ogg', 'm4a' ];

// Fichiers suivis par git (chemins / ; fichiers supprimés de la copie de travail ignorés)
export function trackedFiles(root = ROOT) {
    return execFileSync('git', [ 'ls-files', '-z' ], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 })
        .split('\0').filter(Boolean).filter((f) => existsSync(resolve(root, f)));
}

export function isPublished(file, tracked) {
    if (EXCLUDED_DIRS.some((d) => file.startsWith(d))) return false;
    if (EXCLUDED_FILES.includes(file) || EXCLUDED_PATTERNS.some((p) => p.test(file))) return false;
    const sound = ORIGINAL_SOUND.exec(file);
    if (sound) {
        const compressed = COMPRESSED.every((ext) => tracked.has(`${sound[1]}.${ext}`));
        if (compressed) return false;
        if (sound[2] === 'wav' && tracked.has(`${sound[1]}.flac`)) return false;
    }
    return true;
}

export function publishedFiles(root = ROOT) {
    const files = trackedFiles(root);
    const tracked = new Set(files);
    return files.filter((f) => isPublished(f, tracked));
}

// Octets par dossier (asset/ et data/ : un niveau de plus)
export function weigh(root, files) {
    const byFolder = new Map();
    let total = 0;
    for (const f of files) {
        const size = statSync(resolve(root, f)).size;
        total += size;
        const parts = f.split('/');
        const key = parts.length === 1 ? '(racine)' : [ 'asset', 'data' ].includes(parts[0]) && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0];
        byFolder.set(key, (byFolder.get(key) ?? 0) + size);
    }
    return { total, files: files.length, byFolder: [ ...byFolder ].sort((a, b) => b[1] - a[1]) };
}

export function writeCopy(root, files, target) {
    rmSync(target, { recursive: true, force: true });
    for (const f of files) {
        const to = resolve(target, f);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(resolve(root, f), to);
    }
}

const mo = (n) => `${(n / 1048576).toFixed(1)} Mo`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const copy = process.argv.find((a) => a.startsWith('--copie='))?.slice(8);
    const files = publishedFiles();
    if (copy) {
        writeCopy(ROOT, files, resolve(copy));
        console.log(`[publication] ${files.length} fichiers copiés dans ${copy}`);
    } else {
        const all = weigh(ROOT, trackedFiles());
        const pub = weigh(ROOT, files);
        console.log(`suivi par git : ${mo(all.total)} (${all.files} fichiers) ; publié : ${mo(pub.total)} (${pub.files} fichiers)`);
        for (const [ k, v ] of pub.byFolder.slice(0, 20)) console.log(`  ${mo(v).padStart(9)}  ${k}`);
    }
}
