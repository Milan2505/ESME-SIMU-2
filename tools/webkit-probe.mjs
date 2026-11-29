// Sonde temporaire : WebKit (Playwright) sait-il créer un contexte WebGL 2 sur cette machine ?
import { webkit, devices } from '@playwright/test';

const browser = await webkit.launch();
const context = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true });
const page = await context.newPage();
await page.setContent('<canvas id="c"></canvas>');
const info = await page.evaluate(() => {
    const gl = document.getElementById('c').getContext('webgl2');
    if (!gl) return { webgl2: false };
    return {
        webgl2: true,
        renderer: gl.getParameter(gl.RENDERER),
        maxSamples: gl.getParameter(gl.MAX_SAMPLES),
        halfFloat: Boolean(gl.getExtension('EXT_color_buffer_float')),
        ua: navigator.userAgent,
        touchPoints: navigator.maxTouchPoints,
        screen: `${screen.width}x${screen.height}`,
    };
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
