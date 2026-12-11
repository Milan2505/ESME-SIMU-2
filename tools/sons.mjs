// Sons compressés du site (lot 8, 11/12/2026) : chaque WAV de asset/ (original gardé dans le dépôt, hors publication :
// tools/publication.mjs) -> Opus dans Ogg (.ogg : Chrome, Edge, Firefox, Android) et AAC-LC dans MP4 (.m4a : Safari,
// iPhone, iPad), à côté. Choix par le navigateur : js/AudioUnlock.js. Encodeur : ffmpeg de ffmpeg-static (outillage).
// Débits : Opus 80 kbit/s mono, 128 kbit/s stéréo (Opus est jugé transparent dès ~64 kbit/s mono par les écoutes de
// l'équipe Xiph/Hydrogenaudio : marge gardée pour les boucles du moteur, au premier plan) ; AAC 112 kbit/s mono,
// 192 kbit/s stéréo (encodeur natif de ffmpeg, moins efficace qu'Opus : ~1,4 fois son débit). Sortie reproductible
// (bitexact : mêmes octets d'un lancement à l'autre, pas de commit sans changement).
// Raccord des boucles : Ogg Opus porte le délai de l'encodeur (pre-skip) et la fin exacte (granule) ; MP4 AAC porte
// délai et fin dans sa liste d'édition (edts), lue par Safari ; durée et raccord vérifiés dans Chromium par
// tests/e2e/sons-compresses.spec.js (Ogg Opus ; AAC : non vérifiable ici, WebKit de Windows sans décodeur AAC).
//   node tools/sons.mjs [--forcer]   (sans --forcer : seuls les sons plus récents que leurs copies sont refaits)
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { ROOT, trackedFiles } from './publication.mjs';
import { LOSSLESS_SOUNDS } from '../js/SoundFormats.js';

const require = createRequire(resolve(ROOT, 'package.json'));
const FFMPEG = require('ffmpeg-static');
const FORCE = process.argv.includes('--forcer');

// Voies et fréquence du WAV d'origine
function probe(file) {
    let out = '';
    try { execFileSync(FFMPEG, [ '-hide_banner', '-i', file ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] }); } catch (error) { out = String(error.stderr); }
    return { stereo: /Audio:.*?\b(stereo|2 channels)\b/.test(out), rate: Number(/Audio:.*?(\d+) Hz/.exec(out)?.[1] ?? 44100) };
}

// (MP4 : échelle de temps du film = fréquence du son, sinon 1/1000 s : durée de la liste d'édition arrondie à 0,5 ms
// près, soit jusqu'à 22 échantillons de silence ou de son coupé au bouclage sur Safari)
export const FORMATS = {
    ogg: ({ stereo }) => [ '-c:a', 'libopus', '-b:a', stereo ? '128k' : '80k', '-vbr', 'on', '-application', 'audio', '-ar', '48000' ],
    m4a: ({ stereo, rate }) => [ '-c:a', 'aac', '-b:a', stereo ? '192k' : '128k', '-cutoff', '20000', '-movflags', '+faststart', '-movie_timescale', String(rate) ],
};

export function soundSources(root = ROOT) {
    return trackedFiles(root).filter((f) => /^asset\/.+\.wav$/i.test(f));
}

if (process.argv[1]?.endsWith('sons.mjs')) {
    let made = 0, kept = 0;
    for (const wav of soundSources().filter((f) => !LOSSLESS_SOUNDS.has(f))) {
        const source = resolve(ROOT, wav);
        const info = probe(source);
        for (const [ ext, codec ] of Object.entries(FORMATS)) {
            const target = source.replace(/\.wav$/i, `.${ext}`);
            if (!FORCE && existsSync(target) && statSync(target).mtimeMs >= statSync(source).mtimeMs) { kept++; continue; }
            execFileSync(FFMPEG, [ '-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-map_metadata', '-1', '-fflags', '+bitexact',
                '-flags:a', '+bitexact', ...codec(info), target ]);
            made++;
        }
    }
    console.log(`[sons] ${made} copies faites, ${kept} à jour`);
}
