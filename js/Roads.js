import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshLambertMaterial, Sphere, Vector3 } from 'three';
import { frameBudget } from './FrameBudget.js';

// Routes, voies ferrées et cours d'eau de la carte « Provence » (lot 7) : lignes d'OpenStreetMap (ODbL 1.0, voir
// js/LandCover.js) posées sur le relief en rubans plats, chaque bord à la hauteur du sol sous lui (le ruban suit le
// dévers), un peu au-dessus (polygonOffset : pas de scintillement avec le sol). Tunnels omis ; ponts tendus d'une rive à
// l'autre. Rangés par cases de CHUNK m (un maillage, couleurs par sommet) : une case hors de portée de vue n'est pas
// dessinée. Aucune texture ni modèle : ~2 500 km de lignes, quelques Mo de sommets.
const CHUNK = 4000;
const STEP = 25;           // m : pas maximal le long d'une ligne (le ruban suit le relief)
const LIFT = 0.35;         // m au-dessus du sol
const STYLES = {
    autoroute: { width: 22, color: 0x3a3b3e },
    voie_rapide: { width: 16, color: 0x3f4043 },
    bretelle: { width: 8, color: 0x434447 },
    principale: { width: 9, color: 0x48494c },
    secondaire: { width: 6.5, color: 0x55554f },
    voie_ferree: { width: 5, color: 0x4d4339 },
    lgv: { width: 7, color: 0x4d4339 },
    riviere: { width: 10, color: 0x1d4652 },
    canal: { width: 4, color: 0x1d4652 },
};

class Roads {
    // lines : itérable de { kind, bridge, tunnel, points (Float32Array x0, z0, x1, z1…) } ; heightAt(x, z) : sol
    constructor({ lines, heightAt, kinds = Object.keys(STYLES) }) {
        Object.assign(this, { lines, heightAt, kinds });
        this.group = new Group();
        this.group.name = 'routes';
        this.chunks = [];
        this.material = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    }

    // Construction par tranches (voir FrameBudget) ; rend le groupe
    async build() {
        const cells = new Map();
        const cellOf = (x, z) => {
            const key = `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;
            if (!cells.has(key)) cells.set(key, { positions: [], colors: [], indices: [] });
            return cells.get(key);
        };
        const color = new Color();
        for (const line of this.lines) {
            if (frameBudget.overBudget()) await frameBudget.nextSlice();
            const style = STYLES[line.kind];
            if (!style || line.tunnel || !this.kinds.includes(line.kind)) continue;
            const points = densify(line.points);
            if (points.length < 4) continue;
            color.set(style.color);
            const half = style.width / 2, n = points.length / 2;
            // Pont : hauteur tendue entre ses deux bouts (sans creux dans la vallée franchie)
            const startY = this.heightAt(points[0], points[1]), endY = this.heightAt(points[n * 2 - 2], points[n * 2 - 1]);
            let total = 0;
            const along = [0];
            for (let i = 1; i < n; i++) along.push(total += Math.hypot(points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]));
            const edges = [];
            for (let i = 0; i < n; i++) {
                const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
                let dx = points[b * 2] - points[a * 2], dz = points[b * 2 + 1] - points[a * 2 + 1];
                const length = Math.hypot(dx, dz) || 1;
                dx /= length; dz /= length;
                const x = points[i * 2], z = points[i * 2 + 1];
                const deck = line.bridge ? startY + (endY - startY) * (total ? along[i] / total : 0) + 1 : -Infinity;
                const side = (s) => {
                    const ex = x - dz * half * s, ez = z + dx * half * s;
                    return [ex, Math.max(this.heightAt(ex, ez) + LIFT, deck), ez];
                };
                edges.push([side(1), side(-1)]);
            }
            for (let i = 0; i < n - 1; i++) {
                const cell = cellOf((points[i * 2] + points[i * 2 + 2]) / 2, (points[i * 2 + 1] + points[i * 2 + 3]) / 2);
                const base = cell.positions.length / 3;
                for (const p of [edges[i][0], edges[i][1], edges[i + 1][0], edges[i + 1][1]]) {
                    cell.positions.push(...p);
                    cell.colors.push(color.r, color.g, color.b);
                }
                cell.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
            }
        }
        for (const cell of cells.values()) {
            if (frameBudget.overBudget()) await frameBudget.nextSlice();
            const geometry = new BufferGeometry();
            const count = cell.positions.length / 3;
            geometry.setAttribute('position', new BufferAttribute(new Float32Array(cell.positions), 3));
            geometry.setAttribute('color', new BufferAttribute(new Float32Array(cell.colors), 3));
            const normals = new Float32Array(count * 3);
            for (let i = 0; i < count; i++) normals[i * 3 + 1] = 1;
            geometry.setAttribute('normal', new BufferAttribute(normals, 3));
            geometry.setIndex(count > 65535 ? new BufferAttribute(new Uint32Array(cell.indices), 1) : new BufferAttribute(new Uint16Array(cell.indices), 1));
            geometry.computeBoundingSphere();
            const mesh = new Mesh(geometry, this.material);
            mesh.matrixAutoUpdate = false;
            mesh.receiveShadow = true;
            mesh.userData.flat = true;
            this.group.add(mesh);
            this.chunks.push({ mesh, sphere: geometry.boundingSphere ?? new Sphere(new Vector3(), 0) });
        }
        return this.group;
    }

    // Cases à portée de vue (range : fin du brouillard, m) seules dessinées
    update(position, range) {
        for (const { mesh, sphere } of this.chunks) mesh.visible = sphere.distanceToPoint(position) < range;
    }

    get vertexCount() {
        return this.chunks.reduce((sum, c) => sum + c.mesh.geometry.attributes.position.count, 0);
    }
}

// Points d'une ligne, avec des points ajoutés là où deux points sont à plus de STEP m l'un de l'autre
function densify(points) {
    const out = [points[0], points[1]];
    for (let i = 2; i < points.length; i += 2) {
        const x0 = points[i - 2], z0 = points[i - 1], x1 = points[i], z1 = points[i + 1];
        const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / STEP);
        for (let s = 1; s <= steps; s++) out.push(x0 + (x1 - x0) * s / steps, z0 + (z1 - z0) * s / steps);
    }
    return out;
}

export { Roads, STYLES as ROAD_STYLES };
