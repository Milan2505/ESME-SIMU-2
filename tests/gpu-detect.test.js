// Choix du rendu des tests de bout en bout (tests/e2e/gpu-detect.js) : carte graphique détectée par défaut, SwiftShader
// sinon, variable ESME_E2E_GPU pour imposer l'un ou l'autre (sans lancer Chromium)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseRendering, isHardwareRenderer, GPU_ARGS, SWIFTSHADER_ARGS } from './e2e/gpu-detect.js';

test('moteur de rendu : carte graphique ou rendu logiciel', () => {
    assert.equal(isHardwareRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)'), true);
    assert.equal(isHardwareRenderer('ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'), true);
    assert.equal(isHardwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), false);
    assert.equal(isHardwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)'), false);
    assert.equal(isHardwareRenderer('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)'), false);
    assert.equal(isHardwareRenderer(null), false);
    assert.equal(isHardwareRenderer(''), false);
});

test('ESME_E2E_GPU impose le mode sans détection', () => {
    assert.equal(chooseRendering({ ESME_E2E_GPU: '0' }).gpu, false);
    assert.equal(chooseRendering({ ESME_E2E_GPU: '1' }).gpu, true);
    assert.match(chooseRendering({ ESME_E2E_GPU: '0' }).message, /SwiftShader/);
});

test('drapeaux : SwiftShader ou carte graphique, rendu dans le processus du navigateur (priorité basse)', () => {
    assert.ok(SWIFTSHADER_ARGS.includes('--use-angle=swiftshader'));
    assert.ok(!GPU_ARGS.some((a) => a.includes('swiftshader')));
    for (const args of [GPU_ARGS, SWIFTSHADER_ARGS]) assert.ok(args.includes('--in-process-gpu'));
});
