// Sons compressés (lot 8, tools/sons.mjs) décodés par le vrai navigateur (Chromium : Ogg Opus, format choisi par
// js/AudioUnlock.js hors Safari), comparés à leur WAV d'origine décodé de même : même durée (délai de l'encodeur et fin
// exacte lus dans le conteneur), même niveau, raccord de boucle (dernier échantillon -> premier) pas plus marqué que dans
// l'original. AAC (.m4a, Safari) : décodeur absent du WebKit de Windows, durée vérifiée sur les en-têtes seulement
// (tests/e2e/webkit-iphone.js, contrôlée contre ffmpeg au lot 8).
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { waitStarted } from './sim-time.js';
import { LOSSLESS_SOUNDS } from '../../js/SoundFormats.js';

// (sons gardés sans perte, publiés en FLAC : pas de copie Opus)
const SOUNDS = execFileSync('git', [ 'ls-files', 'asset/*.wav' ], { encoding: 'utf8' }).split('\n').filter((f) => f && !LOSSLESS_SOUNDS.has(f));

test('sons compressés : durée, niveau et raccord des boucles identiques au WAV d\'origine', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1');
    await waitStarted(page);
    // Format demandé : Opus dans Chromium, FLAC pour un son gardé sans perte
    expect(await page.evaluate(() => import('/js/AudioUnlock.js').then((m) => [ m.SOUND_FORMATS[0], m.soundUrls('asset/sounds/c172-cabin-idle.wav') ])))
        .toEqual([ 'ogg', [ 'asset/sounds/c172-cabin-idle.flac' ] ]);
    const results = await page.evaluate(async (files) => {
        const RATE = 48000;
        const decode = async (url) => {
            const data = await (await fetch(url)).arrayBuffer();
            const ctx = new OfflineAudioContext(1, 1, RATE);
            return ctx.decodeAudioData(data);
        };
        const stats = (buffer) => {
            const x = buffer.getChannelData(0);
            let sum = 0;
            const jumps = new Float32Array(x.length - 1);
            for (let i = 0; i < x.length; i++) { sum += x[i] * x[i]; if (i) jumps[i - 1] = Math.abs(x[i] - x[i - 1]); }
            jumps.sort();
            return { length: x.length, rms: Math.sqrt(sum / x.length), seam: Math.abs(x[x.length - 1] - x[0]), p999: jumps[Math.floor(jumps.length * 0.999)] };
        };
        const out = [];
        for (const wav of files) {
            const a = stats(await decode(`/${wav}`));
            const b = stats(await decode(`/${wav.replace(/\.wav$/, '.ogg')}`));
            out.push({ wav, a, b });
        }
        return out;
    }, SOUNDS);
    const problems = [];
    for (const { wav, a, b } of results) {
        const ms = Math.abs(a.length - b.length) / 48;
        const db = 20 * Math.log10(b.rms / a.rms);
        // (raccord : saut au bouclage au plus celui de l'original, ou un saut ordinaire du son original, à 50 % près)
        const seamLimit = Math.max(a.seam, a.p999) * 1.5;
        if (ms > 1) problems.push(`${wav} : durée ${ms.toFixed(2)} ms d'écart`);
        if (Math.abs(db) > 0.5) problems.push(`${wav} : niveau ${db.toFixed(2)} dB`);
        if (b.seam > seamLimit) problems.push(`${wav} : raccord ${b.seam.toFixed(4)} (original ${a.seam.toFixed(4)}, saut ordinaire ${a.p999.toFixed(4)})`);
    }
    test.info().annotations.push({ type: 'sons', description: `${results.length} sons comparés` });
    expect(problems).toEqual([]);
});
