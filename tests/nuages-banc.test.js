// Banc des nuages « zéro défaut » (tools/nuages/banc.mjs, media.mjs, rapport.mjs ; docs/nuages-zero-defaut.md §3.8) :
// parties calculées sans navigateur. Fichiers d'images relus (PNG, GIF sans perte, WebM), validité d'un relevé (§3.4),
// relevé de synthèse au format de la sonde, statistiques du coût (rapport B / A et son bruit), comparaison avant / après.
// Le navigateur (séquences WebM, page index.html) est vérifié par `node tools/nuages/rapport.mjs --verifier`.
// Verrou commun de la carte graphique : pris par le banc et par tools/nuages/sous-verrou.mjs (fichier de verrou d'essai).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { png, gifGris, webm } from '../tools/nuages/media.mjs';
import { valable, releveSynthese, resumeCout, dossierSerie, CAPTURES, RELEVES, dossierReleves, fichierReleve, ecrireReleve, lireReleve, serie, remesurer, planchers, cout, ouvrir } from '../tools/nuages/banc.mjs';
import { ligneDeCommande } from '../tools/nuages/sous-verrou.mjs';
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

// Modules de remplacement d'une série de synthèse : deux petits scénarios, une métrique (écart moyen d'une image fixe à
// la suivante sur le cadrage, × gain), un seuil
function apiEssai(gain = 1, max = 0.8) {
    const scenarios = ['a', 'b'].map((x) => ({ ...SCENARIO, id: `essai-${x}`, remisesAttendues: [] }));
    return {
        remplacants: [],
        matrice: { lot: () => scenarios, scenario: (id) => scenarios.find((s) => s.id === id) },
        metriques: { mesurer(releve) {
            const im = releve.images.filter((i) => i.phase === 'fixe').map((i) => i.detail);
            let s = 0, k = 0;
            for (let j = 1; j < im.length; j++) for (let i = 0; i < im[j].length; i += 7) { s += Math.abs(im[j][i] - im[j - 1][i]); k++; }
            return { valeurs: { scintillementFixe: gain * s / k }, sansObjet: {} };
        } },
        seuils: { juger: (v) => ({ ok: v.scintillementFixe <= max, depassements: v.scintillementFixe > max ? [{ nom: 'scintillementFixe', valeur: v.scintillementFixe, limite: max, seuil: max }] : [] }) },
    };
}

test('relevés gardés : aller-retour d\'un relevé, série remesurée sans navigateur (§3.8)', async (t) => {
    const base = resolve(RELEVES, '..', `essai-test-${process.pid}`), releves = resolve(base, 'releves'), sortie = resolve(base, 'apres');
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const silence = console.log; console.log = () => {}; t.after(() => { console.log = silence; });
    // Dossiers et noms : causes à part, premier passage sans suffixe
    assert.equal(dossierReleves('rtx', 'avant'), resolve(RELEVES, 'avant'));
    assert.match(dossierReleves('cause-7', 'avant'), /releves[\\/]avant[\\/]cause-07$/);
    assert.equal(fichierReleve('x'), 'x.releve.gz');
    assert.equal(fichierReleve('x', 3), 'x.passage-3.releve.gz');
    // Aller-retour : tableaux typés, nombres et textes rendus à l'identique ; pas de fichier, pas de relevé
    const r = releveSynthese(SCENARIO, 'avant');
    ecrireReleve(releves, 'seul', r, 2);
    const relu = lireReleve(releves, 'seul', 2);
    assert.deepEqual(relu, r);
    assert.ok(relu.images[3].detail instanceof Uint8Array);
    assert.equal(lireReleve(releves, 'seul', 1), null);
    assert.equal(existsSync(resolve(releves, 'seul.passage-2.releve.gz.tmp')), false);

    // Série de synthèse de 2 passages, relevés gardés
    const opt = { lot: 'essai', serie: 'apres', simulation: true, garder: true, releves, sortie, captures: false, repetitions: 2, arretApres: null, reprise: false, scenarios: null, profil: null };
    assert.equal(await serie(opt, apiEssai()), 0);
    const lire = () => JSON.parse(readFileSync(resolve(sortie, 'metriques.json'), 'utf8'));
    const joue = lire();
    for (const id of ['essai-a', 'essai-b']) {
        assert.equal(joue.scenarios[id].passages, 2);
        assert.equal(joue.scenarios[id].essais.length, 2);
        for (const p of [1, 2]) assert.ok(existsSync(resolve(releves, fichierReleve(id, p))), `${id} passage ${p} gardé`);
    }
    // Remesurée avec les mêmes métriques : rien ne change
    assert.equal(await remesurer(opt, apiEssai()), 0);
    const meme = lire();
    for (const id of ['essai-a', 'essai-b']) for (const c of ['valeurs', 'essais', 'dispersion', 'verdict', 'etat']) assert.deepEqual(meme.scenarios[id][c], joue.scenarios[id][c], `${id}.${c}`);
    assert.deepEqual(meme.remesure.changes, []);
    // Métrique corrigée (× 3) et seuil resserré : valeurs, passages et verdict refaits ; état et fichiers gardés
    assert.equal(await remesurer(opt, apiEssai(3, 0.01)), 0);
    const corrige = lire();
    for (const id of ['essai-a', 'essai-b']) {
        const a = joue.scenarios[id], b = corrige.scenarios[id];
        assert.ok(Math.abs(b.valeurs.scintillementFixe - 3 * a.valeurs.scintillementFixe) < 1e-9);
        assert.ok(Math.abs(b.essais[1].scintillementFixe - 3 * a.essais[1].scintillementFixe) < 1e-9);
        assert.equal(b.verdict.ok, false);
        assert.deepEqual(b.etat, a.etat);
    }
    assert.equal(corrige.remesure.refaits, 2);
    assert.deepEqual(corrige.remesure.changes.map((c) => c.id), ['essai-a', 'essai-b']);
    // Un relevé manquant : le scénario garde ses valeurs, il est nommé, code de sortie 1
    unlinkSync(resolve(releves, fichierReleve('essai-b', 2)));
    assert.equal(await remesurer(opt, apiEssai()), 1);
    const troue = lire();
    assert.deepEqual(troue.remesure.manquants, ['essai-b']);
    assert.deepEqual(troue.scenarios['essai-b'].valeurs, corrige.scenarios['essai-b'].valeurs);
    assert.ok(Math.abs(troue.scenarios['essai-a'].valeurs.scintillementFixe - joue.scenarios['essai-a'].valeurs.scintillementFixe) < 1e-12);
    // Reprise : un scénario dont il manque un passage n'est pas « fait »
    // (arrêt brutal après le premier passage d'essai-a : --reprise le rejoue en entier et laisse essai-b)
    const partiel = lire();
    Object.assign(partiel.scenarios['essai-a'], { passages: 1, essais: [partiel.scenarios['essai-a'].essais[0]] });
    partiel.scenarios['essai-b'].duree = 12345;
    writeFileSync(resolve(sortie, 'metriques.json'), JSON.stringify(partiel));
    assert.equal(await serie({ ...opt, reprise: true }, apiEssai()), 0);
    const repris = lire();
    assert.equal(repris.scenarios['essai-a'].passages, 2);
    assert.deepEqual(repris.scenarios['essai-a'].essais, joue.scenarios['essai-a'].essais);
    assert.equal(repris.scenarios['essai-b'].duree, 12345);
    assert.ok(existsSync(resolve(releves, fichierReleve('essai-a', 2))));
});

test('planchers : plus grand écart d’un passage à la médiane de son scénario, portée et objet instable (§3.6)', () => {
    const doc = { scenarios: {
        a: { scenario: { manoeuvre: 'palier' }, essais: [{ grain: 1.00, sautes: 0.10, monteeIrregularite: 0.2, lignesV: null }, { grain: 1.02, sautes: 0.13, monteeIrregularite: 0.9, lignesV: 0.3 }, { grain: 1.01, sautes: 0.11, monteeIrregularite: 0.3, lignesV: null }] },
        b: { scenario: { manoeuvre: 'montee' }, essais: [{ grain: 2.00, sautes: 0.50, monteeIrregularite: 0.10 }, { grain: 2.10, sautes: 0.50, monteeIrregularite: 0.12 }, { grain: 1.95, sautes: 0.50, monteeIrregularite: 0.11 }] },
        c: { scenario: { manoeuvre: 'palier' }, echec: true, raison: 'x' },
        d: { scenario: { manoeuvre: 'palier' }, valeurs: { grain: 9 } },   // (un seul passage : rien à en tirer)
    } };
    const seuils = { monteeIrregularite: { max: 0.5, portee: (s) => s?.manoeuvre === 'montee' }, grain: { max: 1.5 } };
    const { planchers: p, instables } = planchers(doc, seuils);
    // grain : scénario b, médiane 2,00, passages à 2,10 et 1,95 : écart 0,10 (a : 0,01)
    assert.ok(Math.abs(p.grain.plancher - 0.10) < 1e-12);
    assert.equal(p.grain.scenario, 'b');
    assert.equal(p.grain.scenarios, 2);
    assert.equal(p.grain.passages, 3);
    assert.deepEqual(p.grain.valeurs, [2.00, 2.10, 1.95]);
    // sautes : a, médiane 0,11, écart 0,02 ; b sans écart
    assert.ok(Math.abs(p.sautes.plancher - 0.02) < 1e-12);
    assert.equal(p.sautes.scenario, 'a');
    // irrégularité de la montée : jugée sur la montée seulement (0,01) ; le palier (0,6 d'écart) est gardé à part
    assert.ok(Math.abs(p.monteeIrregularite.plancher - 0.01) < 1e-12);
    assert.equal(p.monteeIrregularite.scenario, 'b');
    assert.ok(Math.abs(p.monteeIrregularite.horsPortee.ecart - 0.6) < 1e-12);
    assert.equal(p.monteeIrregularite.horsPortee.scenario, 'a');
    // sans seuils : tous les scénarios comptent
    assert.ok(Math.abs(planchers(doc).planchers.monteeIrregularite.plancher - 0.6) < 1e-12);
    // lignesV mesurée à un passage sur trois : pas de plancher, scénario signalé
    assert.equal(p.lignesV, undefined);
    assert.deepEqual(instables, [{ scenario: 'a', nom: 'lignesV', mesures: 1, passages: 3 }]);
    assert.deepEqual(planchers({}), { planchers: {}, instables: [] });
});

test('coût : médiane des tours, rapport B / A et bruit, passages perturbés écartés', () => {
    // (gpu.nuages : somme des passes des nuages image par image, nappe de 0,1 ms comprise)
    const passage = (tour, copie, nuages, perturbe = false) => ({ tour, copie, scenario: 's', perturbe, gpu: { passes: { nuages: [nuages, nuages], nappe: [0.1] }, nuages: [nuages + 0.1, nuages + 0.1], image: [nuages * 4], ips: 1000 / (nuages * 4) } });
    const doc = { tours: 3, passages: [passage(1, 'A', 1.0), passage(1, 'B', 1.05), passage(2, 'A', 1.0), passage(2, 'B', 1.07), passage(3, 'A', 2.0, true), passage(3, 'B', 1.06)] };
    const r = resumeCout(doc, [{ id: 's' }]).s;
    assert.equal(r.perturbes, 1);
    assert.equal(r.passes.nuages.A.mediane, 1.0);
    assert.ok(Math.abs(r.passes.nuages.rapport - 1.06) < 1e-9);
    assert.ok(Math.abs(r.passes.nuages.bruit - 0.01 / 1.06) < 1e-9);
    assert.equal(r.passes.nuages.jugeable, true);
    assert.ok(r.passes.image && r.passes.ips);
    assert.equal(r.passes.gpuNuages.A.mediane, 1.1);
    assert.ok(Math.abs(r.passes.gpuNuages.rapport - 1.16 / 1.1) < 1e-9);
    // Aucune passe des nuages dessinée : gpuNuages sans valeur, pas de rapport
    const vide = { tours: 1, passages: [{ ...passage(1, 'A', 1), gpu: { passes: {}, nuages: [], image: [4], ips: 250 } }, { ...passage(1, 'B', 1), gpu: { passes: {}, nuages: [], image: [4], ips: 250 } }] };
    const rv = resumeCout(vide, [{ id: 's' }]).s;
    assert.equal(rv.passes.gpuNuages.A, null);
    assert.equal(rv.passes.gpuNuages.rapport, null);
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

test('contrôles d’un relevé : avions distants vraiment visibles, événement vraiment fait', async () => {
    const { controles } = await import('../tools/nuages/banc.mjs');
    const releve = releveSynthese(SCENARIO, 'apres');
    const pilote = { parti: true, fige: true, t: SCENARIO.images.mouvement / SCENARIO.cadence, releve: [{ x: 10, y: 500, z: -20 }], evenements: [] };
    const repere = { depart: { x: 10, y: 500, z: -20 } };
    const avion = (place, plus = {}) => ({ id: place, place, present: true, modele: true, ecran: [0.4, 0.43], distance: 1800, cadre: true, masque: null, ...plus });
    // Trois avions distants demandés : connus du réseau, affichés, deux au moins dans l'image sans être cachés par l'appareil
    const multi = { ...SCENARIO, joueurs: 3 };
    const vus = { ...pilote, distants: [avion('devant'), avion('dans'), avion('derriere')] };
    assert.deepEqual(controles(releve, multi, vus, repere).distants, { demandes: 3, presents: 3, affiches: 3, dansLeCadre: 3, visibles: 3 });
    assert.deepEqual(valable(releve, multi, [], vus, repere), { ok: true });
    // (mj-001 avant correction : les trois derrière le fuselage du Cessna piloté, en vue extérieure)
    const caches = { ...pilote, distants: ['devant', 'dans', 'derriere'].map((p) => avion(p, { masque: 'fuselage' })) };
    assert.match(valable(releve, multi, [], caches, repere).raison, /avions distants : 3 connus, 3 affichés, 3 dans l'image, 0 non cachés/);
    const horsChamp = { ...pilote, distants: [avion('devant'), avion('dans', { cadre: false }), avion('derriere', { cadre: false })] };
    assert.match(valable(releve, multi, [], horsChamp, repere).raison, /1 dans l'image, 1 non cachés/);
    const sansModele = { ...pilote, distants: [avion('devant'), avion('dans'), avion('derriere', { modele: false })] };
    assert.match(valable(releve, multi, [], sansModele, repere).raison, /3 connus, 2 affichés/);
    assert.match(valable(releve, multi, [], { ...pilote, distants: [] }, repere).raison, /0 connus/);
    // (un scénario sans avion distant n'en demande pas)
    assert.equal(controles(releve, SCENARIO, pilote, repere).distants, undefined);
    // Événement du scénario : fait par le pilote, sinon le scénario ne mesure pas ce qu'il annonce
    const ev = { ...SCENARIO, evenement: 'meteo' };
    assert.match(valable(releve, ev, [], pilote, repere).raison, /événement meteo non déclenché/);
    const fait = { ...pilote, evenements: [{ nom: 'vue', t: 0.1, effet: 'cabine' }, { nom: 'meteo', t: 0.1, effet: 'météo nuageux' }] };
    assert.deepEqual(valable(releve, ev, [], fait, repere), { ok: true });
    assert.equal(controles(releve, ev, fait, repere).evenement.effet, 'météo nuageux');
    // Bascule de vue : faite par le pilote dans l'image que la mesure écarte (12 images de mouvement à 60 i/s : la 6e,
    // de rang 5, prise à 0,1 s), sinon la coupure compterait pour une saute
    const chg = { ...SCENARIO, camera: 'changement' };
    assert.deepEqual(controles(releve, chg, fait, repere).bascule, { attendue: 5, image: 5 });
    assert.deepEqual(valable(releve, chg, [], fait, repere), { ok: true });
    assert.match(valable(releve, chg, [], pilote, repere).raison, /bascule de vue non faite par le pilote \(attendue à l'image 5\)/);
    const tard = { ...pilote, evenements: [{ nom: 'vue', t: 0.1 + 1 / 120, effet: 'cabine' }] };
    assert.match(valable(releve, chg, [], tard, repere).raison, /bascule de vue à l'image 6 \(attendue à l'image 5\)/);
    // (sans changement de vue annoncé, rien n'est contrôlé ; sans état du pilote non plus : relevé remesuré)
    assert.equal(controles(releve, SCENARIO, fait, repere).bascule, undefined);
    assert.deepEqual(valable(releve, chg), { ok: true });
});

// Verrou commun de la carte graphique (tools/verrou-gpu.mjs, 05/12/2026) : tenu par un banc d'un autre poste (jamais jugé
// mort d'ici), attente nulle. Le coût et l'ouverture d'un navigateur le prennent avant toute copie lue et tout navigateur
// lancé ; une série en simulation (aucun navigateur) ne l'attend pas.
test('verrou de la carte graphique : coût et navigateur refusés tant qu’un autre banc le tient, simulation sans verrou', async (t) => {
    const base = resolve(RELEVES, '..', `essai-verrou-${process.pid}`), fichier = resolve(base, 'verrou.json');
    mkdirSync(base, { recursive: true });
    const tenant = { pid: 1, nom: 'banc voisin nzd', copie: 'autre copie', commande: 'essai', heure: new Date().toISOString(), machine: 'poste-voisin-nzd', jeton: 'essai-nzd' };
    writeFileSync(fichier, JSON.stringify(tenant));
    const avant = { f: process.env.ESME_VERROU_GPU_FICHIER, a: process.env.ESME_VERROU_GPU_ATTENTE };
    process.env.ESME_VERROU_GPU_FICHIER = fichier;
    process.env.ESME_VERROU_GPU_ATTENTE = '0';
    const silence = console.log; console.log = () => {};
    t.after(() => {
        console.log = silence;
        for (const [nom, v] of [['ESME_VERROU_GPU_FICHIER', avant.f], ['ESME_VERROU_GPU_ATTENTE', avant.a]]) {
            if (v === undefined) delete process.env[nom]; else process.env[nom] = v;
        }
        rmSync(base, { recursive: true, force: true });
    });
    // (lot vide et profil inconnu : sans le verrou, le coût rend 0 et ouvrir() refuse le profil, sans navigateur ni attente)
    await assert.rejects(cout({ copies: ['copie-a-absente', 'copie-b-absente'], tours: 1, sortie: resolve(base, 'cout') }, { ...apiEssai(), matrice: { lot: () => [] } }), /carte graphique occupée.*banc voisin nzd/s);
    await assert.rejects(ouvrir('profil-essai-inconnu'), /carte graphique occupée.*banc voisin nzd/s);
    const opt = { lot: 'essai', serie: 'verrou', simulation: true, sortie: resolve(base, 'serie'), captures: false, repetitions: 1, arretApres: null, reprise: false, scenarios: null, profil: null };
    assert.equal(await serie(opt, apiEssai()), 0);
    // (verrou du tenant laissé tel quel)
    assert.deepEqual(JSON.parse(readFileSync(fichier, 'utf8')), tenant);
});

// tools/nuages/sous-verrou.mjs : tests Playwright du chantier lancés sous le même verrou. Commande d'essai : un Node qui écrit
// ce qu'il voit (verrou hérité, fichier du verrou présent) et sort avec le code 7 ; chemins à espace (guillemets).
test('sous-verrou : commande lancée sous le verrou, qui en hérite, rendu à sa fin ; jamais lancée tant qu’un autre banc le tient', async (t) => {
    const base = resolve(RELEVES, '..', `essai sous-verrou-${process.pid}`), fichier = resolve(base, 'verrou.json');
    const script = resolve(base, 'enfant.mjs'), vu = resolve(base, 'vu par l enfant.json');
    const outil = fileURLToPath(new URL('../tools/nuages/sous-verrou.mjs', import.meta.url));
    mkdirSync(base, { recursive: true });
    t.after(() => rmSync(base, { recursive: true, force: true }));
    writeFileSync(script, [
        "import { existsSync, writeFileSync } from 'node:fs';",
        'writeFileSync(process.argv[2], JSON.stringify({ jeton: process.env.ESME_VERROU_GPU ?? null, tenu: existsSync(process.env.ESME_VERROU_GPU_FICHIER) }));',
        'process.exit(7);',
    ].join('\n'));
    const env = { ...process.env, ESME_VERROU_GPU_FICHIER: fichier, ESME_VERROU_GPU_ATTENTE: '0' };
    delete env.ESME_VERROU_GPU;
    const lancer = () => spawnSync(process.execPath, [outil, '--', process.execPath, script, vu], { env, encoding: 'utf8' });
    const r = lancer();
    assert.equal(r.status, 7, r.stderr);
    const enfant = JSON.parse(readFileSync(vu, 'utf8'));
    assert.ok(enfant.jeton, 'verrou hérité par la commande (ESME_VERROU_GPU)');
    assert.equal(enfant.tenu, true, 'verrou tenu pendant la commande');
    assert.equal(existsSync(fichier), false, 'verrou rendu à la fin de la commande');
    // Verrou tenu par un autre banc (autre poste : jamais jugé mort d'ici) : commande jamais lancée, tenant nommé
    writeFileSync(fichier, JSON.stringify({ pid: 1, nom: 'banc voisin nzd', copie: 'autre copie', commande: 'essai', heure: 'x', machine: 'poste-voisin-nzd', jeton: 'essai-nzd' }));
    unlinkSync(vu);
    const refus = lancer();
    assert.equal(refus.status, 1);
    assert.match(refus.stderr, /carte graphique occupée.*banc voisin nzd/s);
    assert.equal(existsSync(vu), false, 'commande non lancée');
    // Sans commande : usage
    assert.equal(spawnSync(process.execPath, [outil], { env, encoding: 'utf8' }).status, 2);
    // Guillemets autour des arguments à espace, seulement eux
    assert.equal(ligneDeCommande(['npx', 'playwright', 'test', 'tests/e2e/nuages-rendu.spec.js', 'C:/a b/c.js', '"déjà entre guillemets"']),
        'npx playwright test tests/e2e/nuages-rendu.spec.js "C:/a b/c.js" "déjà entre guillemets"');
});
