# Notes de reprise : cause 2 (reprojection, rejet, boîte YCoCg, mélange adaptatif, halo)

## Fait
- Démarrage : rien de non commité. HEAD 82395a4.
- Lancé : .nzd/causes/cause-02/juste-avant.sh (lots cause-2, cause-1, e2e en « juste avant » ; sorties
  .nzd/causes/cause-02/juste-avant, juste-avant-c1, juste-avant-e2e). Halo juste-avant : .nzd/causes/halo/juste-avant.

## Reste à faire
- lire le shader RESOLVE, concevoir, tests Node, mesures, commit.

## Étape 1 (19:15) : juste-avant fait
- juste-avant cause-2 : 22 dépassements ; traînées méd 7,27 pire 8,96 ; scFixeP99 méd 1,01 pire 1,58 ; grain méd 1,50 pire 1,69.
- juste-avant-c1 : 16 dép. ; juste-avant-e2e : 22 dép. (refait avec le moteur HEAD restauré : la 1re passe a
  chevauché ma modification). Halo juste-avant : .nzd/causes/halo/juste-avant (19,5 / 6,2 ...).
- Lecteur : node .nzd/causes/cause-02/lire.mjs <dossier>...

## Étape 2 : code v1 écrit (non commité)
- js/VolumetricClouds.js : CLOUD_HISTORY, cloudHistoryBlend, sceneAgreement, velocityAgreement, reprojectionDistance,
  toYCoCg/fromYCoCg, clipToBox ; RESOLVE_SHADER refait (historique MRT : textures[1] RGFormat = distance de
  reprojection m, distance scène km) ; uBlend = blendStill (0,06) ou 1.
- tests/volumetric-history.test.js (6 tests, modèle 2D du halo) ; tests adaptés : volumetric-accumulation (blendStill),
  volumetric-precision (regex reproject). Copie de sauvegarde : .nzd/causes/cause-02/sauve/ (v1).

## Étape 3 : mesure v1 (essai.sh v1 -> .nzd/causes/cause-02/v1, v1-halo)
- cause-2 v1 : 21 dép. ; traînées méd 7,64 pire 10,8 (pire qu'avant) ; scFixeP99 méd 1,35 pire 1,60 (pire) ; grain mieux.
  Lecture : boîte k=1 trop serrée à l'arrêt (scintillement), mélange 0,06 lent après l'arrêt (traînées).
- halo v1 : halo-002 4,2 pts / +3,3 (liseré sombre parti ; reste bord CLAIR à 1-3 pts, +2 à +4). Piste : bloom (« halo
  lumineux », passe après le TAA) ou TAA. Outil d'essai copié : .nzd/causes/cause-02/essai.mjs (variantes sans-bloom,
  sans-taa-bloom ajoutées).
- v2 préparée (pas encore en place) : .nzd/causes/cause-02/v2.cjs -> sauve/VolumetricClouds-v2.js (Catmull-Rom,
  boîte k 2 -> 1 selon le déplacement, mélange accéléré selon l'écart à la moyenne en écarts types).
- v1 halo (4 scén.) : 001 4,38/+3,5 ; 002 4,21/+3,3 ; 003 3,65/+2,3 ; 004 iPhone 8,09/-1,34 (bas, -1,1 à -1,3 jusqu'à
  6 pts+). PC : bord clair à 1-3 pts. Traînées du lot halo 10,8 -> 14 (pire).
- Traînées : courbe details.trainees.ecarts décroît lentement (1,2 -> 0,7 en 30 images, plancher 0,57) même juste
  avant : c'est surtout le BRUIT qui se résorbe après l'arrêt (mélange rapide en mouvement -> plus de bruit). Idée v3 :
  moyenne spatiale du voisinage qui croît avec la part de l'image courante (bruit constant en mouvement et à l'arrêt).
- v2 en mesure (essai2.sh v2 sans-bloom sans-taa-bloom) ; tests mis à jour pour v2 (tests-v2.cjs appliqué).
- v2 cause-2 : 20 dép. ; traînées 7,85/5,33/11,4/4,79/6,54 (méd 6,54 ; juste-avant 7,27) ; scFixeP99 méd 1,35 ;
  traînées : 1res images mieux, mais longue queue (~30 images) partout, juste-avant compris -> soupçon : exposition
  automatique (constante 1,2 s, temps réel). Diag lancé (diag.sh : base / exposition-figee / sans-taa-scene sur
  cause02-003, code v2). v3 préparée : sauve/VolumetricClouds-v3.js (moyenne spatiale selon blend).
- v2 halo : 001 4,05/+3,33 (bord clair 1-3 pts), traînées 18,7 (pire : v1 14, juste-avant 10,8) ; 004 iPhone 7,52/-1,28
  (bas : -1,0 à -1,3 sur 7+ pts, large). Essai sans-bloom (v2) : 4,08/+3,36 -> PAS le bloom. Image contraste x8
  (.nzd/causes/cause-02/v2-sans-bloom-palier.png) : traînées sombres disparues, liseré clair fin le long de la silhouette
  (déjà là « sans historique » de l'agent du halo) ; lignes fines claires à travers le nuage (déjà là avant).
  Outil : node .nzd/causes/cause-02/contraste.mjs <releve.gz> <png> palier 8.
- Essai sans-taa-bloom (v2, halo-001) : halo 0 / 0,8 -> le bord clair vient du TAA. Correction préparée :
  .nzd/causes/cause-02/taa.cjs -> sauve/TemporalAA-v4.js (voisinage du TAA : voisins d'une autre distance pondérés par
  smoothstep(0,5, 1, seen) ; neighbourWeight, NEIGHBOUR_DEPTH 0,1, uNearFar). Test ajouté dans
  tests/volumetric-history.test.js (échoue tant que TemporalAA.js n'est pas modifié).
- Diag iPhone lancé ensuite (diag2.sh : base / sans-ao sur halo-004, code v2).

## Étape 4 (19:50) : v4 installée (non commitée)
- js/VolumetricClouds.js = sauve/VolumetricClouds-v3.js (v2 + moyenne spatiale selon la part de l'image courante,
  spatialWeight, CLOUD_HISTORY.spatial [0,25, 0,6]) ; js/TemporalAA.js = sauve/TemporalAA-v4.js. Tests verts (25).
- Verrou GPU très disputé (test:images de prechauffage-voix, 25 min+) : diag.sh / diag2.sh arrêtés (jamais lancés).
  Nouveau : lot.sh <nom> [variante:scénario ...] = un seul processus essai.mjs base pour cause-2 (5) + halo (4), puis
  variantes. Lancé : lot.sh v4 exposition-figee:cause02-003 sans-ao:halo-004 -> .nzd/causes/cause-02/v4*.
- v4 (lot.sh v4) : halo inchangé (001 4,23/+3,47, 003 3,69/+2,42, 004 8,14/-1,29) -> la boîte du TAA n'y est pour
  rien : TAA remis d'origine (sauve/TemporalAA-orig.js) ; sans-ao iPhone : 8,06/-1,29 (pas l'AO). Traînées 003 11,4,
  queue = mélange à l'arrêt 0,06 (0,94 par image mesuré) ; exposition figée : 11,4 -> 9,7 (une part). scMvtP99 pire
  (004 1,03 -> 2,12) : mélange en mouvement trop rapide (0,3). Carte des traînées : bords des nuages
  (.nzd/causes/cause-02/carte-trainee.mjs).
- Hypothèse du bord clair : fuite MSAA (pixel « avion » par la profondeur, couleur mêlée de ciel ; composé avec T~1),
  étalée par le décalage du TAA. Correction : compo.cjs (pixel côté proche d'un bord : moitié composé avec les nuages
  de derrière).
- v5 installée (VolumetricClouds-v5 = v3 + compo.cjs + réglages box [1,5, 1], still 0,08, moving 0,2, perTexel 0,03,
  far [1,5, 3,5], spatial [0,25, 0,5], velocity [1,5, 4]) ; TAA d'origine. tests/volumetric-history.test.js importe
  encore TemporalAA (test du TAA à retirer si le TAA reste d'origine). Lancé : lot.sh v5.

## Étape 5 : cause du liseré clair trouvée (v6, v7)
- Variantes v5 sur halo-001 : nuages-pleins (TAA, nuages pleine résolution) 0 / 0,83 ; sans-taa-demi (TAA coupé,
  demi-résolution) 4,65 / 3,36 -> le liseré vient de la demi-résolution des nuages, pas du TAA.
- Profil par côté (.nzd/causes/cause-02/profil.mjs <releve.gz> palier) : liseré à 2-3 points de la silhouette.
- v6 (sauve/VolumetricClouds-v6.js, compo2.cjs + compo2-corps.txt) : composition, couronne 4 × 4 quand aucun des quatre
  texels n'est à la distance du pixel (remplace compo.cjs 50/50, sans effet). Lot v6 : halo 4,39/3,44, 4,38/3,40,
  3,71/2,53, iPhone 4,17/1,16 : inchangé (cas rare : traits plus fins qu'un texel).
- Cause : Catmull-Rom de l'historique (empreinte 4 × 4, lobes négatifs) relu sur l'avion (presque transparent) pour
  un point de nuage voisin : dépassement clair, reprise à chaque image, borné par la boîte : +0,016 (4 niveaux) dans le
  modèle d'une ligne (test « liseré clair » de tests/volumetric-history.test.js : 0,0156 avant, -0,0009 après).
- v7 (sauve/VolumetricClouds-v7.js, v7.cjs + v7-corps.txt) : readHistory(uv, dist, out agree) : distances lues aux
  5 points du Catmull-Rom ; une autre surface -> bilinéaire limité aux texels à la même distance, keep = agree.
  Tests Node verts (21). Lancé : lot.sh v7.
- Correction de la lecture : « sans historique » (essai de l'agent du halo, code d'origine) montre le MÊME liseré clair
  (profil : 2,88 à 2 pts en haut, 3,87 à 3 pts en bas) -> pas (seulement) le Catmull-Rom. Vraie cause trouvée : filtre
  en tente de la composition (4 lectures bilinéaires à ±0,5 texel = 3 × 3 texels) pris quand les QUATRE texels voisins
  sont à la distance du pixel ; il lit encore un texel de l'avion à 2-3 points de lui. v8 (v8.cjs) : distance tHit.g
  lue aux 4 points de la tente ; écart > 3 % -> branche attentive à la profondeur. v7 (CR) gardé. Lot v7 arrêté avant
  d'avoir la carte graphique (remplacé par v8). Tests : compo-test.js dans tests/volumetric-history.test.js (10 verts).
  Lancé : lot.sh v8.
- Lot v8 : halo 001 3,72/1,09 ; 002 0/1,06 ; 003 0/0,55 ; iPhone 5,11/-1,17 (rampe sombre sous l'avion, -1,2 -> 0 sur
  30 pts, AUSSI sans historique : 7,16/-1,36 -> pas l'historique). Liseré clair parti (contraste ×12 : rien).
  cause-2 : 20 dépassements (juste-avant 22) ; scMvtP99 004 1,03 -> 2,12 (régression), traînées 6,55/3,38/9,25/3,05/5,62.
- v9 (sauve/VolumetricClouds-v9.js) : box [1,5, 1,25], blendMoving 0,15, blendPerTexel 0,025 (scMvtP99) ; en-tête du
  fichier à jour (entete.cjs). npm run check vert (671). Lancé : lot.sh v9.
- Lot v9 : cause-2 20 dép. ; traînées 6,65/3,50/9,38/3,07/5,55 ; scMvtP99 004 2,09. Halo 001 3,71/1,06 ; 002 3,97/1,12 ;
  003 0/0,64 ; iPhone 3,44/-1,05 (palier ; virage 0 partout).
- scMvtP99 004 (1,03 juste-avant -> ~2) : essais sur 004 (essai.mjs) sans-vitesse 2,02, sans-empreinte 2,09, sans-tente
  1,99, boite-large (k 2,5) 1,90, sans-moyenne 2,07 : aucun ne l'explique ; déjà 1,84 en v1. Reste, noté.
- v9 retenue. Chaîne finale lancée : .nzd/causes/cause-02/final.sh (e2e, apres, halo apres -> docs/captures/...,
  cause-1, e2e lot, coût). Après : §5, version.sh, commit (message .nzd/commit-msg-cause-02.txt).
- FAIT : commit 8b16d7d (cause 2, version 0.607). Mesures après : docs/captures/.../cause-02/apres, halo/apres ;
  .nzd/causes/cause-02/apres-c1, e2e, cout (1,035 RTX, 1,017 Intel).
