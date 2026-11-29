// Inventaire mémoire (js/MemoryInventory.js) : octets par texel des formats WebGL, piles de mipmaps, tampon d'affichage,
// sons décodés, suivi des allocations d'un contexte WebGL (factice : mêmes appels que three.js), budget iPhone
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MB, bytesPerTexel, storageBytes, drawingBufferBytes, audioBufferBytes, GLMemoryTracker, WeakTally, inventory, IPHONE_BUDGET,
    overBudget, inventoryMB, formatInventory,
} from '../js/MemoryInventory.js';

const RGBA8 = 0x8058, SRGB8_A8 = 0x8C43, RGBA16F = 0x881A, DEPTH24_STENCIL8 = 0x88F0, RGBA = 0x1908, RGB = 0x1907;
const UNSIGNED_BYTE = 0x1401, HALF_FLOAT = 0x140B, FLOAT = 0x1406, COMPRESSED_RGBA_ASTC_4x4 = 0x93B0, ETC2_RGB8 = 0x9274;
const TEXTURE_2D = 0x0DE1, TEXTURE_CUBE_MAP = 0x8513, CUBE_POS_X = 0x8515, ARRAY_BUFFER = 0x8892, TEXTURE0 = 0x84C0;

test('octets par texel : formats dimensionnés, RGB rangé en RGBA, types des formats non dimensionnés, compressés', () => {
    assert.equal(bytesPerTexel(RGBA8), 4);
    assert.equal(bytesPerTexel(SRGB8_A8), 4);
    assert.equal(bytesPerTexel(RGBA16F), 8);
    assert.equal(bytesPerTexel(DEPTH24_STENCIL8), 4);
    assert.equal(bytesPerTexel(RGBA, RGBA, UNSIGNED_BYTE), 4);
    assert.equal(bytesPerTexel(RGB, RGB, UNSIGNED_BYTE), 4, 'RGB 8 bits : rangé en RGBA par le GPU');
    assert.equal(bytesPerTexel(RGBA, RGBA, HALF_FLOAT), 8);
    assert.equal(bytesPerTexel(RGBA, RGBA, FLOAT), 16);
    assert.equal(bytesPerTexel(COMPRESSED_RGBA_ASTC_4x4), 1, 'ASTC 4x4 : 16 octets par bloc de 16 texels');
    assert.equal(bytesPerTexel(ETC2_RGB8), 0.5);
});

test('pile de mipmaps : 4/3 de la taille de base, cubemap x 6', () => {
    const levels = Math.log2(2048) + 1;
    const bytes = storageBytes(levels, 2048, 2048, 1, 4);
    assert.ok(Math.abs(bytes / (2048 * 2048 * 4) - 4 / 3) < 1e-3, `${bytes}`);
    assert.equal(storageBytes(1, 512, 512, 1, 8, 6), 512 * 512 * 8 * 6, 'cube du ciel 512 en RGBA16F : 12 Mo');
    assert.equal(storageBytes(1, 512, 512, 1, 8, 6) / MB, 12);
});

test("tampon d'affichage : couleur + profondeur + copie présentée ; MSAA multiplie couleur et profondeur", () => {
    const w = 585, h = 996, px = w * h;
    assert.equal(drawingBufferBytes({ width: w, height: h, antialias: false, depth: true }), px * 12);
    assert.equal(drawingBufferBytes({ width: w, height: h, antialias: true, depth: true, samples: 4 }), px * (16 + 16 + 4 + 4));
});

test('son décodé : longueur x canaux x 4 octets (flottants de 32 bits)', () => {
    assert.equal(audioBufferBytes({ length: 45 * 48000, numberOfChannels: 1 }), 8_640_000);
    assert.equal(audioBufferBytes({ length: 45 * 24000, numberOfChannels: 1 }), 4_320_000, '24 kHz : moitié moins');
});

// Contexte WebGL factice : rien que les fonctions que GLMemoryTracker enveloppe (comme les appelle three.js)
function fakeGL() {
    const gl = { calls: 0 };
    for (const name of ['activeTexture', 'bindTexture', 'deleteTexture', 'texStorage2D', 'texImage2D', 'generateMipmap',
        'framebufferTexture2D', 'bindBuffer', 'deleteBuffer', 'bufferData', 'bindRenderbuffer', 'deleteRenderbuffer',
        'renderbufferStorage', 'renderbufferStorageMultisample', 'compressedTexImage2D']) gl[name] = function () { this.calls++; return name; };
    return gl;
}

test('suivi WebGL : textures, mipmaps, cubemap, render targets, tampons, renderbuffers, suppressions', () => {
    const gl = fakeGL();
    const tracker = new GLMemoryTracker(gl);
    const t1 = {}, t2 = {}, sky = {}, rt = {}, buf = {}, rb = {}, astc = {};
    // Texture 1024² avec pile de mipmaps (texStorage2D, 11 niveaux)
    gl.activeTexture(TEXTURE0 + 3);
    gl.bindTexture(TEXTURE_2D, t1);
    assert.equal(gl.texStorage2D(TEXTURE_2D, 11, SRGB8_A8, 1024, 1024), 'texStorage2D', "l'appel d'origine est fait");
    // Image (texImage2D à 6 arguments : taille lue sur la source) puis generateMipmap
    gl.bindTexture(TEXTURE_2D, t2);
    gl.texImage2D(TEXTURE_2D, 0, RGBA, RGBA, UNSIGNED_BYTE, { width: 512, height: 256 });
    gl.generateMipmap(TEXTURE_2D);
    // Cube du ciel : 6 faces en demi-flottants
    gl.bindTexture(TEXTURE_CUBE_MAP, sky);
    for (let f = 0; f < 6; f++) gl.texImage2D(CUBE_POS_X + f, 0, RGBA16F, 256, 256, 0, RGBA, HALF_FLOAT, null);
    // Texture de rendu (attachée à un framebuffer)
    gl.bindTexture(TEXTURE_2D, rt);
    gl.texStorage2D(TEXTURE_2D, 1, RGBA16F, 600, 1000);
    gl.framebufferTexture2D(0x8D40, 0x8CE0, TEXTURE_2D, rt, 0);
    // Texture compressée
    gl.bindTexture(TEXTURE_2D, astc);
    gl.compressedTexImage2D(TEXTURE_2D, 0, COMPRESSED_RGBA_ASTC_4x4, 1024, 1024, 0, new Uint8Array(1));
    // Tampon de sommets et renderbuffer MSAA
    gl.bindBuffer(ARRAY_BUFFER, buf);
    gl.bufferData(ARRAY_BUFFER, new Float32Array(3000), 0x88E4);
    gl.bindRenderbuffer(0x8D41, rb);
    gl.renderbufferStorageMultisample(0x8D41, 4, DEPTH24_STENCIL8, 600, 1000);

    let s = tracker.summary();
    const t1Bytes = storageBytes(11, 1024, 1024, 1, 4);
    const t2Bytes = 512 * 256 * 4 * 4 / 3;
    const skyBytes = 256 * 256 * 8 * 6;
    assert.ok(Math.abs(s.textures - (t1Bytes + t2Bytes + skyBytes + 1024 * 1024)) < 1, `textures ${s.textures}`);
    assert.equal(s.compressed, 1024 * 1024);
    assert.equal(s.renderTargets, 600 * 1000 * 8 + 600 * 1000 * 4 * 4);
    assert.equal(s.geometries, 12000);

    // Suppressions : plus rien de compté
    gl.deleteTexture(t1);
    gl.deleteBuffer(buf);
    gl.deleteRenderbuffer(rb);
    s = tracker.summary();
    assert.ok(Math.abs(s.textures - (t2Bytes + skyBytes + 1024 * 1024)) < 1);
    assert.equal(s.geometries, 0);
    assert.equal(s.renderTargets, 600 * 1000 * 8);
    // Perte du contexte : tout est perdu avec lui
    tracker.reset();
    assert.deepEqual([tracker.summary().textures, tracker.summary().renderTargets], [0, 0]);
});

test('suivi WebGL : une texture remplacée (même objet, nouvelle taille) ne compte qu’une fois', () => {
    const gl = fakeGL();
    const tracker = new GLMemoryTracker(gl);
    const t = {};
    gl.bindTexture(TEXTURE_2D, t);
    gl.texImage2D(TEXTURE_2D, 0, RGBA8, 2048, 2048, 0, RGBA, UNSIGNED_BYTE, null);
    gl.texImage2D(TEXTURE_2D, 0, RGBA8, 1024, 1024, 0, RGBA, UNSIGNED_BYTE, null);
    assert.equal(tracker.summary().textures, 1024 * 1024 * 4);
});

test('objets suivis par référence faible : compte, retrait explicite', () => {
    const tally = new WeakTally((c) => c.width * c.height * 4);
    const a = { width: 100, height: 100 }, b = { width: 10, height: 10 };
    tally.add(a);
    tally.add(a);
    tally.add(b);
    assert.equal(tally.total(), 40400);
    b.width = b.height = 1;   // (canvas rendu par CanvasMemory : 1 x 1)
    assert.equal(tally.total(), 40004);
    tally.remove(a);
    assert.equal(tally.total(), 4);
});

test('inventaire et budget iPhone : total, postes au-dessus, formats lisibles', () => {
    const inv = inventory({ gl: { textures: 150 * MB, geometries: 60 * MB, renderTargets: 20 * MB }, drawingBuffer: 7 * MB, canvas2d: 20 * MB, audio: 25 * MB });
    assert.equal(inv.total, 282 * MB);
    assert.deepEqual(overBudget(inv), []);
    const heavy = inventory({ gl: { textures: 310 * MB, geometries: 60 * MB, renderTargets: 30 * MB }, drawingBuffer: 7 * MB, canvas2d: 168 * MB, audio: 54 * MB, voices: 210 * MB });
    assert.deepEqual(overBudget(heavy).map((o) => o.poste), ['total', 'textures', 'canvas2d', 'audio', 'renderTargets', 'voices']);
    assert.equal(inventoryMB(inv).textures, 150);
    assert.match(formatInventory(inv), /^282 Mo : textures 150 · géométries 60 · render targets 20 · tampon d'affichage 7 · canvas 2D 20 · sons décodés 25$/);
    assert.equal(IPHONE_BUDGET.total, 400 * MB);
});
