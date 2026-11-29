// OBJ lus hors du fil principal (js/ObjWorker.js, js/ObjData.js) : le groupe refait dans la page doit être exactement
// celui de l'OBJLoader de three.js avec ses matières (mêmes sommets au bit près, mêmes groupes, mêmes matières aux mêmes
// places, mêmes noms) : même image à l'écran. Vérifié sur tous les OBJ du décor (asset/*.obj), le kart de 7,5 Mo compris
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { serializeObj, rebuildObj } from '../js/ObjData.js';

const ASSETS = new URL('../asset/', import.meta.url);
const files = readdirSync(ASSETS).filter((name) => name.endsWith('.obj'));

// Matières du .mtl : une par nom, toujours la même (comme MTLLoader.MaterialCreator, sans ses textures)
function creator() {
    const made = new Map();
    return { create: (name) => {
        if (!made.has(name)) made.set(name, Object.assign(new THREE.MeshPhongMaterial(), { name }));
        return made.get(name);
    } };
}

// Passage par le worker simulé : sérialisé, tableaux copiés comme par postMessage (structuredClone), refait
function viaWorker(text, materials) {
    const { transfer, ...data } = serializeObj(new OBJLoader().parse(text));
    assert.ok(transfer.length > 0);
    return rebuildObj(structuredClone(data), materials, THREE);
}

function same(a, b, file) {
    assert.equal(b.children.length, a.children.length, file);
    a.children.forEach((ma, i) => {
        const mb = b.children[i];
        assert.equal(mb.type, ma.type, `${file} type ${i}`);
        assert.equal(mb.name, ma.name, `${file} nom ${i}`);
        assert.deepEqual(Object.keys(mb.geometry.attributes), Object.keys(ma.geometry.attributes), `${file} attributs ${i}`);
        for (const [name, attribute] of Object.entries(ma.geometry.attributes)) {
            const other = mb.geometry.attributes[name];
            assert.equal(other.itemSize, attribute.itemSize);
            assert.ok(Buffer.from(other.array.buffer, other.array.byteOffset, other.array.byteLength)
                .equals(Buffer.from(attribute.array.buffer, attribute.array.byteOffset, attribute.array.byteLength)), `${file} ${name} ${i}`);
        }
        assert.deepEqual(mb.geometry.groups, ma.geometry.groups, `${file} groupes ${i}`);
        assert.equal(Array.isArray(mb.material), Array.isArray(ma.material), `${file} matières multiples ${i}`);
        const la = [ma.material].flat(), lb = [mb.material].flat();
        assert.equal(lb.length, la.length);
        la.forEach((m, k) => {
            assert.equal(lb[k].type, m.type);
            assert.equal(lb[k].name, m.name);
            assert.equal(lb[k].flatShading, m.flatShading);
            assert.equal(lb[k].vertexColors, m.vertexColors);
        });
    });
}

for (const file of files) {
    test(`OBJ par le worker = OBJLoader : ${file}`, () => {
        const text = readFileSync(new URL(file, ASSETS), 'utf8');
        // Avec les matières du .mtl (cas du jeu) : mêmes objets matière aux mêmes places
        const shared = creator();
        const direct = new OBJLoader().setMaterials(shared).parse(text);
        const rebuilt = viaWorker(text, shared);
        same(direct, rebuilt, file);
        direct.children.forEach((m, i) => [m.material].flat().forEach((material, k) => {
            assert.equal([rebuilt.children[i].material].flat()[k], material, `${file} matière ${i}/${k}`);
        }));
        // Sans .mtl : matières par défaut de l'OBJLoader
        same(new OBJLoader().parse(text), viaWorker(text, null), file);
    });
}
