// Métriques du banc « nuages zéro défaut » (tools/nuages/metriques.mjs, docs/nuages-zero-defaut.md §3.5). Pour chaque
// métrique : un cas sain de synthèse (champ de nuages lisse, translaté d'une fraction de point par image, tramé à
// ± 0,5 niveau par un motif fixe à l'écran comme la passe finale du jeu) qui reste sous son seuil, et un défaut injecté
// d'amplitude connue qui donne la valeur attendue à 20 % près ET dépasse le seuil. Test croisé : un défaut ne fait
// dépasser que les seuils de sa métrique, sauf couplage physique dit en commentaire à côté de chaque défaut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../tools/nuages/metriques.mjs';
import { SEUILS, juger } from '../tools/nuages/seuils.mjs';

// --- Relevé de synthèse ----------------------------------------------------------------------------------------------

const L = 256, H = 144, MARGE = 56, E = 2;      // cadrage detail ; toile à 2 points par point d'écran, plus large de 56
const PL = 320, PH = 180, COLONNES = 40, LIGNES = 22;

function mulberry32(a) {
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

// Toile : opacité (0 à 1) et luminance d'un champ lisse, périodique (un vol rapide ou un roulis n'en sort pas).
//  - 'nuages' : somme de gaussiennes (bords doux, relief de ± 20 niveaux sur 10 à 30 points), ciel en dégradé lent
//    (périodique lui aussi) ;
//  - 'rampe' : un seul nuage qui couvre tout, dégradé oblique de 0,15 niveau par point (une marche tous les 13 points
//    quand il est arrondi à 2 niveaux) ;
//  - 'vide' : un fragment de nuage de quelques points dans un ciel clair.
const toiles = new Map();
function toile(genre) {
    if (toiles.has(genre)) return toiles.get(genre);
    const l = (L + 2 * MARGE) * E, h = (H + 2 * MARGE) * E, op = new Float32Array(l * h), lum = new Float32Array(l * h), rnd = mulberry32(11);
    const semer = (n, taille, force) => Array.from({ length: n }, () => ({ x: rnd() * l, y: rnd() * h, s: taille() * E, a: force() }));
    const poser = (champ, bosses) => {
        for (const b of bosses) {
            const r = Math.ceil(4 * b.s);
            for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
                const x = ((Math.round(b.x) + dx) % l + l) % l, y = ((Math.round(b.y) + dy) % h + h) % h;
                champ[y * l + x] += b.a * Math.exp(-(dx * dx + dy * dy) / (2 * b.s * b.s));
            }
        }
    };
    if (genre === 'nuages') {
        const relief = new Float32Array(l * h);
        poser(op, semer(26, () => 14 + 26 * rnd(), () => 0.6 + 0.7 * rnd()));
        poser(relief, semer(40, () => 10 + 20 * rnd(), () => (rnd() < 0.5 ? -1 : 1) * (8 + 14 * rnd())));
        for (let i = 0; i < l * h; i++) {
            op[i] = Math.min(1, op[i]);
            lum[i] = (95 - 15 * Math.cos(2 * Math.PI * Math.floor(i / l) / h)) * (1 - op[i]) + op[i] * (175 + relief[i]);
        }
    } else if (genre === 'rampe') {
        for (let i = 0; i < l * h; i++) { op[i] = 1; lum[i] = 120 + 0.15 * ((i % l) * Math.cos(0.7) + Math.floor(i / l) * Math.sin(0.7)) / E; }
    } else {
        poser(op, [{ x: (MARGE + 60) * E, y: (MARGE + 50) * E, s: 5 * E, a: 0.9 }]);
        for (let i = 0; i < l * h; i++) lum[i] = 90 * (1 - op[i]) + 180 * op[i];
    }
    const t = { l, h, op, lum };
    toiles.set(genre, t);
    return t;
}

const SCENARIO = { id: 'synthese', appareil: 'c172', manoeuvre: 'montee', position: 'flanc', profil: 'rtx', camera: 'exterieure', evenement: null, remisesAttendues: [] };

// Relevé au format de la sonde (§3.4). Options : cadence (30 : 60 images de mouvement et 45 fixes ; 60 : 120 et 90),
// vitesse (points par image), roulis (rad par image), zoom (grossissement par image), nuit, derive (points par image
// en phase fixe), genre, defaut :
//   bruit { sigma, phase, zone? } bruit blanc par image ; motif { sigma } bruit fixe à l'écran ; palier (niveaux) ;
//   ligneH / ligneV { rang, niveaux } ; isolee { image, niveaux } sur le nuage ; fantome { niveaux, images } tache
//   douce fixe à l'écran qui s'éteint après l'arrêt ; acoup { image, points } vertical ; clignote { cellule, periode } ;
//   pompage (part par seconde, ciel de l'image entière) ; remises ; gpu ;
//   exposition { amplitude, periode } exposition en triangle avant la courbe de ton, toute l'image ; absent { image }
//   nuages absents d'une image (ciel seul, masque vide) ; remise { image, sigma } image brute puis bruit qui s'éteint
//   (× 0,9 par image) ; toutNuage : l'image entière est un nuage (pompage sans ciel) ; coupure { image } : à partir de
//   cette image, une autre vue du même champ (changement de vue : l'image change d'un coup et le reste).
function releve(o = {}) {
    const { cadence = 30, vitesse = [0.3, 0.2], roulis = 0, zoom = 0, nuit = false, derive = 0, genre = 'nuages', defaut = {} } = o;
    const mouvement = 2 * cadence, fixe = 1.5 * cadence, n = mouvement + fixe, t = toile(genre), rnd = mulberry32(o.graine ?? 5);
    const trame = Float32Array.from({ length: L * H }, () => rnd() - 0.5), trameP = Float32Array.from({ length: PL * PH }, () => rnd() - 0.5);
    const motif = defaut.motif ? Float32Array.from({ length: L * H }, () => defaut.motif.sigma * gauss(rnd)) : null;
    const tache = defaut.fantome ? Float32Array.from({ length: L * H }, (_, k) => Math.exp(-(((k % L) - 150) ** 2 + (Math.floor(k / L) - 70) ** 2) / (2 * 14 * 14))) : null;
    const images = [], masques = [], presence = [];
    // Exposition avant la courbe de ton (sortie = 255 (1 - (1 - v / 255)^g)) : un nuage presque blanc bouge moins qu'un gris
    const exposition = defaut.exposition ? (i) => 1 + defaut.exposition.amplitude * (1 - 4 * Math.abs(((i / cadence / defaut.exposition.periode) % 1) - 0.5)) : null;
    const ton = (v, g) => 255 * (1 - Math.max(0, 1 - v / 255) ** g);
    let opaciteFixe = null;
    for (let i = 0; i < n; i++) {
        const pas = Math.min(i, mouvement), apres = Math.max(0, i - mouvement), angle = roulis * pas, echelle = 1 / (1 + zoom * pas), c = Math.cos(angle) * echelle, s = Math.sin(angle) * echelle;
        const autreVue = defaut.coupure && i >= defaut.coupure.image;
        const px = vitesse[0] * pas + derive * apres + (autreVue ? 97 : 0), py = vitesse[1] * pas + (defaut.acoup && i >= defaut.acoup.image ? defaut.acoup.points : 0) + (autreVue ? 41 : 0);
        const phase = i < mouvement ? 'mouvement' : 'fixe', detail = new Uint8Array(L * H), prise = i % 6 === 0 || i === n - 1, opacite = prise ? new Uint8Array(L * H) : null;
        const bruit = defaut.bruit?.phase === phase ? defaut.bruit : null;
        const fantome = defaut.fantome ? defaut.fantome.niveaux * (apres ? Math.max(0, 1 - apres / defaut.fantome.images) : Math.min(1, i / (mouvement / 2))) : 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) {
            const k = y * L + x, u = ((L / 2 + (x - L / 2) * c - (y - H / 2) * s + px + MARGE) * E % t.l + t.l) % t.l, v = ((H / 2 + (x - L / 2) * s + (y - H / 2) * c + py + MARGE) * E % t.h + t.h) % t.h;
            const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, ju = (iu + 1) % t.l, jv = (iv + 1) % t.h;
            const lire = (ch) => (ch[iv * t.l + iu] * (1 - fu) + ch[iv * t.l + ju] * fu) * (1 - fv) + (ch[jv * t.l + iu] * (1 - fu) + ch[jv * t.l + ju] * fu) * fv;
            const op = lire(t.op);
            let lum = lire(t.lum);
            if (defaut.palier) lum = defaut.palier * Math.round(lum / defaut.palier);
            if (bruit && (!bruit.zone || (x >= bruit.zone[0] && x < bruit.zone[2] && y >= bruit.zone[1] && y < bruit.zone[3]))) lum += bruit.sigma * gauss(rnd);
            if (motif) lum += motif[k];
            if (defaut.ligneH?.rang === y) lum += defaut.ligneH.niveaux;
            if (defaut.ligneV?.rang === x) lum += defaut.ligneV.niveaux;
            if (defaut.isolee?.image === i && op >= 0.2) lum += defaut.isolee.niveaux;
            if (fantome) lum += fantome * tache[k];
            if (defaut.absent?.image === i) lum = 95;
            if (defaut.remise && i >= defaut.remise.image) lum += defaut.remise.sigma * 0.9 ** (i - defaut.remise.image) * gauss(rnd);
            if (exposition) lum = ton(lum, exposition(i));
            if (nuit) lum = 2 + (lum - 80) * 18 / 160;
            detail[k] = Math.max(0, Math.min(255, Math.round(lum + trame[k])));
            if (opacite) opacite[k] = defaut.absent?.image === i ? 0 : Math.round(op * 255);
        }
        // Image entière : nuage opaque sur les 128 colonnes de gauche, ciel en dégradé à droite
        const plein = new Uint8Array(PL * PH), gainCiel = 1 + (defaut.pompage ?? 0) * apres / cadence;
        for (let k = 0; k < PL * PH; k++) {
            let v = defaut.toutNuage ? 180 * gainCiel : k % PL < 128 ? 180 : (100 + 20 * Math.floor(k / PL) / PH) * gainCiel;
            if (exposition) v = ton(v, exposition(i));
            plein[k] = Math.round(v * (nuit ? 0.08 : 1) + trameP[k]);
        }
        images.push({ phase, t: i / cadence, plein, detail, camera: { position: [0, 0, 0], quaternion: [0, 0, 0, 1], fov: 60, aspect: 16 / 9 }, exposition: null });
        if (prise) masques.push({ image: i, plein: Uint8Array.from({ length: PL * PH }, (_, k) => (defaut.toutNuage || k % PL < 128 ? 255 : 0)), detail: opacite });
        if (phase === 'fixe' && opacite) opaciteFixe = opacite;
        // Présence lointaine : une cellule sur 4 porte un nuage ; la cellule du défaut disparaît une image par période
        presence.push(Uint8Array.from({ length: COLONNES * LIGNES }, (_, k) => (k % 4 === 0 && !(defaut.clignote?.cellule === k && i % defaut.clignote.periode === 7) ? 1 : 0)));
    }
    const r = {
        version: 1, scenario: SCENARIO.id, cadence, plein: { largeur: PL, hauteur: PH }, detail: { largeur: L, hauteur: H, x: 0, y: 0 }, images, masques,
        lointain: { colonnes: COLONNES, lignes: LIGNES, presence }, remises: defaut.remises ?? [], anomalies: [], etat: { phaseJeu: 'vol' }, gpu: defaut.gpu ?? null,
    };
    // Part moyenne de la tache du fantôme sur le masque fixe : sert à la valeur attendue des traînées
    let somme = 0, points = 0;
    if (tache) for (let k = 0; k < L * H; k++) if (opaciteFixe[k] >= 51) { somme += tache[k]; points++; }
    return { releve: r, scenario: { ...SCENARIO, cadence }, mouvement, fixe, partTache: points ? somme / points : 0 };
}

const proche = (valeur, attendue, nom) => assert.ok(valeur !== null && Math.abs(valeur - attendue) <= 0.2 * attendue, `${nom} : ${valeur}, attendu ${attendue} à 20 % près`);
const depasse = (valeurs, nom) => assert.ok(SEUILS[nom].max !== undefined && valeurs[nom] > SEUILS[nom].max, `${nom} = ${valeurs[nom]} devrait dépasser ${SEUILS[nom].max}`);
// Test croisé : les seuils dépassés sont exactement ceux de `noms`
const seuls = (valeurs, scenario, noms) => assert.deepEqual(juger(valeurs, scenario).depassements.map((d) => d.nom).sort(), [...noms].sort());
const resume = (valeurs) => Object.entries(valeurs).map(([k, v]) => `${k} ${v === null ? '-' : Math.round(v * 1000) / 1000}`).join(', ');

// Un relevé de défaut se construit et se mesure une fois, puis sert au test de la valeur et au test croisé
function mesurerDefaut(options) {
    const r = releve(options), m = M.mesurer(r.releve, r.scenario);
    return { ...r, ...m };
}

// --- Liste et cas sains ----------------------------------------------------------------------------------------------

test('la liste des métriques est fermée : 23 noms, chacun avec unité, sens et description', () => {
    const noms = Object.keys(M.METRIQUES);
    assert.equal(noms.length, 23);
    for (const nom of noms) {
        const m = M.METRIQUES[nom];
        assert.ok(m.unite && m.description.length > 20 && ['bas', 'haut'].includes(m.sens), nom);
    }
    assert.ok(Object.isFrozen(M.METRIQUES));
});

test('cas sain à 60 i/s (210 images de 256 × 144 et 320 × 180) : mesuré en moins de 5 s, tout sous les seuils', (t) => {
    const r = releve({ cadence: 60 });
    assert.equal(r.releve.images.length, 210);
    const debut = performance.now(), m = M.mesurer(r.releve, r.scenario), duree = performance.now() - debut;
    t.diagnostic(`${Math.round(duree)} ms ; ${resume(m.valeurs)}`);
    assert.ok(duree < 5000, `mesure en ${Math.round(duree)} ms`);
    assert.deepEqual(Object.keys(m.valeurs).sort(), Object.keys(M.METRIQUES).sort());
    // Tout est mesuré, sauf le coût (pas de segment de coût dans ce relevé), le halo et les lignes fixes (pas de silhouette
    // relevée)
    assert.deepEqual(Object.keys(m.sansObjet).sort(), ['gpuImage', 'gpuNuages', 'halo', 'haloEcart', 'ips', 'lignesFixes']);
    seuls(m.valeurs, r.scenario, []);
    // Marge : le cas sain est loin des seuils, pas au bord
    for (const nom of ['scintillementFixe', 'scintillementMouvement', 'bandes', 'lignesH', 'lignesV', 'sautes', 'trainees', 'monteeIrregularite', 'pompage']) {
        assert.ok(m.valeurs[nom] <= SEUILS[nom].max / 3, `${nom} = ${m.valeurs[nom]} : le cas sain devrait rester sous le tiers du seuil (${SEUILS[nom].max})`);
    }
    // Le tramage seul : plancher du grain, vers 0,4 à 0,5 niveau
    assert.ok(m.valeurs.grain > 0.3 && m.valeurs.grain < 0.75, `grain du tramage seul : ${m.valeurs.grain}`);
});

test('cas sains difficiles : nuit (luminances de 2 à 20), F-15 (9 et 27 points par image), virage (roulis), approche, dérive au vent', (t) => {
    const cas = {
        nuit: { nuit: true },
        rapide: { vitesse: [9.3, 2.6] },
        tresRapide: { vitesse: [27.5, 6.1] },
        // 0,3° de roulis par image (18° par seconde à 60 i/s) et 3 points par image : le champ par blocs suit la rotation
        virage: { vitesse: [3.2, 1.1], roulis: 0.3 * Math.PI / 180 },
        // montée vers une couche : les nuages grossissent de 0,4 % par image, le haut et le bas du cadrage ne défilent
        // pas à la même vitesse ; la montée reste régulière
        approche: { vitesse: [0.4, 1.7], zoom: 0.004 },
        // nuages portés par le vent caméra fixe : la phase fixe se recale, ce n'est ni du scintillement ni une traînée
        derive: { derive: 0.15 },
    };
    for (const [nom, options] of Object.entries(cas)) {
        const r = releve(options), m = M.mesurer(r.releve, r.scenario);
        t.diagnostic(`${nom} : ${resume(m.valeurs)}`);
        seuls(m.valeurs, r.scenario, []);
        assert.ok(m.valeurs.scintillementMouvement !== null && m.valeurs.scintillementFixe !== null, nom);
        assert.ok(m.valeurs.scintillementMouvement < SEUILS.scintillementMouvement.max / 3, `${nom} : scintillementMouvement ${m.valeurs.scintillementMouvement}`);
        assert.ok(m.valeurs.monteeIrregularite < SEUILS.monteeIrregularite.max / 3, `${nom} : monteeIrregularite ${m.valeurs.monteeIrregularite}`);
        if (nom === 'derive') assert.equal(m.details.fixe.derive, true);
        else assert.equal(m.details.fixe.derive, false);
    }
});

test('image presque sans nuage : null et sa raison, pas un chiffre sur quelques points', () => {
    const r = releve({ genre: 'vide' }), m = M.mesurer(r.releve, r.scenario);
    for (const nom of ['scintillementFixe', 'scintillementFixeP99', 'scintillementMouvement', 'scintillementMouvementP99', 'grain', 'grainFige', 'bandes', 'lignesH', 'lignesV', 'sautes', 'sautesNombre', 'trainees', 'traineesImages', 'monteeIrregularite']) {
        assert.equal(m.valeurs[nom], null, nom);
        assert.match(m.sansObjet[nom], /points|paires|nuages/, nom);
    }
    // Ce qui ne dépend pas du cadrage reste mesuré
    assert.equal(m.valeurs.remisesInattendues, 0);
    assert.ok(m.valeurs.pompage !== null && m.valeurs.clignotementLointain === 0);
    assert.equal(juger(m.valeurs, r.scenario).ok, true);
});

test('relevé incomplet : pas de phase fixe, pas d\'image, pas de présence lointaine', () => {
    const r = releve();
    const court = { ...r.releve, images: r.releve.images.slice(0, r.mouvement), masques: r.releve.masques.filter((m) => m.image < r.mouvement), lointain: null };
    const m = M.mesurer(court, r.scenario);
    assert.equal(m.valeurs.scintillementFixe, null);
    assert.match(m.sansObjet.scintillementFixe, /phase fixe trop courte/);
    assert.match(m.sansObjet.clignotementLointain, /non relevée/);
    assert.ok(m.valeurs.scintillementMouvement !== null);
    const vide = M.mesurer({ images: [], masques: [], remises: [] }, r.scenario);
    assert.equal(Object.keys(vide.valeurs).length, 23);
    assert.equal(vide.valeurs.grain, null);
    assert.equal(vide.valeurs.remisesInattendues, 0);
});

// --- Défauts injectés : valeur attendue à 20 % près, seuil dépassé, et seulement le sien ---------------------------------

test('bruit par image caméra fixe (écart type 3) : scintillementFixe, son 99e centile et le grain', () => {
    const d = mesurerDefaut({ defaut: { bruit: { sigma: 3, phase: 'fixe' } } });
    // Bruit blanc σ lissé 3 × 3 : σ / 3 ; écart absolu moyen de deux tirages indépendants : 2 / √π fois cela
    proche(d.valeurs.scintillementFixe, 3 / 3 * 2 / Math.sqrt(Math.PI), 'scintillementFixe');
    // Grain de chaque image : bruit, tramage et arrondi (1/12 + 1/12), moins ce que retire le lissage 5 × 5 (× 0,98)
    proche(d.valeurs.grain, 0.98 * Math.sqrt(9 + 1 / 6), 'grain');
    for (const nom of ['scintillementFixe', 'scintillementFixeP99', 'grain']) depasse(d.valeurs, nom);
    // Couplage physique : un bruit qui change à chaque image est à la fois du scintillement et le grain de chaque image ;
    // partout dans le nuage, il porte aussi le 99e centile des points au-dessus du sien. Il se moyenne dans le temps :
    // ni grain figé, ni bandes, ni lignes, ni sautes, ni traînées.
    seuls(d.valeurs, d.scenario, ['scintillementFixe', 'scintillementFixeP99', 'grain']);
});

test('zone qui scintille dans un nuage calme (4 % des points, écart type 6) : scintillementFixeP99 seul', () => {
    const d = mesurerDefaut({ defaut: { bruit: { sigma: 6, phase: 'fixe', zone: [100, 40, 140, 76] } } });
    // Dans la zone, écart moyen 6 / 3 × 2 / √π = 2,26 ; le 99e centile de tous les points tombe dans le haut de la zone
    // (points dont la moyenne sur 29 paires est au-dessus de la moyenne de la zone : + 10 % environ)
    proche(d.valeurs.scintillementFixeP99, 1.1 * 6 / 3 * 2 / Math.sqrt(Math.PI), 'scintillementFixeP99');
    depasse(d.valeurs, 'scintillementFixeP99');
    seuls(d.valeurs, d.scenario, ['scintillementFixeP99']);
});

test('bruit par image en mouvement (écart type 2,7) : scintillementMouvement seul', () => {
    const d = mesurerDefaut({ defaut: { bruit: { sigma: 2.7, phase: 'mouvement' } } });
    // L'image d'avant est rééchantillonnée à (0,3 ; 0,2) point : le bruit lissé (corrélation 2/3 à un point) y perd un
    // peu de variance, 1 - (2/3) f (1 - f) par axe ; écart type de la différence : σ / 3 × √(1 + gain)
    const gainAxe = (f) => 1 - 2 / 3 * f * (1 - f), attendu = Math.sqrt(2 / Math.PI) * 2.7 / 3 * Math.sqrt(1 + gainAxe(0.3) * gainAxe(0.2));
    proche(d.valeurs.scintillementMouvement, attendu, 'scintillementMouvement');
    depasse(d.valeurs, 'scintillementMouvement');
    // Bruit égal partout : le 99e centile des points (seuil double) n'est pas dépassé. La phase fixe est intacte.
    seuls(d.valeurs, d.scenario, ['scintillementMouvement']);
});

test('zone qui scintille en mouvement (écart type 6, fixe à l\'écran) : scintillementMouvementP99 seul', () => {
    const d = mesurerDefaut({ defaut: { bruit: { sigma: 6, phase: 'mouvement', zone: [100, 40, 140, 76] } } });
    const gainAxe = (f) => 1 - 2 / 3 * f * (1 - f), zone = Math.sqrt(2 / Math.PI) * 6 / 3 * Math.sqrt(1 + gainAxe(0.3) * gainAxe(0.2));
    proche(d.valeurs.scintillementMouvementP99, 1.1 * zone, 'scintillementMouvementP99');
    depasse(d.valeurs, 'scintillementMouvementP99');
    seuls(d.valeurs, d.scenario, ['scintillementMouvementP99']);
});

test('motif figé à l\'écran (écart type 2,5) : grainFige et grain', () => {
    const d = mesurerDefaut({ defaut: { motif: { sigma: 2.5 } } });
    proche(d.valeurs.grainFige, 0.98 * Math.sqrt(2.5 * 2.5 + 1 / 6), 'grainFige');
    proche(d.valeurs.grain, 0.98 * Math.sqrt(2.5 * 2.5 + 1 / 6), 'grain');
    depasse(d.valeurs, 'grainFige');
    // Couplage physique : un motif qui ne bouge pas est dans chaque image (grain) comme dans leur moyenne (grain figé).
    // Fixe à l'écran, il ne scintille pas caméra fixe ; un bruit sans structure n'est pas une ligne.
    seuls(d.valeurs, d.scenario, ['grain', 'grainFige']);
});

test('paliers de 2 niveaux dans un dégradé lent : bandes seules', () => {
    const sain = mesurerDefaut({ genre: 'rampe' });
    assert.ok(sain.valeurs.bandes < SEUILS.bandes.max / 3, `dégradé lisse tramé : bandes ${sain.valeurs.bandes}`);
    seuls(sain.valeurs, sain.scenario, []);
    const d = mesurerDefaut({ genre: 'rampe', defaut: { palier: 2 } });
    // Une marche tous les 13 points : tout point intérieur est à 8 points au plus d'une marche
    proche(d.valeurs.bandes, 1, 'bandes');
    depasse(d.valeurs, 'bandes');
    // Marches obliques : ce ne sont ni des lignes ni des colonnes
    seuls(d.valeurs, d.scenario, ['bandes']);
});

test('ligne horizontale puis verticale d\'un niveau : lignesH, lignesV, chacune seule', () => {
    const h = mesurerDefaut({ genre: 'rampe', defaut: { ligneH: { rang: 70, niveaux: 1 } } });
    proche(h.valeurs.lignesH, 1, 'lignesH');
    depasse(h.valeurs, 'lignesH');
    seuls(h.valeurs, h.scenario, ['lignesH']);
    const v = mesurerDefaut({ genre: 'rampe', defaut: { ligneV: { rang: 131, niveaux: 1 } } });
    proche(v.valeurs.lignesV, 1, 'lignesV');
    depasse(v.valeurs, 'lignesV');
    seuls(v.valeurs, v.scenario, ['lignesV']);
});

test('ligne d\'un niveau dans un vrai champ de nuages (masque partiel) : toujours vue, à sa part de la largeur', () => {
    const d = mesurerDefaut({ defaut: { ligneH: { rang: 70, niveaux: 1.5 } } });
    assert.ok(d.valeurs.lignesH > SEUILS.lignesH.max && d.valeurs.lignesH <= 1.5 * 1.2, `lignesH ${d.valeurs.lignesH}`);
    seuls(d.valeurs, d.scenario, ['lignesH']);
});

test('image isolée caméra fixe (nuage plus clair de 6 niveaux pendant une image) : sautes, une saute comptée', () => {
    const d = mesurerDefaut({ defaut: { isolee: { image: 60 + 30, niveaux: 6 } } });
    proche(d.valeurs.sautes, 6, 'sautes');
    assert.equal(d.valeurs.sautesNombre, 1);
    assert.deepEqual(d.details.sautes, [90]);
    depasse(d.valeurs, 'sautes');
    // Une image sur 30 : le scintillement moyen ne bouge presque pas (2 écarts de 6 sur 29 paires : + 0,4 sous son seuil)
    seuls(d.valeurs, d.scenario, ['sautes', 'sautesNombre']);
});

test('image isolée en mouvement : la saute est vue (la compensation peut en absorber une part sur un dégradé)', () => {
    const d = mesurerDefaut({ defaut: { isolee: { image: 30, niveaux: 6 } } });
    assert.ok(d.valeurs.sautes > 3 && d.valeurs.sautes < 7.2, `sautes ${d.valeurs.sautes}`);
    assert.equal(d.valeurs.sautesNombre, 1);
    seuls(d.valeurs, d.scenario, ['sautes', 'sautesNombre']);
});

test('fantôme qui s\'éteint en 12 images après l\'arrêt : trainees et traineesImages', () => {
    const d = mesurerDefaut({ defaut: { fantome: { niveaux: 20, images: 12 } } });
    // Image fixe k (comptée de 1) : amplitude 20 × (1 - (k - 1) / 12) × part de la tache sur le masque ; somme de la 2e
    // à la 30e : 20 × part × (11 + 10 + … + 1) / 12
    proche(d.valeurs.trainees, 20 * d.partTache * 66 / 12, 'trainees');
    // Sous 2 × 0,1 niveau quand 20 × part × (1 - (k - 1) / 12) < 0,2
    const fin = Math.ceil(1 + 12 * (1 - 0.2 / (20 * d.partTache))) - 2;
    assert.ok(Math.abs(d.valeurs.traineesImages - fin) <= 2, `traineesImages ${d.valeurs.traineesImages}, attendu ${fin}`);
    depasse(d.valeurs, 'trainees');
    depasse(d.valeurs, 'traineesImages');
    // La tache est là pendant le mouvement et s'éteint sans à-coup : ni saute, ni scintillement (mesuré plus tard)
    seuls(d.valeurs, d.scenario, ['trainees', 'traineesImages']);
});

test('cellule lointaine qui clignote : clignotementLointain seul', () => {
    const d = mesurerDefaut({ defaut: { clignote: { cellule: 8, periode: 15 } } });
    // Images 7, 22, …, 97 sur 105 : 7 bascules ; 220 cellules lointaines ; 3,5 s
    proche(d.valeurs.clignotementLointain, 7 / 0.22 / 3.5, 'clignotementLointain');
    assert.equal(d.details.lointain.bascules, 7);
    depasse(d.valeurs, 'clignotementLointain');
    seuls(d.valeurs, d.scenario, ['clignotementLointain']);
});

test('à-coup vertical d\'un point pendant la montée : monteeIrregularite seule', () => {
    const d = mesurerDefaut({ defaut: { acoup: { image: 31, points: 1 } } });
    proche(d.valeurs.monteeIrregularite, 1, 'monteeIrregularite');
    depasse(d.valeurs, 'monteeIrregularite');
    // Un déplacement, même brusque, est compensé : ni scintillement ni saute
    seuls(d.valeurs, d.scenario, ['monteeIrregularite']);
    // Hors montée ou descente, la même valeur n'est pas jugée
    assert.equal(juger(d.valeurs, { ...d.scenario, manoeuvre: 'palier' }).ok, true);
});

test('pompage de 10 % par seconde du ciel, caméra fixe : pompage seul', () => {
    const d = mesurerDefaut({ defaut: { pompage: 0.1 } });
    proche(d.valeurs.pompage, 0.1, 'pompage');
    depasse(d.valeurs, 'pompage');
    seuls(d.valeurs, d.scenario, ['pompage']);
});

test('remise à zéro non attendue : comptée ; attendue pour la même cible : admise, et la coupure n\'est pas une saute', () => {
    const remises = [{ image: 40, cible: 'nuages', raison: 'carte' }];
    const d = mesurerDefaut({ defaut: { remises } });
    assert.equal(d.valeurs.remisesInattendues, 1);
    seuls(d.valeurs, d.scenario, ['remisesInattendues']);
    // Changement de vue : l'image change d'un coup à l'image 40, les deux historiques repartent
    const coupure = releve({ defaut: { isolee: { image: 40, niveaux: 25 }, remises: [...remises, { image: 40, cible: 'taa', raison: 'reset' }] } });
    const attendu = { ...coupure.scenario, remisesAttendues: [{ cible: 'nuages', raison: 'changement de vue' }, { cible: 'taa', raison: 'changement de vue' }] };
    const m = M.mesurer(coupure.releve, attendu);
    assert.equal(m.valeurs.remisesInattendues, 0);
    seuls(m.valeurs, attendu, []);
    // La même coupure sans remise attendue : deux remises de trop et une saute
    const sans = M.mesurer(coupure.releve, coupure.scenario);
    assert.equal(sans.valeurs.remisesInattendues, 2);
    assert.ok(sans.valeurs.sautes > SEUILS.sautes.max);
    // Éclair : les sautes ne se jugent pas
    const eclair = M.mesurer(coupure.releve, { ...attendu, evenement: 'eclair' });
    assert.equal(eclair.valeurs.sautes, null);
    assert.match(eclair.sansObjet.sautes, /éclair/);
});

test('bascule de vue sans remise relevée (préréglage Bas) : la coupure du scénario « changement » n\'est pas une saute', () => {
    // Autre vue du même champ à partir de l'image du milieu du mouvement (60 images à 30 i/s : celle de rang 29), sans
    // aucune remise à zéro : en Bas ni la passe volumique ni le lissage temporel ne tournent
    const r = releve({ defaut: { coupure: { image: 29 } } });
    const change = { ...r.scenario, camera: 'changement' };
    assert.equal(M.imageBascule(change, r.releve.images), 29);
    assert.equal(M.imageBascule(r.scenario, r.releve.images), null);
    assert.equal(M.imageBascule({ camera: 'changement' }, releve({ cadence: 60 }).releve.images), 59);
    const m = M.mesurer(r.releve, change);
    seuls(m.valeurs, change, []);
    assert.ok(m.valeurs.sautes < SEUILS.sautes.max / 3, `sautes ${m.valeurs.sautes}`);
    // Le même relevé sans changement de vue annoncé : la coupure est une saute, et une seule
    const sans = M.mesurer(r.releve, r.scenario);
    assert.ok(sans.valeurs.sautes > 5 * SEUILS.sautes.max, `sautes ${sans.valeurs.sautes}`);
    assert.deepEqual(sans.details.sautes, [29]);
    // Changement de vue annoncé mais image qui saute ailleurs (2 images plus tard) : toujours vue
    const tard = releve({ defaut: { coupure: { image: 31 } } });
    const t = M.mesurer(tard.releve, { ...tard.scenario, camera: 'changement' });
    assert.ok(t.valeurs.sautes > 5 * SEUILS.sautes.max, `sautes ${t.valeurs.sautes}`);
    assert.deepEqual(t.details.sautes, [31]);
});

test('coût : médianes du segment, i/s ; passe des nuages absente : null avec sa raison', () => {
    const gpu = { passes: { nuages: [1.2, 1.0, 1.1, 9, 1.05], taa: [0.3, 0.31, 0.29] }, image: [2.4, 2.5, 2.3, 2.45], ips: 58.2 };
    const d = mesurerDefaut({ defaut: { gpu } });
    assert.equal(d.valeurs.gpuNuages, 1.1);
    assert.ok(Math.abs(d.valeurs.gpuImage - 2.425) < 1e-9);
    assert.equal(d.valeurs.ips, 58.2);
    assert.deepEqual(d.details.passes, { nuages: 1.1, taa: 0.3 });
    const c = M.resumeCout({ passes: { taa: [0.3] }, image: [2], ips: 60 });
    assert.equal(c.gpuNuages, null);
    assert.equal(M.resumeCout(null), null);
});

test('coût par passe : gpuNuages = médiane des sommes image par image ; contrôle composeur ≤ image, volumique = ses dessins', () => {
    // Sommes des passes des nuages de cinq images (marche + résolution + composition + nappe) : la médiane des sommes
    // (2,0) n'est pas la somme des médianes (1,9 + 0,05 + 0,1 + 0,2 = 2,25)
    const gpu = {
        passes: { rendu: [3.0, 3.1], nuages: [1.9, 2.0], taa: [0.1, 0.1], marche: [1.9, 1.5, 1.7, 2.1, 2.3], resolution: [0.05], composition: [0.1], nappe: [0.2] },
        nuages: [2.0, 1.6, 1.8, 2.4, 2.6], image: [5.5, 5.6], ips: 160,
    };
    const c = M.resumeCout(gpu);
    assert.equal(c.gpuNuages, 2.0);
    assert.equal(c.coherence.ok, true);
    assert.ok(Math.abs(c.coherence.composeur - (3.05 + 1.95 + 0.1)) < 1e-9);
    // Aucune passe des nuages dessinée (série vide) : sans objet, pas 0
    assert.equal(M.resumeCout({ passes: { rendu: [3] }, nuages: [], image: [4], ips: 200 }).gpuNuages, null);
    const d = mesurerDefaut({ defaut: { gpu: { passes: { rendu: [3] }, nuages: [], image: [4], ips: 200 } } });
    assert.equal(d.valeurs.gpuNuages, null);
    assert.match(d.sansObjet.gpuNuages, /aucune passe des nuages/);
    // Défauts : passes du composeur plus longues que l'image ; passe volumique sans rapport avec ses trois dessins
    const trop = M.coherenceCout({ rendu: 4, nuages: 2 }, 5);
    assert.equal(trop.ok, false);
    assert.match(trop.notes[0], /composeur/);
    const ecart = M.coherenceCout({ rendu: 2, nuages: 2, marche: 1.0, resolution: 0.05, composition: 0.05 }, 5);
    assert.equal(ecart.ok, false);
    assert.match(ecart.notes[0], /trois dessins/);
    assert.equal(M.coherenceCout({}, null).ok, null);
});

// --- Fonctions unitaires -----------------------------------------------------------------------------------------------

test('compensation : translation de plusieurs points, sous le point, et rotation lente suivies par le champ', () => {
    const t = toile('nuages');
    const image = (px, py, angle) => {
        const im = new Float32Array(L * H), c = Math.cos(angle), s = Math.sin(angle);
        for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) {
            const u = ((L / 2 + (x - L / 2) * c - (y - H / 2) * s + px + MARGE) * E % t.l + t.l) % t.l, v = ((H / 2 + (x - L / 2) * s + (y - H / 2) * c + py + MARGE) * E % t.h + t.h) % t.h;
            const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, ju = (iu + 1) % t.l, jv = (iv + 1) % t.h;
            im[y * L + x] = (t.lum[iv * t.l + iu] * (1 - fu) + t.lum[iv * t.l + ju] * fu) * (1 - fv) + (t.lum[jv * t.l + iu] * (1 - fu) + t.lum[jv * t.l + ju] * fu) * fv;
        }
        return im;
    };
    const a = M.preparer(image(0, 0, 0), L, H);
    // cour(x) = toile(x + 13,4 ; y - 6,7) et prec(x) = toile(x ; y) : la source de cour dans prec est à (+ 13,4 ; - 6,7)
    const champ = M.champMouvement(a, M.preparer(image(13.4, -6.7, 0), L, H));
    assert.ok(Math.abs(champ.ensemble[0] - 13.4) < 0.1 && Math.abs(champ.ensemble[1] + 6.7) < 0.1, `mouvement d'ensemble ${champ.ensemble}`);
    assert.equal(champ.colonnes * champ.lignes, 16 * 9);
    // Reste après compensation : presque rien, hors des points dont la source est sortie de l'image
    const reste = (prec, cour, ch) => {
        const r = M.compenser(prec.f0, ch);
        let s = 0, n = 0;
        for (let i = 0; i < r.length; i++) if (!Number.isNaN(r[i])) { s += Math.abs(cour.f0[i] - r[i]); n++; }
        return { moyenne: s / n, part: n / r.length };
    };
    const b = M.preparer(image(13.4, -6.7, 0), L, H), e = reste(a, b, champ);
    assert.ok(e.moyenne < 0.15 && e.part > 0.85, `translation : reste ${e.moyenne} sur ${e.part}`);
    // Roulis de 1° et 2 points : chaque bloc a son déplacement, le reste est celui d'une translation
    const c = M.preparer(image(2.3, 0.6, Math.PI / 180), L, H), tourne = M.champMouvement(a, c), f = reste(a, c, tourne);
    assert.ok(f.moyenne < 0.15, `rotation : reste ${f.moyenne}`);
    const gauche = tourne.dy[4 * 16], droite = tourne.dy[4 * 16 + 15];
    assert.ok(Math.abs((droite - gauche) - 240 * Math.sin(Math.PI / 180)) < 0.6, `rotation vue dans le champ : ${gauche} à gauche, ${droite} à droite`);
});

test('outils : lissage, érosion, médiane glissante, centile', () => {
    const plat = M.lisser(new Float32Array(12 * 9).fill(7), 12, 9, 2);
    assert.ok(plat.every((v) => Math.abs(v - 7) < 1e-6));
    const point = new Float32Array(9 * 9);
    point[4 * 9 + 4] = 25;
    assert.ok(Math.abs(M.lisser(point, 9, 9, 2)[4 * 9 + 4] - 1) < 1e-6);
    const carre = new Uint8Array(20 * 20);
    for (let y = 2; y < 18; y++) for (let x = 2; x < 18; x++) carre[y * 20 + x] = 1;
    const dedans = M.eroder(carre, 20, 20, 3);
    assert.equal(M.compter(dedans), 10 * 10);
    assert.equal(dedans[5 * 20 + 5], 1);
    assert.equal(dedans[4 * 20 + 5], 0);
    assert.deepEqual(Array.from(M.medianeGlissante([1, 1, 9, 1, 1, NaN, 1], 1)), [1, 1, 1, 1, 1, 1, 1]);
    assert.equal(M.centile(Float32Array.from({ length: 100 }, (_, i) => i), 0.99), 99);
    assert.equal(M.mediane([3, 1, 2]), 2);
});

test('sautes : retour A-B-A compté une fois, saut simple, série calme, paires non mesurées', () => {
    const calme = Array.from({ length: 40 }, (_, k) => 0.3 + 0.02 * Math.sin(k));
    assert.ok(M.sautes(calme).pire < 0.05);
    assert.equal(M.sautes(calme).nombre, 0);
    const aba = [...calme];
    aba[20] += 4; aba[21] += 4;
    const s = M.sautes(aba);
    assert.ok(Math.abs(s.pire - 4) < 0.1);
    assert.deepEqual(s.images, [20]);
    const deux = [...calme];
    deux[10] += 2; deux[30] += 3;
    assert.deepEqual(M.sautes(deux).images, [10, 30]);
    // Un mouvement qui s'accélère (écarts qui montent régulièrement) n'est pas une saute
    assert.ok(M.sautes(Array.from({ length: 40 }, (_, k) => 0.2 + 0.005 * k)).pire < 0.02);
    // L'arrêt du mouvement (écarts qui tombent d'un coup et le restent) non plus
    assert.ok(M.sautes(Array.from({ length: 40 }, (_, k) => (k < 20 ? 0.9 : 0.05))).pire < 0.01);
    assert.equal(M.sautes([NaN, NaN]).pire, null);
});

test('clignotement lointain : apparition durable et mouvement rapide de la caméra ne comptent pas', () => {
    const cellules = 100, images = 60;
    const base = () => Array.from({ length: images }, () => new Uint8Array(cellules).fill(1));
    assert.equal(M.clignotementLointain(base(), 60).taux, 0);
    // Un nuage qui sort du champ (présent puis absent pour de bon) : pas une bascule
    const sortie = base();
    for (let t = 20; t < images; t++) sortie[t][5] = 0;
    assert.equal(M.clignotementLointain(sortie, 60).bascules, 0);
    // Absent 2 images puis de retour : une bascule ; absent 3 images : non (plus de 4 images en tout)
    const deux = base(), trois = base();
    deux[30][7] = deux[31][7] = 0;
    trois[30][7] = trois[31][7] = trois[32][7] = 0;
    assert.equal(M.clignotementLointain(deux, 60).bascules, 1);
    assert.equal(M.clignotementLointain(trois, 60).bascules, 0);
    // La même bascule pendant que la caméra tourne vite : écartée
    const rapides = Array.from({ length: images }, (_, t) => t >= 28 && t <= 34);
    assert.equal(M.clignotementLointain(deux, 60, rapides).bascules, 0);
    // Nuages lointains sur moins de 1 % de l'image (grille de la sonde : 40 × 21 cellules) : sans objet ; dès 1 % : mesuré
    const grille = (presentes) => Array.from({ length: images }, () => { const p = new Uint8Array(840); p.fill(1, 100, 100 + presentes); return p; });
    assert.equal(M.clignotementLointain(grille(8), 60).taux, null);
    assert.match(M.clignotementLointain(grille(8), 60).raison, /moins de 1 % des cellules/);
    assert.equal(M.clignotementLointain(grille(9), 60).taux, 0);
    // Clignotement qui vide l'image une fois sur 8 : la moyenne passe sous 1 % (7,9 cellules), la métrique garde son objet
    const vide = grille(9);
    for (let t = 3; t < images; t += 8) vide[t].fill(0);
    assert.equal(M.clignotementLointain(vide, 60).bascules, 9 * 7);
    assert.ok(M.clignotementLointain(vide, 60).taux > 1000);
    const petit = grille(9);
    petit[30][103] = 0;
    // (1 bascule sur 9 cellules pendant 1 s : 111 par millier de cellules et par seconde)
    assert.equal(M.clignotementLointain(petit, 60).bascules, 1);
    assert.ok(Math.abs(M.clignotementLointain(petit, 60).taux - 1000 / (9 - 1 / 60)) < 1, `${M.clignotementLointain(petit, 60).taux}`);
    // Vitesse du décor lointain : 0,5° de lacet par image sur une image de 320 × 180 à 60° de champ
    const q = (deg) => [0, Math.sin(deg * Math.PI / 360), 0, Math.cos(deg * Math.PI / 360)];
    const v = M.vitesseLointaine({ quaternion: q(0), fov: 60 }, { quaternion: q(0.5), fov: 60 }, 320, 180);
    assert.ok(v > 1.36 && v < 3.3, `vitesse lointaine ${v}`);   // 1,36 point au centre de l'image, plus au bord
    assert.equal(M.vitesseLointaine(null, null, 320, 180), null);
});

test('présence lointaine : le bruit de distance de la marche ne fait pas clignoter, un nuage qui disparaît à l\'écran si', () => {
    // 4 cellules, 60 images. opacite : opacité vue au-delà de 8 km par la marche de l'image (bruitée) ; totale : affichée
    const images = 60, rnd = (() => { let x = 7; return () => (x = (x * 16807) % 2147483647) / 2147483647; })();
    const opacite = [], totale = [];
    for (let t = 0; t < images; t++) {
        const o = new Uint8Array(4), a = new Uint8Array(4);
        // 0 : nuage lointain stable, distance lue 4 fois sur 5 seulement par la marche (relevé réel : 0 à 25 pour 80)
        a[0] = 80; o[0] = rnd() < 0.8 ? 80 : 0;
        // 1 : nuage proche (5 % de son opacité vue au loin, par à-coups) : jamais lointain
        a[1] = 160; o[1] = rnd() < 0.5 ? 20 : 0;
        // 2 : nuage lointain mince qui s'éteint 2 images à l'écran (opacité affichée 30 -> 2 -> 30)
        a[2] = t === 30 || t === 31 ? 2 : 30; o[2] = a[2];
        // 3 : nuage lointain dont l'opacité affichée frôle le seuil de 5 % (12 à 14 sur 255) : pas de va-et-vient
        a[3] = 12 + (t % 3); o[3] = a[3];
        opacite.push(o); totale.push(a);
    }
    const p = M.presenceLointaine({ opacite, totale });
    const changements = (c) => p.reduce((n, image, t) => n + (t && image[c] !== p[t - 1][c] ? 1 : 0), 0);
    assert.equal(changements(0), 0, 'distance bruitée : cellule lointaine stable');
    assert.ok(p.every((image) => image[0] === 1));
    assert.ok(p.every((image) => image[1] === 0), 'nuage proche : jamais lointain');
    assert.equal(changements(2), 2, 'extinction de 2 images à l\'écran : absente puis de retour');
    assert.deepEqual([p[29][2], p[30][2], p[31][2], p[32][2]], [1, 0, 0, 1]);
    assert.ok(changements(3) <= 1, 'opacité au seuil : hystérésis');
    // mesurer s'en sert quand la sonde donne opacite et totale (40 cellules lointaines stables, une qui s'éteint 2 images)
    const large = (source) => source.map((a) => { const b = new Uint8Array(41).fill(a[0]); b[40] = a[2]; return b; });
    const stable = totale.map((a) => new Uint8Array(41).fill(a[0])), clignote = large(totale);
    const c = M.clignotementLointain(M.presenceLointaine({ opacite: clignote, totale: clignote }), 60);
    assert.equal(c.bascules, 1);
    assert.equal(M.clignotementLointain(M.presenceLointaine({ opacite: large(opacite), totale: stable }), 60).bascules, 0);
});

// --- Fuites trouvées par les défauts provoqués dans le moteur (§3.9) ---------------------------------------------------

test('exposition en dents de scie (± 10 %, 1 s, à travers la courbe de ton) : pompage seul, ni scintillement ni traînée', () => {
    // (60 i/s comme le banc : avec un gain unique, traînées 349 pendant 29 images, 99e centile du scintillement 1,06 et
    // rampe prise pour une dérive au vent)
    const d = mesurerDefaut({ cadence: 60, defaut: { exposition: { amplitude: 0.1, periode: 1 } } }), sain = mesurerDefaut({ cadence: 60 });
    depasse(d.valeurs, 'pompage');
    assert.equal(d.details.fixe.derive, false);
    // La variation lente est retirée tranche de niveaux par tranche de niveaux : il ne reste que le pas de quantification
    assert.ok(d.valeurs.scintillementFixe < sain.valeurs.scintillementFixe + 0.25, `scintillementFixe ${d.valeurs.scintillementFixe} (sain ${sain.valeurs.scintillementFixe})`);
    assert.ok(d.valeurs.scintillementFixeP99 < 0.5, `scintillementFixeP99 ${d.valeurs.scintillementFixeP99}`);
    // (aux 3 premières images de la phase, la médiane dans le temps n'a que la moitié de sa fenêtre et laisse jusqu'à
    // 1,5 fois le pas de la rampe : moins d'un niveau en tout, sur 2 ou 3 images)
    assert.ok(d.valeurs.trainees < SEUILS.trainees.max && d.valeurs.traineesImages <= 3, `trainees ${d.valeurs.trainees} pendant ${d.valeurs.traineesImages} images`);
    seuls(d.valeurs, d.scenario, ['pompage']);
});

test('variation lente : transfert par tranche de niveaux, image isolée non retirée, tranche vide prise à sa voisine', () => {
    const n = 6000, prec = Float32Array.from({ length: n }, (_, k) => 40 + 200 * (k % 600) / 600), masque = new Uint8Array(n).fill(1);
    // Courbe de ton : + 3 niveaux à 100, + 1 niveau à 220 (un gain unique ne peut pas rendre les deux)
    const pente = (v) => 3 - 2 * (v - 100) / 120, cour = prec.map((v) => v + pente(v));
    const t = M.transfert(cour, prec, masque);
    assert.ok(Math.abs(t[6] - pente(104)) < 0.2 && Math.abs(t[13] - pente(216)) < 0.2, `transfert ${Array.from(t).map((v) => v.toFixed(2)).join(' ')}`);
    assert.ok(Number.isNaN(t[0]), 'tranche sans point : pas de mesure');
    // 7 paires dont une isolée (+ 6 niveaux partout) : la médiane dans le temps la laisse, bornée à 3 % du niveau
    const suite = Array.from({ length: 7 }, (_, k) => M.transfert(prec.map((v) => v + (k === 3 ? 6 : 0.5)), prec, masque));
    const lents = M.transfertsLents(suite, 3, 0.03);
    assert.ok(Math.abs(lents[3][8] - 0.5) < 0.05, `image isolée retirée à tort : ${lents[3][8]}`);
    assert.equal(lents[3][0], lents[3][2], 'tranche vide : valeur de la tranche mesurée la plus proche');
    assert.equal(M.transfertsLents([null, suite[0]], 3, 0.03)[0], null);
});

test('nuages absents une image, tombée sur une prise du masque : saute vue, caméra fixe et en mouvement, le reste mesuré', () => {
    for (const image of [60 + 30, 30]) {
        const d = mesurerDefaut({ defaut: { absent: { image } } });
        assert.ok(d.valeurs.sautes > 10, `image ${image} : sautes ${d.valeurs.sautes}`);
        assert.equal(d.valeurs.sautesNombre, 1);
        assert.deepEqual(d.details.sautes, [image]);
        // (avant : masque fixe vidé par la prise sans nuage, plus rien de mesuré ; en mouvement, 6 paires perdues)
        assert.ok(d.valeurs.scintillementFixe !== null && d.valeurs.grain !== null && d.valeurs.scintillementMouvement !== null, resume(d.valeurs));
        // Une image isolée est une saute : elle ne compte ni dans le scintillement ni dans les traînées
        seuls(d.valeurs, d.scenario, ['sautes', 'sautesNombre']);
    }
});

test('remise à zéro au milieu de la phase fixe (image brute, bruit qui s\'éteint) : pas prise pour une dérive au vent', () => {
    const d = mesurerDefaut({ cadence: 60, defaut: { remise: { image: 120 + 55, sigma: 6 } } }), sain = mesurerDefaut({ cadence: 60 });
    assert.equal(d.details.fixe.derive, false);
    assert.ok(Math.abs(d.valeurs.grainFige - sain.valeurs.grainFige) < 0.15, `grain figé ${d.valeurs.grainFige} (sain ${sain.valeurs.grainFige})`);
    // Ce qui remonte au milieu de la phase n'est pas un reste de l'image d'avant l'arrêt : pas une traînée
    assert.ok(d.valeurs.trainees < SEUILS.trainees.max && d.valeurs.traineesImages === 0, `trainees ${d.valeurs.trainees}`);
    // Une vraie dérive reste vue et recalée
    assert.equal(mesurerDefaut({ cadence: 60, derive: 0.25 }).details.fixe.derive, true);
});

test('traînée lente (fantôme de 50 images à 60 i/s) : durée comptée au-delà de 29 images', () => {
    const d = mesurerDefaut({ cadence: 60, defaut: { fantome: { niveaux: 20, images: 50 } } });
    assert.ok(d.valeurs.traineesImages > 35 && d.valeurs.traineesImages <= 59, `traineesImages ${d.valeurs.traineesImages}`);
    depasse(d.valeurs, 'trainees');
});

test('pompage sans ciel (toute l\'image est un nuage) : mesuré sur l\'image entière', () => {
    const d = mesurerDefaut({ defaut: { pompage: 0.1, toutNuage: true } });
    proche(d.valeurs.pompage, 0.1, 'pompage');
    assert.equal(d.details.pompage.touteLImage, true);
    assert.equal(mesurerDefaut({ defaut: { pompage: 0.1 } }).details.pompage.touteLImage, false);
});

test('irrégularité de la montée : paires dont les blocs sont en désaccord non jugées, à-coup commun toujours vu', () => {
    const n = 80, reguliere = Float64Array.from({ length: n }, (_, k) => 0.3 + 0.002 * k), accord = new Float64Array(n).fill(0.1);
    // Appareil qui entre dans le nuage : déplacements erratiques, blocs en désaccord (0,6 à 1,5 point)
    const dedans = reguliere.map((v, k) => (k >= 50 ? v + (k % 3 - 1) * 1.2 : v)), desaccord = accord.map((v, k) => (k >= 50 ? 0.9 : v));
    assert.ok(M.irregulariteMontee(dedans) > 1, 'sans le désaccord, le bruit passe pour un à-coup');
    assert.ok(M.irregulariteMontee(dedans, desaccord) < 0.02, `${M.irregulariteMontee(dedans, desaccord)}`);
    // À-coup de tous les blocs ensemble (désaccord faible) : vu
    const acoup = reguliere.map((v, k) => (k === 30 ? v + 1 : v));
    assert.ok(Math.abs(M.irregulariteMontee(acoup, accord) - 1) < 0.05);
    // La tendance ne se prend jamais à travers un trou : 3 paires mesurables isolées ne sont pas jugées
    const troue = reguliere.map((v, k) => (k >= 40 && k < 43 ? v + 5 : v)), trous = accord.map((v, k) => ((k >= 30 && k < 40) || (k >= 43 && k < 53) ? 0.9 : v));
    assert.ok(M.irregulariteMontee(troue, trous) < 0.02);
    // Trop peu de paires mesurables : sans objet
    assert.equal(M.irregulariteMontee(reguliere, accord.map((v, k) => (k >= 15 ? 0.9 : v))), null);
});

test('irrégularité de la montée, pompage, remises : cas limites', () => {
    assert.equal(M.irregulariteMontee(new Float64Array(10).fill(1)), null);
    const reguliere = Float64Array.from({ length: 60 }, (_, k) => 1.5 + 0.004 * k);
    assert.ok(M.irregulariteMontee(reguliere) < 0.02);
    // Montée en escalier : 0, 0, 0, 2 points… (0,5 point par image en moyenne)
    assert.ok(M.irregulariteMontee(Float64Array.from({ length: 60 }, (_, k) => (k % 4 === 3 ? 2 : 0))) >= 1.5);
    // Pompage : une image isolée n'en est pas ; une luminance trop sombre est sans objet
    const stable = Array.from({ length: 45 }, () => 100);
    assert.equal(M.pompage(stable, 30), 0);
    const eclat = [...stable];
    eclat[20] = 130;
    assert.equal(M.pompage(eclat, 30), 0);
    assert.equal(M.pompage(Array.from({ length: 45 }, () => 1.2), 30), null);
    assert.equal(M.pompage([100, 101], 30), null);
    // Remises : appariées par cible, une attendue en couvre une
    const r = M.remisesInattendues([{ image: 3, cible: 'taa', raison: 'reset' }, { image: 9, cible: 'taa', raison: 'taille' }, { image: 9, cible: 'nuages', raison: 'carte' }], [{ cible: 'taa', raison: 'changement de vue' }]);
    assert.equal(r.nombre, 2);
    assert.deepEqual(r.attendues.map((x) => x.image), [3]);
    assert.equal(M.remisesInattendues(undefined, undefined).nombre, 0);
});

// --- Halo autour de l'avion (05/12/2026) ------------------------------------------------------------------------------
//
// Relevé de synthèse : silhouette d'un avion vu de derrière (aile, fuselage, stabilisateur, hauban), recadrée avec sa
// marge comme par la sonde ; bord anticrénelé (couverture de 16 prises par point, avion clair à 235), nuage en dégradé
// oblique (0,12 et 0,08 niveau par point), bruit de ± 2 niveaux tiré à chaque image. Halo posé à la main : `largeur`
// points, `ecart` niveaux, sur les seuls points dont la normale va vers `cote` (ou tout autour).
function formeAvion(x, y) {
    const aile = Math.abs(y - 70) <= 6 && x >= 40 && x <= 360;
    const fuselage = ((x - 200) / 18) ** 2 + ((y - 95) / 45) ** 2 <= 1;
    const stab = Math.abs(y - 150) <= 5 && x >= 140 && x <= 260;
    const hauban = Math.abs((y - 76) - (x - 130) * 0.25) <= 1.2 && x >= 130 && x <= 180;
    return aile || fuselage || stab || hauban;
}
// `trait` (lignes fixes) : points à moins de `epaisseur` / 2 de la droite y = y0 + pente x, plus clairs de `niveaux`, partout
// sous l'avion (y > 165)
function releveHalo({ largeur = 0, ecart = 0, cote = null, images = [40, 60, 80, 150, 180, 210, 240], graine = 5, silhouettes = true, lueur = null, trait = null } = {}) {
    const l = 400, h = 220, rnd = mulberry32(graine);
    const couverture = new Float64Array(l * h), forme = new Uint8Array(l * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
        let c = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) c += formeAvion(x - 0.375 + i * 0.25, y - 0.375 + j * 0.25) ? 1 : 0;
        couverture[y * l + x] = c / 16;
        forme[y * l + x] = c >= 8 ? 255 : 0;
    }
    const dist = M.distanceSilhouette(forme, l, h);
    // Côté d'un point du halo : direction vers le point de silhouette le plus proche (recherche locale)
    const versSilhouette = (x, y) => {
        let best = null;
        for (let dy = -largeur - 2; dy <= largeur + 2; dy++) for (let dx = -largeur - 2; dx <= largeur + 2; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= l || yy >= h || !forme[yy * l + xx]) continue;
            const d = dx * dx + dy * dy;
            if (!best || d < best.d) best = { d, dx, dy };
        }
        if (!best) return null;
        // normale sortante : du point de silhouette vers le point
        const nx = -best.dx, ny = -best.dy;
        return Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? 'bas' : 'haut') : (nx > 0 ? 'droite' : 'gauche');
    };
    const halo = new Float64Array(l * h);
    if (largeur) for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
        const d = dist[y * l + x];
        if (d > 0 && d <= largeur + 0.5 && (!cote || versSilhouette(x, y) === cote)) halo[y * l + x] = ecart;
    }
    const silhouettesListe = images.map((image) => {
        const luminance = new Uint8Array(l * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
            const i = y * l + x, fond = 150 + 0.12 * x + 0.08 * y + halo[i] + (rnd() - 0.5) * 4
                + (lueur ? lueur.niveaux * Math.exp(-((x - lueur.x) ** 2 + (y - lueur.y) ** 2) / (2 * lueur.rayon ** 2)) : 0)
                + (trait && y > 165 && Math.abs(y - trait.y0 - trait.pente * x) < trait.epaisseur / 2 ? trait.niveaux : 0);
            luminance[i] = Math.max(0, Math.min(255, Math.round(fond * (1 - couverture[i]) + 235 * couverture[i])));
        }
        return { image, x: 400, y: 200, largeur: l, hauteur: h, luminance, silhouette: forme };
    });
    return { cadence: 60, images: [], masques: [], remises: [], ...(silhouettes ? { silhouettes: silhouettesListe } : {}) };
}

test('halo : liseré sombre de 12 points sous l\'avion seulement, mesuré à ±1 point, secteur bas, écart signé', () => {
    const r = M.halo(releveHalo({ largeur: 12, ecart: -8, cote: 'bas' }));
    assert.ok(Math.abs(r.largeur - 12) <= 1, `largeur ${r.largeur}`);
    assert.ok(Math.abs(r.ecart + 8) <= 1, `écart ${r.ecart}`);
    for (const p of ['palier', 'virage']) assert.equal(r.phases[p].secteur, 'bas', p);
    assert.ok(r.phases.fixe === null, 'aucune image dans la phase fixe');
    const m = M.mesurer(releveHalo({ largeur: 12, ecart: -8, cote: 'bas' }), {});
    assert.ok(Math.abs(m.valeurs.halo - 12) <= 1 && Math.abs(m.valeurs.haloEcart - 8) <= 1);
    assert.ok(juger(m.valeurs, {}).depassements.some((d) => d.nom === 'halo'));
});

test('halo : liseré clair de 6 et de 18 points tout autour, mesuré à ±1 point', () => {
    for (const largeur of [6, 18]) {
        const r = M.halo(releveHalo({ largeur, ecart: 5 }));
        assert.ok(Math.abs(r.largeur - largeur) <= 1, `largeur ${r.largeur} pour ${largeur}`);
        assert.ok(r.ecart > 4 && r.ecart < 6, `écart ${r.ecart}`);
    }
});

test('halo : sans liseré, 0 malgré le bord anticrénelé, le dégradé du nuage et le bruit ; sans silhouette, sans objet', () => {
    const r = M.halo(releveHalo());
    assert.equal(r.largeur, 0);
    assert.ok(Math.abs(r.ecart) < 0.5, `écart ${r.ecart}`);
    const m = M.mesurer(releveHalo(), {});
    assert.equal(m.valeurs.halo, 0);
    assert.ok(!juger(m.valeurs, {}).depassements.some((d) => d.nom.startsWith('halo')));
    const sans = M.mesurer(releveHalo({ silhouettes: false }), {});
    assert.equal(sans.valeurs.halo, null);
    assert.match(sans.sansObjet.halo, /silhouette/);
    // Silhouettes hors des phases jugées (stabilisation) : sans objet, avec sa raison
    const horsPhase = M.mesurer(releveHalo({ images: [5, 10] }), {});
    assert.equal(horsPhase.valeurs.halo, null);
    assert.match(horsPhase.sansObjet.halo, /aucune phase/);
});

test('halo : lueur claire au bout des rayons (soleil derrière la couche), pas prise pour un halo', () => {
    // (tache de +40 niveaux, rayon 15 points, à 45 points sous le stabilisateur : la référence des rayons qui la traversent
    // est trop pentue pour une droite, ils sont écartés ; sans ce filtre, le secteur bas voyait un liseré de 26 points.
    // Relevé du 05/12/2026 : même cas au saumon droit, sans historique des nuages, 27 points sans le filtre)
    const lueur = { x: 200, y: 200, rayon: 15, niveaux: 40 };
    const r = M.halo(releveHalo({ lueur }));
    assert.equal(r.largeur, 0);
    assert.ok(M.halo(releveHalo({ lueur }), { reglages: { ...M.HALO, penteMax: Infinity } }).largeur > 2, 'sans le filtre, la lueur compte');
    // (un vrai liseré garde sa largeur à côté de la lueur)
    assert.ok(Math.abs(M.halo(releveHalo({ lueur, largeur: 12, ecart: -8, cote: 'bas' })).largeur - 12) <= 1);
});

test('halo : fin de la bande interpolée entre deux points, rien avant 3 points, signe gardé', () => {
    // (−3 à 5 points, −0,5 à 6 : l'écart passe sous 1 niveau aux 4/5 du pas -> 5,8)
    assert.deepEqual(M.largeurHalo([0, 9, 9, -5, -5, -3, -0.5, 0, 0]), { largeur: 5.8, ecart: -5 });
    // (bord anticrénelé seul : 0 ; un écart de signe contraire arrête la bande ; bande jusqu'au bout du profil : entière)
    assert.equal(M.largeurHalo([0, 9, 9, 0.5, 0.2, 0]).largeur, 0);
    assert.equal(M.largeurHalo([0, 0, 0, 2, 2, -2, -2]).largeur, 4.25);
    assert.equal(M.largeurHalo([0, 0, 0, 2, 2, 2]).largeur, 5);
});

test('halo : points de nuage seulement (référence hors du nuage d\'après le masque : rayon écarté)', () => {
    const r = releveHalo({ largeur: 10, ecart: -6 });
    // Masque de l'image entière réduite : aucun nuage nulle part
    Object.assign(r, { plein: { largeur: 320, hauteur: 170 }, etat: { rendu: [1280, 680] }, masques: [{ image: 40, plein: new Uint8Array(320 * 170) }] });
    assert.equal(M.halo(r).largeur, null);
    r.masques[0].plein.fill(255);
    assert.ok(Math.abs(M.halo(r).largeur - 10) <= 1);
});

// --- Lignes fixes (06/12/2026, cause 2) --------------------------------------------------------------------------------

// Part attendue d'un trait de synthèse : ses points à plus de 8 points de l'avion, sur les points retenus (même domaine)
function partTrait(trait) {
    const r = releveHalo({ trait }), f = r.silhouettes[0], l = f.largeur, h = f.hauteur, d = M.distanceSilhouette(f.silhouette, l, h), R = M.LIGNES_FIXES.rayon;
    let dans = 0, retenus = 0;
    for (let y = R; y < h - R; y++) for (let x = R; x < l - R; x++) {
        if (!(d[y * l + x] > M.LIGNES_FIXES.avion)) continue;
        retenus++;
        if (y > 165 && Math.abs(y - trait.y0 - trait.pente * x) < trait.epaisseur / 2) dans++;
    }
    return 100 * dans / retenus;
}

test('lignes fixes : trait fin de 4 niveaux sous l\'avion (palier), mesuré à 20 % près, seuil dépassé, et le seul', () => {
    for (const epaisseur of [1, 2]) {
        const trait = { y0: 206, pente: 0.02, epaisseur, niveaux: 4 };
        const m = M.mesurer(releveHalo({ trait }), {});
        proche(m.valeurs.lignesFixes, partTrait(trait), `lignesFixes (épaisseur ${epaisseur})`);
        assert.ok(m.details.lignesFixes.palier.lignes >= 1 && m.details.lignesFixes.palier.p999 > 3, JSON.stringify(m.details.lignesFixes.palier));
        assert.deepEqual(juger(m.valeurs, {}).depassements.map((d) => d.nom), ['lignesFixes']);
    }
    // (sombre aussi : un trait de −4 niveaux compte de même)
    const sombre = { y0: 206, pente: 0.02, epaisseur: 2, niveaux: -4 };
    proche(M.mesurer(releveHalo({ trait: sombre }), {}).valeurs.lignesFixes, partTrait(sombre), 'trait sombre');
});

test('lignes fixes : sans trait, 0 malgré le bruit, le dégradé du nuage et le bord de l\'avion ; trait de 1,5 niveau : 0', () => {
    const m = M.mesurer(releveHalo(), {});
    assert.equal(m.valeurs.lignesFixes, 0);
    assert.equal(m.details.lignesFixes.palier.lignes, 0);
    assert.equal(M.mesurer(releveHalo({ trait: { y0: 206, pente: 0.02, epaisseur: 2, niveaux: 1.5 } }), {}).valeurs.lignesFixes, 0);
    // (sans silhouette : sans objet, avec sa raison ; silhouettes hors du palier : sans objet)
    const sans = M.mesurer(releveHalo({ silhouettes: false }), {});
    assert.equal(sans.valeurs.lignesFixes, null);
    assert.match(sans.sansObjet.lignesFixes, /silhouette/);
    assert.equal(M.mesurer(releveHalo({ images: [150, 180] }), {}).valeurs.lignesFixes, null);
});

test('lignes fixes : bords de nuage naturels (net, doux, courbe) et grain figé sous son seuil ne sont pas des lignes', () => {
    const l = 256, h = 144, tous = new Uint8Array(l * h).fill(1), rnd = mulberry32(3);
    const champ = (f) => Float32Array.from({ length: l * h }, (_, i) => f(i % l, Math.floor(i / l)));
    // bord droit net de 40 niveaux, bord doux (rampe sur 6 points), grand nuage rond net (rayon 50), dégradé oblique
    const cas = {
        net: champ((x) => (x < 128 ? 140 : 180)),
        doux: champ((x) => 140 + 40 * Math.min(1, Math.max(0, (x - 125) / 6))),
        rond: champ((x, y) => ((x - 128) ** 2 + (y - 72) ** 2 < 50 * 50 ? 190 : 150)),
        oblique: champ((x, y) => 120 + 0.4 * x + 0.3 * y),
    };
    for (const [nom, moyenne] of Object.entries(cas)) {
        const r = M.lignesFixes(moyenne, tous, l, h);
        assert.ok(r.part === 0, `${nom} : ${JSON.stringify(r)}`);
    }
    // Grain figé sous le seuil de grainFige (écart type 1,25) : 11 % des points à plus de 2 niveaux, aucune ligne. (Limite :
    // au-delà du seuil de grainFige, des alignements de hasard comptent : 1,1 % à 2 niveaux d'écart type, 2,9 % à 2,5)
    const grain = champ(() => 160 + 1.25 * gauss(rnd)), r = M.lignesFixes(grain, tous, l, h);
    assert.ok(r.brute > 8 && r.part === 0, JSON.stringify(r));
    // Le même trait d'un point posé sur le bord net : vu
    const trait = champ((x, y) => (x < 128 ? 140 : 180) + (Math.abs(y - 30 - 0.5 * x) < 0.75 && x > 20 && x < 220 ? 5 : 0));
    assert.ok(M.lignesFixes(trait, tous, l, h).part > 0.3);
});
