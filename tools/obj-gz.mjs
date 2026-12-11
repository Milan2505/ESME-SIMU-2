// OBJ du décor compressés (lot 8, 11/12/2026) : GitHub Pages sert les .obj sans compression (type application/x-tgif,
// en-têtes relevés le 11/12/2026), alors qu'il compresse les .glb, .js, .json… Chaque .obj de asset/ a sa copie gzip
// (.obj.gz, à côté, sans perte : même texte une fois décompressé), lue par js/Utils3d.js et décompressée dans le
// navigateur (DecompressionStream) ; le .obj reste publié pour les navigateurs sans DecompressionStream (Safari avant
// 16.4). KarTech.obj : 7,3 -> 1,9 Mo. Sortie reproductible (gzip sans date ni nom de fichier).
//   node tools/obj-gz.mjs [--verifier]   (--verifier : rien n'est écrit, échoue si une copie manque ou n'est pas à jour)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT, trackedFiles } from './publication.mjs';

export const objSources = (root = ROOT) => trackedFiles(root).filter((f) => /^asset\/.+\.obj$/.test(f));
export const packObj = (text) => gzipSync(text, { level: 9 });

if (process.argv[1]?.endsWith('obj-gz.mjs')) {
    const check = process.argv.includes('--verifier');
    const late = [];
    let before = 0, after = 0;
    for (const obj of objSources()) {
        const source = readFileSync(resolve(ROOT, obj));
        const packed = packObj(source);
        const target = resolve(ROOT, `${obj}.gz`);
        before += source.length;
        after += packed.length;
        if (existsSync(target) && readFileSync(target).equals(packed)) continue;
        if (check) late.push(obj);
        else writeFileSync(target, packed);
    }
    console.log(`[obj-gz] ${(before / 1048576).toFixed(1)} -> ${(after / 1048576).toFixed(1)} Mo`);
    if (late.length) {
        if (check) { console.error(`copies .obj.gz à refaire : ${late.join(', ')} (node tools/obj-gz.mjs)`); process.exit(1); }
    }
}
