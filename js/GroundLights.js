// Lumières du paysage la nuit (lot 15) : fenêtres éclairées des maisons et des immeubles, lampadaires le long des rues et
// des routes en agglomération. Un seul nuage de points pour toute la carte (un appel de dessin), points de quelques pixels
// au moins (une ville se voit de loin, d'altitude), estompés au-delà de la visibilité.
// - Provence : bâtiments et routes réels (OpenStreetMap, LandCover.js) : provenceLightPlan ;
// - villages inventés (Campagne, Ville hors de la ville, Scenery.js) : maisons posées : villageLightPlan.
// Proportions (fenêtres allumées, lampadaires au sodium) : choix de rendu, non relus.
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial } from 'three';

export const LIGHT_KINDS = {
    // couleur (linéaire), taille (m), hauteur au-dessus du sol (m)
    fenetre: { color: [1.0, 0.72, 0.42], size: 3, height: 3 },
    immeuble: { color: [1.0, 0.78, 0.52], size: 5, height: 9 },
    sodium: { color: [1.0, 0.55, 0.2], size: 4, height: 8 },     // lampe à vapeur de sodium haute pression (~2 000 K)
    led: { color: [0.85, 0.9, 1.0], size: 4, height: 8 },        // lampadaire à LED (~4 000 K)
};
// Part des bâtiments qui ont une fenêtre allumée vers 22 h, par sorte (LandCover.BUILDING_KINDS)
export const WINDOW_SHARE = { maison: 0.55, immeuble: 0.85, activite: 0.25, agricole: 0.1, public: 0.35, autre: 0.3 };
export const LAMP_SPACING = 32;            // m entre deux lampadaires d'une rue éclairée
export const LIT_ROADS = new Set(['principale', 'secondaire', 'bretelle', 'voie_rapide']);
export const LIT_CLASSES = new Set(['urbain_dense', 'urbain', 'activites']);
export const LED_SHARE = 0.35;             // part des lampadaires à LED (le reste au sodium)

// Plan des lumières : liste de { x, y, z, kind } -> tableaux du nuage de points
export function packLights(lights) {
    const n = lights.length;
    const positions = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);
    lights.forEach((light, i) => {
        const kind = LIGHT_KINDS[light.kind];
        positions.set([light.x, light.y, light.z], i * 3);
        colors.set(kind.color, i * 3);
        sizes[i] = kind.size;
    });
    return { positions, colors, sizes, count: n };
}

// Provence : buildings ({x, z, kind, levels}), lines ({kind, points}), classKeyAt(x, z), heightAt(x, z), rnd() ;
// limit : nombre de lumières au plus (mémoire : moins sur iPhone), atteint en tirant moins de fenêtres ; breathe : rend
// la main au navigateur de temps en temps (pas d'image figée pendant le chargement : ~230 000 bâtiments)
export async function provenceLightPlan({ buildings, lines, classKeyAt, heightAt, rnd, limit = Infinity, breathe = null }) {
    const lamps = [];
    let step = 0;
    const pause = async () => { if (breathe && ++step % 200 === 0) await breathe(); };
    for (const line of lines) {
        await pause();
        if (!LIT_ROADS.has(line.kind) || line.tunnel) continue;
        const p = line.points;
        let carry = rnd() * LAMP_SPACING;
        for (let i = 0; i + 3 < p.length; i += 2) {
            const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3];
            const length = Math.hypot(x1 - x0, z1 - z0);
            for (let s = carry; s < length; s += LAMP_SPACING) {
                const x = x0 + (x1 - x0) * s / length, z = z0 + (z1 - z0) * s / length;
                if (!LIT_CLASSES.has(classKeyAt(x, z))) continue;
                const kind = rnd() < LED_SHARE ? 'led' : 'sodium';
                lamps.push({ x, z, y: heightAt(x, z) + LIGHT_KINDS[kind].height, kind });
            }
            carry = ((carry - length) % LAMP_SPACING + LAMP_SPACING) % LAMP_SPACING;
        }
    }
    const candidates = [];
    for (const b of buildings) {
        await pause();
        const share = WINDOW_SHARE[b.kind] ?? WINDOW_SHARE.autre;
        if (rnd() < share) candidates.push(b);
    }
    const room = Math.max(0, limit - lamps.length);
    const keep = candidates.length > room ? room / candidates.length : 1;
    const windows = [];
    for (const b of candidates) {
        await pause();
        if (keep < 1 && rnd() >= keep) continue;
        const tall = b.kind === 'immeuble' || (b.levels ?? 0) >= 3;
        const kind = tall ? 'immeuble' : 'fenetre';
        const height = tall ? Math.max(LIGHT_KINDS.immeuble.height, (b.levels || 3) * 3 - 2) : LIGHT_KINDS.fenetre.height;
        windows.push({ x: b.x, z: b.z, y: heightAt(b.x, b.z) + height, kind });
    }
    return [...lamps, ...windows].slice(0, limit);
}

// Villages inventés : maisons posées ({x, y (sol), z}) ; une fenêtre allumée sur deux, un lampadaire pour trois maisons
// (devant la maison, côté rue)
export function villageLightPlan(houses, rnd) {
    const lights = [];
    for (const h of houses) {
        if (rnd() < WINDOW_SHARE.maison) lights.push({ x: h.x, z: h.z, y: h.y + LIGHT_KINDS.fenetre.height, kind: 'fenetre' });
        if (rnd() < 1 / 3) {
            const a = h.facing ?? 0;
            const x = h.x + Math.cos(a) * 9, z = h.z - Math.sin(a) * 9;
            const kind = rnd() < LED_SHARE ? 'led' : 'sodium';
            lights.push({ x, z, y: h.y + LIGHT_KINDS[kind].height, kind });
        }
    }
    return lights;
}

const vertexShader = /* glsl */`
    attribute vec3 aColor;
    attribute float aSize;
    uniform float uPixelRatio;
    uniform float uScale;
    uniform float uFar;
    uniform float uNight;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        float distance = -view.z;
        // Taille vue (en pixels) : la taille réelle du halo de près, 2 pixels au moins de loin
        gl_PointSize = clamp(aSize * uScale / max(distance, 1.0), 2.0, 24.0) * uPixelRatio;
        // Estompée au-delà de la visibilité ; plus faible quand elle n'occupe qu'un pixel (une lampe, pas un projecteur)
        vAlpha = uNight * (1.0 - smoothstep(0.6 * uFar, uFar, distance)) * mix(0.8, 1.0, smoothstep(300.0, 60.0, distance));
        vColor = aColor;
        gl_Position = projectionMatrix * view;
    }
`;
const fragmentShader = /* glsl */`
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float glow = 1.0 - smoothstep(0.2, 1.0, r);
        gl_FragColor = vec4(vColor * 1.8, vAlpha * glow);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }
`;

export class GroundLights {
    constructor(lights) {
        const { positions, colors, sizes, count } = packLights(lights);
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setAttribute('aColor', new Float32BufferAttribute(colors, 3));
        geometry.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
        geometry.computeBoundingSphere();
        this.material = new ShaderMaterial({
            uniforms: { uPixelRatio: { value: 1 }, uScale: { value: 600 }, uFar: { value: 20000 }, uNight: { value: 0 } },
            vertexShader, fragmentShader,
            blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false,
        });
        this.points = new Points(geometry, this.material);
        this.points.frustumCulled = false;
        this.points.matrixAutoUpdate = false;
        this.points.visible = false;
        this.count = count;
        // (taille en pixels : demi-hauteur de l'écran / tan(demi-champ), lue de la caméra qui dessine)
        this.points.onBeforeRender = (renderer, scene, camera) => {
            const u = this.material.uniforms;
            u.uPixelRatio.value = renderer.getPixelRatio();
            const height = renderer.domElement.clientHeight || 720;
            u.uScale.value = height / 2 / Math.tan((camera.fov ?? 60) * Math.PI / 360);
        };
    }

    // night : 0 (jour) à 1 (nuit) ; far : visibilité (m)
    setNight(night, far) {
        this.material.uniforms.uNight.value = night;
        if (far) this.material.uniforms.uFar.value = far;
        this.points.visible = night > 0.3;
    }

    dispose() {
        this.points.geometry.dispose();
        this.material.dispose();
    }
}
