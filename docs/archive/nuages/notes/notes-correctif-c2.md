# Notes de reprise : correctif des causes 1 et 2 (cible b882a1d)

## Fait
- (démarrage) arbre propre, HEAD 9e01df2 (Version 0.608). Pas de notes antérieures.

## Reste
1. lire code (VolumetricClouds RESOLVE/COMPOSITE, TemporalAA), §5/§6
2. essais un mécanisme à la fois (copies d'essai hors copie de travail ? ou sauve/)
3. mesures après, coût, tests, check, e2e, fixups, messages v2, §5
- (01:30) outils : .nzd/correctif/juge.mjs <essai>[,…] [--detail] (critères contre cible, tableau cible|head|essai ; dossiers
  .nzd/correctif/<essai>-<lot> sinon .nzd/mesure-c2/<serie>-<lot>) ; ecart.mjs <releve.gz> <png> (où ça scintille, fixe) ;
  run.sh <essai> <variante> <copie> <lots> (variante = fichiers js dans .nzd/correctif/v/<variante>/ posés dans
  .nzd/correctif/<copie>/js ; copies complètes copie-a (faite depuis .nzd/verif/copie-sans-empreinte)).
- Cartes du scintillement fixe (ecart-*.png) : cible et HEAD au même endroit (crêtes du relief derrière/devant les nuages,
  bord de l'aile ; coucher : bords des sommets au soleil) ; HEAD 3 à 4 fois plus fort (e2e-005 P99 0,52 -> 2,33).
- iPhone (sans TAA) aussi plus mauvais à HEAD en mouvement : e2e-003 1,05 -> 1,67, cause13-005 0,82 -> 1,31, halo-004 0,61 -> 1,34
  => scMvP99 dû à la passe de résolution de la cause 2 (pas au TAA).
- v1 (cause 1) : TemporalAA cloudsAccumulated : le TAA accumule aussi la part nuages là où sa reprojection (profondeur de la
  scène) tombe à moins de 0,05-0,25 px de la reprojection à la distance des nuages (tCloudsHit = historique des nuages .r,
  VolumetricClouds.outputHit, branché dans Graphics onOutput). Lancé 01:30 sur les 5 lots (copie-a).
- (01:20) v1 cause-1 : scFixP99 0,33 (0,38) [cible 0,32 (0,42), head 1,19 (1,51)] ; scMvP99 1,38 (1,54) inchangé ; sautes
  001/002 1,07/1,49 inchangées ; traînées 6,50 (13,3) [cible 8,08 (19,3), head 2,75] ; dépassements 15 [cible 12, head 17].
  => v1 règle le P99 fixe (cause 1). Reste mouvement + sautes (cause 2).
- v2 = v1 + rejet par distance de scène seulement près de la caméra (sceneNear 0,15-0,3 km) + distance précédente au texel
  le plus proche ; v3 = v2 + historique bilinéaire ; v3b = v2 + distance de reprojection de la cible ; v3c = v2 + mélange
  0,1 et moyenne 0,25 fixes (variante.cjs). rapide.sh = sous-ensemble clé.
- (01:40) v1 seul fait aussi baisser beaucoup le P99 en mouvement (cause02-004 2,01 -> 1,10 ; cause13-003 2,37 -> 0,63 ;
  cause13-001 1,61 -> 0,55) ; restent : montée F-15 (cause01-001/002, e2e-001 : mv ~1,4-1,55 vs 0,8-1,06, sautes 1,07/1,49 vs
  0,57/0,62), cause02-004 mv ~1,0 vs 0,49, iPhone (sans TAA) e2e-003 1,65 vs 1,05, cause13-005 1,31 vs 0,82, coucher grain 2,48 vs 2,12.
- v2 halo : lignes 0,01/0,00/0,01/0,00 (head 0,14-0,21) ; halo RTX 3,51/3,81 (1,07/1,13) inchangé ; iPhone 9,93/1,37 (head 3,49/1,05) !
- v5a (v2 sans aucun rejet par scène) halo : RTX 0/0,90 et 0/0,91, Intel 0/0,72 ; iPhone 9,62/1,28 ; lignes 0,01 sur halo-002.
  => le rejet près de l'avion fait la bande RTX restante ; iPhone pire par autre chose (v5b = v2 avec distance précédente
  bilinéaire, pour voir).
- v3 (bilinéaire) : 004 mv 0,98, e2e-003 1,41, traînées 004 12,3 ; v3c (mélange 0,1 / moyenne 0,25) : 004 1,06 -> peu d'effet.
- en file : v4a/v4b (écart type plancher), v5b, v6a (boîte min/max), v3b (reprojection de la cible).
- (01:50) résultats sous-ensemble (fix/mv/sautes/traînées) :
  v4b (v3 bilinéaire + écart type plancher 5 % de Y) : 004 mv 0,61 ; e2e-005 0,53/0,51 ; e2e-003 iPhone 1,15/1,02 (cible 1,18/1,05) ;
  e2e-001 saute 0,98 mv 1,47 ; traînées 004 12,9.  v6a (v2 + boîte min/max) : 004 mv 0,66, 02-001 0,57.
  v7 (v5a sans blendFar) : saute e2e-001 1,05 inchangée (=> c'est blendPerTexel, pas blendFar ; v3c mélange 0,1 : saute 0,46).
  v5b (v2 + vitesse bilinéaire) iPhone halo 9,87 : texelFetch hors de cause ; iPhone halo-004 = rampe -1,1..-1,4 sous l'avion
  dans toutes les versions (head 3,49/1,05 ; v2/v5a 9,6-9,9/1,28-1,37) : largeur sensible au niveau.
- en file : v8a (v5a + plancher + blendMoving 0,1), v8b (idem + bilinéaire), v4a, v3b.
- plan coût : plus de rejet par scène (lectures g de readHistory supprimées) ; marque « bord d'un objet proche dans le 3×3 »
  calculée par la résolution (signe de gHistoryHit.g) ; composition lit g et marque dans la sortie de la résolution (plus de
  lecture de la tente) ; rien lu sans profondeur (uHasDepth 0).
- (02:05) v8a (v5a + plancher + blendMoving 0,1) : e2e-001 saute 0,47 ✓ ; 01-002 saute 1,20 / mv 1,13 ✗ (0,62/0,80) ; e2e-001 mv 1,55 ✗ ;
  004 mv 0,68 ✗ (0,49) ; 13-003 ✓ ; e2e-005 fix/mv ✓, grain 2,58 ✗ (2,12) ; e2e-003 1,14/1,09.
  Hypothèse grain : la cause 1 a retiré le décalage du TAA de la marche => plus de suréchantillonnage dans le texel
  (grainFige e2e-005 2,08 -> 2,45). v9a/v9b = v8a + rayon de la marche décalé dans son texel (Halton, ±0,25 / ±0,125
  texel, profondeur lue au centre ; reprojection inchangée). Test TAA écrit (tests/volumetric-accumulation.test.js, 6/6).
- (02:25) v8b (bilinéaire) ≈ v8a, traînées plus hautes : Catmull-Rom gardé. v9a/v9b (rayon décalé dans le texel) : grain
  coucher 2,56 (inchangé), traînées e2e-005 24,6 : rejeté.
  v10 = code propre (pas de rejet par la scène, plancher, blendMoving 0,1, marque de bord dans gHistoryHit.g négatif,
  composition lit 4 distances marquées dans la sortie de la résolution au lieu de 4 + 4 de la tente) : sous-ensemble ≈ v8a.
  MAIS halo RTX 13,5 points / 2,8-3,0 niveaux (liseré clair à droite) ; v10e (= v10 sans plancher) : 0/0,99, 0/0,95,
  Intel 0/0,92, iPhone 4,36/1,16 => le plancher fait le liseré. v10c (lecture même surface au bord marqué) : RTX 5,0/1,4 ;
  v10d (+ rejet désocclusion proche) : 5,0/1,4, Intel 0/0,61, iPhone 7,3/1,2.
  Halo lot : scMvP99 cible 0,42/0,42/0,50/0,61 ; fca (cause 1 seule) 0,60/0,60/0,72/0,61 ; head 0,97/0,97/1,54/1,34 ;
  v10 0,76/0,76/1,41/1,36 => la résolution de la cause 2 fait le scintillement en mouvement du lot halo (iPhone compris).
  v10a (v10 sans rejet par vitesse) : e2e-001 mv 1,55 -> 1,14, saute 0,71 (cible 1,05 / 0,57). Hypothèse : dans le nuage,
  profondeur du voisinage bruitée + parallaxe => rejet par vitesse => image fraîche bruitée.
  En file : v10a halo ; v10f (v10a sans plancher) et v10g (v10a, plancher chrominance seule) halo + sous-ensemble.

## Reprise (06/12, agent 2)
- HEAD ff1c767 (= v10, check rouge). Mesures coupées non relancées. Outil scen2.mjs <prefixe> <dossiers,> (un scénario).
- Constats relus : e2e-005 grain cible 2,12 / fca 2,75 / head 2,56 / v1 2,48 / v10 2,58 (cause 1 : TAA plus sur les nuages, composition sans décalage).
  cause01-002 saute cible 0,62 / fca 0,78 / head 1,46 / v1 1,49 / v10 1,17.
- Plan : v11 = v10 sans plancher + boîte min/max (YCoCg+T, voisins de même distance) ramenée vers la moyenne (pas de coin)
  [scMv : v6a min/max 004 0,66 ; halo : v10e sans plancher 0/0,99]. Puis TAA (part plancher) / composition décalée pour le grain.
- (12:40) v11 (boîte min/max YCoCg+T ramenée vers la moyenne, rapport max des 4 composantes) cause02-004 mv 1,05 (v10 0,67) ✗,
  02-001 0,62. v11g (= v11 + composition lue au point décalé par le TAA) : grain coucher 2,59 inchangé => hypothèse
  « grain = décalage du TAA perdu par la composition » REJETÉE ; e2e-001 saute 0,23 (cible 0,57), mv 1,57 ✗.
  v12 = v11 avec rapport sur Y et T seuls, chrominance bornée composante par composante (lancé copie-b : rapide + halo).
  vs1 prête (v/vs1 : variante b882a1d + halo seulement, sans cause 1 ; edit-vs1.cjs).
- (12:45) v11 e2e : 001 saute 0,23 mv 1,55 ; 003 iPhone mv 1,45 (v10 1,09) ; 005 grain 2,62. v12 (Y,T joints, chroma
  par composante) 004 mv 1,04 : pas mieux => c'est le serrage de Y/T. v13 = v11 + boîte par composante (min/max) sauf
  près d'un objet proche (< 0,3 km dans le 3×3 ou distance précédente au point relu) : rapport joint vers la moyenne.
  v14 = v13 sans rejet par vitesse (v10a : e2e-001 mv 1,55 -> 1,14). v12s = v12 + spatial [0,5, 0,5] (grain coucher ?).
  vs1 lancée sur les 5 lots (copie-f). Verrou tenu par test:images d'une autre session depuis 12:41.
- (14:00) v14 (boîte par composante sauf près d'un objet proche, sans rejet par vitesse) : 004 mv 0,76 ; e2e-001 mv 1,31
  saute 0,54 ; iPhone e2e-003 mv 1,08 ; coucher grain 2,72 (pire). v11/v12/v13 arrêtés (chaînes tuées).
  vs1 (b882a1d + boîte jointe vers la moyenne partout + composition à marques) 5 lots : PIRE que la cible partout
  (cause-13 scFix 0,63 / scMv 0,58 ; e2e scMv 0,85 (1,33) ; coucher 0,81/0,85) et halo 5,6 / iPhone 8,2 => la boîte
  jointe fait scintiller. vs2 = vs1 avec boîte v14 (par composante sauf près de l'avion) : la vraie variante de
  l'utilisateur, lancée 5 lots (copie-f). v15 = v14 + CLOUDS_TAA [0,25, 1] (TAA accumule les nuages à petite parallaxe).
- (14:25) v14 halo : 5,24/3,99/4,14/4,81 points (écart 1,46/1,43/1,13/1,51) ✗ ; scMv 0,63/0,63/0,74/0,76 (mieux) ; traînées
  22,9 ✗. => boîte par composante = moins de scintillement mais halo (zone « proche » d'un texel trop étroite).
  v15 (TAA [0,25, 1]) : 004 mv 0,76 -> 0,58 ; e2e-001 inchangé 1,31 ; coucher grain 2,66.
  Grain du coucher : vs1 (cible avec décalage, sans cause 1) 2,14 ≈ cible ; v3/v8b (bilinéaire sans décalage) 2,47-2,58
  => le grain bas de la cible = flou de l'historique relu en bilinéaire à un point décalé par le TAA (marche décalée),
  flou cumulé ~1 texel à l'arrêt. v12s (spatial 0,5) 2,39. v16 (v15 + spatial repos 0,75), v16b (1,0) lancés.
  v17 = v15 + boîte par composante élargie du plancher (5 % Y, 0,02 T) hors objet proche : lancé.

## Reprise 3 (06/12, agent 3)
- Trouvé fini sur disque : vs2 5 lots (copie-f), v16/v16b/v17 sous-ensemble. juge vs2 : NON ATTEINT (cause-1 scFix 0,38 (0,48),
  scMv 0,95 (1,30), 13 dép. ; cause-13 pire 1,05/0,92 ; halo 3,25/3,23/6,12/8,60 points, écart 1,17/1,14/1,86/1,72 ;
  e2e pire 1,28/1,14). v16b : coucher 0,32/0,43, grain 2,16 ; 004 mv 0,56 ; e2e-001 mv 1,32 saute 0,53 ; 01-002 mv 1,16.
- Mécanisme du halo de la famille v14 : le rejet par vitesse retiré (v14) était le seul détecteur de désocclusion de
  l'avion (historique relu sur un texel de l'avion, distance de reprojection ~20 m). v18 = v16b + 4 texels de
  l'historique autour de puv (texelFetch) : rejet si l'un d'eux était sur un objet proche (< 0,3 km) et pas le point
  courant ; lecture bilinéaire (pas de lobes négatifs du Catmull-Rom) près d'un bord marqué d'objet proche.
  v19 = v18 + CLOUDS_TAA [0,5, 2] (montée du F-15). Chaîne .nzd/correctif/chaine-v18.sh (copie-g, copie-h).
- (18:40) v18 halo : RTX 13,9/2,31 et 13,7/2,21 (bande CLAIRE large à droite, +1,7 sur 13 points), Intel 3,40/1,04,
  iPhone 3,75/1,35 ; scMv 0,62/0,62/0,73/0,76 ≈ v14. => rejeter l'historique de désocclusion fait une bande claire
  (comme v2) : REJETÉ. v20 = v18 sans rejet (keep = 1) + boîte moyenne ± k σ (sans plancher, comme v10e qui avait
  halo 0 sur PC) près d'un objet proche seulement (3×3 courant ou 4 texels de l'historique < 0,3 km) ; min/max ailleurs.
  Lancé halo (copie-i, chaine-v20.sh).

## Reprise 4 (10/12, agent 4) : au plus 3 essais (v20 compris), puis conclure
- État trouvé : HEAD 5a3836a, copie de travail = v10 (check rouge). v20 halo coupé (aucun relevé). Lots juge : v16b 4 lots
  en sous-ensemble ; vs2 5 lots complets (variante de l'utilisateur, NON ATTEINT : halo 3,25/3,23/6,12/8,60).
- halo-004 (iPhone) : jamais sous 2 points dans aucun essai (head 3,49, v10 3,60, v10e 4,36) : rampe sombre présente aussi sans
  historique (auteurs : 7,16 / -1,36) => cause 14 candidate, hors de portée de ce correctif.
- Essai 1/3 : v20 sur le lot halo (copie-i), lancé 10/12 (verrou tenu par check:full de panneau-p).
- (10/12 08:45) Essai 1/3 v20 halo (copie-i) : 14,75/1,71 ; 18,57/5,90 ; 16,17/1,65 ; 3,95/1,36 ; scMv 0,62/1,96/0,74/0,75 ;
  lignes 0,0096 (001), 0,0099 (003) => REJETÉ (la boîte min/max loin de l'avion laisse le halo ; famille v14/v16b/v20 close).
- Essai 2/3 : v10e (v10 sans plancher d'écart type : seule variante au halo PC sous les seuils, 0/0,99, 0/0,95, 0/0,92)
  mesurée sur cause-1, cause-2, e2e, cause-13 complets (copie-j, chaine-v10e.sh). Essai 3 réservé (lignes 0,0099 de
  halo-003 : lecture même surface au bord marqué de v10c ; ou part du TAA).
- (09:00) Essai 2/3 v10e, 4 lots complets : NON ATTEINT ; mieux que head presque partout (cause-13 0,68/0,92 contre
  1,34/1,46 ; cause-2 fixe 0,62 (0,99) ; coucher 1,20/1,59 contre 2,71/2,45 ; halo PC 0) mais scMv ≈ head (cause-1
  1,40 (1,62), e2e 1,59 (2,60), halo 1,17 (1,53)) : sans plancher la boîte serrée relance le mélange en mouvement.
- Essai 3/3 v22 = v10 + plancher d'écart type SAUF près d'un objet proche (closest du 3×3 ou g du texel relu < 0,3 km)
  (edit-v22.cjs, copie-j) : d'abord lot halo ; si halo PC ≤ seuils, les 4 autres lots.
- (09:05) Essai 3/3 v22 halo : 5,89/1,40 ; 5,93/1,49 ; 0/0,88 ; 3,59/1,23 ; scMv 0,77/0,77/1,40/1,35 => halo RTX au-dessus
  des seuils : REJETÉ. Plus d'essai (budget de 3 atteint).
- DÉCISION : état final = v10e (meilleur que head sur presque tous les critères, halo PC 0), nettoyé : sigmaFloor et
  boxSigma retirés, e = max(sigma, 1e-4) dans le shader, en-têtes refaits (plus de rejet par la scène). Cible NON atteinte.
- Chaîne finale lancée sur la copie de travail (.nzd/correctif/chaine-final.sh) : cause-2, halo, cause-1 en série apres
  (--garder, docs/captures/.../causes/...), cause-13 et e2e dans .nzd/correctif/final-*, coût lot entier cout-final.
  NE PAS TOUCHER js/ PENDANT LA CHAÎNE. Reste ensuite : tests/volumetric-history.test.js (sigmaFloor, sceneAgreement),
  check, e2e Playwright, §5, messages v2, fixups.

## Reprise 5 (11/12, agent 5) : aucun essai, chaîne finale relancée 11:48, puis test, check, e2e, fixups, messages v2

## Reprise 6 (11/12, agent 6) : limite de consommation levée, but = atteindre la cible
- 11:58 chaîne finale v10e relancée (agent 5 coupé à 11:54, rien de mesuré). Tableau par scénario cible/v10e/vs2 :
  .nzd/tab-v10e.txt. Constat : iPhone (sans TAA) très loin (e2e-003 fix/mv 2,42/2,60 contre 1,18/1,05 ; cause13-005
  1,74/1,60 contre 0,99/0,82 ; halo-004 mv 1,40 contre 0,61) => vient de la résolution seule (cause 1 sans effet sans TAA).
  Hypothèse : effondrement de la boîte jointe quand une composante a un écart type ~0 (T d'un nuage opaque, chrominance
  d'un nuage gris) ; le plancher 5 % Y faisait le liseré clair => v24 = v10e + plancher sur chrominance (5 % Y) et T (0,02)
  seulement, pas sur Y. PC : scMv loin de la cible, vs2 (deux accumulations) l'atteint => v23 = v10e + TAA qui accumule
  la part nuages reprojetée à LEUR distance (candidat C, tCloudsHit.r ; pas près d'un bord marqué ni si le point relu est
  sur un objet < 0,3 km ; poids smoothstep(0,7, 0,3, seen)).
- 12:03 chaîne .nzd/correctif/chaine-r6a.sh : v23 (copie-j) puis v24 (copie-i), sous-ensemble rapide + lot halo.
- halo-004 (iPhone) : avant la cause 2, « sans historique » donnait 0 / 1,00 (.nzd/causes/halo/essai-sans-historique-autres) :
  la rampe sombre sous l'avion (image ×8 .nzd/causes/cause-02/v8-halo-004-iphone-palier.png) vient de l'historique.
  iPhone : nuages à 1 / rapport de pixels (texel = 1 point), sans TAA. Sondes chaine-r6b.sh (halo-004 seul, copie-h) :
  i1 sans rejet par vitesse, i2 moyenne du voisinage fixe 0,25, i3 mélange fixe 0,08, i4 reprojection à la profondeur brute.
- (12:45) v23 (TAA candidat C) : 02-004 mv 1,49 -> 0,88 (cible 0,49) ; 02-001 0,81 -> 0,61 ; coucher e2e-005 fix/mv 0,57/0,50 ✓
  mais grain 2,66 ✗ (2,12) ; e2e-001 mv 1,67 ✗ saute 0,36 ✓ ; 01-002 mv 1,31 saute 1,18 ✗ ; halo mv 0,74/0,74/1,36/1,39,
  halo 0 PC, lignes 0. => utile mais la résolution reste le gros du scintillement en mouvement (iPhone : halo-004 1,39,
  résolution seule). ATTENTION : v10e e2e-003 (iPhone) 2,42/2,60 semble aberrant (head 1,38/1,67, v23 1,25/1,40, alors
  que le TAA ne joue pas sur iPhone) : la chaîne finale le remesure.
- v25 = v10e + boîte min/max par composante (YCoCg+T) loin d'un objet proche, jointe moyenne ± kσ près (3×3 avec un texel
  < 0,3 km plus proche que le point, ou texel relu sur une autre surface < 0,3 km), rejet par vitesse GARDÉ (v13 jamais
  mesuré ; v14 = sans rejet par vitesse : halo 5,2). chaine-r6c.sh (copie-g) : halo puis sous-ensemble.
- (12:50) v24 (plancher chrominance 5 % Y + T 0,02, pas sur Y) : e2e-003 iPhone 1,17/1,09 (cible 1,18/1,05) ; 13-003 0,25/0,23 ✓ ;
  02-004 mv 0,68 ; coucher 0,47/0,47 mais grain 2,71 ✗ ; e2e-001 mv 1,60 ✗. Montée du F-15 : v10a (sans rejet par vitesse)
  avait 1,14 => v27 = v26 + rejet par vitesse seulement si le texel relu était sur un objet < 0,3 km (before.y) ;
  v26 = v23 + v24. chaine-r6d.sh (copie-b v27, copie-a v26) : sous-ensemble + halo.
- grainFige du coucher (motif figé de la demi-résolution) : la cible le moyennait par la marche décalée (TAA) + TAA qui
  accumule les nuages. v28 = v26 + marche avec la projection décalée (Graphics : setProjection après jitterCamera ;
  le TAA accumule maintenant les nuages par le candidat C, le décalage y est compensé). chaine-r6e.sh (copie-c).
- 13:20 chaîne finale v10e ARRÊTÉE par moi (v10e n'est plus l'état final ; GPU partagé avec des tests sans verrou d'autres
  sessions : cause02-003 en échec « plus de 120 s ») ; captures cause-02/apres remises à HEAD (git show), résultat partiel
  gardé dans .nzd/correctif/v10efinal-cause-2. La chaîne finale sera rejouée sur l'état retenu.
