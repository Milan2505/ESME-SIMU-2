// Phrases de la voix d'alarme du F-15 (lues par js/F15Warnings.js, tools/alarmes-f15-voix.mjs qui en fait les fichiers
// son, tests/f15-warnings.test.js). Module sans dépendance : importable par Node sans navigateur.
//
// US-183 (V1, décision de Milan du 22/12/2026) : les phrases sans enregistrement du F-15 étaient calculées en vol par
// la voix Piper en_GB-jenny_dioco-medium (RadioVoices.synthesize), modèle de 60 Mo dans le fichier, ~60 à 130 Mo réels
// dans le fil de calcul, chargé dès le début de chaque vol en F-15 pour 14 phrases fixes, même sans aucune alarme. Elles
// sont maintenant calculées une fois par tools/alarmes-f15-voix.mjs, avec la même voix, le même débit et le même
// niveau, et livrées en fichiers son (asset/sounds/f15/voix-<clé>.wav, copies .ogg et .m4a de tools/sons.mjs).

// Phrases, priorité (0 : la plus urgente, coupe les autres) et répétition (s ; 0 : une fois par apparition)
export const PHRASES = {
    pullUp:   { text: 'Pull up. Pull up.', priority: 0, repeat: 0.3 },
    missile:  { text: 'Missile. Missile.', priority: 1, repeat: 0 },     // missile air-air tiré sur nous
    fireL:    { text: 'Warning. Engine fire left. Engine fire left.', priority: 1, repeat: 5 },
    fireR:    { text: 'Warning. Engine fire right. Engine fire right.', priority: 1, repeat: 5 },
    overG:    { text: 'Over G. Over G.', priority: 2, repeat: 0.3 },   // (en boucle tant que dure la surcharge, comme dans FlightGear)
    lock:     { text: 'Lock. Lock.', priority: 2, repeat: 0 },
    fox2:     { text: 'Fox two!', priority: 2, repeat: 0 },                 // missile air-air tiré           // autodirecteur de l'AIM-9 verrouillé : tirez
    altitude: { text: 'Altitude. Altitude.', priority: 2, repeat: 0 },
    engineL:  { text: 'Left engine out.', priority: 3, repeat: 0 },
    engineR:  { text: 'Right engine out.', priority: 3, repeat: 0 },
    hydraulic: { text: 'Warning. Hydraulic.', priority: 3, repeat: 0 },
    flightControls: { text: 'Warning. Flight controls.', priority: 3, repeat: 0 },
    fuelLow:  { text: 'Fuel low. Fuel low.', priority: 4, repeat: 60 },
    bingo:    { text: 'Bingo. Bingo.', priority: 5, repeat: 0 },
};

// Annonces enregistrées (voix du F-15) : phrase -> fichier. (« Over G » : plus l'enregistrement betty-ows-overload,
// écrêté dans l'original, 4 % des échantillons au maximum, son saturé quel que soit le volume : voix d'alarme calculée)
export const RECORDED = { bingo: 'betty-bingo-fuel', fuelLow: 'betty-fuel-low' };

// Voix d'alarme calculée : voix Piper de femme, en anglais, un peu plus rapide (celle de RadioVoices.synthesize jusqu'au
// 22/12/2026), jouée un peu accélérée (VOICE_RATE) dans la bande du casque
export const ALARM_VOICE = { model: 'en_GB-jenny_dioco-medium', speaker: 0, lengthScale: 0.85 };
export const VOICE_RATE = 1.08;
// Niveau efficace et crête visés avant la chaîne du casque (×1,8, puis ×1,3 en sortie) ; la voix arrivait sans réglage,
// jusqu'à ~2,3 fois le maximum : saturée
export const VOICE_RMS = 0.085, VOICE_PEAK = 0.4;

// Phrases livrées en fichier son (toutes celles sans enregistrement du F-15) et nom du fichier (sans extension)
export const VOICE_KEYS = Object.keys(PHRASES).filter((key) => !RECORDED[key]);
export const voiceFile = (key) => `voix-${key}`;

// Niveau de la voix d'alarme (sur place) : efficace VOICE_RMS, crête au plus VOICE_PEAK (même règle qu'avant en vol)
export function levelAlarmVoice(samples) {
    let peak = 0, sum = 0;
    for (const v of samples) {
        peak = Math.max(peak, Math.abs(v));
        sum += v * v;
    }
    const rms = Math.sqrt(sum / Math.max(1, samples.length));
    if (peak > 0) {
        const scale = Math.min(VOICE_RMS / Math.max(rms, 1e-6), VOICE_PEAK / peak);
        for (let i = 0; i < samples.length; i++) samples[i] *= scale;
    }
    return samples;
}
