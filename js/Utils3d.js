import { BufferGeometry, FileLoader, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Material, Mesh, MeshPhongMaterial,
    Points, PointsMaterial } from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { rebuildObj } from './ObjData.js';
import { memoryLimited } from './Device.js';

// Fichiers OBJ lus hors du fil principal (ObjWorker.js) : le décor (kart de 7,5 Mo surtout : ~120 ms de découpage du
// texte) se charge pendant le menu principal, dont l'image figeait d'autant (relevé du 26/11/2026). Même OBJLoader, même
// résultat (voir ObjData.js) ; worker indisponible (navigateur ancien, échec) : lu dans la page, comme avant. iPhone /
// iPad (memoryLimited) : lu dans la page, comme avant (pas de seconde copie de three.js en mémoire, voir Device.js)
const THREE_CLASSES = { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Material, Mesh,
    MeshPhongMaterial, Points, PointsMaterial };
let worker = null, workerFailed = false, nextId = 0, idleTimer = 0;
const pending = new Map();
function parseInWorker(text) {
    if (workerFailed || typeof Worker === 'undefined' || typeof import.meta.resolve !== 'function' || memoryLimited()) {
        return Promise.reject(new Error('pas de worker'));
    }
    if (!worker) {
        try {
            worker = new Worker(new URL('./ObjWorker.js', import.meta.url), { type: 'module' });
        } catch (error) {
            workerFailed = true;
            return Promise.reject(error);
        }
        worker.onmessage = ({ data }) => {
            const job = pending.get(data.id);
            pending.delete(data.id);
            if (data.error) job?.reject(new Error(data.error));
            else job?.resolve(data.result);
            stopWhenIdle();
        };
        worker.onerror = (event) => {
            workerFailed = true;
            for (const job of pending.values()) job.reject(new Error(event.message || 'worker OBJ'));
            pending.clear();
            worker?.terminate();
            worker = null;
        };
    }
    clearTimeout(idleTimer);
    const id = nextId++;
    const job = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    worker.postMessage({ id, text, threeUrl: import.meta.resolve('three'), objLoaderUrl: import.meta.resolve('three/addons/loaders/OBJLoader.js') });
    return job;
}
// (plus rien à lire depuis 10 s : worker arrêté, sa copie de three.js libérée)
function stopWhenIdle() {
    clearTimeout(idleTimer);
    if (pending.size) return;
    idleTimer = setTimeout(() => {
        if (pending.size || !worker) return;
        worker.terminate();
        worker = null;
    }, 10000);
}

class Utils3dLoader {
    constructor() {
        this.cache = { };
        this.loader = new MTLLoader();
    }
    load(url, onLoad, onError = this.onError) {
        if(this.cache[url]){
            return onLoad(this.cache[url]);
        }
        this.loader.load(
            `${url}.mtl`, (mtl)=>{
                const objloader = new OBJLoader();

                mtl.preload();
                objloader.setMaterials(mtl);
                // (texte lu comme le fait OBJLoader.load, puis découpé dans le worker)
                const file = new FileLoader(objloader.manager);
                file.setPath(objloader.path);
                file.setRequestHeader(objloader.requestHeader);
                file.setWithCredentials(objloader.withCredentials);
                file.load(
                    `${url}.obj`,
                    (text) => {
                        parseInWorker(text)
                            .then((data) => rebuildObj(data, mtl, THREE_CLASSES), () => objloader.parse(text))
                            .then((obj) => onLoad(this.cache[url] = obj))
                            .catch(onError);
                    },
                    this.onProgress,
                    onError
                );
            },
            this.onProgress,
            onError
        );
    }
    // Même chose, en promesse (rejetée si le .mtl ou le .obj manque : un nouvel essai les retélécharge)
    loadAsync(url) {
        return new Promise((resolve, reject) => this.load(url, resolve, () => reject(new Error(`${url}.obj introuvable`))));
    }
    onLoad(xhr) {
        console.log(`${xhr.loaded / xhr.total * 100}% loaded`);
    }
    onError(error) {
        console.error(`Failed to load : ${error}`);
    }
}

export { Utils3dLoader };
