// Dalles du relief (js/Terrain.js) : travail borné dans chaque image du vol, y compris quand la finesse du sol change
// (préréglage baissé par la qualité automatique). Relevé F9 du 10/12/2026 : « relief, aérodromes, décor » ~40 ms toutes
// les 5 à 7 s pendant la première minute de vol (trois dalles construites dans la même image)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Vector3 } from 'three';

globalThis.document ??= { hidden: false, baseURI: 'http://localhost/', createElement: () => ({ getContext: () => ({}), style: {} }), addEventListener() {} };
const { Terrain } = await import('../js/Terrain.js');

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
