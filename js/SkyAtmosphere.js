// Atmosphère physique (chantier « rendu réaliste », effet 1) : diffusion de Rayleigh (molécules) et de Mie (aérosols),
// absorption par l'ozone, sur une planète sphérique. Partie pure (sans three.js) : constantes, table de transmittance
// (calculée une fois, ici), couleur du soleil vu d'une altitude, radiance du ciel dans une direction (diffusion simple et
// approximation de la diffusion multiple). Le rendu (AtmosphereRenderer.js) reprend les mêmes formules en GLSL pour la
// table du ciel vu de la caméra et pour la perspective aérienne.
//
// Sources des constantes : E. Bruneton, « Precomputed Atmospheric Scattering » (2008) et son implémentation de référence
// (2017, constantes de la Terre) ; S. Hillaire, « A Scalable and Production Ready Sky and Atmosphere Rendering Technique »
// (EGSR 2020) : rayons, coefficients de diffusion, hauteurs d'échelle, couche d'ozone en tente (25 km ± 15 km). Module pur :
// tests/sky-atmosphere.test.js.

export const EARTH = {
    bottom: 6360e3,                     // rayon de la Terre (m)
    top: 6460e3,                        // haut de l'atmosphère (m)
    rayleigh: [5.802e-6, 13.558e-6, 33.1e-6],   // diffusion de Rayleigh au niveau de la mer (1/m), R V B
    rayleighHeight: 8000,               // hauteur d'échelle (m)
    mieScattering: 3.996e-6,            // aérosols : diffusion (1/m)
    mieExtinction: 4.44e-6,             //            extinction (1/m)
    mieHeight: 1200,
    mieG: 0.8,                          // anisotropie (fonction de phase de Cornette-Shanks)
    ozone: [0.650e-6, 1.881e-6, 0.085e-6],      // absorption de l'ozone au maximum de la couche (1/m)
    ozoneCenter: 25000, ozoneWidth: 15000,
    groundAlbedo: 0.3,
};

// Densités relatives à l'altitude h (m)
export const rayleighDensity = (h) => Math.exp(-Math.max(0, h) / EARTH.rayleighHeight);
export const mieDensity = (h) => Math.exp(-Math.max(0, h) / EARTH.mieHeight);
export const ozoneDensity = (h) => Math.max(0, 1 - Math.abs(h - EARTH.ozoneCenter) / EARTH.ozoneWidth);

// Extinction totale à l'altitude h (R V B, 1/m) ; turbidity : multiplie les aérosols (1 : air pur de référence)
export function extinction(h, turbidity = 1) {
    const r = rayleighDensity(h), m = mieDensity(h) * turbidity, o = ozoneDensity(h);
    return EARTH.rayleigh.map((b, i) => b * r + EARTH.mieExtinction * m + EARTH.ozone[i] * o);
}

// Distance au haut de l'atmosphère depuis le rayon r, direction de cosinus mu par rapport à la verticale
export function distanceToTop(r, mu) {
    const disc = r * r * (mu * mu - 1) + EARTH.top * EARTH.top;
    return Math.max(0, -r * mu + Math.sqrt(Math.max(0, disc)));
}
// Distance au sol (null : le rayon ne touche pas le sol)
export function distanceToGround(r, mu) {
    const disc = r * r * (mu * mu - 1) + EARTH.bottom * EARTH.bottom;
    if (mu >= 0 || disc < 0) return null;
    return Math.max(0, -r * mu - Math.sqrt(disc));
}

// Transmittance de l'altitude h vers le haut de l'atmosphère, direction mu (cos de l'angle zénithal) ; 0 sous l'horizon
// réel (le rayon touche le sol). Intégrale par la méthode des trapèzes en `steps` pas
export function transmittanceToTop(h, mu, turbidity = 1, steps = 40) {
    const r = EARTH.bottom + Math.max(0, h);
    if (distanceToGround(r, mu) !== null) return [0, 0, 0];
    const d = distanceToTop(r, mu), ds = d / steps;
    const depth = [0, 0, 0];
    for (let i = 0; i <= steps; i++) {
        const t = i * ds, w = i === 0 || i === steps ? 0.5 : 1;
        const ri = Math.sqrt(t * t + 2 * r * mu * t + r * r);
        const e = extinction(ri - EARTH.bottom, turbidity);
        for (let c = 0; c < 3; c++) depth[c] += e[c] * w * ds;
    }
    return depth.map((x) => Math.exp(-x));
}

// Paramétrage de la table de transmittance (Bruneton 2017) : u (cos zénithal, resserré près de l'horizon), v (altitude)
const H_TOP = Math.sqrt(EARTH.top ** 2 - EARTH.bottom ** 2);
export function transmittanceUV(h, mu) {
    const r = EARTH.bottom + Math.max(0, h);
    const rho = Math.sqrt(Math.max(0, r * r - EARTH.bottom ** 2));
    const d = distanceToTop(r, mu), dMin = EARTH.top - r, dMax = rho + H_TOP;
    return [(d - dMin) / (dMax - dMin), rho / H_TOP];
}
export function transmittanceFromUV(u, v) {
    const rho = H_TOP * v, r = Math.sqrt(rho * rho + EARTH.bottom ** 2);
    const dMin = EARTH.top - r, dMax = rho + H_TOP, d = dMin + u * (dMax - dMin);
    const mu = d === 0 ? 1 : Math.min(1, Math.max(-1, (H_TOP * H_TOP - rho * rho - d * d) / (2 * r * d)));
    return { h: r - EARTH.bottom, mu };
}

// Table de transmittance (width × height, R V B entrelacés, Float32Array) : entrée de la table du ciel et de la couleur
// du soleil. Complet : 256 × 64 ; léger : 64 × 16 (voir AtmosphereRenderer)
export function transmittanceTable(width, height, turbidity = 1) {
    const data = new Float32Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const { h, mu } = transmittanceFromUV((x + 0.5) / width, (y + 0.5) / height);
            const t = transmittanceToTop(h, mu, turbidity);
            data.set([t[0], t[1], t[2], 1], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

// Fonctions de phase
export const rayleighPhase = (cos) => 3 / (16 * Math.PI) * (1 + cos * cos);
export function miePhase(cos, g = EARTH.mieG) {   // Cornette-Shanks
    const k = 3 / (8 * Math.PI) * (1 - g * g) / (2 + g * g);
    return k * (1 + cos * cos) / Math.pow(1 + g * g - 2 * g * cos, 1.5);
}

// Couleur du soleil vu de l'altitude h, soleil à `elevation` degrés au-dessus de l'horizon : transmittance (0 à 1)
export function sunTransmittance(h, elevation, turbidity = 1) {
    return transmittanceToTop(h, Math.sin(elevation * Math.PI / 180), turbidity);
}

// Part de la diffusion multiple, ajoutée comme une source isotrope proportionnelle à la lumière du soleil reçue au point
// (approximation de Hillaire 2020, sans sa table). Facteur choisi pour la radiance du zénith par ciel clair, soleil à 40° :
// ~1,8 % de l'éclairement solaire par stéradian à 550 nm (mesures usuelles : 2 à 3 %) ; avec la seule diffusion simple,
// 1,3 % (ciel trop sombre au zénith, bleu marine)
// Couleur de la diffusion multiple : la lumière diffusée plusieurs fois vient du ciel, bleu (couleur de Rayleigh, racine
// du coefficient : horizon bleu pâle ; avec la couleur du soleil seule, l'horizon tournait au kaki)
export const MS_TINT = EARTH.rayleigh.map((b) => Math.sqrt(b / EARTH.rayleigh[1]));
export const MULTIPLE_SCATTERING = 2;

// Radiance du ciel (éclairement du soleil au sommet = 1) vue de l'altitude h, direction view (vecteur unitaire, y vers
// le haut), soleil en direction sun (unitaire). Diffusion simple le long du rayon jusqu'au sol ou au haut de
// l'atmosphère (steps pas), plus la diffusion multiple approchée. Même calcul que la table du ciel (GLSL), en JS : tests
export function skyRadiance(h, view, sun, turbidity = 1, steps = 32) {
    const r = EARTH.bottom + Math.max(0, h);
    const mu = view[1];
    const ground = distanceToGround(r, mu);
    const d = ground ?? distanceToTop(r, mu);
    const cos = view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2];
    const pR = rayleighPhase(cos), pM = miePhase(cos);
    const ds = d / steps;
    const L = [0, 0, 0], depth = [0, 0, 0];
    for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) * ds;
        // point du rayon : rayon ri, cos zénithal du soleil vu de ce point
        const px = view[0] * t, py = r + view[1] * t, pz = view[2] * t;
        const ri = Math.hypot(px, py, pz), hi = ri - EARTH.bottom;
        const sunMu = (px * sun[0] + py * sun[1] + pz * sun[2]) / ri;
        const e = extinction(hi, turbidity);
        const sunT = transmittanceToTop(hi, sunMu, turbidity, 16);
        const rd = rayleighDensity(hi), md = mieDensity(hi) * turbidity;
        for (let c = 0; c < 3; c++) {
            const mid = Math.exp(-(depth[c] + e[c] * ds / 2));
            const sR = EARTH.rayleigh[c] * rd, sM = EARTH.mieScattering * md;
            const single = (sR * pR + sM * pM) * sunT[c];
            const multiple = (sR + sM) * MULTIPLE_SCATTERING * MS_TINT[c] * sunT[c] / (4 * Math.PI) * Math.max(0, sunMu + 0.1) / 1.1;
            L[c] += mid * (single + multiple) * ds;
            depth[c] += e[c] * ds;
        }
    }
    return L;
}
