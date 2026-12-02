// Choix du rendu des tests de bout en bout (02/12/2026) : vraie carte graphique par défaut quand Chromium sans fenêtre en
// trouve une, SwiftShader sinon. ESME_E2E_GPU=1 : carte graphique imposée ; ESME_E2E_GPU=0 : SwiftShader imposé (même
// image sur tout poste). Sans la variable, le processus principal de Playwright lance une fois un Chromium avec les
// drapeaux de la carte graphique et lit le nom du moteur de rendu WebGL (WEBGL_debug_renderer_info) : un rendu logiciel
// (SwiftShader, llvmpipe, Microsoft Basic Render) ou pas de WebGL -> SwiftShader. Le résultat est rangé dans
// ESME_E2E_GPU : les workers, lancés ensuite, en héritent et ne refont pas la détection.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// (--in-process-gpu : rendu WebGL dans le processus du navigateur, qui hérite de la priorité basse, voir keep-awake.js.
// Sous Windows, Chromium relève de lui-même son processus GPU au-dessus de la normale (priorité 10, relevé du 01/12/2026) :
// avec SwiftShader, c'est lui qui dessine tout sur le processeur, il échappait à la priorité basse et prenait la main
// sur le poste)
const COMMON_ARGS = ['--ignore-gpu-blocklist', '--in-process-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
export const SWIFTSHADER_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...COMMON_ARGS];
// (Direct3D 11 par ANGLE sous Windows ; ailleurs, ANGLE choisit lui-même : OpenGL ou Metal)
export const GPU_ARGS = [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=default', '--enable-gpu', ...COMMON_ARGS];

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;

// Vrai si le nom du moteur de rendu est celui d'une carte graphique
export function isHardwareRenderer(renderer) {
    return typeof renderer === 'string' && renderer.length > 0 && !SOFTWARE.test(renderer);
}

// Lance Chromium (sous-processus Node, synchrone : la configuration de Playwright n'attend pas) ; rend le nom du moteur
// de rendu, ou null (pas de WebGL, Chromium absent, délai dépassé)
export function probeRenderer() {
    const out = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--sonde'], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
    const line = (out.stdout || '').trim().split(/\r?\n/).pop();
    try { return JSON.parse(line).renderer ?? null; } catch { return null; }
}

// Décide le mode une fois par lancement ; rend { gpu, renderer, message }
export function chooseRendering(env = process.env) {
    if (env.ESME_E2E_GPU === '1') return { gpu: true, renderer: null, message: 'carte graphique (ESME_E2E_GPU=1, imposée)' };
    if (env.ESME_E2E_GPU === '0') return { gpu: false, renderer: null, message: 'SwiftShader (ESME_E2E_GPU=0, imposé)' };
    const renderer = probeRenderer();
    const gpu = isHardwareRenderer(renderer);
    env.ESME_E2E_GPU = gpu ? '1' : '0';
    return {
        gpu, renderer,
        message: gpu ? `carte graphique détectée : ${renderer}`
            : `SwiftShader (pas de carte graphique utilisable${renderer ? ` : ${renderer}` : ''})`,
    };
}

// Sonde, lancée par probeRenderer : une page vide, WebGL, nom du moteur de rendu
if (process.argv[2] === '--sonde') {
    const { chromium } = await import('@playwright/test');
    let renderer = null;
    let browser = null;
    try {
        browser = await chromium.launch({ headless: true, args: GPU_ARGS });
        const page = await browser.newPage();
        renderer = await page.evaluate(() => {
            const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
            if (!gl) return null;
            const ext = gl.getExtension('WEBGL_debug_renderer_info');
            return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        });
    } catch { /* Chromium absent ou WebGL refusé : SwiftShader */ }
    await browser?.close().catch(() => {});
    process.stdout.write(`${JSON.stringify({ renderer })}\n`);
}
