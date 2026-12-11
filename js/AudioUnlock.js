// Un seul contexte audio pour tout le simulateur (moteur, alarmes, bruitages, radio, voix), débloqué à chaque geste.
// Sur tablette (iPad), le son du moteur manquait une fois sur deux :
// - chaque module créait son propre AudioContext (6 au total) ; iOS en limite le nombre, le dernier créé pouvait rester
//   muet ;
// - ils étaient créés au premier « pointerdown » ; pour iOS, seul un toucher relâché (touchend) ou un clic autorise le
//   son : un contexte créé avant reste suspendu, et rien ne le relançait ensuite ;
// - iOS suspend aussi le son (état « interrupted ») quand on change d'appli, qu'on verrouille l'écran ou qu'un appel
//   arrive : il n'était jamais repris.
// Ici, chaque geste (toucher relâché, clic, touche) et chaque retour sur la page relance le contexte s'il ne tourne pas,
// et joue un son vide d'un échantillon (nécessaire sur iOS pour vraiment ouvrir la sortie audio).
// Mode silencieux de l'iPad / de l'iPhone : par défaut, iOS classe le son Web Audio d'une page comme « ambiant », coupé
// par le mode silencieux (alors qu'une vidéo, elle, joue) : alarmes et moteur muets. Safari 17+ (iPadOS 17) permet de
// le déclarer comme « lecture » (navigator.audioSession), comme une vidéo : il joue alors même en mode silencieux.
// Plus ancien : pas de moyen fiable, le mode silencieux coupe le son. Le volume de l'appareil reste, lui, toujours respecté
import { track } from './Loading.js';
import { memoryLimited } from './Device.js';
import { frameBudget } from './FrameBudget.js';
import { LOSSLESS_SOUNDS } from './SoundFormats.js';

// iPhone / iPad (mémoire comptée, voir Device.js) : contexte à 24 kHz. Web Audio garde chaque son décodé en flottants
// de 32 bits à la fréquence du contexte : 48 kHz (celle de l'appareil) doublait la mémoire des sons (~55 Mo avec le
// F-15) pour des aigus au-delà de 12 kHz, inaudibles sur un haut-parleur de téléphone. Ailleurs : fréquence de
// l'appareil, comme avant
const SAMPLE_RATE = memoryLimited() ? 24000 : undefined;

let context = null;

// (créé d'avance par index.html pendant le téléchargement des modules : sa création bloque la page ~300 ms)
function sharedAudioContext() {
    if (!context && window.esmeAudioContext && window.esmeAudioContext.state !== 'closed') context = window.esmeAudioContext;
    if (!context) {
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* non pris en charge */ }
        // (iPadOS < 14.5 : seulement le nom préfixé webkitAudioContext, sans options)
        const Context = window.AudioContext ?? window.webkitAudioContext;
        try {
            context = SAMPLE_RATE ? new Context({ sampleRate: SAMPLE_RATE }) : new Context();
        } catch {
            context = new Context();
        }
    }
    return context;
}

// Sortie commune de tous les sons, par un limiteur : chaque module (réacteurs, alarmes, radio, armes...) avait sa sortie
// à lui, chacune presque au maximum ; leur somme dépassait le maximum dès que plusieurs jouaient ensemble (alarmes
// sur la postcombustion du F-15) : son saturé. Sous ~-1,3 dB, rien ne change (le limiteur relève ce qu'il baisse
// d'un gain fixe, « makeup » de la norme Web Audio : (1 / gain à 0 dB)^0,6 = +1,7 dB ici, compensé avant lui) ; au-dessus,
// le niveau est plafonné sous 0 dB au lieu d'écrêter
let output = null;
function audioOutput() {
    if (!output) {
        const ctx = sharedAudioContext();
        const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.2 });
        output = new GainNode(ctx, { gain: 0.821 });
        output.connect(limiter).connect(ctx.destination);
    }
    return output;
}

function resumeAudio() {
    if (!context || context.state === 'running' || context.state === 'closed') return;
    context.resume().catch(() => { /* pas encore autorisé : réessayé au geste suivant */ });
    try {
        const silence = context.createBufferSource();
        silence.buffer = context.createBuffer(1, 1, context.sampleRate);
        silence.connect(context.destination);
        silence.start();
    } catch { /* contexte indisponible */ }
}

for (const type of ['touchend', 'click', 'keydown', 'pointerup']) window.addEventListener(type, resumeAudio, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeAudio(); });
window.addEventListener('pageshow', resumeAudio);
window.addEventListener('focus', resumeAudio);

// Sons (lot 8, 11/12/2026) : chaque son est publié compressé, en Opus (.ogg) et en AAC (.m4a), à côté du WAV d'origine
// qui reste dans le dépôt sans être publié (tools/sons.mjs, tools/publication.mjs ; 4 et 6 Mo au lieu de 34 Mo de WAV
// et 16 Mo de FLAC). Les adresses du jeu nomment le WAV ; le navigateur reçoit le format qu'il lit : Opus si possible
// (Chrome, Edge, Firefox, Android), sinon AAC (Safari, iPhone, iPad), l'autre en repli si le décodage rate. Raccord des
// boucles du moteur : délai de l'encodeur et fin exacte portés par le conteneur (pre-skip et granule d'Ogg, liste
// d'édition du MP4), durée et raccord vérifiés par tests/e2e/sons-compresses.spec.js. Chargés dès l'ouverture de la
// page, sans attendre de geste : un contexte audio encore suspendu sait déjà décoder ; il démarre au premier toucher
// (menu). Chaque son est suivi par l'écran de chargement
const canPlay = (type) => { try { return new Audio().canPlayType(type) !== ''; } catch { return false; } };
const SOUND_FORMATS = canPlay('audio/ogg; codecs="opus"') ? [ 'ogg', 'm4a' ] : [ 'm4a', 'ogg' ];

// Adresses essayées pour un son nommé par son WAV, dans l'ordre (exporté pour les tests)
function soundUrls(url, formats = SOUND_FORMATS) {
    if (!/\.wav$/i.test(url)) return [ url ];
    if (LOSSLESS_SOUNDS.has(url)) return [ url.replace(/\.wav$/i, '.flac') ];   // (gardé sans perte : js/SoundFormats.js)
    return formats.map((ext) => url.replace(/\.wav$/i, `.${ext}`));
}

async function decode(audio, url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} : ${response.status}`);
    const data = await response.arrayBuffer();
    await frameBudget.oneByFrame();   // (un son lancé par image : la fin de chaque décodage coûte ~3 ms au fil principal)
    return audio.decodeAudioData(data);
}

function loadSound(audio, url) {
    const name = url.split('/').pop();
    return track('sons', name, async () => {
        const [ first, ...others ] = soundUrls(url);
        try {
            return await decode(audio, first);
        } catch (error) {
            for (const other of others) {
                try { return await decode(audio, other); } catch { /* format suivant */ }
            }
            throw error;
        }
    });
}

export { sharedAudioContext, audioOutput, resumeAudio, loadSound, soundUrls, SOUND_FORMATS };
