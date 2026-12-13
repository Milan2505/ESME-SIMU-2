// Badin du R44 conforme au POH (US-040, constat D40 du lot 14) : le cadran de la cabine (`asset/r44/r44-cockpit.glb`,
// image « asi ») porte les repères du POH R44 II p. 2-7 (relu, docs/lot-14-sources.md) : arc vert 0-110, arc jaune
// 110-130, hachures rouges à 100 KIAS (Vne moteur coupé), trait rouge à 130. Image décodée par tools/badin-r44.mjs ;
// angles du cadran : graduations imprimées (GRADUATIONS), vérifiées ici sur l'image d'origine et sur l'image modifiée ;
// pivot de l'aiguille (PIVOT, US-132) vérifié sur la géométrie du GLB et l'animation FlightGear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    GLB, lireGlb, trouverImage, extraireImage, decoderPng, angleCadran, cartesien, mesurerCadran, mesurerGraduations,
    CADRAN, COULEURS, REPERES, GRADUATIONS, AIGUILLE, PIVOT, mesurerAiguille, pngOrigine, pngRedessine, memeImage,
} from '../tools/badin-r44.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const glb = readFileSync(resolve(ROOT, GLB));
const image = decoderPng(extraireImage(glb));

const pixel = (x, y) => {
    const o = (Math.floor(y) * image.largeur + Math.floor(x)) * image.canaux;
    return [image.pixels[o], image.pixels[o + 1], image.pixels[o + 2]];
};
const jaune = ([r, g, b]) => r > 180 && g > 140 && b < 90;
const rouge = ([r, g, b]) => r > 110 && r > g + 50 && r > b + 50;
const blanc = ([r, g, b]) => Math.min(r, g, b) > 150;
/** Pixels du milieu de l'arc (97 à 101 px du centre) à la vitesse donnée. */
const milieuArc = kt => [97, 98, 99, 100, 101].map(r => { const p = cartesien(angleCadran(kt), r); return pixel(p.x, p.y); });

test('US-040 : GLB de la cabine du R44 valide après réécriture de l\'image du badin', () => {
    assert.equal(glb.readUInt32LE(0), 0x46546c67, 'magique glTF');
    assert.equal(glb.readUInt32LE(4), 2, 'version 2');
    assert.equal(glb.readUInt32LE(8), glb.length, 'longueur totale');
    const { json, bin } = lireGlb(glb); // vérifie aussi les longueurs des morceaux JSON et BIN
    assert.equal(glb.readUInt32LE(12) % 4, 0, 'morceau JSON aligné sur 4 octets');
    assert.equal(bin.length % 4, 0, 'morceau BIN aligné sur 4 octets');
    assert.equal(json.images.length, 31, 'même nombre d\'images');
    assert.equal(json.textures.length, 38, 'même nombre de textures');
    assert.equal(json.buffers.length, 1);
    assert.ok(json.buffers[0].byteLength <= bin.length && bin.length - json.buffers[0].byteLength < 4, 'tampon = morceau BIN');
    const vues = [...json.bufferViews].sort((a, b) => a.byteOffset - b.byteOffset);
    for (const [i, v] of vues.entries()) {
        assert.equal(v.byteOffset % 4, 0, 'vue alignée sur 4 octets');
        assert.ok(v.byteOffset + v.byteLength <= json.buffers[0].byteLength, 'vue dans le tampon');
        if (i > 0) assert.ok(v.byteOffset >= vues[i - 1].byteOffset + vues[i - 1].byteLength, 'vues sans chevauchement');
    }
    const { index } = trouverImage(json);
    assert.equal(json.images[index].mimeType, 'image/png');
    assert.equal(json.textures.filter(t => t.source === index).length, 1, 'texture du badin toujours branchée');
    assert.deepEqual([image.largeur, image.hauteur], [256, 256]);
    // toutes les autres images du GLB se décodent (PNG) ou commencent comme un JPEG
    for (const [i, im] of json.images.entries()) {
        const v = json.bufferViews[im.bufferView];
        const octets = bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
        if (im.mimeType === 'image/png') assert.ok(octets.subarray(1, 4).toString() === 'PNG', `image ${i}`);
        else assert.equal(octets.readUInt16BE(0), 0xffd8, `image ${i}`);
    }
});

test('US-040 : badin du R44, arc jaune de 110 à 130 kt (POH R44 II p. 2-7)', () => {
    for (const kt of [111, 117.5, 122, 129]) {
        assert.ok(milieuArc(kt).every(jaune), `jaune à ${kt} kt : ${JSON.stringify(milieuArc(kt))}`);
    }
    for (const kt of [98, 107, 109, 133, 135, 140]) {
        assert.ok(!milieuArc(kt).some(jaune), `pas de jaune à ${kt} kt : ${JSON.stringify(milieuArc(kt))}`);
    }
});

test('US-040 : badin du R44, arc vert intact de 0 à 110 kt, trait rouge à 130 gardé', () => {
    for (const kt of [17, 61, 89, 98, 107, 109]) {
        assert.ok(milieuArc(kt).every(c => c.join() === COULEURS.vert.join()), `vert à ${kt} kt : ${JSON.stringify(milieuArc(kt))}`);
    }
    // trait rouge de la texture d'origine, juste au-delà de la graduation 130
    let rouges = 0;
    for (let a = angleCadran(REPERES.traitRouge); a < angleCadran(REPERES.traitRouge) + 5; a += 0.25) {
        for (let r = 88; r <= 101; r++) { const p = cartesien(a, r); if (rouge(pixel(p.x, p.y))) rouges++; }
    }
    assert.ok(rouges >= 20, `trait rouge à 130 kt (${rouges} points)`);
});

test('US-040 : badin du R44, hachures rouges à 100 kt (Vne moteur coupé)', () => {
    const suite = [];
    for (let r = CADRAN.traitInterieur + 0.5; r < CADRAN.arcExterieur; r += 0.5) {
        const p = cartesien(angleCadran(REPERES.hachures), r);
        const c = pixel(p.x, p.y);
        suite.push(rouge(c) ? 'R' : blanc(c) ? 'B' : '-');
    }
    const texte = suite.join('').replace(/(.)\1+/g, '$1');
    assert.ok((texte.match(/R/g) ?? []).length >= 3 && (texte.match(/B/g) ?? []).length >= 3,
        `bandes rouges et blanches alternées le long du rayon à 100 kt : ${suite.join('')}`);
    // la barre ne déborde pas sur 98 et 102 kt (arc vert de part et d'autre)
    for (const kt of [98, 102]) assert.ok(!milieuArc(kt).some(rouge), `pas de rouge à ${kt} kt`);
});

test('US-040 : badin du R44, repères posés sur les graduations imprimées, arc jaune au rayon de l\'arc vert', () => {
    const traits = mesurerGraduations(image);
    for (const kt of [90, 110, 120, 130, 140]) {
        const a = angleCadran(kt);
        assert.ok(traits.some(t => Math.abs(t - a) < 0.5), `graduation ${kt} kt à ${a.toFixed(2)}° : ${traits.map(t => t.toFixed(1))}`);
    }
    const mesure = mesurerCadran(image);
    assert.ok(Math.abs(mesure.cx - CADRAN.cx) < 0.3 && Math.abs(mesure.cy - CADRAN.cy) < 0.3, `centre ${mesure.cx}, ${mesure.cy}`);
    assert.ok(Math.abs(mesure.arcInterieur - CADRAN.arcInterieur) < 0.3 && Math.abs(mesure.arcExterieur - CADRAN.arcExterieur) < 0.3,
        `rayons de l'arc vert ${mesure.arcInterieur}, ${mesure.arcExterieur}`);
    // épaisseur de l'arc jaune = celle de l'arc vert : bords à 95-96 et 102-103 px à 120 kt
    const a = angleCadran(122);
    const dansArc = r => { const p = cartesien(a, r); return jaune(pixel(p.x, p.y)); };
    assert.ok(dansArc(CADRAN.arcInterieur + 1) && dansArc(CADRAN.arcExterieur - 1), 'arc jaune plein entre les bords de l\'arc vert');
    assert.ok(!dansArc(CADRAN.arcInterieur - 1.5) && !dansArc(CADRAN.arcExterieur + 1.5), 'arc jaune pas plus épais que l\'arc vert');
});

test('US-040 : graduations de GRADUATIONS (100 kt compris) retrouvées sur l\'image d\'origine FlightGear', () => {
    // contrôle indépendant de la table qui place les repères : le trait à 100 kt est recouvert par les hachures sur
    // l'image modifiée, il est donc relevé ici sur l'image d'origine (relue dans git si le GLB est déjà redessiné)
    const traits = mesurerGraduations(decoderPng(pngOrigine(glb, ROOT)));
    for (const [kt, a] of GRADUATIONS) {
        assert.ok(traits.some(t => Math.abs(t - a) < 0.5), `graduation ${kt} kt à ${a}° : ${traits.map(t => t.toFixed(1))}`);
    }
});

test('US-040 : pivot de l\'aiguille du badin (PIVOT) mesuré sur la géométrie du GLB et l\'animation FlightGear', () => {
    const { animations } = JSON.parse(readFileSync(resolve(ROOT, 'asset/r44/r44-anim.json'), 'utf8'));
    const m = mesurerAiguille(glb, animations);
    assert.ok(m.residu < 0.01, `face du cadran plaquée sans déformation (résidu ${m.residu} px)`);
    assert.ok(Math.abs(m.pivot.cx - PIVOT.cx) < 0.05 && Math.abs(m.pivot.cy - PIVOT.cy) < 0.05, `pivot ${m.pivot.cx}, ${m.pivot.cy}`);
    assert.ok(Math.min(m.repos, 360 - m.repos) < 0.1, `aiguille au repos vers le haut (${m.repos}°)`);
    assert.deepEqual(m.table, AIGUILLE, 'table de l\'aiguille = animation FlightGear');
});

test('US-040 : image du badin rejouable, identique au dessin refait depuis l\'original FlightGear (tools/badin-r44.mjs)', () => {
    // pixels comparés, pas les octets : le deflate de zlib peut varier selon le processeur ou la version de Node
    assert.ok(memeImage(extraireImage(glb), pngRedessine(pngOrigine(glb, ROOT))), 'relancer node tools/badin-r44.mjs');
});
