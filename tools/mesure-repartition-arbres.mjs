// Durée d'une répartition des arbres (Scenery.update quand la caméra a bougé de 35 m : arbres complets, imposteurs,
// ombres), dans Node, sur un décor de la taille de la carte Campagne (~21 000 arbres, 5 espèces, deux zones).
//   node tools/mesure-repartition-arbres.mjs [--copie=<autre copie du dépôt>] [--arbres=21000] [--fois=200]
// --copie : mesure le Scenery.js d'une autre copie (référence avant / après)
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { BufferGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three';

const option = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const copy = path.resolve(option('copie', path.join(import.meta.dirname, '..')));
const total = Number(option('arbres', 21000)), times = Number(option('fois', 200));

globalThis.document ??= { hidden: false, baseURI: 'http://localhost/', createElement: () => ({ getContext: () => ({}) }) };
const { Scenery } = await import(pathToFileURL(path.join(copy, 'js/Scenery.js')).href);

let seed = 1;
const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
};
const s = Object.create(Scenery.prototype);
const centers = [{ x: 0, z: 0 }, { x: 4000, z: 3000 }];
const each = Math.round(total / 5);
const mesh = (count) => new InstancedMesh(new BufferGeometry(), new MeshBasicMaterial(), count);
const species = [];
for (let k = 0; k < 5; k++) {
    const matrices = [];
    for (let i = 0; i < each; i++) {
        const c = centers[i % centers.length], size = 0.5 + rnd();
        matrices.push(new Matrix4().compose(new Vector3(c.x + (rnd() * 2 - 1) * 2600, 10 + rnd() * 30, c.z + (rnd() * 2 - 1) * 2600),
            new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rnd() * 6.28), new Vector3(size, size, size)));
    }
    species.push({ source: { update() {} }, trees: matrices, matrices, full: [mesh(12), mesh(12)], impostor: mesh(each), shadow: mesh(400) });
}
Object.assign(s, { ready: true, group: { visible: true }, species, villages: [], scene: { fog: { far: 6000 } }, density: 1, nature: null, _lastLayout: null });

// Vol en ligne droite, en montée : une répartition tous les 40 m
const camera = new Vector3(-2000, 30, 0);
const durations = [];
for (let i = 0; i < times + 20; i++) {
    camera.x += 40;
    camera.y = 30 + (i % 60) * 8;
    const start = performance.now();
    s.update(camera, i, camera);
    if (i >= 20) durations.push(performance.now() - start);   // (20 premières : mise en route du moteur JavaScript)
}
durations.sort((a, b) => a - b);
const at = (q) => durations[Math.min(durations.length - 1, Math.floor(q * durations.length))].toFixed(2);
console.log(`${copy}\n${total} arbres, ${times} répartitions : médiane ${at(0.5)} ms, 95 % sous ${at(0.95)} ms, pire ${at(1)} ms ; `
    + `imposteurs dessinés ${s.species.reduce((n, sp) => n + sp.impostor.count, 0)}`);
