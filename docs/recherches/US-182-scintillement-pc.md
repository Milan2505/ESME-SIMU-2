# US-182 — Scintillement grave en Ultra sur ordinateur (rapport n° 9) : enquête

Enquête du 21 au 22/12/2026, branche `chantier/US-182-scintillement-pc` ; correction de la porte de mouvement le
22/12/2026 (§ 7), seuils inchangés.
Carte : `docs/backlog.md`, US-182.

## 1. Le rapport (données seulement)

Rapport GitHub n° 9 : anomalie « scintillement » GRAVE, v1117, ordinateur (RTX 5070 Ti, Chrome 159, D3D11), Provence,
F-15, vue cabine, jour, 313 kt, 1 550 ft, position [-1357, 472, 490], Ultra (auto : oui, antialias 4, TAA, ombres
4096, nuages complets, rapport de pixels 1,1) ; valeurs { images : 13, sur : 24, écart : 0,122, seuil : 0,12 }, fois 2,
t 158,9 s. Cas voisin sur iPhone le 20/12 (R44, écart 0,133) : pas traité ici (un R44 ne roule pas à 200°/s ; à
reprendre à part s'il revient).

Hypothèse de l'analyste, à vérifier : fausse alerte du détecteur en Ultra/TAA juste au-dessus du seuil.

## 2. Ce que mesure le détecteur

- `js/OutputProbe.js` : après la passe finale, chaque image est réduite en une vignette de 32 × 18 cases (luminance
  moyenne de 4 × 4 points par case), relue par la carte graphique avec un peu de retard ; `_turn()` donne pour chaque
  image le mouvement de la caméra depuis l'image précédente : **l'angle entre les deux axes de visée** (-z de la
  caméra) et le défilement du sol (déplacement rapporté à la hauteur), le plus grand des deux.
- `js/AnomalyMonitor.js`, `output()` : sur trois images consécutives jugées a, b, c, écart = moyenne des cases de
  |2b − a − c| / 2, rapportée à la luminance moyenne de b. Images b et c dont le mouvement dépasse `flicker.turn`
  (0,6°) : pas jugées. Alerte quand plus de la moitié des 24 dernières images jugées dépassent 0,12.
- `js/AnomalyThresholds.js`, `flicker: { score: 0.12, frames: 24, share: 0.5, turn: 0.6, minLuma: 0.02 }` : posé le
  03/12/2026 (e3256cb, création du diagnostic), sans source écrite ; vérifié depuis sur les vols du Cessna au KAP 140
  (`tests/e2e/anomalies-vol.spec.js`, 10 min par carte et par préréglage) et sur les salves de
  `tests/sonde-scintillement.test.js` (US-157). Aucun vol de F-15 en figures ne l'a jamais éprouvé.
- `js/sim/Diagnostic.js` : `probe.judged` = phase « vol », hors rejeu, plus de 500 ms après une remise à zéro du TAA.

Point faible relevé à la lecture : la porte de mouvement ne voit pas une rotation **autour** de l'axe de visée (roulis
pur : les deux axes de visée restent confondus, angle 0). En roulis, l'image tourne autour de son centre : un point du
bord se déplace de r × dθ (à 1 000 px du centre et 1,9° par image : ~33 px, une demi-case de vignette).

## 3. Mesures

Outils : `tools/scintillement-vol-realiste.mjs` (nouveau, réutilisable) et `tools/scintillement-sonde.mjs` (palier
rectiligne et manœuvres posées, 21/12/2026). Poste : vraie carte graphique (ANGLE / Direct3D 11), synchronisation
verticale gardée, verrou GPU, réseau coupé, écran 1920 × 1080 à densité 1,25, joueur ordinaire (hors `?test=1`, qui
impose Bas à 30 i/s et retire les arbres), Ultra imposé (réglage automatique coupé). Rapport de pixels obtenu : 1,027
(résolution « auto » d'Ultra ; le 1,1 du rapport n'a pas été repris, l'écran du joueur n'est pas connu).

### 3.1 Avant (21/12/2026) : ligne droite et manœuvres posées — gardé pour comparaison

L'avion était tenu en palier rectiligne au point du rapport (position et vitesse écrites à chaque pas), 20 s par phase :

| Phase (313 kt, 370 m sol) | i/s | Écart médian | 90e | max | Au-dessus | Alertes |
|---|---|---|---|---|---|---|
| caps 0, 90, 180, 270 | 110-120 | 0,002-0,003 | 0,004 | 0,006-0,008 | 0 % | 0 |
| sans HUD / sonde dense / immobile | 110-115 | 0,001-0,003 | ≤ 0,003 | ≤ 0,004 | 0 % | 0 |
| sans TAA | 97 | 0,001 | 0,003 | 0,006 | 0 % | 0 |
| roulis tenu 30 / 90 / 180°/s | 111-115 | 0,009-0,019 | ≤ 0,026 | 0,120 | 0 % | 0 |
| virage 60° / tangage ±15° | 115-117 | 0,006-0,011 | ≤ 0,014 | ≤ 0,020 | 0 % | 0 |
| face au soleil | 115-118 | 0,004 | ≤ 0,008 | 0,019 | 0 % | 0 |
| secousse de caméra 0,3 tenue | 123 | 0,057 | 0,073 | 0,108 | 0 % | 0 |
| secousse de caméra 0,8 tenue | 133 | 0,092 | 0,149 | 0,284 | 25 % | 11 |
| canon tenu / explosions à 60 m / coups reçus | 89-122 | 0,007-0,021 | ≤ 0,060 | 0,237 | ≤ 1 % | 0 |

Conclusion d'alors : rien en ligne droite ni en roulis **tenu** (rotation constante : la dérivée seconde s'annule) ;
seule une secousse de caméra forte et tenue (jamais tenue dans le jeu : amortie en exp(−4 t)) alerte. Vol sans valeur
pour une partie réelle : refait avec le pilote commun.

### 3.2 Vol réaliste (22/12/2026) : pilote commun, 6 min en temps réel

`tests/helpers/vol-realiste.js` (branche `chantier/vol-mesure-realiste`, repris par cherry-pick) : départ en piste à
LFMA, plein gaz et postcombustion 94-95 % du temps, virages serrés jusqu'à 9,2 g, boucles, demi-boucles, tonneaux,
piqués et ressources, passages bas (Aix, LFMA, Vitrolles, étang de Berre), 30 à 36 blocs de 2 km survolés.

| Vol (Ultra, cabine, jour) | i/s | Écarts calculés | Médian | 99e | max | Au-dessus | Alertes du vrai moniteur |
|---|---|---|---|---|---|---|---|
| graine 1, TAA | 123 | 42 595 | 0,008 | 0,039 | 0,519 | 0,2 % (≈ 85) | 2 : tonneau, t 203,1 et 203,5 s (13/24, écart 0,125 ; 18/24, 0,116) |
| graine 2, TAA | 118 | 40 532 | 0,007 | 0,037 | 0,360 | 0,15 % (62) | 2 : piqué t 246,8 s (13/24, 0,134), tonneau t 296,9 s (13/24, 0,19) |
| graine 1, sans TAA (vol différent : 2 récupérations, 52 blocs) | 121 | 38 562 | 0,006 | 0,060 | 1,096 | 0,5 % (188) | 6 : virage serré t 32,7 s (13/24, 0,265), navigation t 60,8 et 61,0 s, piqué t 68,3 (×2) et 68,5 s |

Les alertes calculées par l'outil (même calcul que le moniteur) tombent aux mêmes instants que celles du vrai moniteur
(`anomalies.report`, relevé avec le temps simulé). Signature identique au rapport n° 9 : « 13 sur 24 », écart juste
au-dessus de 0,12, deux fois de suite à quelques dixièmes de seconde.

Par figure (graine 1, TAA ; part des images au-dessus du seuil) : tonneau 4,3 % (max 0,519), piqué 1,2 % (max 0,371),
virage serré 0,1 % (max 0,217), navigation, boucle, demi-boucle, montée, ressource, passage bas, décollage : 0 %.
Graine 2 : tonneau 3,8 %, piqué 0,9 %, toutes les autres figures 0 %.

Rotation de la caméra : **100 % des images au-dessus du seuil** (graine 2 : 62 sur 62) tournent de plus de 0,6° par
image (1,26 à 2,30°) alors que la porte lit 0,23 à 0,50° : c'est du roulis (tonneau ; mise sur le dos avant un piqué).
Sur tout le vol, 4 609 à 4 747 images jugées ont une rotation complète au-delà de 0,6° sans que la porte le voie.

Où : la carte de l'écart par case des images au-dessus du seuil (`carte-alertes.png`) est vive le long de l'arceau de
la verrière et des montants, sombre au centre : c'est le bord de l'image, là où le roulis déplace le plus les pixels.
Les trois images consécutives enregistrées à l'alerte (`alerte-1-image-a|b|c.png`, `alerte-1-ecart.png`) montrent le
soleil, les nuages et l'horizon à trois positions successives (traînée régulière : mouvement), le HUD et la cabine
nets ; aucune alternance de pixels, aucune zone qui clignote. Un objet petit et très lumineux (le soleil, un nuage
éclairé) qui traverse plus d'une demi-case de vignette par image allume une case dans une seule des trois images :
|2b − a − c| est alors grand sans aucun scintillement.

Contre-épreuve (dans l'outil seulement, pas dans le jeu) : même fenêtre, même seuil, porte de mouvement prise sur la
rotation complète de la caméra (angle de R_avant^T R_après) : **0 alerte** sur le vol de graine 2 (4 824 images en plus
non jugées, 11,9 %). Sans TAA, il en reste 2 sur 6 (t 32,7 et 60,8 s, caméra à 0,15-0,5° par image) : voir 3.3.

Le pilote vole en temps réel : même graine, vol proche mais pas identique d'un lancement à l'autre (le vol sans TAA
a pris un autre chemin dès la première minute).

### 3.3 Sans TAA : un autre phénomène, réel celui-là

Sans TAA (réglage « Personnalisé », pas celui du rapport n° 9), deux alertes ne viennent pas du roulis : en virage
serré (t 32,7 s) et juste après (t 60,8 s), la caméra tourne de 0,15 à 0,5° par image, sous la porte même complète.
L'image d'écart (`vol-2026-12-22T18-40-46-224Z/alerte-1-ecart.png`) montre les cumulus traversés par le regard
pendant le virage : grain et lignes de niveau à l'intérieur des nuages qui changent d'une image à l'autre (bruit de
la marche des rayons des nuages volumiques, que le TAA lisse d'habitude). C'est un vrai bruit visible, en Ultra sans
TAA seulement ; il ne touche pas le rapport n° 9 (TAA allumé) et reste hors de cette enquête : à ouvrir en carte à
part si Milan le juge utile (niveau D, nuages).

## 4. Conclusion

- Fausse alerte du détecteur, confirmée. Cause : la porte de mouvement (`OutputProbe._turn`) ne mesure pas le roulis
  autour de l'axe de visée ; en tonneau (environ 230°/s, 1,3 à 2,3° par image à 118-123 i/s), le bord de l'image tourne
  de ~30 px par image, le soleil et les nuages éclairés allument et éteignent des cases de la vignette, et l'écart
  dépasse 0,12 sur 13 images sur 24. Reproduit 4 fois sur 2 vols de 6 min, même signature que le rapport n° 9.
- Hypothèse de l'analyste (« bruit de TAA en Ultra juste au-dessus du seuil ») : en partie seulement. Le seuil est
  bien franchi de justesse (13/24), mais ce n'est pas le TAA : sans TAA, les alertes de roulis restent (piqué à
  t 68,3 s : écarts de 0,8 à 1,1 à 1,2-2,1° par image), et il s'en ajoute d'autres, venues des nuages (3.3). Le TAA
  cache du bruit, il n'en crée pas ici.
- Pas de vrai scintillement visible avec TAA (réglages du rapport) : hors roulis, au plus 0,1 % d'images au-dessus du
  seuil, jamais 13 sur 24 (ligne droite, virages serrés, boucles, passages bas, montées) ; immobile : écart médian
  0,001.
- Relever le seuil ne servirait à rien de sûr (écarts de 0,27 à 0,52 en tonneau) et masquerait les vrais
  scintillements : la correction est dans la porte de mouvement.

## 5. Critères pour la correction (Gherkin, pour Milan)

Seuils inchangés : `flicker` score 0,12, 24 images, part 0,5, porte 0,6°.

- Étant donné le F-15 en vue cabine sur la carte Provence en Ultra avec TAA, en temps réel, quand le pilote de mesure
  commun vole 6 min (graines 1 et 2, tonneaux et piqués compris), alors le moniteur ne lève aucune alerte
  « scintillement » (`node tools/scintillement-vol-realiste.mjs --graine=1|2` ; aujourd'hui : 2 par vol).
- Étant donné une caméra qui tourne autour de son axe de visée de plus de 0,6° par image (roulis pur, axe de visée
  immobile), quand la sonde relit ces images, alors elles ne sont pas jugées pour le scintillement, comme une caméra
  dont l'axe de visée tourne de plus de 0,6° (test Node, faux contexte WebGL : la porte voit le roulis).
- Étant donné une vraie alternance de l'image (salves de `tests/sonde-scintillement.test.js`) à caméra immobile, ou
  pendant un roulis lent de moins de 0,6° par image, quand la sonde la relit, alors l'alerte est levée comme
  aujourd'hui (plus courte salve alertée inchangée : 11 images).
- Étant donné les vols de `tests/e2e/anomalies-vol.spec.js` (4 cartes, 5 préréglages), quand ils sont rejoués après la
  correction, alors aucune fausse alerte nouvelle.

Contrepartie à connaître : avec la porte sur la rotation complète, 11 à 12 % des images d'un vol de F-15 en figures ne
sont plus jugées (roulis rapide), contre 4 % aujourd'hui ; un vrai scintillement pendant un tonneau ne serait plus vu.

## 6. Fichiers

- `tools/scintillement-vol-realiste.mjs` : mesure pendant le vol réaliste (relevés dans `test-results/US-182/vol-*`).
- `tools/scintillement-sonde.mjs` : mesure en palier et manœuvres posées (21/12/2026).
- Relevés (non versionnés) : `test-results/US-182/vol-2026-12-22T18-00-39-868Z` (graine 1, TAA),
  `vol-2026-12-22T18-31-41-849Z` (graine 2, TAA), `vol-2026-12-22T18-40-46-224Z` (graine 1, sans TAA) ; ligne droite :
  `2026-12-21T17-28-53-217Z` à `2026-12-22T16-50-58-295Z`.

## 7. Correction (22/12/2026, après la relecture des critères)

Critères du § 5 relus par Milan le 22/12/2026, validés tels quels (seuils inchangés), contrepartie acceptée ; pas de
carte pour le bruit des nuages sans TAA (3.3) ; cas R44 sur iPhone repris seulement s'il revient.

- `js/OutputProbe.js`, `_turn()` : rotation complète de la caméra d'une image à l'autre, angle de R_après · R_avant^T
  (cos = (trace − 1) / 2, axes x, y, z ramenés à l'unité), jamais moins que l'angle entre les deux axes de visée ;
  défilement du sol inchangé, le plus grand des deux. `AnomalyMonitor.output` et `flicker` inchangés.
- Tests : `tests/sonde-roulis.test.js` (vraie sonde, vrai moniteur, faux contexte WebGL de `tests/helpers/sonde-salves.js`
  avec une caméra posée image par image) : porte égale au roulis pur et au lacet de 0,3 à 2,3° par image, sous
  plusieurs assiettes ; critère 2 : roulis pur de 0,7 à 2,3° par image, alternance qui dure, aucune alerte (avant la
  correction : porte à 0,000°, alerte à l'image 131 à 0,7° par image) ; critère 3 : caméra immobile, roulis de 0,3 et
  0,5° par image, mêmes décalages alertés que sans caméra pour les salves de 10 à 14 images (plus courte : 11 images),
  alternance qui dure alertée à la même image.
- Critère 1, `node tools/scintillement-vol-realiste.mjs --graine=1|2` après la correction (Ultra avec TAA, cabine,
  temps réel, 6 min, verrou GPU, pendant un `npm run check` du train) :

| Vol | i/s | Écarts calculés | Médian | 99e | max | Au-dessus | Alertes du vrai moniteur | Non jugées (mouvement) |
|---|---|---|---|---|---|---|---|---|
| graine 1 (avant : § 3.2) | 119 | 35 939 | 0,007 | 0,023 | 0,153 | 2 (0,0 %) | **0** (avant : 2) | 15,8 % (avant : 3,5 %) |
| graine 2 (avant : § 3.2) | 115 | 35 055 | 0,007 | 0,027 | 0,092 | 0 | **0** (avant : 2) | 15,4 % (avant : 4,3 %) |

  Les 2 images au-dessus du seuil (graine 1) : montée (0,153) et virage serré (0,126), caméra à 0,48 et 0,56° par
  image, isolées. Aucune image jugée malgré une rotation au-delà de 0,6° (avant : 4 609 à 4 747). Relevés :
  `test-results/US-182/vol-2026-12-22T21-45-15-110Z` (graine 1), `vol-2026-12-22T21-52-10-532Z` (graine 2).
- Critère 4 (vols du Cessna de `tests/e2e/anomalies-vol.spec.js`) : `npm run test:anomalies`, joué par le train.
