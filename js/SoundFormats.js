// Sons gardés sans perte (lot 8, 11/12/2026) : publiés en FLAC (lu par Chrome, Firefox, Safari depuis la version 11),
// sans copie Opus ni AAC. Ceux dont la copie compressée s'écartait de l'original au-delà des tolérances des tests
// (raccord de la boucle plus marqué, niveau à plus de 0,5 dB : tests/e2e/sons-compresses.spec.js, tests/sons.test.js).
// Lu par js/AudioUnlock.js (format demandé) et tools/sons.mjs (copies non faites).
// (11/12/2026 : Opus, raccord de la boucle : ralenti du Cessna, deux bruits du train du F-15 ; Opus, niveau -1,25 dB :
// klaxon de régime bas du R44 ; AAC, niveau -0,5 à -0,8 dB, aigus coupés par l'encodeur de ffmpeg : postcombustion,
// canon et deux alarmes de surcharge du F-15)
export const LOSSLESS_SOUNDS = new Set([
    'asset/sounds/c172-cabin-idle.wav',
    'asset/sounds/f15/gear-door-close.wav',
    'asset/sounds/f15/gear-transit.wav',
    'asset/sounds/r44/low-rpm-horn.wav',
    'asset/sounds/f15/engine-jet-afterburner.wav',
    'asset/sounds/f15/m61a1.wav',
    'asset/sounds/f15/ows-overload-85.wav',
    'asset/sounds/f15/ows-overload-96.wav',
]);
