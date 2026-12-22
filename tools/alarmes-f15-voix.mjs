// Fichiers son de la voix d'alarme du F-15 (US-183, V1, décision de Milan du 22/12/2026) : chaque phrase sans
// enregistrement du F-15 (js/F15Phrases.js : VOICE_KEYS) calculée une fois avec la voix qui la disait en vol jusque-là
// (Piper en_GB-jenny_dioco-medium, même débit lengthScale 0,85, même locuteur), par js/VoiceWorker.js tel quel dans un
// fil de calcul de Chromium (modèle téléchargé de Hugging Face, ONNX Runtime et phonétiseur de jsDelivr, comme chez un
// joueur), mise au même niveau qu'en vol (levelAlarmVoice : efficace 0,085, crête 0,4), écrite en WAV mono 16 bits à la
// fréquence du modèle (22 050 Hz) dans asset/sounds/f15/voix-<clé>.wav ; puis copies .ogg et .m4a, mêmes réglages que
// tools/sons.mjs (FORMATS ; sons.mjs ne voit que les fichiers déjà suivis par git).
// Relevé (texte, voix, durée, poids de chaque fichier) : tools/alarmes-f15-voix.json, comparé aux phrases du jeu par
// tests/f15-warnings.test.js (une phrase changée dans F15Phrases.js sans fichier refait : test rouge).
// Piper ajoute un bruit à chaque calcul : deux lancements ne donnent pas les mêmes octets (même phrase, même voix) ;
// sans --forcer, seules les phrases sans fichier ou dont le texte a changé sont refaites.
// Verrou de la carte graphique (tools/verrou-gpu.mjs) pris avant le navigateur (règle des bancs : un navigateur à la fois).
//
//   node tools/alarmes-f15-voix.mjs [--forcer]
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, LAUNCH, ROOT, verrouGpu } from './mesure-commun.mjs';
import { FORMATS } from './sons.mjs';
import { PHRASES, VOICE_KEYS, ALARM_VOICE, voiceFile, levelAlarmVoice } from '../js/F15Phrases.js';

const require = createRequire(resolve(ROOT, 'package.json'));
const { chromium } = require('playwright');
const FFMPEG = require('ffmpeg-static');

const FORCE = process.argv.includes('--forcer');
const DIR = resolve(ROOT, 'asset/sounds/f15');
const MANIFEST = resolve(ROOT, 'tools/alarmes-f15-voix.json');
// (mêmes adresses que js/RadioVoices.js : VOICES_URL + MODELS['en_GB-jenny_dioco-medium'])
const MODEL_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium';

// WAV PCM 16 bits mono
export function wav(samples, sampleRate) {
    const data = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
    header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
    header.write('data', 36); header.writeUInt32LE(data.length, 40);
    return Buffer.concat([header, data]);
}

async function main() {
    const before = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { fichiers: {} };
    const todo = VOICE_KEYS.filter((key) => FORCE || before.fichiers?.[key]?.texte !== PHRASES[key].text
        || before.voix?.model !== ALARM_VOICE.model || before.voix?.lengthScale !== ALARM_VOICE.lengthScale
        || !existsSync(resolve(DIR, `${voiceFile(key)}.wav`)));
    const manifest = { voix: ALARM_VOICE, fichiers: { ...(before.fichiers ?? {}) } };
    for (const key of Object.keys(manifest.fichiers)) if (!VOICE_KEYS.includes(key)) delete manifest.fichiers[key];
    if (todo.length) {
        await verrouGpu();
        const server = await serve(ROOT);
        const browser = await chromium.launch({ ...LAUNCH, args: LAUNCH.args.filter((a) => a !== '--in-process-gpu') });
        try {
            const page = await browser.newPage();
            await page.route(`${server.url}__alarmes.html`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!DOCTYPE html><title>alarmes</title>' }));
            await page.goto(`${server.url}__alarmes.html`);
            await page.evaluate(() => {
                window.__w = new Worker('/js/VoiceWorker.js', { type: 'module' });
                window.__ask = (msg) => new Promise((done, fail) => {
                    const id = Math.random();
                    const on = ({ data }) => {
                        if (data.id !== id) return;
                        window.__w.removeEventListener('message', on);
                        if (data.type === 'error') fail(new Error(data.message));
                        else done(data.type === 'audio' ? { samples: Array.from(data.samples), sampleRate: data.sampleRate } : null);
                    };
                    window.__w.addEventListener('message', on);
                    window.__w.postMessage({ ...msg, id });
                });
            });
            for (const key of todo) {
                const { samples, sampleRate } = await page.evaluate((msg) => window.__ask(msg), {
                    type: 'synth', model: ALARM_VOICE.model, base: MODEL_BASE, text: PHRASES[key].text,
                    speaker: ALARM_VOICE.speaker, lengthScale: ALARM_VOICE.lengthScale, priority: 1,
                });
                const leveled = levelAlarmVoice(Float32Array.from(samples));
                const file = resolve(DIR, `${voiceFile(key)}.wav`);
                writeFileSync(file, wav(leveled, sampleRate));
                manifest.fichiers[key] = { texte: PHRASES[key].text, fichier: `asset/sounds/f15/${voiceFile(key)}.wav`,
                    duree_s: Math.round(leveled.length / sampleRate * 100) / 100, frequence: sampleRate };
                console.log(`${key} : « ${PHRASES[key].text} » ${manifest.fichiers[key].duree_s} s`);
                writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);   // (au fil de l'eau : rien de refait après un arrêt)
            }
        } finally {
            await browser.close();
            server.close();
        }
    }
    // Copies compressées (Opus, AAC) des fichiers plus récents que leurs copies (réglages de tools/sons.mjs), puis poids
    for (const key of VOICE_KEYS) {
        const source = resolve(DIR, `${voiceFile(key)}.wav`);
        for (const [ext, codec] of Object.entries(FORMATS)) {
            const target = source.replace(/\.wav$/, `.${ext}`);
            if (!FORCE && existsSync(target) && statSync(target).mtimeMs >= statSync(source).mtimeMs) continue;
            execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-map_metadata', '-1', '-fflags', '+bitexact',
                '-flags:a', '+bitexact', ...codec({ stereo: false, rate: manifest.fichiers[key].frequence }), target]);
        }
    }
    let total = { wav: 0, ogg: 0, m4a: 0 };
    for (const key of VOICE_KEYS) {
        const entry = manifest.fichiers[key];
        entry.octets = {};
        for (const ext of ['wav', 'ogg', 'm4a']) {
            const size = statSync(resolve(DIR, `${voiceFile(key)}.${ext}`)).size;
            entry.octets[ext] = size;
            total[ext] += size;
        }
    }
    manifest.total_octets = total;
    manifest.ordre = VOICE_KEYS;
    writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`[alarmes-f15-voix] ${todo.length} phrase(s) calculée(s) ; poids : WAV ${(total.wav / 1024).toFixed(0)} Ko, Opus ${(total.ogg / 1024).toFixed(0)} Ko, AAC ${(total.m4a / 1024).toFixed(0)} Ko`);
}

if (process.argv[1]?.endsWith('alarmes-f15-voix.mjs')) main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
