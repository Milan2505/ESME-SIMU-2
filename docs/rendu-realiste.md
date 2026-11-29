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
