// Dalles du relief (js/Terrain.js) : travail borné dans chaque image du vol, y compris quand la finesse du sol change
// (préréglage baissé par la qualité automatique). Relevé F9 du 10/12/2026 : « relief, aérodromes, décor » ~40 ms toutes
// les 5 à 7 s pendant la première minute de vol (trois dalles construites dans la même image)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';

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
