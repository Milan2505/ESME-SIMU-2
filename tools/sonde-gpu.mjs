// Sonde : quelle carte graphique Chromium (Playwright, ANGLE / Direct3D 11) utilise selon les options passées.
//   node tools/sonde-gpu.mjs [option de Chromium...]
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(resolve(ROOT, 'package.json'))('playwright');
const browser = await chromium.launch({ headless: false, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', ...process.argv.slice(2)] });
const page = await browser.newPage();
const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
});
console.log(name);
await browser.close();
