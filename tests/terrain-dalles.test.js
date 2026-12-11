// Dalles du relief (js/Terrain.js) : travail borné dans chaque image du vol, y compris quand la finesse du sol change
// (préréglage baissé par la qualité automatique). Relevé F9 du 10/12/2026 : « relief, aérodromes, décor » ~40 ms toutes
// les 5 à 7 s pendant la première minute de vol (trois dalles construites dans la même image)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';

globalThis.document ??= { hidden: false, baseURI: 'http://localhost/', createElement: () => ({ getContext: () => ({}), style: {} }), addEventListener() {} };
const { Terrain } = await import('../js/Terrain.js');
const { ReliefGrid, CoverGrid, ProvenceGround, COVER_LOOK } = await import('../js/Provence.js');

const DETAIL_ULTRA = 512, DETAIL_HAUT = 384;   // réglage « Détail du sol » (segments pour 6000 m)
const RANGE = 6000;

// Relief de la carte Campagne réduit à ce que lisent les dalles ; chaque dalle construite est notée (segments)
function bench() {
    const original = Terrain.prototype._createMaterial;
    Terrain.prototype._createMaterial = () => ({});
    let t;
    try {
        t = new Terrain({ capabilities: { getMaxAnisotropy: () => 4 } },
            { lakes: [{ x: 900, z: -1500, radius: 260 }], flatten: (x, z) => Math.min(1, Math.hypot(x, z) / 1500) });
    } finally {
        Terrain.prototype._createMaterial = original;
    }
    t._kick = () => {};   // (pas de construction hors de l'image ici : voir les tests du lot 8, plus bas)
    const built = [];   // segments des dalles construites dans l'image en cours
    const create = t._createTile.bind(t);
    t._createTile = (tile, n) => {
        built.push(n);
        const geometry = create(tile, n);
        geometry.addEventListener('dispose', () => { geometry.userData.disposed = true; });
        return geometry;
    };
    const full = () => t._fullSegments;
    // Travail d'une image, en dalles de pleine finesse (une dalle de n segments : (n / pleine finesse)² )
    const frame = (viewer, perFrame) => {
        built.length = 0;
        t.update(viewer, RANGE, false, perFrame);
        return built.reduce((sum, n) => sum + (n / full()) ** 2, 0);
    };
    const shown = () => t._tiles.filter((tile) => tile.mesh.visible);
    return { t, built, frame, shown, full };
}

// Départ : finesse réglée, toutes les dalles en vue du point de départ construites (comme après l'écran de chargement)
function started(detail = DETAIL_ULTRA, viewer = new Vector3(0, 2, 0)) {
    const b = bench();
    b.t.setDetail(detail);
    b.t.update(viewer, RANGE, true);
    for (let i = 0; i < 2000 && b.t._pending; i++) b.t.update(viewer, RANGE, true);
    assert.equal(b.t._pending, false, 'vue de départ complète');
    assert.equal(b.full(), Math.round(detail * 1000 / 6000));
    assert.ok(b.t._tiles.every((tile) => !tile.old), 'aucun maillage d\'avant en attente');
    return b;
}

test('en vol : au plus une dalle de pleine finesse construite par image (avant : trois)', () => {
    const { frame, t, shown } = started();
    const viewer = new Vector3(0, 2, 0);
    let worst = 0, total = 0, busy = 0;
    // Décollage et montée à 60 kt (31 m/s) pendant 2 min à 60 images par seconde, cap au 040
    for (let i = 0; i < 7200; i++) {
        viewer.x += 31 / 60 * 0.64;
        viewer.z -= 31 / 60 * 0.77;
        viewer.y = 2 + i * 0.03;
        const work = frame(viewer);
        worst = Math.max(worst, work);
        total += work;
        if (work > 0) busy++;
    }
    assert.ok(total > 5, `le vol a bien fait construire des dalles (${total.toFixed(1)})`);
    // (en plus de la dalle du budget : versions les plus grossières des dalles qui entrent dans la vue, 1/64 chacune)
    assert.ok(worst <= 1.1, `travail de l'image la plus chargée : ${worst.toFixed(2)} dalle de pleine finesse`);
    assert.ok(busy > 10);
    // Rien ne reste en attente à la fin, et aucune dalle en vue n'est vide
    for (let i = 0; i < 200 && t._pending; i++) frame(viewer);
    assert.equal(t._pending, false);
    assert.ok(shown().length > 100 && shown().every((tile) => tile.level >= 0 && tile.mesh.geometry.attributes.position));
});

test('vol rapide (F-15 à 600 m/s, 30 images par seconde) : les dalles suivent, la dalle sous l\'avion est à pleine finesse', () => {
    const { frame, t, full } = started();
    const viewer = new Vector3(-9000, 800, 0);
    for (let i = 0; i < 200 && (i === 0 || t._pending); i++) t.update(viewer, RANGE, true);
    let late = 0, frames = 0;
    for (let i = 0; i < 30 * 25; i++) {
        viewer.x += 600 / 30;
        frame(viewer);
        frames++;
        const under = t._tiles.find((tile) => viewer.x >= tile.x0 && viewer.x < tile.x0 + 1000 && viewer.z >= tile.z0 && viewer.z < tile.z0 + 1000);
        const segments = Math.round(Math.sqrt(under.mesh.geometry.attributes.position.count)) - 1;
        if (!under.mesh.visible || under.level !== 0 || segments < full() - 2) late++;
    }
    assert.equal(late, 0, `${late} images sur ${frames} avec la dalle survolée pas encore à pleine finesse`);
});

test('finesse du sol changée en vol : rien de reconstruit d\'un coup, le sol reste affiché, puis tout est à la nouvelle finesse', () => {
    const { t, frame, built, shown, full } = started(DETAIL_ULTRA);
    const viewer = new Vector3(120, 90, -700);
    for (let i = 0; i < 2000 && (i === 0 || t._pending); i++) frame(viewer);
    const before = shown();
    const old = new Map(before.map((tile) => [tile, tile.mesh.geometry]));
    assert.ok(before.length > 100);

    // La qualité automatique passe de « Ultra » à « Haut » (SettingsUi.applySettings -> terrain.setDetail)
    built.length = 0;
    t.setDetail(DETAIL_HAUT);
    assert.equal(built.length, 0, `dalles construites dans l'image du changement : ${built.length}`);
    assert.deepEqual(shown(), before, 'les mêmes dalles restent affichées');
    assert.ok(before.every((tile) => tile.mesh.geometry === old.get(tile) && !tile.mesh.geometry.userData.disposed), 'maillages d\'avant gardés à l\'écran');

    // Images suivantes : au plus une dalle de pleine finesse par image, aucune dalle en vue ne disparaît
    let frames = 0, worst = 0;
    do {
        worst = Math.max(worst, frame(viewer));
        frames++;
        assert.ok(before.every((tile) => tile.mesh.visible && !tile.mesh.geometry.userData.disposed), `image ${frames} : trou dans le sol`);
    } while (t._pending && frames < 2000);
    assert.ok(worst <= 1.1, `travail de l'image la plus chargée : ${worst.toFixed(2)}`);
    assert.ok(frames > 20 && frames < 200, `nouvelle finesse partout en ${frames} images`);
    // Tout est à la nouvelle finesse, les maillages d'avant sont libérés
    assert.equal(full(), Math.round(DETAIL_HAUT * 1000 / 6000));
    for (const tile of before) {
        assert.notEqual(tile.mesh.geometry, old.get(tile));
        assert.equal(old.get(tile).userData.disposed, true, 'maillage d\'avant libéré');
        assert.equal(tile.old, null);
        const segments = Math.round(Math.sqrt(tile.mesh.geometry.attributes.position.count)) - 1;
        assert.ok(segments <= full() + 2);
    }
});

test('finesse changée deux fois de suite, puis dalles sorties de la vue : aucun maillage d\'avant gardé pour rien', () => {
    const { t, frame, shown } = started(DETAIL_ULTRA);
    const viewer = new Vector3(0, 60, 0);
    t.setDetail(DETAIL_HAUT);
    frame(viewer);
    frame(viewer);
    t.setDetail(256);
    assert.ok(shown().length > 100, 'sol toujours affiché');
    const waiting = t._tiles.filter((tile) => tile.old);
    assert.ok(waiting.length > 50);
    // Saut à l'autre bout de la carte : les dalles d'ici sortent de la vue, leurs maillages d'avant sont libérés
    const away = new Vector3(t.bounds.maxX - 500, 60, t.bounds.maxZ - 500);
    for (let i = 0; i < 2000 && (i === 0 || t._pending); i++) frame(away);
    const kept = t._tiles.filter((tile) => tile.old);
    assert.equal(kept.length, 0, `${kept.length} maillages d'avant encore gardés`);
    assert.ok(waiting.every((tile) => tile.mesh.visible || !tile.old));
});

test('saut de caméra : dalles les plus proches faites tout de suite (9 au plus) ; menu : aucune dans l\'image', () => {
    const b = started();
    // Autre aérodrome choisi : la caméra saute de plus de 1500 m
    const viewer = new Vector3(5200, 300, -4100);
    const work = b.frame(viewer);
    // (9 dalles de pleine finesse, plus la version la plus grossière de chaque autre dalle en vue : 1/64 chacune)
    assert.equal(b.built.filter((n) => n === b.full()).length, 9);
    assert.ok(work <= 11.5, `travail de l'image du saut : ${work.toFixed(2)} dalles de pleine finesse`);
    const under = b.t._tiles.find((tile) => viewer.x >= tile.x0 && viewer.x < tile.x0 + 1000 && viewer.z >= tile.z0 && viewer.z < tile.z0 + 1000);
    assert.equal(under.level, 0, 'dalle sous la caméra à pleine finesse dès cette image');
    assert.ok(b.shown().length > 100, 'tout le sol en vue affiché (versions grossières en attendant)');
    // Menu principal (perFrame nul) : le reste est confié à l'arrière-plan, au plus deux versions grossières par image
    let background = 0;
    b.t._buildInBackground = () => { background++; };
    for (let i = 0; i < 30; i++) {
        viewer.x += 20;
        b.frame(viewer, 0);
        assert.ok(b.built.length <= 2 && b.built.every((n) => n <= b.full() >> 3), `image ${i} du menu : ${b.built}`);
    }
    assert.ok(background > 0, 'construction en arrière-plan demandée');
});

// --- Tri en fenêtre (lot 7 de l'optimisation, 11/12/2026) --------------------------------------------------------------
// Avant : update et l'arrière-plan triaient TOUTES les dalles de la carte par distance à chaque revue (676 sur Campagne,
// 3 224 sur Provence). Maintenant : seulement celles de la fenêtre d'indices autour de la caméra. Preuve que rien ne
// change : l'ancien algorithme (copie de js/Terrain.js avant le lot 7) et le nouveau, sur deux reliefs identiques, mêmes
// appels image après image ; à chaque image, mêmes constructions (dalle, segments) dans le même ordre, mêmes affichages,
// mêmes libérations, et même état de chaque dalle (visible, finesse, maillage affiché, maillage d'avant, finesses gardées)
const OLD = { TILE: 1000, LOD_DISTANCES: [1600, 3200, 6000], MIN_SEGMENTS: 4, BUILD_PER_FRAME: 1, BUILD_AT_ONCE: 9 };

// Relief de banc : pas de matière ; chaque dalle construite est une géométrie vide numérotée (l'algorithme ne lit pas son
// contenu) ; journal des constructions, affichages, libérations et demandes d'arrière-plan
class BenchTerrain extends Terrain {
    _createMaterial() { return {}; }
    _log(entry) { (this.journal ??= []).push(entry); }
    _createTile(t, n) {
        const geometry = new BufferGeometry();
        geometry.userData.id = this.serial = (this.serial ?? 0) + 1;
        geometry.addEventListener('dispose', () => this._log(`libérée ${geometry.userData.id}`));
        this._log(`construite ${t.x0},${t.z0} : ${n} segments (${geometry.userData.id})`);
        return geometry;
    }
    _show(t, level) {
        this._log(`affichée ${t.x0},${t.z0} : finesse ${level}`);
        super._show(t, level);
    }
    _buildInBackground() { this._log('arrière-plan demandé'); }
    // (lot 8 : construction pas à pas ramenée à une construction d'un coup, au premier pas ; pas d'arrière-plan en vol)
    _tileSteps(t, n) { return { next: () => ({ done: true, value: this._createTile(t, n) }) }; }
    _kick() {}
}

// Ancien algorithme : update et une tranche de l'arrière-plan, tels qu'avant le lot 7 (tri de toutes les dalles)
class OldTerrain extends BenchTerrain {
    update(viewer, range = this._range, all = false, perFrame = OLD.BUILD_PER_FRAME) {
        const { TILE, LOD_DISTANCES, MIN_SEGMENTS, BUILD_AT_ONCE } = OLD;
        if (!all && !this._pending && this._viewer.distanceToSquared(viewer) < 2500 && Math.abs(range - this._range) < 50) return;
        if (this._viewer.distanceToSquared(viewer) > 1500 * 1500) all = true;
        this._viewer.copy(viewer);
        this._range = range;
        this._pending = false;
        const allowed = all ? BUILD_AT_ONCE : perFrame;
        let budget = allowed;
        let coarse = perFrame === 0 && !all ? 2 : Infinity;
        const order = this._tiles.map((t) => [t, this._distance(t, viewer)]).sort((a, b) => a[1] - b[1]);
        for (const [t, d] of order) {
            const visible = d < range + TILE * 0.75;
            if (!visible && t.old) {
                t.old.dispose();
                t.old = null;
            }
            t.mesh.visible = visible && (t.level >= 0 || !!t.old);
            if (!visible) continue;
            let level = LOD_DISTANCES.findIndex((limit) => d < limit);
            if (level < 0) level = LOD_DISTANCES.length;
            if (level === t.level) continue;
            if (!t.cache.has(level)) {
                const cost = 0.25 ** level;
                if (budget <= 0 || (cost > budget && budget < allowed)) {
                    this._pending = true;
                    if (perFrame === 0 && !all) this._buildInBackground();
                    if (t.level < 0 && !t.old) {
                        let any = [...t.cache.keys()].sort((a, b) => b - a)[0];
                        if (any === undefined && coarse-- <= 0) continue;
                        if (any === undefined) {
                            any = LOD_DISTANCES.length;
                            t.cache.set(any, this._createTile(t, Math.max(MIN_SEGMENTS, this._fullSegments >> any)));
                        }
                        this._show(t, any);
                    }
                    continue;
                }
                budget -= cost;
                t.cache.set(level, this._createTile(t, Math.max(MIN_SEGMENTS, this._fullSegments >> level)));
            }
            this._show(t, level);
        }
    }

    _buildNext() {
        const { TILE, LOD_DISTANCES, MIN_SEGMENTS } = OLD;
        const viewer = this._viewer, range = this._range;
        let next = null;
        for (const [t, d] of this._tiles.map((t) => [t, this._distance(t, viewer)]).sort((a, b) => a[1] - b[1])) {
            if (d >= range + TILE * 0.75) continue;
            let level = LOD_DISTANCES.findIndex((limit) => d < limit);
            if (level < 0) level = LOD_DISTANCES.length;
            if (level !== t.level && !t.cache.has(level)) {
                next = [t, level];
                break;
            }
        }
        if (!next) return false;
        const [t, level] = next;
        t.cache.set(level, this._createTile(t, Math.max(MIN_SEGMENTS, this._fullSegments >> level)));
        this._pending = true;
        return true;
    }
}

// État d'une dalle : visible, finesse, maillage affiché, maillage d'avant, finesses construites, finesses gardées
function tileState(t, state) {
    let cache = 0, keep = 0;
    for (const level of t.cache.keys()) cache |= 1 << level;
    if (t.keep) for (const level of t.keep) keep |= 1 << level;
    state[0] = t.mesh.visible ? 1 : 0;
    state[1] = t.level;
    state[2] = t.mesh.geometry.userData.id ?? 0;
    state[3] = t.old ? t.old.userData.id : 0;
    state[4] = cache;
    state[5] = keep;
    return state;
}

// Les deux reliefs (ancien et nouvel algorithme) menés par les mêmes appels ; après chacun, journaux et états comparés :
// toutes les dalles une fois sur 16 et à la fin, sinon celles qui peuvent avoir changé (à moins de la portée + 2 km de la
// caméra, à cette revue ou à la précédente : plus loin, les deux algorithmes laissent la dalle cachée, sans rien)
function lockstep(options) {
    const pair = [new OldTerrain(fakeRenderer, options), new BenchTerrain(fakeRenderer, options)];
    let steps = 0, builds = 0, reviews = 0, previous = null;
    const sa = new Int32Array(6), sb = new Int32Array(6);
    const compare = (label, k) => {
        tileState(pair[0]._tiles[k], sa);
        tileState(pair[1]._tiles[k], sb);
        const field = sa.findIndex((v, i) => v !== sb[i]);
        if (field >= 0) assert.fail(`${label} : état différent (dalle ${k}, champ ${field} : ancien ${sa[field]}, nouveau ${sb[field]})`);
    };
    const check = (label, full = steps % 16 === 0) => {
        steps++;
        const [a, b] = pair.map((t) => t.journal ?? []);
        builds += a.filter((e) => e.startsWith('construite')).length;
        if (a.length !== b.length || a.some((e, i) => e !== b[i])) {
            const i = a.findIndex((e, k) => e !== b[k]);
            assert.fail(`${label} : journaux différents à l'entrée ${i} (ancien : ${a[i]} ; nouveau : ${b[i]}), ${a.length} contre ${b.length} entrées`);
        }
        assert.equal(pair[0]._pending, pair[1]._pending, `${label} : dalles en attente`);
        const terrain = pair[0], v = terrain._viewer, reach = terrain._range + 2000;
        const box = { x0: v.x - reach, x1: v.x + reach, z0: v.z - reach, z1: v.z + reach };
        const area = previous ? { x0: Math.min(box.x0, previous.x0), x1: Math.max(box.x1, previous.x1),
            z0: Math.min(box.z0, previous.z0), z1: Math.max(box.z1, previous.z1) } : box;
        previous = box;
        terrain._tiles.forEach((t, k) => {
            if (full || (t.x0 + 1000 > area.x0 && t.x0 < area.x1 && t.z0 + 1000 > area.z0 && t.z0 < area.z1)) compare(label, k);
        });
        for (const t of pair) t.journal = [];
    };
    check('construction');
    return {
        pair,
        check,
        update(viewer, range, all, perFrame, label) {
            for (const t of pair) t.update(viewer, range, all, perFrame);
            reviews++;
            check(label);
        },
        buildNext(label) {
            const done = pair.map((t) => t._buildNext());
            assert.equal(done[0], done[1], `${label} : arrière-plan`);
            check(label);
            return done[0];
        },
        setDetail(segments, label) {
            for (const t of pair) t.setDetail(segments);
            check(label, true);
        },
        stats: () => ({ steps, builds, reviews }),
    };
}
const fakeRenderer = { capabilities: { getMaxAnisotropy: () => 4 } };

// Trajectoire commune : départ, menu (survol, arrière-plan), vol lent, finesse et distance de vue changées, saut de
// caméra, vol rapide jusqu'au bord de la carte et au-delà (plus aucune dalle en vue), retour, menu
function flyBothWays(run, { start, other, outside }) {
    const viewer = new Vector3(start.x, 2, start.z);
    run.setDetail(DETAIL_ULTRA, 'finesse Ultra');
    for (let i = 0; i < 400 && (i === 0 || run.pair[0]._pending); i++) run.update(viewer, RANGE, true, undefined, `départ ${i}`);
    // Menu principal : survol autour de l'aérodrome, rien dans l'image, une dalle par tranche d'arrière-plan
    for (let i = 0; i < 240; i++) {
        const a = i / 240 * Math.PI * 2;
        viewer.set(start.x + 900 * Math.cos(a), 150, start.z + 900 * Math.sin(a));
        run.update(viewer, 7000, false, 0, `menu ${i}`);
        if (i % 2 === 0) run.buildNext(`menu, arrière-plan ${i}`);
    }
    for (let i = 0; i < 400 && run.buildNext(`menu, fin de l'arrière-plan ${i}`); i++);
    // Départ, vol à 31 m/s (60 images par seconde), cap au 040 ; finesse baissée par la qualité automatique ; brouillard
    viewer.set(start.x, 2, start.z);
    run.update(viewer, RANGE, true, undefined, 'départ du vol');
    for (let i = 0; i < 1500; i++) {
        viewer.x += 31 / 60 * 0.64 * (i < 600 ? 1 : 8);
        viewer.z -= 31 / 60 * 0.77 * (i < 600 ? 1 : 8);
        viewer.y = 2 + i * 0.3;
        if (i === 300) run.setDetail(DETAIL_HAUT, 'finesse Haut en vol');
        if (i === 700) run.setDetail(256, 'finesse Moyen en vol');
        const range = i < 800 ? RANGE : i < 1100 ? 9000 + i : 4500;
        run.update(viewer, range, false, undefined, `vol lent ${i}`);
    }
    // Saut de caméra (autre aérodrome), puis vol rapide (600 m/s, 30 images par seconde) vers le dehors de la carte
    viewer.set(other.x, 300, other.z);
    run.update(viewer, RANGE, false, undefined, 'saut de caméra');
    const to = new Vector3(outside.x - other.x, 0, outside.z - other.z).normalize();
    let empty = 0;   // (images sans aucune dalle à portée : caméra loin hors de la carte)
    for (let i = 0; i < 3000 && empty < 60; i++) {
        viewer.addScaledVector(to, 600 / 30);
        run.update(viewer, 12000, false, undefined, `vol rapide ${i}`);
        if (!run.pair[1]._inView.length) empty++;
    }
    assert.equal(empty, 60, 'sorti de la carte : plus aucune dalle à portée');
    // Retour d'un coup au-dessus de la carte, finesse remontée, puis le menu
    viewer.set(start.x + 300, 500, start.z - 300);
    run.setDetail(DETAIL_ULTRA, 'finesse Ultra au retour');
    for (let i = 0; i < 300; i++) {
        viewer.x -= 3;
        run.update(viewer, i < 150 ? RANGE : 8000, false, i < 150 ? undefined : 0, `retour ${i}`);
        if (i >= 150) run.buildNext(`retour, arrière-plan ${i}`);
    }
    run.check('fin', true);
}

test('tri en fenêtre : mêmes dalles affichées, mêmes finesses, même ordre de construction que le tri de toutes les dalles (Provence)', () => {
    const run = lockstep({ real: true, flatHeight: 60, bounds: { minX: -26000, maxX: 36000, minZ: -26000, maxZ: 26000 } });
    assert.equal(run.pair[1]._tiles.length, 62 * 52);
    flyBothWays(run, { start: { x: 0, z: 0 }, other: { x: 26000, z: -8000 }, outside: { x: 80000, z: -20000 } });
    const { builds, reviews } = run.stats();
    assert.ok(builds > 1000 && reviews > 3000, `trajectoire assez longue : ${builds} constructions, ${reviews} revues`);
    assert.equal(run.pair[1]._tiles.filter((t) => t.mesh.visible).length, run.pair[0]._tiles.filter((t) => t.mesh.visible).length);
});

test('tri en fenêtre : mêmes dalles affichées, mêmes finesses, même ordre de construction que le tri de toutes les dalles (Campagne)', () => {
    const run = lockstep({ lakes: [{ x: 900, z: -1500, radius: 260 }], flatten: (x, z) => Math.min(1, Math.hypot(x, z) / 1500) });
    assert.equal(run.pair[1]._tiles.length, 26 * 26);
    flyBothWays(run, { start: { x: 0, z: 0 }, other: { x: -5200, z: 4100 }, outside: { x: -40000, z: 25000 } });
    const { builds } = run.stats();
    assert.ok(builds > 500, `${builds} constructions`);
});

// --- Dalle construite par tranches et en avance (lot 8 de l'optimisation, 11/12/2026) -----------------------------------
// Avant : en vol, une dalle de pleine finesse construite d'une traite dans l'image (12 à 14 ms sur secteur, toutes les 3 à
// 20 s) ; au menu, une dalle entière par tranche d'arrière-plan. Maintenant : construction pas à pas (_tileSteps, une
// rangée par pas) hors de l'image, en vol aussi, et finesse anticipée (400 m plus près) ; update la prend toute prête là
// où il l'aurait construite. Preuves que l'image ne change pas :
// 1. géométrie identique à l'octet près (positions, normales, aLakeDepth, aFarm, aCover, aCoverExtra, index, sphère
//    englobante) à celle de l'ancienne construction (copie de js/Terrain.js avant le lot 8), d'une traite ou par
//    tranches entremêlées, en relief procédural et réel ;
// 2. mêmes dalles affichées aux mêmes images, mêmes finesses, que l'ancien algorithme, quel que soit le rythme de
//    l'arrière-plan (machine rapide, lente, irrégulière) ;
// 3. construction abandonnée par setDetail et setReal, index partagé détaché avant toute libération.

// Ancienne construction d'une dalle (et hauteurs qu'elle lit), copiée telle quelle de js/Terrain.js avant le lot 8
const OldTileTerrain = (() => {
    const TILE = 1000;
    const SKIRT = 25;
    const LAKE_DEPTH = 8;
    const REAL_WATER_DEPTH = 4;
    const REAL_FADE_OUT = 5000;
    const REAL_OUT_HEIGHT = 150;
    function smoothstep(edge0, edge1, x) {
        const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
    }
    function softMin(a, b, k) {
        const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (b - a) / k));
        return b + (a - b) * h - k * h * (1 - h);
    }
    return class extends Terrain {
        _createMaterial() { return {}; }
        // Dalle de n × n segments : hauteurs sur une grille élargie d'un rang (normales par différences centrales, sans
        // raccord visible avec la voisine), plus une jupe sur les quatre bords
        _createTile(t, n) {
            const step = TILE / n, side = n + 1;
            const heights = new Float32Array((n + 3) * (n + 3));
            for (let j = -1; j <= n + 1; j++) {
                // (relief réel : la surface de l'eau est dessinée par le sol lui-même, à son niveau ; ailleurs, fond des lacs)
                for (let i = -1; i <= n + 1; i++) {
                    heights[(j + 1) * (n + 3) + (i + 1)] = this.realMode ? this.heightAt(t.x0 + i * step, t.z0 + j * step) : this.groundAt(t.x0 + i * step, t.z0 + j * step);
                }
            }
            const h = (i, j) => heights[(j + 1) * (n + 3) + (i + 1)];
            const vertexCount = side * side + 4 * side;
            const positions = new Float32Array(vertexCount * 3), normals = new Float32Array(vertexCount * 3);
            // Profondeur d'eau au sommet (m, -1 hors des lacs) : fond de lac (sable, reflets) seulement à l'intérieur de la
            // vraie rive. Avant, le shader testait un simple cercle autour du lac : un sol plus bas que l'eau à côté du lac
            // (pente qui descend hors de la cuvette) se couvrait de sable et de reflets, comme une flaque au milieu de l'herbe
            const lakeDepth = new Float32Array(vertexCount);
            // Terres cultivées (0 -> 1) : parcelles de champs (voir le shader) sur les fonds de vallée plats, loin des pistes et
            // des lacs. Calculé ici, une fois par sommet : rien de plus à faire par pixel pour savoir où sont les champs
            const farm = new Float32Array(vertexCount);
            // Relief réel : couleur de l'occupation du sol (rgb, part) et (eau, roche) par sommet (voir Provence.js, COVER_LOOK)
            const cover = this.realMode ? new Float32Array(vertexCount * 4) : null;
            const coverExtra = this.realMode ? new Float32Array(vertexCount * 2) : null;
            const n3 = new Vector3();
            const put = (index, i, j, y) => {
                const x = t.x0 + i * step, z = t.z0 + j * step;
                positions[index * 3] = x;
                positions[index * 3 + 1] = y;
                positions[index * 3 + 2] = z;
                const lake = this.lakes.length ? this.lakeAt(x, z) : null;
                lakeDepth[index] = lake ? lake.level - y : -1;
                n3.set(h(i - 1, j) - h(i + 1, j), 2 * step, h(i, j - 1) - h(i, j + 1)).normalize();
                normals[index * 3] = n3.x;
                normals[index * 3 + 1] = n3.y;
                normals[index * 3 + 2] = n3.z;
                if (cover) {
                    const look = this._look(x, z);
                    cover.set(look.tint, index * 4);
                    cover[index * 4 + 3] = look.amount;
                    const water = this.real ? this.real.cover.waterAt(x, z) : 0;
                    coverExtra[index * 2] = water;
                    coverExtra[index * 2 + 1] = look.rock ?? 0;
                    lakeDepth[index] = -1;
                    farm[index] = (look.farm ?? 0) * (1 - water) * smoothstep(0.55, 0.95, this.flatten(x, z)) * smoothstep(0.93, 0.985, n3.y);
                    return;
                }
                const shore = this.lakes.length && this.lakeAt(x, z, 60);   // (champs arrêtés à 60 m de la rive)
                farm[index] = shore ? 0 : smoothstep(0.55, 0.95, this.flatten(x, z)) * smoothstep(0.955, 0.99, n3.y)
                    * (1 - smoothstep(45, 110, y));
            };
            for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) put(j * side + i, i, j, h(i, j));
            // Jupes : bords nord (j = 0), sud (j = n), ouest (i = 0), est (i = n)
            const skirtBase = side * side;
            const edges = [
                (k) => [k, 0], (k) => [k, n], (k) => [0, k], (k) => [n, k],
            ];
            edges.forEach((edge, e) => {
                for (let k = 0; k <= n; k++) {
                    const [i, j] = edge(k);
                    put(skirtBase + e * side + k, i, j, h(i, j) - SKIRT);
                }
            });
            const indices = [];
            for (let j = 0; j < n; j++) {
                for (let i = 0; i < n; i++) {
                    const a = j * side + i, b = a + 1, c = a + side, d = c + 1;
                    indices.push(a, c, b, b, c, d);
                }
            }
            // Jupe : bande verticale entre le bord et son double abaissé, dessinée des deux côtés
            edges.forEach((edge, e) => {
                for (let k = 0; k < n; k++) {
                    const [i0, j0] = edge(k), [i1, j1] = edge(k + 1);
                    const top0 = j0 * side + i0, top1 = j1 * side + i1;
                    const low0 = skirtBase + e * side + k, low1 = low0 + 1;
                    indices.push(top0, low0, top1, top1, low0, low1, top0, top1, low0, top1, low1, low0);
                }
            });
            const geometry = new BufferGeometry();
            geometry.setAttribute('position', new BufferAttribute(positions, 3));
            geometry.setAttribute('normal', new BufferAttribute(normals, 3));
            geometry.setAttribute('aLakeDepth', new BufferAttribute(lakeDepth, 1));
            geometry.setAttribute('aFarm', new BufferAttribute(farm, 1));
            if (cover) {
                geometry.setAttribute('aCover', new BufferAttribute(cover, 4));
                geometry.setAttribute('aCoverExtra', new BufferAttribute(coverExtra, 2));
            }
            geometry.setIndex(indices);
            let minY = Infinity, maxY = -Infinity;
            for (let k = 1; k < positions.length; k += 3) { minY = Math.min(minY, positions[k]); maxY = Math.max(maxY, positions[k]); }
            geometry.boundingSphere = new Sphere(new Vector3(t.cx, (minY + maxY) / 2, t.cz), Math.hypot(TILE / 2 * Math.SQRT2, (maxY - minY) / 2));
            return geometry;
        }


        // Hauteur de la surface au point (x, z) : sol, ou eau d'un lac. Pour poser les objets et pour les collisions
        heightAt(x, z) {
            if (this.ocean) return this.platformAt(x, z) ?? 0;
            if (this.realMode) {
                // (relief réel : surface de l'eau là où l'eau domine, fond ailleurs : rive en pente douce, sans marche)
                const water = this.real ? this.real.cover.waterAt(x, z) : 0;
                const surface = this._realSurface(x, z);
                // (continue à 0,5 : creux d'au plus 0,5 m au bord, nul aux deux bouts ; avant le 01/12/2026, marche de 2 m sur
                // toutes les rives)
                return surface - REAL_WATER_DEPTH * water * Math.max(0, 1 - 2 * water);
            }
            const lake = this.lakeAt(x, z);
            const ground = this.groundAt(x, z, lake);
            return lake && ground < lake.level ? lake.level : ground;
        }

        // Hauteur du sol (fond des lacs compris) : maillage du terrain
        groundAt(x, z, lake = this.realMode ? null : this.lakeAt(x, z)) {
            if (this.ocean) return this.platformAt(x, z) ?? -this.ocean.depth;
            if (this.realMode) return this.real ? this._realSurface(x, z) - REAL_WATER_DEPTH * this.real.cover.waterAt(x, z) : this.flatHeight;
            const base = this._baseHeight(x, z);
            if (!lake) return base;
            // Cuvette. s : distance à la rive (m, positive dehors). Pente douce de part et d'autre de la ligne d'eau (8 à 10 %) :
            // le maillage (une maille de ~16 m) la suit sans marches ; fond plat à LAKE_DEPTH, berge rejoignant le relief
            const dx = x - lake.x, dz = z - lake.z;
            const radius = lake.radius * this._lakeWobble(lake, Math.atan2(dz, dx));
            const s = Math.hypot(dx, dz) - radius;
            if (s < 0) return lake.level - Math.min(LAKE_DEPTH, 0.3 + -s * 0.2);
            const bank = lake.level + Math.min(s * 0.1, 1.5);
            const dry = Math.max(base, lake.level + 1.5);
            return bank + (dry - bank) * smoothstep(0, 0.35 * radius, s);
        }

        // Relief réel : altitude du sol (surface de l'eau comprise) ; zone aplanie (flatten = 0 : aérodrome) à flatHeight ;
        // hors de l'emprise, le bord rejoint des collines douces (sauf la mer, qui reste à son niveau)
        _realSurface(x, z) {
            if (!this.real) return this.flatHeight;
            const relief = this.real.relief;
            let h = relief.heightAt(x, z);
            const out = relief.outside(x, z);
            if (out > 0 && h > 1) {
                const far = REAL_OUT_HEIGHT + 90 * this.noise.noise(x / 4000, z / 4000, 1.3) + 35 * this.noise.noise(x / 1300, z / 1300, 2.7);
                h += (far - h) * smoothstep(0, REAL_FADE_OUT, out);
            }
            const f = this.flatten(x, z);
            return f < 1 ? this.flatHeight + (h - this.flatHeight) * f : h;
        }

        // Relief sans les lacs
        _baseHeight(x, z) {
            const relief = this.flatten(x, z);
            if (relief <= 0) return 0;
            const r = Math.hypot(x, z);

            // Collines : bruit doux
            let hills = 0, amp = 1, freq = 1 / 250;
            for (let o = 0; o < 3; o++) {
                hills += this.noise.noise(x * freq, z * freq, 0.5) * amp;
                amp *= 0.5; freq *= 2;
            }

            // Montagnes (pas calculées au fond des vallées). Massifs : bruit doux élevé au carré, sommets isolés et vallées
            // ouvertes entre eux ; crêtes et ravines (bruit "en crêtes") seulement sur les hauteurs. Avant, le bruit en
            // crêtes seul donnait un plateau en nid d'abeille, criblé de cuvettes fermées
            const valley = this._clearingFactor(x, z) * smoothstep(this.mountainStart, this.mountainFull, r);
            let mountains = 0;
            if (valley > 0) {
                let massif = 0, total = 0;
                amp = 1; freq = 1 / 1800;
                for (let o = 0; o < 3; o++) {
                    massif += this.noise.noise(x * freq, z * freq, 7.3) * amp;
                    total += amp;
                    amp *= 0.5; freq *= 2;
                }
                massif = smoothstep(-0.5, 0.42, massif / total);   // rarement saturé : pas de sommet plat
                let ridges = 0;
                total = 0;
                amp = 1; freq = 1 / 450;
                for (let o = 0; o < 4; o++) {
                    const ridge = 1 - Math.abs(this.noise.noise(x * freq, z * freq, 3.9));
                    ridges += ridge * ridge * amp;
                    total += amp;
                    amp *= 0.5; freq *= 2;
                }
                ridges /= total;
                // Contreforts : bosses arrondies entre les massifs (pas de fond de vallée parfaitement plat)
                const foothills = Math.max(0, this.noise.noise(x / 380, z / 380, 5.2) + 0.5 * this.noise.noise(x / 170, z / 170, 6.4) + 0.15);
                mountains = Math.pow(massif, 1.6) * (0.55 + 0.9 * ridges * massif) + 0.22 * foothills * (1 - massif);
            }

            // Ondulations : grandes collines arrondies (pentes douces, herbe), effacées aux abords des aérodromes
            const around = this.dips(x, z);
            const rolling = around > 0 ? (this.noise.noise(x / 1300, z / 1300, 2.1) + 0.35 * this.noise.noise(x / 560, z / 560, 4.6) + 0.25)
                * this.rolling * around : 0;
            let height = relief * (hills * this.hillHeight * smoothstep(this.flatRadius, this.flatRadius * 4, r)
                + mountains * this.mountainHeight * valley + rolling);
            if (height < 0) height *= around;
            // Couloirs d'approche : le relief ne dépasse pas le plafond (raccord adouci sur 30 m), sans jamais creuser
            // sous le niveau de la piste (sinon talus le long de la piste et au bout des seuils)
            const cap = this.limit(x, z);
            if (cap === Infinity) return height;
            // Sous le plafond : creux et bosses, plus marqués loin du seuil où le plafond est haut (avant : relief rabattu
            // en un plan incliné parfaitement lisse). Les bosses ne font que creuser : le couloir reste dégagé
            let bumps = 0.5;
            amp = 0.7; freq = 1 / 300;
            for (let o = 0; o < 4; o++) {
                bumps += this.noise.noise(x * freq, z * freq, 8.8 + o) * amp;
                amp *= 0.55; freq *= 2.3;
            }
            const rough = Math.min(60, Math.max(0, cap + 15) * 0.5) * Math.min(1, Math.max(0, bumps));
            return Math.max(softMin(height, cap - rough, 30), Math.min(height, 0));
        }
    };
})();

// Relief réel de banc : grille du relief (niveau 3, pas de 12,5 m) sur 6 km de côté, collines et vallons synthétiques ;
// occupation du sol sur 5 km de côté (classes variées : eau, mer, cultures, vignes, roche...) ; au-delà, bord adouci du
// relief et classe la plus proche
function benchGround() {
    const relief = new ReliefGrid({ extent: { xmin: -3000, ymin: -3000 },
        levels: [{ level: 3, step: 12.5, cols: 2, rows: 2, tileSamples: 240, tiles: [] }] });
    for (let v = 0; v < relief.height; v++) {
        for (let u = 0; u < relief.width; u++) {
            const x = -3000 + u * 12.5, y = -3000 + v * 12.5;
            relief.values[v * relief.width + u] = Math.round(10 * (220 + 180 * Math.sin(x / 700) * Math.cos(y / 530) + 40 * Math.sin((x + 2 * y) / 160)));
        }
    }
    const landCover = { classAtWgs84: (lat, lon) => Math.floor(Math.abs(Math.sin(lat * 3100) * 11 + Math.cos(lon * 2300) * 13)) % COVER_LOOK.length };
    const cover = new CoverGrid(landCover, { step: 25, extent: { minX: -2500, maxX: 2500, minZ: -2500, maxZ: 2500 } });
    return new ProvenceGround(relief, cover, landCover);
}
// Relief procédural de la carte Campagne (lacs, vallée dégagée, couloir d'approche, abords sans creux) et relief réel
// (plateforme aplanie à 107 m autour d'un aérodrome, relief et occupation du sol de banc)
const CAMPAGNE = {
    lakes: [{ x: 900, z: -1500, radius: 260 }, { x: -2200, z: 2600, radius: 180 }],
    flatten: (x, z) => Math.min(1, Math.max(0, (Math.hypot(x, z) - 250) / 1250)),
    clearings: [{ x: 0, z: 0, rx: 1050, rz: 2500 }],
    limit: (x, z) => (Math.abs(z) < 300 && x > 1200 ? 20 + 0.04 * (x - 1200) : Infinity),
    dips: (x, z) => Math.min(1, Math.hypot(x, z) / 450),
};
const REEL = { real: true, flatHeight: 107, coverLooks: COVER_LOOK, bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 },
    flatten: (x, z) => Math.min(1, Math.max(0, (Math.hypot(x - 200, z + 300) - 300) / 500)) };

class PlainTerrain extends Terrain {
    _createMaterial() { return {}; }
    _kick() {}   // (arrière-plan mené par le test : _buildSlice)
}

// Deux géométries identiques à l'octet près : mêmes attributs (type, taille, octets), même index, même sphère englobante
function sameGeometry(a, b, label) {
    assert.deepEqual(Object.keys(b.attributes).sort(), Object.keys(a.attributes).sort(), `${label} : attributs`);
    const bytes = (array) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    for (const name of Object.keys(a.attributes)) {
        const x = a.attributes[name], y = b.attributes[name];
        assert.equal(y.itemSize, x.itemSize, `${label} : ${name}, taille`);
        assert.equal(y.array.constructor, x.array.constructor, `${label} : ${name}, type`);
        assert.ok(bytes(x.array).equals(bytes(y.array)), `${label} : ${name} différent`);
    }
    assert.equal(b.index.array.constructor, a.index.array.constructor, `${label} : type de l'index`);
    assert.ok(bytes(a.index.array).equals(bytes(b.index.array)), `${label} : index différent`);
    for (const k of ['x', 'y', 'z']) assert.ok(Object.is(a.boundingSphere.center[k], b.boundingSphere.center[k]), `${label} : centre ${k}`);
    assert.ok(Object.is(a.boundingSphere.radius, b.boundingSphere.radius), `${label} : rayon`);
}

// Dalles éprouvées : sous les lacs et sur leurs rives, plateforme aplanie et son bord, couloir d'approche, montagnes, bords
// de la carte (relief réel : hors de l'emprise du relief et de l'occupation du sol), plus une sur 23
function sampleTiles(terrain, points) {
    const tiles = new Set(terrain._tiles.filter((t, k) => k % 23 === 0));
    for (const [x, z] of points) {
        const t = terrain._tiles.find((tile) => x >= tile.x0 && x < tile.x0 + 1000 && z >= tile.z0 && z < tile.z0 + 1000);
        if (t) tiles.add(t);
    }
    return [...tiles];
}

function geometryIdentity(options, points, ground) {
    const old = new OldTileTerrain(fakeRenderer, options), neu = new PlainTerrain(fakeRenderer, options);
    if (ground) {
        old.setReal(ground);
        neu.setReal(ground);
    }
    const tiles = sampleTiles(neu, points);
    const jobs = [];   // [dalle, segments, ancienne géométrie, générateur]
    let compared = 0;
    for (const n of [4, 10, 21, 43, 85]) {
        for (const t of tiles) {
            if (n === 85 && t.index % 3 !== 0 && !points.some(([x, z]) => x >= t.x0 && x < t.x0 + 1000 && z >= t.z0 && z < t.z0 + 1000)) continue;
            const before = old._createTile(old._tiles[t.index], n);
            // D'une traite
            sameGeometry(before, neu._createTile(t, n), `dalle ${t.x0},${t.z0}, ${n} segments, d'une traite`);
            jobs.push([t, n, before, neu._tileSteps(t, n)]);
            compared++;
        }
    }
    // Par tranches : toutes les constructions menées ensemble, un pas chacune à tour de rôle (entre deux pas d'une dalle,
    // des pas des autres et des dalles entières : rien de partagé ne change le résultat)
    let left = jobs.length, turn = 0;
    while (left > 0) {
        for (const job of jobs) {
            if (!job[3]) continue;
            const step = job[3].next();
            if (++turn % 97 === 0) neu._createTile(tiles[turn % tiles.length], 10);
            if (!step.done) continue;
            const [t, n, before] = job;
            sameGeometry(before, step.value, `dalle ${t.x0},${t.z0}, ${n} segments, par tranches`);
            assert.equal(step.value.index, neu._tileIndex(n), 'index partagé par finesse');
            job[3] = null;
            left--;
        }
    }
    return compared;
}

test('dalle par tranches : géométrie identique à l\'octet près à l\'ancienne construction (relief procédural, Campagne)', () => {
    const compared = geometryIdentity(CAMPAGNE, [[900, -1500], [1100, -1200], [-2200, 2600], [0, 0], [-300, 200], [1500, 100],
        [3000, 0], [0, 2600], [7000, -6000], [-12500, 12500], [12500, -12500]]);
    assert.ok(compared > 100, `${compared} dalles comparées`);
});

test('dalle par tranches : géométrie identique à l\'octet près à l\'ancienne construction (relief réel, Provence)', () => {
    // (avant l'arrivée du relief : sol plat ; puis relief et occupation du sol de banc)
    assert.ok(geometryIdentity(REEL, [[200, -300], [-300, 300]]) > 20);
    const compared = geometryIdentity(REEL, [[200, -300], [600, -700], [-300, 300], [2600, 2600], [-3500, -3500], [3500, 100],
        [-2600, -100], [100, 2900]], benchGround());
    assert.ok(compared > 30, `${compared} dalles comparées`);
});

// Relief de banc pas à pas : chaque construction fait un pas par tranche de 400 sommets (comme le vrai coût, ~n²), puis
// rend une géométrie vide marquée (dalle, segments). Travail fait pendant update aux images ordinaires du vol (dans
// l'image) compté à part : en sommets (frame), et en pas des dalles de pleine finesse (frameFull : les à-coups de 12 ms)
const keyIds = new Map();
const keyOf = (geometry) => {
    const key = geometry.userData.key;
    if (!keyIds.has(key)) keyIds.set(key, keyIds.size + 1);
    return keyIds.get(key);
};
const stepsOf = (n) => Math.ceil((n + 1) ** 2 / 400);
const marked = (t, n) => {
    const geometry = new BufferGeometry();
    geometry.userData.key = `${t.x0},${t.z0}:${n}`;
    geometry.addEventListener('dispose', () => {
        assert.equal(geometry.index, null, 'index détaché avant la libération');
        geometry.userData.disposed = true;
    });
    return geometry;
};
class AheadTerrain extends Terrain {
    _createMaterial() { return {}; }
    _log(entry) { (this.journal ??= []).push(entry); }
    *_tileSteps(t, n) {
        this.work ??= { frame: 0, frameFull: 0, background: 0 };
        for (let s = stepsOf(n); s > 0; s--) {
            if (this.inUpdate) {
                this.work.frame += (n + 1) ** 2 / stepsOf(n);
                if (n === this._fullSegments) this.work.frameFull++;
            } else {
                this.work.background += (n + 1) ** 2 / stepsOf(n);
            }
            if (s > 1) yield;
        }
        return marked(t, n);
    }
    _show(t, level) {
        this._log(`affichée ${t.x0},${t.z0} : finesse ${level}`);
        super._show(t, level);
    }
    _buildInBackground() { this._log('arrière-plan demandé'); }
    _kick() {}
}
// Ancien algorithme (avant les lots 7 et 8), géométries marquées de même ; travail compté (dans l'image en vol)
class MarkedOldTerrain extends OldTerrain {
    _createTile(t, n) {
        super._createTile(t, n);
        this.work ??= { frame: 0, frameFull: 0, background: 0 };
        if (this.inUpdate) {
            this.work.frame += (n + 1) ** 2;
            if (n === this._fullSegments) this.work.frameFull += stepsOf(n);
        } else {
            this.work.background += (n + 1) ** 2;
        }
        return marked(t, n);
    }
}

// État d'une dalle (géométries désignées par leur marque : dalle, segments) ; maillage affiché ou d'avant jamais libéré
function markedState(t, state) {
    let cache = 0, keep = 0;
    for (const level of t.cache.keys()) cache |= 1 << level;
    if (t.keep) for (const level of t.keep) keep |= 1 << level;
    const shown = t.mesh.geometry.userData.key ? t.mesh.geometry : null;
    // (dalle cachée : son dernier maillage peut être libéré, comme avant)
    assert.ok(!(t.mesh.visible && shown?.userData.disposed) && !t.old?.userData.disposed, 'maillage affiché libéré');
    state[0] = t.mesh.visible ? 1 : 0;
    state[1] = t.level;
    state[2] = shown ? keyOf(shown) : 0;
    state[3] = t.old ? keyOf(t.old) : 0;
    state[4] = cache;
    state[5] = keep;
    return state;
}

// Ancien et nouvel algorithme menés par les mêmes appels ; entre deux images du vol, tranches d'arrière-plan du nouveau
// selon plan(image) (taille de chaque tranche, en pas) ; après chaque appel : mêmes affichages dans le même ordre, mêmes
// demandes d'arrière-plan, mêmes dalles en attente, même état de chaque dalle à portée (toutes une fois sur 16)
function lockstepAhead(options, plan) {
    const pair = [new MarkedOldTerrain(fakeRenderer, options), new AheadTerrain(fakeRenderer, options)];
    let steps = 0, reviews = 0, frame = 0, previous = null, aheadPeak = 0;
    const sa = new Int32Array(6), sb = new Int32Array(6);
    const shownOnly = (journal) => (journal ?? []).filter((e) => e.startsWith('affichée') || e.startsWith('arrière-plan'));
    const check = (label, full = steps % 16 === 0) => {
        steps++;
        const [a, b] = pair.map((t) => shownOnly(t.journal));
        if (a.length !== b.length || a.some((e, i) => e !== b[i])) {
            const i = a.findIndex((e, k) => e !== b[k]);
            assert.fail(`${label} : affichages différents à l'entrée ${i} (ancien : ${a[i]} ; nouveau : ${b[i]}), ${a.length} contre ${b.length}`);
        }
        assert.equal(pair[0]._pending, pair[1]._pending, `${label} : dalles en attente`);
        const v = pair[0]._viewer, reach = pair[0]._range + 2000;
        const box = { x0: v.x - reach, x1: v.x + reach, z0: v.z - reach, z1: v.z + reach };
        const area = previous ? { x0: Math.min(box.x0, previous.x0), x1: Math.max(box.x1, previous.x1),
            z0: Math.min(box.z0, previous.z0), z1: Math.max(box.z1, previous.z1) } : box;
        previous = box;
        pair[0]._tiles.forEach((t, k) => {
            if (!full && !(t.x0 + 1000 > area.x0 && t.x0 < area.x1 && t.z0 + 1000 > area.z0 && t.z0 < area.z1)) return;
            markedState(t, sa);
            markedState(pair[1]._tiles[k], sb);
            const field = sa.findIndex((value, i) => value !== sb[i]);
            if (field >= 0) assert.fail(`${label} : état différent (dalle ${k}, champ ${field} : ancien ${sa[field]}, nouveau ${sb[field]})`);
        });
        aheadPeak = Math.max(aheadPeak, pair[1]._ahead.size);
        for (const t of pair) t.journal = [];
    };
    check('construction');
    return {
        pair,
        check,
        update(viewer, range, all, perFrame, label) {
            // (travail compté dans l'image seulement aux images ordinaires du vol : pas au départ, ni au menu, ni au saut
            // de caméra, où les 9 dalles les plus proches sont faites tout de suite, avant comme maintenant)
            const ordinary = !all && perFrame !== 0 && pair[0]._viewer.distanceToSquared(viewer) <= 1500 * 1500;
            for (const t of pair) {
                t.inUpdate = ordinary;
                t.update(viewer, range, all, perFrame);
                t.inUpdate = false;
            }
            // (en vol seulement : au menu, l'arrière-plan est mené par buildNext, comme avant)
            if (!pair[1]._menu) {
                for (const size of plan(frame++)) {
                    let left = size;
                    if (!pair[1]._buildSlice(() => --left <= 0)) break;
                }
            }
            reviews++;
            check(label);
        },
        buildNext(label) {
            const done = pair.map((t) => t._buildNext());
            assert.equal(done[0], done[1], `${label} : arrière-plan`);
            check(label);
            return done[0];
        },
        setDetail(segments, label) {
            for (const t of pair) t.setDetail(segments);
            check(label, true);
        },
        stats: () => ({ steps, reviews, aheadPeak, old: pair[0].work, neu: pair[1].work }),
    };
}

// Rythmes de l'arrière-plan entre deux images : poste rapide (deux tranches de 12 pas), lent (une tranche de 2 pas une
// image sur trois), irrégulier (0 à 3 tranches de 1 à 9 pas, tirage fixe)
function irregular() {
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    return () => Array.from({ length: Math.floor(next() * 4) }, () => 1 + Math.floor(next() * 9));
}
const PLANS = { rapide: () => [12, 12], lent: (i) => (i % 3 === 0 ? [2] : []), irrégulier: irregular() };

// (Provence : poste rapide seulement, la trajectoire y est longue ; Campagne : les trois rythmes)
for (const [name, plan] of Object.entries(PLANS)) {
    const maps = name === 'rapide' ? 'Provence et Campagne' : 'Campagne';
    test(`construction hors de l'image (poste ${name}) : mêmes dalles affichées aux mêmes images, mêmes finesses (${maps})`, () => {
        const runs = [];
        if (name === 'rapide') {
            runs.push(lockstepAhead({ real: true, flatHeight: 60, bounds: { minX: -26000, maxX: 36000, minZ: -26000, maxZ: 26000 } }, plan));
            flyBothWays(runs[0], { start: { x: 0, z: 0 }, other: { x: 26000, z: -8000 }, outside: { x: 80000, z: -20000 } });
        }
        runs.push(lockstepAhead(CAMPAGNE, plan));
        flyBothWays(runs.at(-1), { start: { x: 0, z: 0 }, other: { x: -5200, z: 4100 }, outside: { x: -40000, z: 25000 } });
        for (const run of runs) {
            const { reviews, aheadPeak, old, neu } = run.stats();
            assert.ok(reviews > 3000);
            assert.ok(aheadPeak <= 8, `${aheadPeak} géométries prêtes d'avance au plus fort (8 au plus)`);
            // Travail dans l'image aux images ordinaires du vol : l'ancien construit tout dans update ; le nouveau, ce que
            // l'arrière-plan n'a pas encore fini. Mesuré le 11/12/2026 (poste rapide) : pas des dalles de pleine finesse,
            // 713 -> 26 (Provence), 703 -> 21 (Campagne) ; sommets, ~600 000 -> ~300 000 (le reste : versions grossières,
            // faites par update dans le même budget qu'avant)
            if (name === 'rapide') {
                assert.ok(neu.frameFull < old.frameFull * 0.1, `dalles de pleine finesse dans l'image : ${neu.frameFull} pas contre ${old.frameFull} avant`);
                assert.ok(neu.frame < old.frame * 0.6, `travail dans l'image : ${Math.round(neu.frame)} sommets contre ${old.frame} avant`);
            }
        }
    });
}

// Vraies dalles : relief sans arrière-plan (comme avant) et relief avec arrière-plan (deux tranches de 20 rangées par
// image), mêmes appels ; à chaque image, mêmes dalles affichées, mêmes finesses, géométries affichées identiques à l'octet
// près. Toute géométrie libérée l'est index détaché (sinon three.js détruirait le tampon partagé par la finesse)
function realLockstep(options, ground, fly) {
    const a = new PlainTerrain(fakeRenderer, options), b = new PlainTerrain(fakeRenderer, options);
    const steps = b._tileSteps.bind(b);
    let disposed = 0;
    b._tileSteps = function* (t, n) {
        const geometry = yield* steps(t, n);
        geometry.addEventListener('dispose', () => {
            assert.equal(geometry.index, null, 'index partagé détaché avant la libération');
            disposed++;
        });
        return geometry;
    };
    if (ground) for (const t of [a, b]) t.setReal(ground);
    const verified = new WeakMap();   // géométrie de a -> géométrie de b déjà comparée
    let frames = 0, compared = 0, background = 0;
    const frame = (viewer, range, label) => {
        for (const t of [a, b]) t.update(viewer, range);
        for (let s = 0; s < 2; s++) {
            let left = 20;
            if (!b._buildSlice(() => --left <= 0)) break;
            background++;
        }
        frames++;
        for (const k of new Set([...a._inView, ...b._inView].map((t) => t.index))) {
            const ta = a._tiles[k], tb = b._tiles[k];
            assert.equal(tb.mesh.visible, ta.mesh.visible, `${label} : dalle ${k} visible`);
            assert.equal(tb.level, ta.level, `${label} : dalle ${k} finesse`);
            if (!ta.mesh.visible || verified.get(ta.mesh.geometry) === tb.mesh.geometry) continue;
            sameGeometry(ta.mesh.geometry, tb.mesh.geometry, `${label} : dalle ${k}`);
            verified.set(ta.mesh.geometry, tb.mesh.geometry);
            compared++;
        }
    };
    const set = (segments) => { for (const t of [a, b]) t.setDetail(segments); };
    fly(frame, set);
    return { frames, compared, background, disposed, b };
}

function flyReal(frame, set) {
    const viewer = new Vector3(0, 2, 0);
    // (b : ses premières dalles faites hors de l'image dès la première revue du vol)
    for (let i = 0; i < 900; i++) {
        viewer.x += i < 300 ? 0.5 : 4;   // (31 m/s, puis 240 m/s à 60 images par seconde)
        viewer.z -= i < 300 ? 0.6 : 5;
        viewer.y = 2 + i;
        if (i === 450) set(192);
        frame(viewer, 4500, `vol ${i}`);
    }
}

test('construction hors de l\'image, vraies dalles : géométries affichées identiques à celles construites dans l\'image (Campagne et Provence)', () => {
    for (const [options, ground] of [[CAMPAGNE, null], [REEL, benchGround()]]) {
        const run = realLockstep({ ...options, segments: 256 }, ground, flyReal);
        assert.ok(run.compared > 40, `${run.compared} géométries comparées`);
        assert.ok(run.background > 100, `${run.background} tranches d'arrière-plan`);
        assert.ok(run.disposed > 0, 'des géométries ont été libérées');
        assert.ok(run.b._ahead.size <= 8);
    }
});

test('setDetail et setReal pendant une construction hors de l\'image : construction abandonnée, géométries d\'avance libérées, rien de périmé remis', () => {
    const t = new PlainTerrain(fakeRenderer, { ...REEL, segments: 256 });
    const viewer = new Vector3(0, 300, 0);
    const advance = () => { for (let i = 0; i < 400 && t._ahead.size < 3; i++) t._buildSlice(() => false); };
    t.update(viewer, 4500);
    viewer.x += 100;
    t.update(viewer, 4500);   // (vol : revue hors du menu)
    assert.equal(t._menu, false);
    const freed = [];
    const watch = () => { for (const tile of t._ahead) tile.ahead.geometry.addEventListener('dispose', (e) => freed.push(e.target)); };

    // Finesse changée en cours de construction
    advance();
    assert.ok(t._ahead.size > 0, 'géométries prêtes d\'avance');
    t._buildSlice(() => true);
    assert.ok(t._job, 'construction en cours');
    watch();
    const before = t._ahead.size;
    t.setDetail(512);
    assert.equal(t._job, null, 'construction abandonnée');
    assert.equal(t._ahead.size, 0);
    assert.equal(freed.length, before, 'géométries d\'avance libérées');
    assert.ok(freed.every((g) => g.index === null));
    t.update(viewer, 4500);
    advance();
    assert.ok(t._ahead.size > 0);
    for (const tile of t._ahead) {
        const { level, geometry } = tile.ahead;
        sameGeometry(t._createTile(tile, Math.max(4, t._fullSegments >> level)), geometry, `après setDetail : dalle ${tile.index}`);
    }

    // Relief réel arrivé en cours de construction (avant lui : sol plat)
    t._buildSlice(() => true);
    assert.ok(t._job);
    freed.length = 0;
    watch();
    const flat = t._ahead.size;
    t.setReal(benchGround());
    assert.equal(t._job, null);
    assert.equal(freed.length, flat);
    t.update(viewer, 4500);
    advance();
    assert.ok(t._ahead.size > 0);
    for (const tile of t._ahead) {
        const { level, geometry } = tile.ahead;
        sameGeometry(t._createTile(tile, Math.max(4, t._fullSegments >> level)), geometry, `après setReal : dalle ${tile.index}`);
    }
});

test('construction hors de l\'image : update prend la géométrie prête ou finit celle en cours, au même budget', () => {
    const t = new PlainTerrain(fakeRenderer, { ...CAMPAGNE, segments: 256 });
    const viewer = new Vector3(0, 300, 0);
    t.update(viewer, 4500);
    // Construction en cours d'une dalle : update qui la veut la finit (même géométrie qu'une construction d'un coup)
    viewer.set(5000, 300, 5000);
    t.update(viewer, 4500);   // (saut : 9 dalles tout de suite, le reste en attente)
    assert.equal(t._pending, true);
    t._buildSlice(() => true);
    const { t: tile, level } = t._job;
    const expected = t._createTile(tile, Math.max(4, t._fullSegments >> level));
    const taken = t._take(tile, level);
    assert.equal(t._job, null, 'construction reprise par update');
    sameGeometry(expected, taken, 'construction finie dans l\'image');
    // Géométrie prête d'avance : prise telle quelle, retirée des géométries d'avance
    for (let i = 0; i < 50 && !t._ahead.size; i++) t._buildSlice(() => false);
    const [ready] = t._ahead;
    const { level: readyLevel, geometry } = ready.ahead;
    assert.equal(t._take(ready, readyLevel), geometry);
    assert.equal(ready.ahead, null);
    assert.ok(!t._ahead.has(ready));
});
