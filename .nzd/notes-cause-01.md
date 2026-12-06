# Notes de reprise, cause 1 (double accumulation, marche sans décalage du TAA)

Départ : b882a1d, copie propre. Outil de lecture : `node .nzd/causes/cause-01/lire.mjs <dossier>...` (tableau des métriques visées).

## Étape 1 : mesure « juste avant » (FAIT)
`.nzd/causes/cause-01/juste-avant/` (b882a1d). Lot entièrement sur Campagne : « juste avant » ≈ « avant » d'origine.
scénario : scFixe / P99 / scMvt / P99 / traînées / images / sautes / montéeIrr
- avant 001 : 0,054 / 0,079 / 0,333 / 1,053 / 5,00 / 14 / 0,575 / 0,162
- avant 002 : 0,024 / 0,089 / 0,322 / 0,790 / 8,28 / 18 / 0,613 / 0,128
- avant 003 : 0,086 / 0,409 / 0,114 / 0,331 / 11,2 / 11 / 0,101 / 0,130
- avant 004 : 0,082 / 0,356 / 0,228 / 1,197 / 19,5 / 20 / 0,079 / 0,131 (grain 1,546)
- avant 005 : 0,076 / 0,465 / 0,138 / 0,345 / 6,96 / 6 / 0,050 / 0,043
- juste-avant 001 : 0,053 / 0,077 / 0,331 / 1,052 / 4,63 / 14 / 0,574 / 0,167
- juste-avant 002 : 0,024 / 0,088 / 0,322 / 0,797 / 8,14 / 18 / 0,626 / 0,148
- juste-avant 003 : 0,066 / 0,318 / 0,104 / 0,248 / 8,95 / 10 / 0,025 / 0,095
- juste-avant 004 : 0,079 / 0,345 / 0,226 / 1,215 / 19,3 / 21 / 0,056 / 0,080 (grain 1,546, grainFige 1,514)
- juste-avant 005 : 0,070 / 0,424 / 0,137 / 0,331 / 8,02 / 7 / 0,047 / 0,038
Dépassements juste avant : traînées et traineesImages partout (seuils 1 et 6), grain + grainFige sur 004.

## Plan
1. Base commune : Graphics.render donne à la passe des nuages la projection AVANT le décalage du TAA (clouds3d.setProjection) ; mesurer seule (`sans-decalage`).
2. Variante A : composition des nuages écrit T dans l'alpha de l'image ; TAA : part accumulée = alpha (mélange 1 − 0,9 × T, netteté × T). Historique des nuages gardé.
3. Variante B : avec TAA, résolution des nuages sans historique (uBlend 0,999 pour l'essai : la sonde lit uBlend === 1 comme une remise), TAA reprojette à la profondeur des nuages (tHit.r) quand T < 0,6.
4. Choix par la mesure, puis nettoyage : une seule variante dans le code.
Pièges repérés : la sonde lit `resolve.uniforms.uBlend === 1` (remise), `targets[_index]` (masque), `march/resolve/composite.render` (coût).

## Étape 2 : base commune (FAIT dans le code, non commité) — mesure `.nzd/causes/cause-01/sans-decalage/`
Code : `VolumetricCloudsPass.setProjection(matrix)` + `_projection` ; `Graphics.render` l'appelle avant `taa.jitterCamera()`.
Mesure base seule (double accumulation gardée), juste-avant -> sans-decalage :
- monteeIrr : 0,167/0,148/0,095/0,080/0,038 -> 0,056/0,056/0,069/0,023/0,009 (nette baisse : les nuages ne tremblent plus)
- scFixe médiane 0,066 -> 0,052 ; P99 0,318 -> 0,218
- grain MONTE (image plus nette, le flou bilinéaire du double décalage a disparu ; le TAA renforce encore la netteté des nuages) : 003 1,29 -> 1,92 ; 004 1,55 -> 2,03 ; 005 1,22 -> 1,58 (seuil 1,5) ; grainFige pareil
- traînées MONTENT : 003 8,95 -> 15,3 (10 -> 20 images) ; 004 19,3 -> 24,4 ; 005 8,0 -> 9,0 ; 001/002 stables (4,45 / 8,05)

## Étape 3a : variante A mesurée — `.nzd/causes/cause-01/variante-A/`, code dans `.nzd/causes/cause-01/variante-A.patch` (base + A)
A = composition écrit T dans l'alpha (blendDstAlpha Zero) ; TAA : seen = alpha, mélange mix(1, blend, seen), netteté × seen.
sans-decalage -> A :
- traînées : 4,45/8,05/15,3/24,4/9,0 -> 3,56/6,73/7,69/10,8/1,97 ; images 13/18/20/24/8 -> 11/16/5/9/0
- scFixe : 0,052/0,023/0,052/0,059/0,059 -> 0,066/0,038/0,218/0,236/0,207 (seuil 0,5) ; P99 0,077/0,083/0,218/0,294/0,409 -> 0,207/0,175/0,858/1,279/1,243 (seuil 1 : 004 et 005 dépassent)
- scMvt : 0,331/0,321/0,108/0,219/0,136 -> 0,385/0,355/0,207/0,307/0,247 ; P99 max 1,287
- grain 0,562/0,506/1,842/1,990/1,549 ; montéeIrr 0,068/0,046/0,132/0,022/0,041 ; sautes 0,68/0,78/0,03/0,11/0,08
Lecture : une seule accumulation à 1/10 laisse plus de bruit temporel (le TAA le divisait encore par ~4), mais deux fois moins de traînées.

## Étape 3b : variante B mesurée — `.nzd/causes/cause-01/variante-B/`, code `.nzd/causes/cause-01/variante-B.patch` (script `vers-B.mjs` depuis A)
B = avec TAA, résolution des nuages sans historique (uBlend 0,999), TAA reprojette à la profondeur des nuages (tHit.r) quand T < 0,6, netteté × T.
- traînées : 0,27/0,30/0,31/2,26/0,10 ; images 0 partout
- scFixe : 0,174/0,142/1,074/0,896/0,761 (seuil 0,5) ; P99 0,33/0,29/5,49/4,47/5,37 (seuil 1)
- scMvt : 0,759/0,803/0,970/1,261/0,903 (seuil 0,75) ; P99 2,16/2,59/4,25/2,51/3,44
- sautes 5,92 (1) / 5,13 (2) / 0,26 / 0,11 / 0,09 ; montéeIrr 0,199 / - / 0,902 / 0,154 / 0,117 ; grain 0,57/0,52/2,00/2,02/1,84
- 28 dépassements (A : 16 ; juste avant : 12 ; base seule : 17)
Lecture : la boîte de variance 3 × 3 du TAA en pleine résolution suit le bruit de la marche (1 point par pixel, demi-résolution agrandie) : presque rien n'est lissé.
Essai B2 à faire pour être juste : voisinage du TAA au pas de 2 points (texel de nuage) sur les pixels de nuage.

## Étape 3c : B2 mesurée — `.nzd/causes/cause-01/variante-B2/`, code `variante-B2.patch` (B + voisinage du TAA au pas de 2 points sur les pixels de nuage)
- scFixe 0,083/0,056/0,404/0,374/0,271 ; P99 0,14/0,14/2,58/2,19/1,88 (seuil 1 : 3 dépassent)
- scMvt 0,518/0,549/0,382/0,744/0,367 ; P99 1,33/1,60/1,51/1,64/1,22 (seuil ? : 3 dépassent)
- traînées 0,44/1,87/4,64/6,08/0,46 ; images 1/0/0/3/0
- sautes 5,51 (1) / 5,04 (2) / 0,10 / 0,09 / 0,06 ; montéeIrr 0,151/0,065/0,489/0,109/0,042 ; grain 0,55/0,51/1,65/1,82/1,49 ; clignotementLointain dépasse sur 003
- 18 dépassements (A : 16)

## DÉCISION : variante A (code remis à A par `git apply variante-A.patch`)
Raisons : A meilleure sur les 4 scintillements, les sautes, la montée ; B2 meilleure sur les traînées seulement ; métriques visées hors seuil : A 10, B2 13, B 22.
B impose en plus deux chemins (historique pour iPhone / iPad sans TAA, TAA pour PC) ; A garde un seul historique, que la cause 2 améliore pour tous.
Restes de A à dire : scFixeP99 1,28 / 1,24 (004, 005 ; seuil 1) : une seule accumulation à 1/10 -> cause 2 (mélange adaptatif) ; grain démasqué (causes 3, 5) ; traînées 2 à 10,8 (cause 2).

## Reste à faire
- regarder les images A (002 cabine : HUD ; bords avion / nuage)
- test Node tests/volumetric-accumulation.test.js ; commentaires d'en-tête (VolumetricClouds, TemporalAA, Graphics) ; MemoryInventory : rien ajouté
- npm run check ; e2e nuages-rendu + stabilite ; apres (--garder) ; lot e2e ; coût ; §5 ; version ; commit

## Étape 4 : code définitif (variante A) + test (FAIT, non commité)
- `.nzd/causes/cause-01/final.patch` = diff js/ définitif (commentaires compris) ; test `tests/volumetric-accumulation.test.js` (5 tests ; 4 échouent sans la correction, vérifié).
- Images A regardées (004 ext, 002 cabine) : identiques à l'œil à juste-avant.
Reste : npm run check ; e2e ; apres --garder ; lot e2e ; coût ; §5 ; version ; commit.
- check vert (651 tests), e2e nuages-rendu + stabilite verts (15/15) sans refaire les références

## Étape 5 : mesures de la variante retenue
- « après » : docs/captures/nuages-zero-defaut/causes/cause-01/apres/ = mêmes chiffres que variante-A (banc déterministe). lignesH 004 : 0,654 (juste avant) -> 0,905 (seuil 0,7), déjà 0,909 avec la base seule.
- lot e2e (.nzd/causes/cause-01/e2e, contre .nzd/causes/cause-13/e2e = moteur d'avant) :
  - e2e-003 iPhone (sans TAA) : IDENTIQUE (scFixe 0,224, P99 1,180, traînées 6,04, grain 4,498) -> rien ne change sans TAA
  - e2e-001 = cause01-001 ; e2e-002 : scFixe 0,064 -> 0,200, P99 0,26 -> 0,84, traînées 7,46 -> 7,64 (images 9 -> 6), grain 0,97 -> 1,32, montéeIrr 0,157 -> 0,122
  - e2e-004 : inchangé (sautes 64, remises 5 : déjà là)
  - e2e-005 (coucher ?) : scFixe 0,094 -> 0,411 ; P99 0,58 -> 2,60 (seuil 1) ; scMvtP99 0,64 -> 1,91 ; grain 2,12 -> 2,75 ; traînées 11,2 -> 5,0 ; images 6 -> 0
- Lecture : deux filtres en cascade (1/10 puis 1/10) écrasent l'écart d'une image à la suivante 4 à 5 fois plus qu'un seul, à amplitude de bruit presque égale (+26 %).
- Essai en cours : mélange de l'historique des nuages à 1/20 (une seule accumulation réglée) : `.nzd/causes/cause-01/A-blend20` et `e2e-blend20`. Si pas net : garder 1/10 et donner les chiffres à la cause 2.
- Essai 1/20 (FAIT, REJETÉ, code remis à 1/10 = final.patch) : scFixe 0,059/0,027/0,121/0,148/0,118 ; P99 0,20/0,17/0,47/1,20/0,73 ; mais traînées 7,9/14,0/19,1/31,4/11,2, images 24/29/28/30/12 (pire que juste avant). e2e-002 : P99 0,46, traînées 23,2 ; e2e-005 : P99 1,74, traînées 8,8.
  -> un mélange fixe ne gagne pas sur les deux : il faut le mélange adaptatif de la cause 2 (lent à l'arrêt, rapide en mouvement).
Reste : coût ; §5 ; version ; commit.

## Étape 6 : coût
- 1er relevé (.nzd/causes/cause-01/cout, machine calme, aucun passage perturbé) : gpuNuages B/A RTX 0,999 (bruit 0,2 %), Intel 0,998 (0,2 %) ; taa 1,000 / 0,995 ; image Intel 1,002 ; image RTX 1,297 « rendu » 2,79 -> 4,24 ms : BRUIT de la passe rendu (voir 2e relevé), pas la correction.
- 2e relevé RTX seul, 3 tours (.nzd/causes/cause-01/cout-rtx-2) : « rendu » de 2,6 à 4,8 ms dans les DEUX copies (A 4,74 / 4,25 / 3,26 ; B 4,81 / 2,66 / 2,61) ; gpuNuages 1,050 (bruit 1,6 %) alors que marche 1,006, résolution et composition égales : l'écart est dans la nappe / bouffées dessinées dans la passe rendu, bruyante ce jour.
- 3e relevé en cours (.nzd/causes/cause-01/cout-3), code définitif.
Code définitif = final.patch + final2.mjs (2 commentaires). Tests 14/14 (accumulation, clouds, temporal-aa).
