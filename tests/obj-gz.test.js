// OBJ compressés (lot 8, tools/obj-gz.mjs) : chaque .obj de asset/ a sa copie .obj.gz à jour, publiée avec lui ; le texte
// relu par js/Utils3d.js (objText : gzip décompressé par DecompressionStream, ou déjà décompressé par le serveur) est
// celui de l'original, à l'octet près
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, publishedFiles } from '../tools/publication.mjs';
import { objSources, packObj } from '../tools/obj-gz.mjs';
import { objText } from '../js/Utils3d.js';

const published = new Set(publishedFiles());

test('chaque .obj de asset/ : copie .obj.gz à jour, les deux publiées', () => {
    for (const obj of objSources()) {
        const packed = readFileSync(resolve(ROOT, `${obj}.gz`));
        assert.ok(packed.equals(packObj(readFileSync(resolve(ROOT, obj)))), `${obj}.gz pas à jour (node tools/obj-gz.mjs)`);
        assert.ok(published.has(obj) && published.has(`${obj}.gz`), obj);
    }
});

test('texte relu par Utils3d : identique à l\'original, compressé ou non', async () => {
    const obj = 'asset/carpeXL.obj';
    const text = readFileSync(resolve(ROOT, obj), 'utf8');
    const gz = readFileSync(resolve(ROOT, `${obj}.gz`));
    assert.equal(await objText(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.length)), text);
    const plain = Buffer.from(text);
    assert.equal(await objText(plain.buffer.slice(plain.byteOffset, plain.byteOffset + plain.length)), text);   // (serveur qui décompresse)
    assert.equal(await objText(text), text);
});
