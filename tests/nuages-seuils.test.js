// Seuils du banc « nuages zéro défaut » (tools/nuages/seuils.mjs, docs/nuages-zero-defaut.md §3.6) : le seul fichier
// de seuils couvre exactement la liste des métriques, chaque seuil est justifié, et `juger` applique les règles du
// dossier (coût relatif à la série « avant », i/s du F-15 rapide sur iPhone, métriques sans objet ignorées, portée).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METRIQUES, SAUTE_COMPTEE } from '../tools/nuages/metriques.mjs';
import { SEUILS, juger, limite, verifierPlanchers } from '../tools/nuages/seuils.mjs';

const C172 = { appareil: 'c172', manoeuvre: 'montee', position: 'flanc', profil: 'rtx', cadence: 60 };
const F15_IPHONE = { appareil: 'f15', manoeuvre: 'rapide', position: 'dessus', profil: 'iphone', cadence: 30 };
// Valeurs sous tous les seuils absolus
const SAINES = {
    scintillementFixe: 0.1, scintillementFixeP99: 0.3, scintillementMouvement: 0.2, scintillementMouvementP99: 0.5, grain: 0.5, grainFige: 0.5,
    bandes: 0.01, lignesH: 0, lignesV: 0.2, sautes: 0.1, sautesNombre: 0, trainees: 0.2, traineesImages: 1, clignotementLointain: 0,
    monteeIrregularite: 0.05, pompage: 0.01, remisesInattendues: 0, gpuNuages: 1.2, gpuImage: 2.4, ips: 60,
};

test('les seuils couvrent exactement les métriques, chacun avec une limite, son unité et sa justification', () => {
    assert.deepEqual(Object.keys(SEUILS).sort(), Object.keys(METRIQUES).sort());
    for (const [nom, s] of Object.entries(SEUILS)) {
        const formes = ['max', 'min', 'relatif'].filter((f) => s[f] !== undefined);
        assert.equal(formes.length, 1, `${nom} : une seule limite (max, min ou relatif)`);
        assert.equal(s.unite, METRIQUES[nom].unite, `${nom} : même unité que la métrique`);
        assert.ok(typeof s.justification === 'string' && s.justification.length >= 80, `${nom} : justification en clair`);
        // Plancher mesuré par le lot de répétabilité (§3.9), jamais deviné ; coût relatif : bruit du rapport mesuré par
        // le lot `cout` (part) ; i/s (seuil absolu, pas de rapport) : null
        if (s.min !== undefined) assert.equal(s.plancher, null, `${nom} : pas de plancher pour un seuil minimal`);
        else assert.ok(typeof s.plancher === 'number' && s.plancher >= 0 && s.plancher < 1, `${nom} : plancher mesuré`);
        // Le sens de la limite suit celui de la métrique
        assert.equal(METRIQUES[nom].sens === 'haut', formes[0] === 'min', `${nom} : sens de la limite`);
        if (s.portee !== undefined) assert.equal(typeof s.portee, 'function', nom);
        if (s.max !== undefined) assert.ok(s.max >= 0, nom);
    }
    assert.ok(Object.isFrozen(SEUILS));
});

test('règles du dossier : coût à + 10 % de la série « avant », 30 i/s pour le F-15 rapide sur iPhone, aucune remise ni saute', () => {
    assert.deepEqual(SEUILS.gpuNuages.relatif, { serie: 'avant', facteur: 1.10 });
    assert.deepEqual(SEUILS.gpuImage.relatif, { serie: 'avant', facteur: 1.10 });
    assert.equal(SEUILS.ips.min, 30);
    assert.equal(SEUILS.remisesInattendues.max, 0);
    assert.equal(SEUILS.sautesNombre.max, 0);
    // Une saute se compte au seuil des sautes : les deux fichiers disent le même nombre
    assert.equal(SEUILS.sautes.max, SAUTE_COMPTEE);
    // Les centiles tolèrent plus que les moyennes, le mouvement plus que la caméra fixe
    assert.ok(SEUILS.scintillementFixeP99.max > SEUILS.scintillementFixe.max);
    assert.ok(SEUILS.scintillementMouvementP99.max > SEUILS.scintillementMouvement.max);
    assert.ok(SEUILS.scintillementMouvement.max >= SEUILS.scintillementFixe.max);
    // Ce qui n'a pas été relu dans une source le dit
    for (const nom of ['scintillementFixeP99', 'scintillementMouvement', 'grain', 'lignesH', 'pompage', 'clignotementLointain']) assert.match(SEUILS[nom].justification, /non relu/, nom);
});

test('juger : tout sous les seuils, un dépassement nommé avec sa valeur et sa limite', () => {
    const sain = juger(SAINES, C172);
    assert.equal(sain.ok, true);
    assert.deepEqual(sain.depassements, []);
    const v = juger({ ...SAINES, grain: 2.2, bandes: 0.3 }, C172);
    assert.equal(v.ok, false);
    assert.deepEqual(v.depassements.map((d) => [d.nom, d.valeur, d.limite]), [['grain', 2.2, 1.5], ['bandes', 0.3, 0.05]]);
    // À la limite exacte : pas un dépassement
    assert.equal(juger({ ...SAINES, grain: SEUILS.grain.max, remisesInattendues: 0 }, C172).ok, true);
    assert.equal(juger({ ...SAINES, remisesInattendues: 1 }, C172).ok, false);
});

test('juger : une métrique sans objet (null, absente, non finie) est ignorée', () => {
    const v = juger({ ...SAINES, grain: null, bandes: undefined, lignesH: NaN, scintillementFixe: null }, C172);
    assert.equal(v.ok, true);
    assert.equal(juger({}, C172).ok, true);
    assert.equal(juger(null, C172).ok, true);
});

test('juger : coût relatif à la série « avant » du même scénario', () => {
    const avant = { gpuNuages: 1.0, gpuImage: 2.4 };
    assert.equal(juger({ ...SAINES, gpuNuages: 1.09 }, C172, avant).ok, true);
    const v = juger({ ...SAINES, gpuNuages: 1.12, gpuImage: 2.7 }, C172, avant);
    assert.deepEqual(v.depassements.map((d) => d.nom), ['gpuNuages', 'gpuImage']);
    assert.ok(Math.abs(v.depassements[0].limite - 1.1) < 1e-12 && Math.abs(v.depassements[1].limite - 2.64) < 1e-12);
    // La référence peut être l'entrée de metriques.json ({ valeurs }) comme les valeurs seules
    assert.equal(juger({ ...SAINES, gpuNuages: 1.12 }, C172, { valeurs: avant, verdict: { ok: true } }).ok, false);
    // Sans référence (série « avant » elle-même, scénario absent, coût non mesuré avant) : non jugé, dit, sans échec
    for (const reference of [null, {}, { valeurs: { gpuNuages: null } }]) {
        const sans = juger({ ...SAINES, gpuNuages: 50 }, C172, reference);
        assert.equal(sans.ok, true);
        assert.ok(sans.nonJuges.some((n) => n.nom === 'gpuNuages' && /avant/.test(n.raison)));
    }
});

test('juger : les i/s ne se jugent que pour le F-15 rapide en profil iPhone', () => {
    assert.equal(juger({ ...SAINES, ips: 24 }, F15_IPHONE).ok, false);
    assert.deepEqual(juger({ ...SAINES, ips: 24 }, F15_IPHONE).depassements.map((d) => [d.nom, d.limite]), [['ips', 30]]);
    assert.equal(juger({ ...SAINES, ips: 30 }, F15_IPHONE).ok, true);
    for (const autre of [{ ...F15_IPHONE, profil: 'intel' }, { ...F15_IPHONE, manoeuvre: 'montee5000' }, C172]) {
        const v = juger({ ...SAINES, ips: 24 }, autre);
        assert.equal(v.ok, true);
        assert.ok(v.nonJuges.some((n) => n.nom === 'ips' && /portée/.test(n.raison)));
    }
});

test('juger : l\'irrégularité de la montée ne vaut que pour les montées et les descentes', () => {
    for (const manoeuvre of ['montee', 'montee5000', 'descente', 'pique25']) assert.equal(juger({ ...SAINES, monteeIrregularite: 1 }, { ...C172, manoeuvre }).ok, false, manoeuvre);
    for (const manoeuvre of ['palier', 'virage30', 'virage45', 'rapide', 'virage-serre', 'stationnaire']) assert.equal(juger({ ...SAINES, monteeIrregularite: 1 }, { ...C172, manoeuvre }).ok, true, manoeuvre);
});

test('limite : valeur et sens pour un scénario, null hors portée ou sans référence', () => {
    assert.deepEqual(limite('grain', C172), { limite: 1.5, sens: 'max' });
    assert.deepEqual(limite('ips', F15_IPHONE), { limite: 30, sens: 'min' });
    assert.equal(limite('ips', C172), null);
    assert.equal(limite('gpuNuages', C172), null);
    assert.deepEqual(limite('gpuImage', C172, { gpuImage: 2 }), { limite: 2.2, sens: 'max' });
    assert.equal(limite('inconnue', C172), null);
});

test('planchers : un seuil à moins de 3 fois son plancher est signalé ; trois métriques à revoir au 04/12/2026', () => {
    // État mesuré (dossier §3.9) : `lignesH` (bord du masque sous la nappe) et `trainees` (deux états stables de la
    // montée à travers) sont sous 3 fois leur plancher, bruit non résorbé, seuils intacts. La liste est écrite ici pour
    // qu'une troisième métrique bruyante, ou un seuil déplacé, fasse échouer le test ; elle se vide quand le bruit
    // est corrigé, jamais en relevant un seuil.
    // `gpuImage` : bruit du rapport de 8,2 % sur la RTX (attentes de la carte comptées dans le temps de l'image), marge
    // de 10 % ; `gpuNuages` (2,2 %) reste jugeable
    assert.deepEqual(verifierPlanchers(), [{ nom: 'lignesH', max: 0.7, plancher: 0.31 }, { nom: 'trainees', max: 1, plancher: 0.36 },
        { nom: 'gpuImage', marge: 0.1, plancher: 0.082 }]);
    assert.equal(SEUILS.gpuNuages.plancher, 0.022);
    assert.ok(SEUILS.gpuNuages.relatif.facteur - 1 >= 3 * SEUILS.gpuNuages.plancher);
    assert.equal(SEUILS.lignesH.max, 0.7);
    assert.equal(SEUILS.trainees.max, 1);
    // Toutes les autres : au moins 6 fois au-dessus de leur plancher (la plus proche : sautes, 1 contre 0,15)
    for (const [nom, s] of Object.entries(SEUILS)) {
        if (['lignesH', 'trainees'].includes(nom) || s.max === undefined || !s.plancher) continue;
        assert.ok(s.max >= 6 * s.plancher, `${nom} : seuil ${s.max}, plancher ${s.plancher}`);
    }
    const essai = { a: { max: 1, plancher: 0.3 }, b: { max: 1, plancher: 0.4 }, c: { min: 30, plancher: 2 }, d: { max: 0, plancher: null },
        e: { relatif: { serie: 'avant', facteur: 1.1 }, plancher: 0.03 }, f: { relatif: { serie: 'avant', facteur: 1.1 }, plancher: 0.034 } };
    assert.deepEqual(verifierPlanchers(essai), [{ nom: 'b', max: 1, plancher: 0.4 }, { nom: 'f', marge: 0.1, plancher: 0.034 }]);
});
