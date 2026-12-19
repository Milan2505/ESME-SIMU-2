import { Box3, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { R44_HELI } from './HeliModel.js';

// R44 : bout de la poutre de queue arraché par les pales (US-153, décision de Milan du 19/12/2026 : « partie arrière de
// la poutre qui se détache et tombe »). Le modèle 3D (asset/r44/r44.glb et r44-mobile.glb, inchangés) porte toute la
// poutre dans un seul maillage, m0__fuselage (avec la cabine), et la garde de queue dans m0__protection : au premier
// contact, ces deux maillages sont coupés ici par le plan z = R44_BOOM_CUT_Z (repère du modèle), triangles coupés en deux,
// attributs interpolés. Moitié avant : nouvelle géométrie du même maillage ; moitié arrière : nouveau maillage du même
// matériau (même programme de rendu, rien à compiler ; livrée comprise). Les pièces entièrement derrière le plan
// (dérive, patin de queue, rotor anticouple et ses pales, animés ou non) partent avec elle. Rien n'est fait tant que la
// poutre tient : modèle, chargement et rendu d'un vol normal inchangés. Remis en place au départ suivant (restore).
//
// Plan de coupe : là où passe le bout des pales, droit vers l'arrière (moyeu à z = -2,218 m, rayon 5,03 m : z = 2,81 m,
// note docs/recherches/US-153-pales-poutre.md § 3.1). Le feu anticollision (z = 2,16 m) reste sur l'appareil ; le feu
// blanc de queue (z = 3,7 m) part avec la poutre.
const R44_BOOM_CUT_Z = R44_HELI.hub.z + R44_HELI.radius;
const R44_BOOM_SPLIT = ['m0__fuselage', 'm0__protection'];

// Chute du morceau (image seulement, valeurs « non relu ») : vitesse de l'appareil au contact, plus la poussée des pales
// (le rotor principal tourne dans le sens inverse des aiguilles d'une montre vu de dessus : derrière le mât, les pales
// vont vers la droite) et un coup vers le bas ; bascule vers le bas, un peu de lacet et de roulis ; vitesse limite d'un
// tube qui tombe en tournant, ~40 m/s
const BOOM_DEBRIS = {
    kick: new Vector3(2, -3, 0),          // m/s, repère de l'appareil (x à droite, y en haut, z vers l'arrière)
    tumble: new Vector3(2.5, 0.8, 0.6),   // rad/s, même repère (x positif : le bout de la poutre plonge)
    terminal: 40,                         // m/s
    gravity: 9.81,
    maxStep: 0.05,                        // s (images lentes : plusieurs pas)
};

// Coupe d'une géométrie par le plan z = cut : { front (z ≤ cut), rear (z ≥ cut) }. Géométries sans index, mêmes
// attributs, mêmes tailles (normales renormées) ; un triangle traversé par le plan est coupé, ses morceaux gardent son
// sens de parcours (faces visibles inchangées). Un triangle posé sur le plan va devant
function splitAtZ(geometry, cut) {
    const names = Object.keys(geometry.attributes);
    const attributes = names.map((name) => geometry.attributes[name]);
    const sizes = attributes.map((a) => a.itemSize);
    const width = sizes.reduce((s, n) => s + n, 0);
    const position = geometry.attributes.position;
    const normalAt = names.indexOf('normal');
    const offsets = sizes.map((_, i) => sizes.slice(0, i).reduce((s, n) => s + n, 0));
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const out = [[], []];   // sommets à plat (tous les attributs à la suite) : devant, derrière

    const vertex = (i) => {
        const values = new Float64Array(width);
        attributes.forEach((a, k) => {
            for (let c = 0; c < sizes[k]; c++) values[offsets[k] + c] = a.getComponent(i, c);
        });
        return { d: position.getZ(i) - cut, values };
    };
    const between = (p, q) => {
        const t = p.d / (p.d - q.d);
        const values = new Float64Array(width);
        for (let c = 0; c < width; c++) values[c] = p.values[c] + (q.values[c] - p.values[c]) * t;
        if (normalAt >= 0) {
            const o = offsets[normalAt], n = Math.hypot(values[o], values[o + 1], values[o + 2]);
            if (n > 0) for (let c = 0; c < 3; c++) values[o + c] /= n;
        }
        return { d: 0, values };
    };
    // Polygone gardé d'un côté du plan (side 1 : devant, d ≤ 0 ; side -1 : derrière, d ≥ 0)
    const clip = (poly, side) => {
        const kept = [];
        for (let i = 0; i < poly.length; i++) {
            const p = poly[i], q = poly[(i + 1) % poly.length];
            if (side * p.d <= 0) kept.push(p);
            if (p.d * q.d < 0) kept.push(between(p, q));
        }
        return kept;
    };
    const emit = (poly, target) => {
        for (let i = 1; i + 1 < poly.length; i++) {
            for (const v of [poly[0], poly[i], poly[i + 1]]) for (let c = 0; c < width; c++) target.push(v.values[c]);
        }
    };

    for (let t = 0; t + 2 < count; t += 3) {
        const tri = [0, 1, 2].map((k) => vertex(index ? index.getX(t + k) : t + k));
        const max = Math.max(tri[0].d, tri[1].d, tri[2].d), min = Math.min(tri[0].d, tri[1].d, tri[2].d);
        if (max <= 0) emit(tri, out[0]);
        else if (min >= 0) emit(tri, out[1]);
        else {
            emit(clip(tri, 1), out[0]);
            emit(clip(tri, -1), out[1]);
        }
    }

    const [front, rear] = out.map((flat) => {
        const n = flat.length / width;
        const g = new BufferGeometry();
        names.forEach((name, k) => {
            const array = new Float32Array(n * sizes[k]);
            for (let v = 0; v < n; v++) for (let c = 0; c < sizes[k]; c++) array[v * sizes[k] + c] = flat[v * width + offsets[k] + c];
            g.setAttribute(name, new Float32BufferAttribute(array, sizes[k]));
        });
        g.name = geometry.name;
        return g;
    });
    return { front, rear };
}

const _m = new Matrix4(), _t = new Matrix4(), _q = new Quaternion(), _axis = new Vector3(), _corner = new Vector3();
const _box = new Box3();
const _tailbooms = new WeakMap();   // extérieur du R44 -> sa poutre (voir withIntactTailboom)

class R44Tailboom {
    // root : extérieur du R44 (scène du GLB, repère du modèle) ; cut : plan de coupe
    constructor(root, { cut = R44_BOOM_CUT_Z } = {}) {
        this.root = root;
        this.cut = cut;
        this.split = [];   // { mesh, original, front, rearMesh } : maillages coupés
        this.whole = [];   // { mesh, parent } : pièces entièrement derrière le plan
        root.updateWorldMatrix(true, true);
        const toModel = new Matrix4().copy(root.matrixWorld).invert();
        root.traverse((mesh) => {
            if (!mesh.isMesh) return;
            if (R44_BOOM_SPLIT.includes(mesh.name)) {
                this.split.push({ mesh, original: mesh.geometry, front: null, rearMesh: null });
                return;
            }
            // Boîte dans le repère du modèle (pièces animées : position du moment, rotor anticouple autour de son moyeu)
            mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
            _box.copy(mesh.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(toModel, mesh.matrixWorld));
            if (_box.min.z >= cut - 1e-3) this.whole.push({ mesh, parent: mesh.parent });
        });
        this.pivot = new Group();
        this.pivot.name = 'R44-poutre-arrachee';
        this.inner = new Group();
        this.pivot.add(this.inner);
        this.detached = false;
        this.landed = false;
        this.velocity = new Vector3();   // m/s, repère du monde
        this.spin = new Vector3();       // rad/s, repère du monde
        this._extent = new Box3();       // boîte du morceau autour de son centre (repère du morceau)
        _tailbooms.set(root, this);
    }

    // Poutre coupée : le morceau part de là où il est, à la vitesse de l'appareil (velocity, repère du monde)
    detach(world, velocity) {
        if (this.detached) return;
        this.detached = true;
        this.landed = false;
        this.root.updateWorldMatrix(true, false);
        const box = new Box3();
        for (const s of this.split) {
            if (!s.front) {
                const { front, rear } = splitAtZ(s.original, this.cut);
                s.front = front;
                s.rearMesh = new Mesh(rear, s.mesh.material);
                s.rearMesh.name = `${s.mesh.name}-arriere`;
                s.rearMesh.castShadow = s.mesh.castShadow;
                s.rearMesh.receiveShadow = s.mesh.receiveShadow;
                s.rearMesh.renderOrder = s.mesh.renderOrder;
                s.rearMesh.layers.mask = s.mesh.layers.mask;
                rear.computeBoundingBox();
            }
            s.mesh.geometry = s.front;
            this.inner.add(s.rearMesh);
            box.union(s.rearMesh.geometry.boundingBox);
        }
        for (const w of this.whole) {
            this.inner.add(w.mesh);   // (même matrice locale : le morceau est dans le repère du modèle)
            w.mesh.geometry.boundingBox ?? w.mesh.geometry.computeBoundingBox();
            box.union(w.mesh.geometry.boundingBox);
        }
        const center = box.getCenter(new Vector3());
        this._extent.copy(box).translate(center.clone().negate());
        // Pivot au centre du morceau, avec l'orientation et l'échelle de l'appareil : aucun saut à la coupure
        world.updateWorldMatrix(true, false);
        _m.copy(world.matrixWorld).invert().multiply(this.root.matrixWorld).multiply(_t.makeTranslation(center.x, center.y, center.z));
        _m.decompose(this.pivot.position, this.pivot.quaternion, this.pivot.scale);
        this.inner.position.copy(center).negate();
        world.add(this.pivot);
        this.pivot.updateMatrixWorld(true);
        this.velocity.copy(BOOM_DEBRIS.kick).applyQuaternion(this.pivot.quaternion).add(velocity);
        this.spin.copy(BOOM_DEBRIS.tumble).applyQuaternion(this.pivot.quaternion);
    }

    // Chute jusqu'au sol (groundAt(x, z) : hauteur du sol) ; posé quand son coin le plus bas touche
    step(dt, groundAt) {
        if (!this.detached || this.landed || !(dt > 0)) return;
        const drag = BOOM_DEBRIS.gravity / BOOM_DEBRIS.terminal ** 2;
        for (let left = dt; left > 1e-9 && !this.landed; left -= BOOM_DEBRIS.maxStep) {
            const h = Math.min(left, BOOM_DEBRIS.maxStep);
            const v = this.velocity;
            v.y -= BOOM_DEBRIS.gravity * h;
            v.multiplyScalar(Math.max(0, 1 - drag * v.length() * h));
            this.pivot.position.addScaledVector(v, h);
            const w = this.spin.length();
            if (w > 0) this.pivot.quaternion.premultiply(_q.setFromAxisAngle(_axis.copy(this.spin).divideScalar(w), w * h));
            const ground = groundAt(this.pivot.position.x, this.pivot.position.z);
            const low = this.lowest();
            if (low <= ground) {
                this.pivot.position.y += ground - low;
                this.landed = true;
                this.velocity.set(0, 0, 0);
                this.spin.set(0, 0, 0);
            }
        }
    }

    // Hauteur du coin le plus bas de la boîte du morceau (repère du monde, monde sans rotation)
    lowest() {
        const e = this._extent;
        let low = Infinity;
        for (let i = 0; i < 8; i++) {
            _corner.set(i & 1 ? e.max.x : e.min.x, i & 2 ? e.max.y : e.min.y, i & 4 ? e.max.z : e.min.z)
                .multiply(this.pivot.scale).applyQuaternion(this.pivot.quaternion);
            low = Math.min(low, _corner.y);
        }
        return this.pivot.position.y + low;
    }

    // fn() appelé l'appareil entier : poutre coupée, pièces remises sous leur parent et géométries d'origine le temps de fn,
    // puis recoupée telle quelle (morceau, position et chute inchangés). Pour copier l'extérieur (R44 des autres joueurs,
    // R44Model.cloneR44) : avant, une copie faite pendant la coupe héritait du fuselage coupé, sans dérive ni rotor anticouple
    intact(fn) {
        if (!this.detached) return fn();
        for (const s of this.split) s.mesh.geometry = s.original;
        for (const w of this.whole) w.parent.add(w.mesh);
        try {
            return fn();
        } finally {
            for (const s of this.split) s.mesh.geometry = s.front;
            for (const w of this.whole) this.inner.add(w.mesh);
        }
    }

    // Poutre remise en place (nouveau départ, autre appareil)
    restore() {
        if (!this.detached) return;
        this.detached = false;
        this.landed = false;
        for (const s of this.split) {
            s.mesh.geometry = s.original;
            this.inner.remove(s.rearMesh);
        }
        for (const w of this.whole) w.parent.add(w.mesh);
        this.pivot.removeFromParent();
    }

    // À chaque image : coupée ou non (modèle de vol), chute, morceau caché avec l'appareil (menu, choix du départ)
    sync(cut, { world, velocity, delta = 0, groundAt, visible = true }) {
        if (cut && !this.detached) this.detach(world, velocity);
        else if (!cut && this.detached) this.restore();
        if (!this.detached) return;
        this.pivot.visible = visible;
        this.step(delta, groundAt);
    }
}

// fn() appelé sur l'extérieur root du R44 entier, même si sa poutre est coupée (R44Tailboom.intact) ; tout autre objet : tel quel
function withIntactTailboom(root, fn) {
    const tailboom = _tailbooms.get(root);
    return tailboom ? tailboom.intact(fn) : fn();
}

export { R44Tailboom, withIntactTailboom, splitAtZ, R44_BOOM_CUT_Z, R44_BOOM_SPLIT, BOOM_DEBRIS };
