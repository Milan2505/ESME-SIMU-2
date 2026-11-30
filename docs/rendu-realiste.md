# Chantier « rendu réaliste »

Objectif : aspect proche de Microsoft Flight Simulator, sur tous les appareils et en multijoueur, chaque effet en trois
niveaux (coupé, léger, complet) rattachés aux préréglages Très bas / Bas / Moyen / Haut / Ultra.

## Cadre commun (commit d'outillage)

- **Préréglage choisi par le jeu** (`js/QualityAuto.js`) : au premier lancement, d'après la carte graphique annoncée par
  WebGL (intégrée : Moyen ; dédiée : Haut ; haut de gamme, RTX x060 et plus des séries 40 et 50, RX 7700 et plus : Ultra ;
  rendu logiciel : Très bas), la mémoire (4 Go ou moins : Bas au plus), téléphone (Bas, le préréglage mobile) ou tablette
  (Moyen). En vol, 15 s sous 75 % des i/s visées alors que la résolution automatique est à son plancher : un cran plus bas
  (jamais sous Bas). Dès que le joueur choisit un préréglage ou change un réglage de qualité, le jeu n'y touche plus.
- **Jeu identique pour tous** (`js/CloudField.js`) : nuages tirés de la graine de la partie (celle du vent : code de la
  partie en multijoueur), jamais du réglage ; densité dans les nuages (jour blanc) et dans la nappe calculée sur ces
  données, nuages dessinés ou non ; nappe nuageuse qui dérive sur l'heure commune (plus sur le temps passé dans la page) ;
  brume de la météo indépendante du réglage « Distance de vue » (qui ne règle plus que la limite de la caméra). Visibilité
  de jeu entre deux points (`window.__sim.visibility`) : nuages, nappe, brume (Koschmieder) ; elle décide des étiquettes
  des autres joueurs. Test : `tests/e2e/visibilite.spec.js` (deux pages, Bas et Ultra, mêmes nuages, même visibilité
  derrière un cumulus, dégagée, au-dessus de la nappe).
- **Banc** (`tools/mesure-vol.mjs`) : `--preset=`, `--gpu=intel` (puce intégrée, `--force_low_power_gpu`),
  `--distants=10` (dix Cessna d'autres joueurs injectés devant l'avion, tous à l'écran), `--copie=` (mesurer un autre
  dossier, ex. le worktree du commit de référence).
- **Captures** (`tools/captures.mjs`) : 8 points de vue fixes, Moyen et Ultra, `docs/captures/` (page de comparaison
  `docs/captures/README.md`).

## Référence avant le chantier (commit 3186b04)

Machine : portable, Intel Core Ultra 7 270HX, RTX 5070 Ti Laptop et puce Intel intégrée (Arrow Lake) ; Chromium de
Playwright avec fenêtre, ANGLE / Direct3D 11, 1600 × 900 CSS, résolution 100 %, images non plafonnées, 10 avions distants
à l'écran, 20 s mesurées après 5 s de mise en route.

| Scénario | Ultra · RTX : i/s (1 % low) | JS / GPU ms | Moyen · Intel : i/s (1 % low) | JS / GPU ms | Appels |
|---|---|---|---|---|---|
| Campagne, vue extérieure | 101,5 (69,4) | 9,44 / 3,97 | 90,6 (67,9) | 10,59 / 4,39 | 2 292 |
| Provence, vue extérieure | 111,1 (74,5) | 8,77 / 3,45 | 90,6 (31,7) | 10,76 / 4,79 | 2 101 |
| Campagne, cabine | 119,0 (76,9) | 8,21 / 3,39 | 91,0 (57,2) | 10,69 / 4,66 | 2 128 |
| Provence, cabine | 114,8 (74,7) | 8,44 / 3,30 | 82,0 (13,0) | 11,97 / 5,69 | 1 939 |

Constat : les deux cartes sont limitées par le processeur (JS 8 à 12 ms par image pour 3 à 6 ms de GPU), à cause des
~2 000 appels de dessin par image ; Ultra · RTX n'atteint pas 144 i/s, et Moyen · Intel a des saccades sur Provence
(1 % low 13 à 32 i/s, cible 45).

iPhone 13 : le banc WebKit de Playwright (`tests/e2e/iphone.spec.js`) tourne sous Windows sans la carte graphique de
l'iPhone : il vérifie la mémoire (budget 400 Mo) et l'absence de perte de contexte, pas les i/s, qui ne se mesurent que
sur un vrai iPhone.

## Effet 1 : atmosphère physique

`js/SkyAtmosphere.js` (pur, `tests/sky-atmosphere.test.js`) et `js/AtmosphereRenderer.js`. Diffusion de Rayleigh et de Mie,
absorption de l'ozone, planète sphérique (constantes de Bruneton 2017 et Hillaire 2020). Table de transmittance calculée
sur le processeur ; table du ciel vu de la caméra (« sky-view LUT ») dessinée par la carte graphique quand le soleil, la
météo ou l'altitude de la caméra (40 m) changent ; diffusion multiple approchée (facteur 2, teinte de Rayleigh : zénith
à ~1,8 % de l'éclairement solaire par stéradian, horizon bleu pâle). La perspective aérienne remplace le brouillard dans
tous les matériaux (morceaux de shader `fog_*` de three.js) : transmittance de Rayleigh et de la brume de la météo
(visibilité de jeu, Koschmieder, hauteur d'échelle 500 m), lumière diffusée de la couleur du ciel à l'horizon dans la
direction regardée. Lumière du soleil colorée par la transmittance (blanc chaud de jour, orangé au coucher).

| Niveau | Tables | Perspective aérienne | Préréglages |
|---|---|---|---|
| Coupé | ciel de three.js (cubemap) | brouillard d'origine | Très bas |
| Léger | 64 × 16, 64 × 40, 12 pas | par sommet | Bas (préréglage mobile) |
| Complet | 256 × 64, 192 × 108, 28 pas | par pixel | Moyen, Haut, Ultra |

Coût mesuré (Provence, vue extérieure, sans avions distants, 15 s) :

| | Coupé | Léger | Complet |
|---|---|---|---|
| Ultra · RTX : GPU ms / i/s | 1,74 / 219,9 | 1,84 / 204,3 | 1,84 / 201,2 |
| Moyen · Intel : GPU ms / i/s | 4,00 / 119,1 | 4,01 / 117,7 | 4,02 / 116,6 |

Banc après l'effet 1 (10 avions distants, mêmes conditions que la référence) :

| Scénario | Ultra · RTX : i/s (1 % low) | JS / GPU ms | Moyen · Intel : i/s (1 % low) | JS / GPU ms |
|---|---|---|---|---|
| Campagne, vue extérieure | 92,6 (62,8) | 10,36 / 4,24 | 80,8 (60,7) | 11,88 / 4,84 |
| Provence, vue extérieure | 102,5 (65,8) | 9,50 / 3,67 | 85,9 (47,7) | 11,37 / 5,02 |
| Campagne, cabine | 110,3 (74,6) | 8,85 / 3,61 | 84,8 (63,7) | 11,55 / 5,11 |
| Provence, cabine | 104,3 (71,1) | 9,37 / 3,58 | 78,6 (15,1) | 12,47 / 5,95 |

Les uniformes de l'atmosphère sont regroupés en deux (une matrice et la table du ciel) : three.js les vérifie à chaque
appel de dessin. Reste un surcoût processeur d'environ 0,5 ms par image avec 2 000 appels (bruit de mesure : ±5 %) ; le
levier est le nombre d'appels (avions distants fusionnés, effet 5). Saccades de « Provence, cabine » sur Intel (images de
~65 ms dont ~60 ms de JS du jeu) : déjà là avant le chantier, traitées à part.

## Effet 2 : éclairage

`js/Lighting.js` (IBL du ciel, exposition automatique, occlusion ambiante), `Graphics.js`, `Terrain.js` (ombre du relief).

- **IBL du ciel** (`SkyEnvironment`) : le ciel de l'atmosphère physique (ou le dégradé de la météo), et le sol éclairé
  au-dessous, rendus dans une cubemap filtrée par PMREM (`scene.environment`) : lumière diffuse et reflets du ciel sur les
  matériaux PBR. Recalculée seulement quand le soleil, la météo ou le ciel changent (jamais à chaque image : 0 recalcul en
  5 s de vol relevé). Lumière d'ambiance uniforme réduite à 55 % (arbres et maisons, sans IBL) ; intérieurs des cabines à
  20 % du ciel (pas d'occultation dans l'IBL).
- **Ombres en cascade** : les deux cartes d'ombres existantes (avion, décor) et une troisième « cascade » pour le relief
  lointain : carte de hauteurs de 128 × 128 points sur 16 km autour de la caméra (remplie par tranches, refaite tous les
  3 km), marche vers le soleil dans le shader du sol jusqu'à ~8 km (vallées à l'ombre des crêtes au soleil bas), sans
  appel de dessin en plus.
- **Occlusion ambiante** à demi-résolution (profondeur de la scène, 8 échantillons, flou qui respecte les bords).
- **Exposition automatique** entièrement sur la carte graphique (luminance moyenne logarithmique, adaptation ~0,8 s,
  facteur borné de 0,6 à 2,2) ; **tone mapping** « Neutral » de Khronos (AgX essayé : image laiteuse).

| Niveau | IBL | Occlusion | Ombre du relief | Exposition | Préréglages |
|---|---|---|---|---|---|
| Coupé | non (ambiance uniforme) | non | non | fixe, ACES | Très bas |
| Léger | cubemap 32 px | non | non | automatique, Neutral | Bas |
| Complet | cubemap 128 px | demi-résolution | oui | automatique, Neutral | Moyen, Haut, Ultra |

Coût mesuré (Provence, vue extérieure, sans avions distants, 15 s) :

| | Coupé | Léger | Complet |
|---|---|---|---|
| Ultra · RTX : GPU ms / i/s | 1,76 / 215,0 | 1,92 / 199,6 | 1,90 / 201,1 |
| Moyen · Intel : GPU ms / i/s | 4,08 / 116,8 | 4,39 / 108,8 | 4,92 / 97,1 |

Sur la puce Intel, le processeur et la carte graphique partagent leur budget de puissance : plus de travail graphique
abaisse aussi la fréquence du processeur (JS de 8,3 à 10,0 ms par image au niveau complet).

Banc après l'effet 2 (10 avions distants) :

| Scénario | Ultra · RTX : i/s (1 % low) | JS / GPU ms | Moyen · Intel : i/s (1 % low) | JS / GPU ms |
|---|---|---|---|---|
| Campagne, vue extérieure | 91,8 (66,7) | 10,46 / 4,44 | 81,9 (55,4) | 11,73 / 4,89 |
| Provence, vue extérieure | 95,4 (67,3) | 10,23 / 3,96 | 76,8 (29,8) | 12,72 / 5,78 |
| Campagne, cabine | 94,0 (66,3) | 10,41 / 4,16 | 74,1 (25,0) | 13,26 / 6,15 |
| Provence, cabine | 104,1 (71,0) | 9,39 / 3,63 | 70,3 (10,8) | 13,97 / 6,76 |

## Clignotement (corrigé le 29/11/2026)

**Cause** : le composeur de post-traitement (EffectComposer de three.js) lit au départ dans sa seconde cible, et la passe
finale (OutputPass) hérite `needsSwap = true` : les deux cibles s'échangeaient à chaque image. Le jeu supposait le
contraire (« aucune passe n'échange »). La scène était donc dessinée une image sur deux dans la cible sans
multi-échantillonnage, sans profondeur et, sans demi-flottants, en 8 bits : anticrénelage une image sur deux (déjà là
avant le chantier), et depuis l'effet 2 occlusion ambiante et profondeur une image sur deux, avec des images vides
(canvas présenté transparent : fond de la page). Mis en évidence par les captures du coucher : 3 sur 7 vides (fond magenta
de la page visible à travers le canvas), alors que chaque image dessinait bien à l'écran (sonde WebGL
`tools/sonde-ecran.mjs`) ; relevé direct : cible lue `1, 2, 1, 2…`. **Correction** : un échange au départ (scène dans la
cible multi-échantillonnée), `final.needsSwap = false` ensuite, alpha de l'image forcé à 1. Après : 6 captures sur 6
justes.

Autres sauts d'image corrigés à la source (cherchés avec `tools/stabilite.mjs`, effets coupés un par un, sur la RTX et la
puce Intel : aucun n'apparaissait seul dans la sonde, mais tous pouvaient faire sauter l'image) :
- préréglage automatique : 10 s d'i/s bas confirmées, au plus un changement par minute, jamais vers le haut, annoncé ;
- exposition automatique : plus de remise à zéro quand les réglages sont réappliqués, adaptation lissée (1,2 s) et bornée
  (~1 % par image), jamais de valeur invalide gardée (NaN) ;
- occlusion ambiante : normale nulle sans NaN ; table du ciel redessinée tous les 2 m d'altitude (plus par paliers de
  40 m) ; IBL recalculé sur les couleurs de la météo (plus sur le brouillard de l'instant) ; carte de l'ombre du relief
  calée sur sa grille (plus de décalage à l'échange) ; étiquettes des autres joueurs avec hystérésis au seuil de
  visibilité ; soleil : disque lissé et moins intense (plus de carré dans le halo) ; voile orange du coucher réduit
  (perspective aérienne lue à 36° au moins du soleil, exposition bornée à 1,8).

**Test bloquant** : `tests/e2e/stabilite.spec.js` (dans `check:full`) : par préréglage (Campagne) et par carte (Provence,
Ville, Mer en Bas, Moyen, Ultra), cible lue toujours la même, caméra fixe 10 s puis vol en ligne droite 10 s ; écart moyen
entre images sous un seuil, aucune image isolée (A-B-A), aucun saut isolé.

## Nuages volumiques, visibilité et lumière (30/11/2026, branche chantier/nuages)

Diagnostic chiffré (modules purs, sans carte graphique) puis captures `docs/captures/avant-30-11` et `apres-30-11`
(13 vues, Moyen et Ultra), jugées à l'aveugle : « après » meilleur sur toutes les vues.

- **Nuages** (`CloudField.js`, `CloudMap.js`, `VolumetricClouds.js`) : largeurs de 300 m à 1,5 km (loi de puissance
  tronquée, exposant 2 : médiane ~490 m, 12 % au-dessus de 1 km) sur un pavage de 11,2 km ; base commune par graine
  (niveau de condensation, ±25 m) ; épaisseur selon la couverture (`grow` : 0,8 par beau temps à 1,8 en ciel instable) ;
  mêmes nuages pour tous (graine). Rendu : bruit à l'échelle des nuages (la forme « cubique » venait d'un bruit de
  900 m sur des nuages de 300 m : forme = empreinte extrudée), empreinte en dôme déformée par le bruit, base plate non
  érodée, tiers du bas rempli, base assombrie ; de près : pas de 4 m, historique reprojeté à la profondeur moyenne des
  nuages vus (seconde sortie de la marche) et moitié moyenne 3 × 3 (plus de voile granuleux).
- **Visibilité** : `weather.visibility` (18 km par beau temps, celle du METAR sinon) pour la perspective aérienne et pour
  le jeu (autres avions compris : décision du 30/11/2026). Avant : 4,8 km (brouillard × 2), la moitié du contraste perdue
  à 1 km.
- **Ciel** : aérosols du ciel physique (`atmosphere.mie` : 10, épaisseur optique 0,05 d'un jour clair ; 1,8 donnait un
  horizon 6 à 8 fois plus lumineux que le zénith, contre 2,5 à 3 pour le ciel clair CIE).
- **Exposition** : adaptation partielle, facteur 1,8 × (0,165 / moyenne)^0,2, borné de 1 à 3,6 (moyenne logarithmique
  mesurée en jeu : 0,16 à 0,17 de jour, 0,033 au coucher, 0,12 en cabine). Pleine compensation : sol du coucher relevé au
  niveau de midi sous un soleil orangé, voile jaune olive. Ambiance hémisphérique 0,55 -> 0,3, baissée et bleuie au
  crépuscule (`Graphics.skyLightFactor`).
- **Brume** : lumière diffusée par la brume selon sa fonction de phase (Henyey-Greenstein g = 0,75, plafonnée) au soleil
  reçu par la caméra, plus le ciel ; l'air (Rayleigh) et le fondu du bord du décor (dès 55 % de la limite de vue) gardent
  la couleur de l'horizon. Eau : reflet du ciel calculé dans la direction réfléchie. Ombres des nuages adoucies.
- **Coût** (secteur, 10 avions distants, c172-campagne-exterieur, 20 s) : RTX Ultra 90,5 -> 91,9 i/s, Intel Moyen
  62,6 -> 61,9 i/s : dans le bruit de mesure.
- **Clignotement** : sonde `tools/stabilite.mjs` sur la carte graphique, Ultra et Moyen (RTX et Intel), Campagne et
  Provence, au sol (sur la piste, à l'arrêt puis en roulage), en vol et en changeant de vue (variante `vues`) : aucune
  image isolée qui saute (A-B-A) ; un seul saut par changement de vue (la coupure elle-même).
- Reste : intérieur d'un nuage (trous de ciel à bord net, liseré autour de l'avion : composition à demi-résolution sans
  tenir compte de la profondeur sur les bords).
