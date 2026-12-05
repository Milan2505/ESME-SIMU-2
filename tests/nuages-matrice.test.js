// Matrice des scénarios du banc « nuages zéro défaut » (tools/nuages/matrice.mjs, docs/nuages-zero-defaut.md §3.2) :
// déterministe, identifiants stables, couverture complète du lot rtx, lots dans leurs bornes, exclusions respectées
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    VALEURS, MANOEUVRES, EXCLUSIONS, LOTS, CADENCES, PAIRES, JOUEURS_MULTI, DUREES, MANOEUVRES_ECRITES, MOUVEMENT_PROPRE,
    lot, scenario, tous, couverture, duree, construire, exclusion, verifier, avecSilhouette,
} from '../tools/nuages/matrice.mjs';

// Une construction partagée (≈ 0,2 s chacune) ; le test de déterminisme en refait une.
const premiere = construire();

const compte = (liste, dim) => {
    const n = {};
    for (const s of liste) n[s[dim]] = (n[s[dim]] ?? 0) + 1;
    return n;
};

test('déterminisme : deux constructions et deux appels donnent des listes égales en profondeur', () => {
    const a = premiere, b = construire();
    assert.deepEqual(a.lots, b.lots);
    assert.deepEqual([...a.parId.keys()], [...b.parId.keys()]);
    for (const nom of Object.keys(LOTS)) assert.deepEqual(lot(nom), lot(nom));
    assert.deepEqual(tous(), tous());
    // Même contenu que le cache des appels courants
    assert.deepEqual(tous(), [...a.parId.values()]);
});

test('identifiants uniques, lisibles et stables ; le numéro est le rang de construction', () => {
    const ids = tous().map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    // Repères figés : une construction qui change en silence renumérote la série « avant »
    const c = premiere;
    assert.equal(c.lots.rtx[0].id, 'rtx-001-c172-montee-sous-jour30-midi-campagne-bas-cab');
    assert.equal(c.lots.intel[0].id, 'intel-001-c172-montee-sous-jour30-midi-campagne-bas-cab');
    assert.deepEqual(c.lots.e2e.map((s) => s.id), [
        'e2e-001-rtx-f15-montee5000-travers-jour60-midi-campagne-ultra-ext',
        'e2e-002-rtx-c172-virage30-flanc-jour60-midi-campagne-ultra-ext',
        'e2e-003-iphone-f15-rapide-dessus-jour60-midi-campagne-ultra-ext',
        'e2e-004-rtx-c172-palier-sous-jour60-midi-campagne-ultra-ext-ev-meteo',
        'e2e-005-rtx-c172-palier-flanc-jour60-coucher-campagne-ultra-ext',
    ]);
    // (lots de profil : construits d'abord, numérotés par leur rang ; les lignes écrites qui les rejoignent, lot halo,
    // gardent l'identifiant de leur lot écrit, à la fin)
    for (const nom of ['rtx', 'intel', 'iphone']) {
        const construits = c.lots[nom].filter((s) => !s.lots.includes('halo'));
        construits.forEach((s, i) => assert.ok(s.id.startsWith(`${nom}-${String(i + 1).padStart(3, '0')}-`), s.id));
        assert.deepEqual(c.lots[nom].slice(construits.length), c.lots[nom].filter((s) => s.lots.includes('halo')));
    }
    assert.equal(c.lots.rtx.filter((s) => !s.lots.includes('halo')).length, 129);
    for (const id of ids) assert.equal(scenario(id).id, id);
    assert.throws(() => scenario('rtx-999-inconnu'), /inconnu/);
    assert.throws(() => lot('inconnu'), /inconnu/);
});

test('tailles et durées estimées dans les bornes de chaque lot ; ordre de jeu groupé', () => {
    for (const [nom, { taille: [min, max], dureeMax }] of Object.entries(LOTS)) {
        const l = lot(nom);
        assert.ok(l.length >= min && l.length <= max, `${nom} : ${l.length} scénarios`);
        if (dureeMax !== null) assert.ok(duree(l) <= dureeMax, `${nom} : ${duree(l)} s > ${dureeMax} s`);
        for (const s of l) assert.ok(s.lots.includes(nom), `${s.id} dans ${nom}`);
    }
    assert.ok(duree(lot('rtx')) <= 3600 && duree(lot('intel')) <= 1200 && duree(lot('iphone')) <= 1200);
    assert.ok(duree(lot('e2e')) <= 240);
    for (let n = 1; n <= 13; n++) assert.ok(duree(lot(`cause-${n}`)) <= 300);
    // Lot rtx : un groupe (carte, préréglage, appareil) n'est jamais repris plus loin
    const vus = new Set();
    let avant = null;
    for (const s of lot('rtx')) {
        const g = `${s.carte}|${s.prereglage}|${s.appareil}`;
        if (g !== avant) {
            assert.ok(!vus.has(g), `groupe ${g} repris`);
            vus.add(g);
            avant = g;
        }
    }
});

test('durée : rechargement à chaque changement de profil, carte, préréglage ou appareil, préparation, images', () => {
    const [a] = lot('cout').filter((s) => s.profil === 'rtx' && s.manoeuvre === 'palier' && s.position === 'dessus');
    const images = (120 + 120 + 90) / 60;
    assert.equal(duree([]), 0);
    assert.equal(duree([a]), DUREES.rechargement + DUREES.preparation + images);
    assert.equal(duree([a, a]), DUREES.rechargement + 2 * (DUREES.preparation + images));
    const autreCarte = { ...a, carte: 'provence' };
    assert.equal(duree([a, autreCarte]), 2 * (DUREES.rechargement + DUREES.preparation + images));
    const iphone = lot('iphone')[0];
    assert.equal(duree([a, iphone]), 2 * DUREES.rechargement + 2 * DUREES.preparation + images + (60 + 60 + 45) / 30);
});

test('lot rtx : chaque valeur et chaque paire jouable présentes, cartes et caméras à parts égales', () => {
    const r = lot('rtx');
    const c = couverture(r);
    assert.ok(c.complete, JSON.stringify(c));
    // Recompte indépendant des paires manœuvre × position jouables
    let jouables = 0;
    for (const m of VALEURS.manoeuvre) {
        for (const p of VALEURS.position) {
            if (exclusion({ manoeuvre: m, position: p })) continue;
            jouables++;
            assert.ok(r.some((s) => s.manoeuvre === m && s.position === p), `${m} × ${p}`);
        }
    }
    assert.equal(jouables, 62);   // (61 avant la manœuvre palier-virage, jouée seulement dans la couche)
    for (const m of VALEURS.meteo) for (const h of VALEURS.heure) assert.ok(r.some((s) => s.meteo === m && s.heure === h));
    for (const p of VALEURS.prereglage) {
        for (const cam of VALEURS.camera) assert.ok(r.some((s) => s.prereglage === p && s.camera === cam));
    }
    for (const e of VALEURS.evenement) assert.ok(r.some((s) => s.evenement === e), `événement ${e}`);
    for (const [dim, n] of [['carte', 2], ['camera', 3]]) {
        for (const [v, k] of Object.entries(compte(r, dim))) {
            assert.ok(Math.abs(k - r.length / n) <= 0.1 * r.length / n, `${dim} ${v} : ${k} sur ${r.length}`);
        }
    }
    assert.ok(r.every((s) => s.profil === 'rtx' && s.cadence === 60 && s.joueurs === 0));
});

test('couverture : signale la valeur et la paire manquantes, ignore les combinaisons exclues', () => {
    const sansNuit = lot('rtx').filter((s) => s.heure !== 'nuit');
    const c = couverture(sansNuit);
    assert.equal(c.complete, false);
    assert.deepEqual(c.valeurs.heure, ['nuit']);
    assert.equal(c.paires['meteo×heure'].length, VALEURS.meteo.length);
    assert.ok(!c.paires['manoeuvre×position'].some(([m, p]) => m === 'palier' && p === 'alt6km'));
    assert.deepEqual(Object.keys(c.paires), PAIRES.map(([a, b]) => `${a}×${b}`));
});

test('lots intel et iphone : tous les préréglages, positions et météos, F-15 rapide compris', () => {
    for (const nom of ['intel', 'iphone']) {
        const l = lot(nom);
        const c = couverture(l, { dimensions: ['prereglage', 'position', 'meteo', 'heure', 'carte', 'camera', 'manoeuvre'] });
        assert.ok(Object.values(c.valeurs).every((v) => !v.length), `${nom} : ${JSON.stringify(c.valeurs)}`);
        assert.ok(l.some((s) => s.manoeuvre === 'rapide'));
        assert.ok(l.every((s) => s.profil === nom && s.cadence === CADENCES[nom]));
    }
});

test('format du §3.2 : chaque scénario conforme', () => {
    for (const s of tous()) {
        assert.deepEqual(verifier(s), [], s.id);
        assert.ok(Object.isFrozen(s) && Object.isFrozen(s.images) && Object.isFrozen(s.remisesAttendues));
        assert.ok(MANOEUVRES[s.appareil].includes(s.manoeuvre));
        const c = s.cadence;
        assert.deepEqual({ ...s.images }, { stabilisation: 2 * c, mouvement: (MOUVEMENT_PROPRE[s.manoeuvre] ?? 2) * c, fixe: 1.5 * c });
    }
    // verifier relève un écart
    const s = lot('rtx')[0];
    assert.ok(verifier({ ...s, cadence: 25 }).length > 0);
    assert.ok(verifier({ ...s, manoeuvre: 'rapide' }).length > 0);
    assert.ok(verifier({ ...s, joueurs: 2 }).length > 0);
});

test('remises attendues : changement de vue seulement, rien pour météo, couverture, graine, touche P, éclair', () => {
    for (const s of tous()) {
        const cibles = s.remisesAttendues.map((r) => r.cible).sort();
        if (['meteo', 'couverture', 'graine', 'reglage', 'eclair'].includes(s.evenement)) {
            assert.deepEqual(cibles, [], s.id);
        }
        if (s.camera === 'changement') {
            assert.deepEqual(cibles, s.profil === 'iphone' ? ['nuages'] : ['nuages', 'taa'], s.id);
        }
        if (s.camera !== 'changement' && s.evenement === null) assert.deepEqual(cibles, [], s.id);
        if (s.evenement === 'resolution' && s.profil === 'iphone') assert.deepEqual(cibles, [], s.id);
        if (s.evenement === 'prereglage' && s.profil !== 'iphone') assert.deepEqual(cibles, ['nuages', 'taa'], s.id);
    }
});

test('exclusions : chacune avec sa raison, respectées dans tous les lots', () => {
    for (const e of EXCLUSIONS) assert.ok(e.raison.length > 20 && Object.keys(e.si).length >= 2, e.nom);
    assert.ok(exclusion({ appareil: 'c172', manoeuvre: 'palier', position: 'alt12km' }));
    assert.ok(exclusion({ manoeuvre: 'stationnaire', position: 'travers' }));
    assert.ok(exclusion({ manoeuvre: 'palier', position: 'travers' }));
    assert.equal(exclusion({ manoeuvre: 'montee5000', position: 'alt12km' }), null);
    for (const s of tous()) {
        assert.equal(exclusion(s), null, s.id);
        if (s.appareil === 'c172') assert.ok(!['alt6km', 'alt12km'].includes(s.position), s.id);
        if (s.appareil === 'r44') assert.ok(['sous', 'dans', 'flanc', 'dessus'].includes(s.position), s.id);
        if (s.position === 'travers') assert.ok(['montee', 'descente', 'montee5000', 'pique25'].includes(s.manoeuvre), s.id);
        if (s.evenement === 'eclair') assert.equal(s.meteo, 'tempete', s.id);
        if (s.evenement) assert.notEqual(s.camera, 'changement', s.id);
    }
});

test('famille multijoueur : avions distants seulement là', () => {
    const mj = lot('multijoueur');
    assert.ok(mj.every((s) => s.joueurs === JOUEURS_MULTI && JOUEURS_MULTI > 0));
    for (const s of tous()) assert.equal(s.joueurs > 0, s.lots.includes('multijoueur'), s.id);
    // Cause 9 : avions distants derrière un nuage, plus une traversée solo
    const c9 = lot('cause-9');
    assert.ok(c9.some((s) => s.joueurs > 0) && c9.some((s) => s.joueurs === 0));
});

test('lots e2e, repetabilite, cout et cause-1 à cause-13 présents et ciblés', () => {
    const e2e = lot('e2e');
    assert.ok(e2e.some((s) => s.appareil === 'f15' && s.manoeuvre === 'montee5000' && s.position === 'travers'));
    assert.ok(e2e.some((s) => s.appareil === 'c172' && s.position === 'flanc'));
    assert.ok(e2e.some((s) => s.profil === 'iphone'));
    assert.ok(e2e.some((s) => s.evenement === 'meteo'));
    assert.ok(e2e.some((s) => s.heure === 'coucher'));
    assert.equal(LOTS.repetabilite.passages, 3);
    const cout = lot('cout');
    for (const p of VALEURS.profil) assert.ok(cout.some((s) => s.profil === p), `coût ${p}`);
    assert.ok(cout.some((s) => s.manoeuvre === 'rapide') && cout.some((s) => s.appareil === 'c172' && s.position === 'dans'));
    for (let n = 1; n <= 13; n++) {
        const l = lot(`cause-${n}`);
        assert.ok(l.length >= 3 && l.length <= 6, `cause-${n}`);
        assert.equal(LOTS[`cause-${n}`].dossier, `causes/cause-${String(n).padStart(2, '0')}`);
    }
    // Événements de chaque cause qui en a besoin
    const ev = (n) => lot(`cause-${n}`).map((s) => s.evenement);
    assert.ok(['meteo', 'couverture', 'graine'].every((e) => ev(7).includes(e)));
    assert.ok(ev(10).includes('prereglage') && ev(11).includes('eclair') && ev(12).includes('resolution'));
    assert.ok(ev(2).includes('reglage'));
    assert.ok(lot('cause-12').every((s) => s.profil === 'iphone'));
    assert.ok(lot('cause-13').every((s) => s.carte === 'provence'));
    // Toute valeur d'événement est jouée quelque part
    for (const e of VALEURS.evenement) assert.ok(tous().some((s) => s.evenement === e), `événement ${e}`);
});

test('lot halo : 4 scénarios C172 palier puis virage dans la couche, vue extérieure, aussi dans les lots de leur profil', () => {
    const h = lot('halo');
    assert.deepEqual(h.map((s) => s.id).sort(), [
        'halo-001-rtx-c172-palier-virage-dans-jour100-midi-campagne-ultra-ext',
        'halo-002-rtx-c172-palier-virage-dans-jour100-midi-campagne-haut-ext',
        'halo-003-intel-c172-palier-virage-dans-jour100-midi-campagne-ultra-ext',
        'halo-004-iphone-c172-palier-virage-dans-jour100-midi-campagne-ultra-ext',
    ]);
    for (const s of h) {
        assert.ok(s.lots.includes(s.profil) && lot(s.profil).includes(s), s.id);
        assert.equal(s.images.mouvement, 4 * s.cadence);
        assert.ok(avecSilhouette(s));
    }
    assert.equal(LOTS.halo.dossier, 'causes/halo');
    // Les lots construits ne choisissent jamais une manœuvre écrite ; ailleurs, pas de silhouette relevée
    for (const s of tous()) {
        if (MANOEUVRES_ECRITES.includes(s.manoeuvre)) assert.ok(s.lots.includes('halo'), s.id);
        else assert.equal(avecSilhouette(s), false, s.id);
    }
    assert.ok(exclusion({ manoeuvre: 'palier-virage', position: 'flanc' }));
    assert.equal(exclusion({ manoeuvre: 'palier-virage', position: 'dans' }), null);
});
