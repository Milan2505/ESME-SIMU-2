// US-155, relecture du 19/12/2026 : contexte WebGL perdu puis rendu pendant la relecture asynchrone d'une cible des nuages
// (js/Diagnostic.js readTargetAsync) : le tampon de lecture et la barrière sont des objets de l'ancien contexte ; aucun
// appel ne doit plus les toucher (deleteBuffer, deleteSync, clientWaitSync, getBufferSubData : INVALID_OPERATION
// « object does not belong to this context », que le diagnostic relève toutes les 5 s comme erreur WebGL). Relecture
// abandonnée avec une erreur (rangée dans cloudsError de l'instantané). Contexte WebGL simulé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UnsignedByteType } from 'three';
import { readTargetAsync } from '../js/Diagnostic.js';

// Contexte simulé : chaque objet porte la génération du contexte qui l'a créé ; foreign : appels sur un objet d'une autre
function fakeRenderer() {
    const canvas = new EventTarget();
    const gl = {
        PIXEL_PACK_BUFFER: 1, STREAM_READ: 2, RGBA: 3, HALF_FLOAT: 4, UNSIGNED_BYTE: 5, FRAMEBUFFER: 6, SYNC_GPU_COMMANDS_COMPLETE: 7,
        WAIT_FAILED: 10, TIMEOUT_EXPIRED: 11, CONDITION_SATISFIED: 12,
        gen: 1, lost: false, signaled: false, foreign: [], deleted: [],
        check(name, object) { if (object && object.gen !== gl.gen) gl.foreign.push(name); return object?.gen === gl.gen; },
        isContextLost: () => gl.lost,
        createBuffer: () => ({ gen: gl.gen }),
        bindBuffer: (target, buffer) => gl.check('bindBuffer', buffer),
        bufferData() {}, readPixels() {}, flush() {},
        syncs: 0,
        fenceSync: () => { gl.syncs++; return { gen: gl.gen }; },
        clientWaitSync: (sync) => (gl.check('clientWaitSync', sync) ? (gl.signaled ? gl.CONDITION_SATISFIED : gl.TIMEOUT_EXPIRED) : gl.WAIT_FAILED),
        getBufferSubData() {},
        deleteBuffer: (buffer) => { gl.check('deleteBuffer', buffer); gl.deleted.push('buffer'); },
        deleteSync: (sync) => { gl.check('deleteSync', sync); gl.deleted.push('sync'); },
        lose() { gl.lost = true; canvas.dispatchEvent(new Event('webglcontextlost')); },
        restore() { gl.lost = false; gl.gen++; canvas.dispatchEvent(new Event('webglcontextrestored')); },
    };
    const renderer = {
        domElement: canvas, getContext: () => gl, extensions: { has: () => true }, getRenderTarget: () => null,
        properties: { get: () => ({ __webglFramebuffer: {} }) }, state: { bindFramebuffer() {} },
    };
    return { renderer, gl };
}
const target = { width: 64, height: 64, texture: { type: UnsignedByteType } };
const clock = { run: (name, fn) => fn() };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('relecture normale : pixels rendus, tampon et barrière libérés', async () => {
    const { renderer, gl } = fakeRenderer();
    gl.signaled = true;
    const read = await readTargetAsync(renderer, target, clock);
    assert.equal(read.w, 64);
    // (tampon, barrière de la copie et barrières du repos de la carte graphique avant chaque morceau)
    assert.equal(gl.deleted.filter((d) => d === 'buffer').length, 1);
    assert.equal(gl.deleted.filter((d) => d === 'sync').length, gl.syncs);
    assert.deepEqual(gl.foreign, []);
});

test('perdu puis rendu pendant l\'attente de la barrière : abandon, aucun appel sur les objets de l\'ancien contexte', async () => {
    const { renderer, gl } = fakeRenderer();
    const read = readTargetAsync(renderer, target, clock);
    read.catch(() => {});
    await sleep(15);
    gl.lose();
    gl.restore();
    gl.signaled = true;
    const error = await read.then(() => null, (e) => e);
    assert.deepEqual(gl.foreign, [], 'appels sur les objets de l\'ancien contexte');
    assert.match(String(error?.message), /contexte perdu/);
    assert.deepEqual(gl.deleted, [], 'objets de l\'ancien contexte : rien à libérer (partis avec lui)');
});

test('perdu puis rendu entre deux morceaux de pixels : abandon, aucun appel sur les objets de l\'ancien contexte', async () => {
    const { renderer, gl } = fakeRenderer();
    const big = { width: 1024, height: 1024, texture: { type: UnsignedByteType } };   // (4 Mo : plusieurs morceaux)
    let calls = 0;
    gl.signaled = true;
    gl.getBufferSubData = () => { if (++calls === 1) { gl.lose(); gl.restore(); } };
    const error = await readTargetAsync(renderer, big, clock).then(() => null, (e) => e);
    assert.deepEqual(gl.foreign, [], 'appels sur les objets de l\'ancien contexte');
    assert.equal(calls, 1);
    assert.match(String(error?.message), /contexte perdu/);
});
