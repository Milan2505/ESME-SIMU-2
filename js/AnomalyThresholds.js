// Seuils du diagnostic en temps réel (AnomalyMonitor.js, 03/12/2026) : tous ici, et seulement ici. Aucun ne vient d'une
// source publiée (« non relu ») : réglés sur ce que le jeu fait en vol normal (tests/e2e/anomalies-vol.spec.js : 10 min
// par carte et par préréglage sans aucune alerte) et sur les défauts provoqués (tests/anomalies.test.js,
// tests/e2e/anomalies.spec.js). Gravité : 'info' (noté), 'alerte' (noté, indicateur), 'grave' (noté, indicateur et
// instantané comme F9, au plus un par SNAPSHOT_EVERY).

export const THRESHOLDS = {
    // Même type d'anomalie noté au plus une fois par période (les suivantes sont comptées dans la première)
    cooldown: 60,                  // s
    snapshotEvery: 60,             // s : instantané automatique au plus un par minute
    maxEntries: 60,                // anomalies gardées par session (journal, panneau P)

    // --- Performance (temps réel ; jugée seulement en vol, page visible, temps non accéléré) ---
    frame: { ms: 50, settle: 3 },  // image de plus de 50 ms ; pas dans les 3 s après un changement d'étape ou de résolution
    fps: { window: 10, reference: 60, ratio: 0.55, floor: 20 },
                                   // chute durable : i/s des 10 dernières s < 55 % de la médiane des 60 s d'avant, et < 20 i/s
    longTask: { ms: 250 },         // tâche longue du navigateur (> 250 ms)
    leak: { every: 10, window: 300, js: 96, gpu: 96 },
                                   // fuite : mesure toutes les 10 s ; sur 300 s, le plancher du dernier quart dépasse le
                                   // plafond du premier quart de plus de 96 Mo (JS : tas utilisé ; GPU : inventaire WebGL)
    churn: { window: 30, count: 4 },
                                   // changements de résolution ou de préréglage en rafale : plus de 4 en 30 s
    // Gel (US-135) : image figée (durée de l'image et trou avant elle, enregistreur d'à-coups) de plus de 1 s. Source :
    // décision de Milan du 15/12/2026 : en vol, grave ; au hangar, au départ ou au choix de la carte (hors écran de
    // chargement), alerte ; plus de 5 s, grave partout. Étapes absentes de `phases` (chargement, menu, crash, rejeu) :
    // pas jugées, ni une image qui suit l'une d'elles. Gravité d'une image entre deux étapes : la plus douce des deux.
    // Joint au gel : le dernier changement de réglage, de vue ou d'étape des 15 s d'avant son début.
    // Décisions de Milan du 15/12/2026 (après la relecture indépendante) : au choix de l'aérodrome (aerodrome), alerte,
    // comme au hangar et au départ ; la première image après le chargement, le menu, le crash ou un rejeu n'est pas jugée
    freeze: { ms: 1000, graveMs: 5000, changes: 15,
        phases: { vol: 'grave', hangar: 'alerte', depart: 'alerte', carte: 'alerte', aerodrome: 'alerte' } },
    // Cadence basse qui dure (US-155, iPhone 16 Pro, F-15 sur Provence). Source : seuils validés par Milan le 16/12/2026 :
    // en vol, moyenne glissante des i/s sous 30 pendant plus de 10 s = alerte, sous 20 = grave ; hors vol (hangar, départ,
    // choix de la carte ou de l'aérodrome, menu, chargement) : information seulement. Étapes absentes de `phases` (crash,
    // rejeu) : pas jugées ; fenêtre à cheval sur deux étapes : la plus douce. Ajouts du récit (confirmés par Milan le 16/12/2026) :
    // limite d'images du joueur plus basse (réglage « Images par seconde », 30 en Bas et Très bas, 30 au menu) : seuils
    // ramenés à capRatio × limite (une partie limitée à 30 i/s qui tourne à 29 n'est pas une alerte) ; cause probable :
    // « processeur » si le JS prend plus de cpuShare de la durée d'une image, sinon « carte graphique »
    cadence: { window: 10, alerte: 30, grave: 20, capRatio: 0.9, cpuShare: 0.5, gap: 2,
        phases: { vol: 'jugee', hangar: 'info', depart: 'info', carte: 'info', aerodrome: 'info', menu: 'info', chargement: 'info' } },

    // --- Rendu ---
    output: { aberrant: 6e4, nanCells: 1 },
                                   // sortie : au moins une case de la vignette avec un NaN, ou une luminance > 60 000
                                   // (demi-flottants : au-delà, l'infini)
    flicker: { score: 0.12, frames: 24, share: 0.5, turn: 0.6, minLuma: 0.02 },
                                   // scintillement : écart d'une image à la moyenne de ses deux voisines (vignette, relatif
                                   // à la luminance moyenne) > 0,12 sur plus de la moitié des 24 dernières images jugées,
                                   // caméra tournant de moins de 0,6° par image (rotation complète, roulis autour de
                                   // l'axe de visée compris depuis US-182 : OutputProbe._turn), sol défilant de moins de 0,6° (déplacement / hauteur) ; image trop sombre (< 0,02) pas jugée
    webgl: { every: 5 },           // erreurs WebGL (gl.getError) relevées toutes les 5 s
    cloudReset: { settle: 2 },     // historique des nuages remis à zéro en vol sans changement de vue, de réglage ou de saut

    // --- Physique et vol (au pas de la physique) ---
    physics: {
        speed: { c172: 160, r44: 120, f15: 1000, autre: 1000 },   // m/s : vitesse impossible pour l'appareil
        accel: 40,                 // g : accélération d'un pas à l'autre (hors toucher et crash), …
        accelTicks: 3,             // … sur 3 pas de suite
        load: { c172: 10, r44: 8, f15: 16, autre: 16 },          // g : facteur de charge impossible (bien au-delà de la rupture)
        teleport: 30,              // m : déplacement dans un pas au-delà de vitesse × pas + 30 m
        underGround: 3, underTime: 0.5,   // m sous le sol, pendant 0,5 s (hors crash)
        missed: { window: 60, seconds: 1 },   // pas manqués (image > 0,1 s : temps perdu) : plus de 1 s perdue en 60 s
    },

    // --- Chargement et réseau ---
    net: { slowMs: 15000, retries: { window: 60, count: 6 } },
                                   // fichier lent (> 15 s), essais en rafale (plus de 6 en 60 s) ; échec : toujours noté

    // --- Multijoueur ---
    multi: {
        rejected: { window: 60, count: 10 },   // messages ou coups refusés : plus de 10 en 60 s
        jerk: { factor: 4, margin: 15, count: 5, window: 10 },
                                   // saccade d'un avion distant : pas d'une image > 4 × vitesse × durée + 15 m, plus de 5
                                   // fois en 10 s
        rate: { window: 5, max: 30 },          // débit : plus de 30 états par seconde d'un même joueur (le jeu : ~7)
    },

    // --- Erreurs JavaScript ---
    errors: { grave: 5 },          // erreur ou promesse rejetée : notée ; grave au-delà de 5 messages différents
};

// Types d'anomalies, leur famille et leur gravité
export const KINDS = {
    'image-longue': ['performance', 'info'],
    'gel': ['performance', 'grave'],              // (gravité selon l'étape : AnomalyMonitor.freeze, THRESHOLDS.freeze)
    'chute-ifs': ['performance', 'alerte'],
    'cadence-basse': ['performance', 'alerte'],   // (gravité selon la cadence et l'étape : AnomalyMonitor.cadence, THRESHOLDS.cadence)
    'tache-longue': ['performance', 'info'],
    'fuite-memoire-js': ['performance', 'grave'],
    'fuite-memoire-gpu': ['performance', 'grave'],
    'resolution-rafale': ['performance', 'alerte'],
    'contexte-perdu': ['rendu', 'grave'],
    'erreur-webgl': ['rendu', 'alerte'],
    'sortie-nan': ['rendu', 'grave'],
    'sortie-aberrante': ['rendu', 'grave'],
    'scintillement': ['rendu', 'grave'],
    'nuages-remis-a-zero': ['rendu', 'alerte'],
    'physique-nan': ['physique', 'grave'],
    'vitesse-impossible': ['physique', 'grave'],
    'acceleration-impossible': ['physique', 'grave'],
    'charge-impossible': ['physique', 'grave'],
    'teleportation': ['physique', 'grave'],
    'sous-le-sol': ['physique', 'grave'],
    'pas-manques': ['physique', 'alerte'],
    'fichier-echec': ['chargement', 'alerte'],
    'fichier-echec-fond': ['chargement', 'info'],   // (préchargement en arrière-plan d'un appareil que personne n'a demandé : Net.js setBackground)
    'fichier-lent': ['chargement', 'info'],
    'essais-rafale': ['chargement', 'alerte'],
    'cdn-indisponible': ['chargement', 'alerte'],
    'messages-rejetes': ['multijoueur', 'alerte'],
    'saccade-distant': ['multijoueur', 'alerte'],
    'debit-anormal': ['multijoueur', 'alerte'],
    'erreur-js': ['erreur', 'alerte'],
    'promesse-rejetee': ['erreur', 'alerte'],
};
