// Banc des nuages « zéro défaut » (tools/nuages/banc.mjs, media.mjs, rapport.mjs ; docs/nuages-zero-defaut.md §3.8) :
// parties calculées sans navigateur. Fichiers d'images relus (PNG, GIF sans perte, WebM), validité d'un relevé (§3.4),
// relevé de synthèse au format de la sonde, statistiques du coût (rapport B / A et son bruit), comparaison avant / après.
// Le navigateur (séquences WebM, page index.html) est vérifié par `node tools/nuages/rapport.mjs --verifier`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { resolve } from 'node:path';
import { png, gifGris, webm } from '../tools/nuages/media.mjs';
import { valable, releveSynthese, resumeCout, dossierSerie, CAPTURES } from '../tools/nuages/banc.mjs';
import { comparaisonMd, indexHtml, statistiques } from '../tools/nuages/rapport.mjs';

const SCENARIO = { id: 'essai-001', profil: 'rtx', prereglage: 'ultra', cadence: 60, images: { stabilisation: 12, mouvement: 12, fixe: 9 } };

// Décodeur LZW du GIF (lecture des codes de 9 à 12 bits), pour vérifier l'encodeur sans perte
function lireGif(b) {
    assert.equal(b.subarray(0, 6).toString('ascii'), 'GIF89a');
    const l = b.readUInt16LE(6), h = b.readUInt16LE(8);
    let o = 13 + 256 * 3;
    const images = [];
    while (b[o] !== 0x3B) {
        if (b[o] === 0x21) { o += 2; while (b[o]) o += b[o] + 1; o++; continue; }
        assert.equal(b[o], 0x2C);
        o += 10;
        const min = b[o++], donnees = [];
        while (b[o]) { donnees.push(...b.subarray(o + 1, o + 1 + b[o])); o += b[o] + 1; }
        o++;
        const CLEAR = 1 << min, EOI = CLEAR + 1, sortie = [];
        let taille = min + 1, table = [], prec = null, bits = 0, cur = 0, i = 0;
        const reset = () => { table = Array.from({ length: CLEAR }, (_, k) => [k]); table.push(null, null); taille = min + 1; prec = null; };
        reset();
        for (;;) {
            while (bits < taille) { cur |= donnees[i++] << bits; bits += 8; }
            const code = cur & ((1 << taille) - 1);
            cur >>>= taille; bits -= taille;
            if (code === CLEAR) { reset(); continue; }
            if (code === EOI) break;
            let entree;
            if (code < table.length) entree = table[code];
            else entree = [...prec, prec[0]];
            sortie.push(...entree);
            if (prec) table.push([...prec, entree[0]]);
            prec = entree;
            if (table.length === (1 << taille) && taille < 12) taille++;
        }
        images.push(Uint8Array.from(sortie));
    }
    return { l, h, images };
}

test('PNG : signature, taille et lignes relues', () => {
    const d = Uint8Array.from({ length: 6 * 4 }, (_, i) => i * 10);
    const b = png(6, 4, d, 1);
    assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(b.readUInt32BE(16), 6);
    assert.equal(b.readUInt32BE(20), 4);
    const idat = b.indexOf('IDAT'), n = b.readUInt32BE(idat - 4);
    const brut = inflateSync(b.subarray(idat + 4, idat + 4 + n));
    assert.equal(brut.length, 4 * 7);
    assert.deepEqual([...brut.subarray(8, 14)], [...d.subarray(6, 12)]);
});

test('GIF gris : sans perte, sur un bruit qui remplit la table (codes jusqu’à 12 bits, table vidée)', () => {
    const l = 64, h = 48;
    let x = 7;
    const bruit = () => { x = (x * 1103515245 + 12345) >>> 0; return x >>> 24; };
    const images = [Uint8Array.from({ length: l * h }, bruit), Uint8Array.from({ length: l * h }, (_, i) => i % l * 4), Uint8Array.from({ length: l * h }, bruit)];
    const r = lireGif(gifGris(l, h, images, 60));
    assert.equal(r.l, l);
    assert.equal(r.h, h);
    assert.equal(r.images.length, 3);
    for (let k = 0; k < 3; k++) assert.deepEqual(r.images[k], images[k]);
});

test('WebM : en-tête EBML, segment de la bonne taille, blocs dans l’ordre', () => {
    const images = [0, 1, 2].map((k) => ({ temps: k * 16.7, cle: k === 0, donnees: Uint8Array.from([k, 1, 2, 3]) }));
    const b = webm({ largeur: 256, hauteur: 144, images, duree: 50 });
    assert.deepEqual([...b.subarray(0, 4)], [0x1A, 0x45, 0xDF, 0xA3]);
    assert.ok(b.includes(Buffer.from('webm')) && b.includes(Buffer.from('V_VP9')));
    const seg = b.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67]));
    // (taille du segment en entier variable : premier octet marqué de sa largeur)
    const t0 = b[seg + 4];
    let w = 1;
    while (!(t0 & (0x80 >> (w - 1)))) w++;
    let taille = t0 & ((0x80 >> (w - 1)) - 1);
    for (let i = 1; i < w; i++) taille = taille * 256 + b[seg + 4 + i];
    assert.equal(seg + 4 + w + taille, b.length);
    const blocs = [];
    for (let o = b.indexOf(0xA3); o >= 0 && o < b.length; o = b.indexOf(0xA3, o + 1)) if (b[o + 2] === 0x81) blocs.push(o);
    assert.equal(blocs.length, 3);
    assert.equal(b[blocs[0] + 5], 0x80);   // image clé
    assert.equal(b.readInt16BE(blocs[2] + 3), 33);   // temps relatif (ms)
});

test('relevé de synthèse au format de la sonde, et validité (§3.4)', () => {
    const r = releveSynthese(SCENARIO, 'avant');
    assert.equal(r.images.length, 21);
    assert.equal(r.images[0].detail.length, r.detail.largeur * r.detail.hauteur);
    assert.equal(r.images[0].plein.length, r.plein.largeur * r.plein.hauteur);
    assert.equal(r.masques[0].image, 0);
    assert.equal(r.masques.at(-1).image, 20);
    assert.equal(r.lointain.presence.length, 21);
    assert.deepEqual(releveSynthese(SCENARIO, 'avant').images[5].detail, r.images[5].detail);   // (même graine, même relevé)
    assert.deepEqual(valable(r, SCENARIO), { ok: true });
    assert.equal(valable({ ...r, etat: { ...r.etat, phaseJeu: 'crash' } }, SCENARIO).ok, false);
    assert.match(valable(r, SCENARIO, ['TypeError: x']).raison, /erreurs de page/);
    assert.match(valable({ ...r, images: r.images.slice(1) }, SCENARIO).raison, /20 images relevées sur 21/);
    assert.equal(valable(null, SCENARIO).ok, false);
});

test('dossiers des séries : causes à part (§3.8)', () => {
    assert.equal(dossierSerie('rtx', 'avant'), resolve(CAPTURES, 'avant'));
    assert.match(dossierSerie('cause-3', 'apres'), /causes[\\/]cause-03[\\/]apres$/);
});

test('coût : médiane des tours, rapport B / A et bruit, passages perturbés écartés', () => {
    const passage = (tour, copie, nuages, perturbe = false) => ({ tour, copie, scenario: 's', perturbe, gpu: { passes: { nuages: [nuages, nuages] }, image: [nuages * 4], ips: 1000 / (nuages * 4) } });
    const doc = { tours: 3, passages: [passage(1, 'A', 1.0), passage(1, 'B', 1.05), passage(2, 'A', 1.0), passage(2, 'B', 1.07), passage(3, 'A', 2.0, true), passage(3, 'B', 1.06)] };
    const r = resumeCout(doc, [{ id: 's' }]).s;
    assert.equal(r.perturbes, 1);
    assert.equal(r.passes.nuages.A.mediane, 1.0);
    assert.ok(Math.abs(r.passes.nuages.rapport - 1.06) < 1e-9);
    assert.ok(Math.abs(r.passes.nuages.bruit - 0.01 / 1.06) < 1e-9);
    assert.equal(r.passes.nuages.jugeable, true);
    assert.ok(r.passes.image && r.passes.ips);
});

test('comparaison avant / après : statistiques, dépassements, page sans dépendance', () => {
    const entree = (v, ko) => ({ scenario: { id: 'x', profil: 'rtx' }, valeurs: { grain: v, ips: 60 / v }, verdict: { ok: !ko, depassements: ko ? [{ nom: 'grain', valeur: v, seuil: 2 }] : [] }, fichiers: { image: 'x.jpg', sequence: 'x.webm' } });
    const avant = { dossier: CAPTURES + '/avant', lot: 'rtx', scenarios: { a: entree(3, true), b: entree(1, false), c: { scenario: { id: 'c' }, echec: true, raison: 'phase crash' } } };
    const apres = { dossier: CAPTURES + '/apres', lot: 'rtx', scenarios: { a: entree(1.5, false), b: entree(1, false) } };
    const seuils = { grain: { max: 2, unite: 'niveaux' }, ips: { min: 30 } };
    const s = statistiques(avant, 'grain', seuils.grain);
    assert.deepEqual(s, { n: 2, mediane: 1, p95: 3, pire: 3, dessus: 1 });
    assert.equal(statistiques(avant, 'ips', seuils.ips).pire, 20);
    const md = comparaisonMd(avant, apres, { seuils });
    assert.match(md, /\| `grain` \| ≤ 2 niveaux \| 1 \| 1 \|/);
    assert.match(md, /- a : `grain` 3 \(seuil 2\)/);
    assert.match(md, /- c : phase crash/);
    const html = indexHtml({ dimensions: ['profil'], metriques: null, seuils: {}, series: { avant: 'a', apres: 'b' }, scenarios: [{ id: '</script>', dim: {}, avant: null, apres: null }] });
    assert.ok(!html.includes('"</script>"'));   // (données échappées dans la page)
    assert.ok(!/src="https?:/.test(html));
});

test('contrôles d\'un relevé : cadence, départ du pilote, phase fixe vraiment fixe', async () => {
    const { controles } = await import('../tools/nuages/banc.mjs');
    const releve = releveSynthese(SCENARIO, 'apres');
    const pilote = { parti: true, fige: true, t: SCENARIO.images.mouvement / SCENARIO.cadence, releve: [{ x: 10, y: 500, z: -20 }] };
    const repere = { depart: { x: 10, y: 500, z: -20.03 } };
    const c = controles(releve, SCENARIO, pilote, repere);
    assert.equal(c.images, 21);
    assert.ok(c.ecartTemps < 1e-9 && c.imagesSautees === 0);
    assert.deepEqual(c.cameraFixe, { position: 0, rotation: 0 });
    assert.ok(c.cameraMouvement.chemin > 0 && c.cameraMouvement.premierPas > 0);
    assert.ok(c.pilote.ecartDepart < 0.05);
    assert.deepEqual(valable(releve, SCENARIO, [], pilote, repere), { ok: true });
    // Cadence non tenue : deux images sans temps simulé (ce que donnait le second rendu du jeu dans la même image)
    const court = structuredClone(releve);
    court.etat.tempsSimule -= 2 / SCENARIO.cadence;
    assert.match(valable(court, SCENARIO).raison, /cadence non tenue/);
    const saute = structuredClone(releve);
    saute.etat.imagesSautees = 3;
    assert.match(valable(saute, SCENARIO).raison, /3 image\(s\) sautée/);
    // Caméra qui finit de tourner ou de glisser pendant la phase fixe
    const glisse = structuredClone(releve);
    glisse.images[glisse.images.length - 1].camera.position[0] += 0.02;
    assert.match(valable(glisse, SCENARIO).raison, /phase fixe pas fixe/);
    const tourne = structuredClone(releve), a = 0.5 * Math.PI / 180;
    tourne.images[glisse.images.length - 2].camera.quaternion = [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
    assert.match(valable(tourne, SCENARIO).raison, /tournée de 0\.5/);
    // Pilote pas parti avec la mesure, pas figé à la fin, ou appareil ailleurs qu'à son point de départ
    assert.match(valable(releve, SCENARIO, [], { ...pilote, parti: false }, repere).raison, /pilote non synchronisé/);
    assert.match(valable(releve, SCENARIO, [], { ...pilote, t: 0.15, fige: false }, repere).raison, /pilote non synchronisé/);
    assert.match(valable(releve, SCENARIO, [], pilote, { depart: { x: 10, y: 500, z: -25 } }).raison, /point de départ/);
});
