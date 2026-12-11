// Sonde : quelle carte graphique Chromium (Playwright, ANGLE / Direct3D 11) utilise selon les options passées.
//   node tools/sonde-gpu.mjs [option de Chromium...]
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prendreVerrouGpu } from './verrou-gpu.mjs';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(resolve(ROOT, 'package.json'))('playwright');
// (verrou commun de la carte graphique, tools/verrou-gpu.mjs : rendu à la sortie du processus)
await prendreVerrouGpu({ nom: 'sonde-gpu', attenteMax: Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 240) * 60_000 });
const browser = await chromium.launch({ headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', ...process.argv.slice(2)] });
const page = await browser.newPage();
const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
});
console.log(name);
await browser.close();
