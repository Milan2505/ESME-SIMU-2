// Sons compressés (lot 8, tools/sons.mjs) : copies à jour, et copie AAC (.m4a, Safari) fidèle au WAV d'origine, décodée
// par ffmpeg (ffmpeg-static) puis coupée à la durée de sa liste d'édition comme le fait Safari : même durée, même
// niveau, raccord de boucle pas plus marqué que dans l'original. (Opus : décodé par le vrai navigateur,
// tests/e2e/sons-compresses.spec.js.) Sons gardés sans perte : js/SoundFormats.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ROOT } from '../tools/publication.mjs';
import { soundSources } from '../tools/sons.mjs';
import { LOSSLESS_SOUNDS } from '../js/SoundFormats.js';

const require = createRequire(resolve(ROOT, 'package.json'));
const FFMPEG = require('ffmpeg-static');

// Durée de la liste d'édition d'un MP4 (même lecture que le contexte audio factice de tests/e2e/webkit-iphone.js)
function m4aFrames(file) {
    const b = readFileSync(file);
    const v = new DataView(b.buffer, b.byteOffset, b.length);
    const tag = (o) => b.toString('latin1', o, o + 4);
    const find = (start, end, path) => {
        for (let o = start; o + 8 <= end;) {
            const size = v.getUint32(o) || end - o;
            if (tag(o + 4) === path[0]) return path.length === 1 ? o : find(o + 8, o + size, path.slice(1));
            o += size;
        }
        return -1;
    };
    const moov = find(0, b.length, [ 'moov' ]), end = moov + v.getUint32(moov);
    const movieScale = v.getUint32(find(moov + 8, end, [ 'mvhd' ]) + 20);
    const rate = v.getUint32(find(moov + 8, end, [ 'trak', 'mdia', 'mdhd' ]) + 20);
    const elst = find(moov + 8, end, [ 'trak', 'edts', 'elst' ]);
    assert.ok(elst >= 0, `${file} : liste d'édition`);
    return { rate, frames: Math.round(v.getUint32(elst + 16) * rate / movieScale) };
}

const pcm = (file, rate) => {
    const raw = execFileSync(FFMPEG, [ '-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(rate), '-' ], { maxBuffer: 1 << 30 });
    return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
};
function stats(x) {
    let sum = 0;
    const jumps = new Float32Array(x.length - 1);
    for (let i = 0; i < x.length; i++) { sum += x[i] * x[i]; if (i) jumps[i - 1] = Math.abs(x[i] - x[i - 1]); }
    jumps.sort();
    return { rms: Math.sqrt(sum / x.length), seam: Math.abs(x[x.length - 1] - x[0]), p999: jumps[Math.floor(jumps.length * 0.999)] };
}

const lossy = soundSources().filter((f) => !LOSSLESS_SOUNDS.has(f));

test('chaque son a ses copies compressées à jour (sauf sons gardés sans perte)', () => {
    for (const wav of soundSources()) {
        for (const ext of [ 'ogg', 'm4a' ]) {
            const copy = resolve(ROOT, wav.replace(/\.wav$/, `.${ext}`));
            assert.equal(existsSync(copy), !LOSSLESS_SOUNDS.has(wav), `${wav} -> ${ext}`);
        }
        if (LOSSLESS_SOUNDS.has(wav)) assert.ok(existsSync(resolve(ROOT, wav.replace(/\.wav$/, '.flac'))), `${wav} : FLAC`);
    }
});

test('AAC (Safari) : durée, niveau et raccord des boucles comme le WAV d\'origine', () => {
    const problems = [];
    for (const wav of lossy) {
        const m4a = resolve(ROOT, wav.replace(/\.wav$/, '.m4a'));
        const { rate, frames } = m4aFrames(m4a);
        const a = pcm(resolve(ROOT, wav), rate);
        const decoded = pcm(m4a, rate);
        assert.ok(decoded.length >= frames, `${wav} : décodé plus court que sa liste d'édition`);
        const b = decoded.subarray(0, frames);
        const ms = Math.abs(a.length - b.length) / rate * 1000;
        const sa = stats(a), sb = stats(b);
        const db = 20 * Math.log10(sb.rms / sa.rms);
        if (ms > 1) problems.push(`${wav} : durée ${ms.toFixed(2)} ms d'écart`);
        if (Math.abs(db) > 0.5) problems.push(`${wav} : niveau ${db.toFixed(2)} dB`);
        if (sb.seam > Math.max(sa.seam, sa.p999) * 1.5) problems.push(`${wav} : raccord ${sb.seam.toFixed(4)} (original ${sa.seam.toFixed(4)}, saut ordinaire ${sa.p999.toFixed(4)})`);
    }
    assert.deepEqual(problems, []);
});
