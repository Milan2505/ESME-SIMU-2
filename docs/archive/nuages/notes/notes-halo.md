# Notes de reprise : halo autour de l'avion (mission « halo », 05/12/2026)

## État
- Démarrage : aucun travail non commité, HEAD fcaca60.
- Capture utilisateur regardée : bande sombre et granuleuse sous les ailes et le stabilisateur, ~15-20 px, au-dessus presque rien.

## Décisions (conception)
- Manœuvre nouvelle 'palier-virage' (C172) : jouée SEULEMENT dans les lots écrits (glouton et basesRtx l'écartent :
  sinon tous les scénarios rtx/intel/iphone changent). Exclusion : seulement position 'dans'.
- Mouvement de 4 s pour cette manœuvre (images() selon la manœuvre) : palier 0-1,5 s, mise en virage 20°/s jusqu'à 30°
  (1,5-3 s), virage tenu 3-4 s. Phase fixe 1,5 s = cas « sans défilement ».
- Lot 'halo' (4 scénarios, lots partagés rtx/intel/iphone), dossier causes/halo.
- Silhouette : profondeur de la scène (< 60 m), pleine résolution, une image sur 4 à 60 i/s (15 par s), recadrée sur
  la boîte de l'avion + 50 points ; luminance du même recadrage.
- Métrique : rayons le long de la normale à la silhouette, référence = droite ajustée sur 32-48 points, profil par
  secteur (haut, bas, gauche, droite), largeur = dernière distance d'un écart >= tau continu à partir de 3 points.

## Fait

## Reste à faire
1. scénarios matrice (4) + lot halo
2. silhouette dans la sonde
3. métrique halo + seuil + tests
4. preuve (essais)
5. références avant (référence + juste-avant)
6. doc
7. check, commit

## Fait (au fil de l'eau)
- Étape 1 code : matrice (palier-virage, MANOEUVRES_ECRITES, MOUVEMENT_PROPRE 4 s, lot halo 4 scénarios dans rtx/intel/iphone,
  avecSilhouette), pilote (palier 1,5 s + roulis 20°/s, test), tests matrice adaptés (+1 test) : verts.
- Étape 2 code : sonde SILHOUETTE {distance 60, marge 56, parSeconde 15}, relevé silhouettes ; banc optionsSonde(silhouette),
  dossiers causes/halo et releves/<serie>/halo, --masques écrit <id>.silhouette-<phase>.png, details.halo gardé.
- Étape 3 code : metriques HALO, distanceSilhouette, rayonsHalo, largeurHalo, halo, silhouettesParPhase ; 4 tests verts.
  Seuils halo (max 2 points) et haloEcart (max 1 niveau) écrits, plancher null -> test seuils rouge tant que non mesuré.
- Ids d'avant : .nzd/ids-avant-halo.json (261) ; après : 265, aucun perdu.
- Premier essai live (halo-001, copie de travail) : halo 19 points, écart -6,2 (sombre) ; palier 19 (gauche), virage 17 ;
  images à contraste renforcé (.nzd/causes/halo/contraste.mjs) : traînées sombres RADIALES vers le bas depuis le
  stabilisateur et les ailes (le long du défilement) -> piste historique (reprojection d'un texel « sur l'avion »).
  Phase fixe : fond structuré (bord de nuage vu après le virage), profil fixe peu fiable (structure figée).
- Relevé gardé : 18,7 Mo (4 s de mouvement + silhouettes).
- Chaîne lancée : .nzd/causes/halo/chaine1.sh (juste-avant 4 scénarios + essais sur halo-001, puis halo-004/003) ;
  journal .nzd/causes/halo/chaine1.log ; lecteur : node .nzd/causes/halo/lire.mjs <dossier> --profils
- (18:30) chaine1 FINIE. Métrique : penteMax 0,3 ajouté (référence trop pentue écartée ; sans lui, essai sans historique
  donnait un faux liseré clair de 27 points à la lueur du soleil près du saumon droit). Test « lueur » ajouté (5 tests halo verts).
- juste-avant remesuré (--remesurer, métrique finale) : 001 19/6,18 ; 002 19/6,18 ; 003 20/5,80 ; 004 19/3,89.
- Essais halo-001 (métrique finale, refaire.mjs) : sans-ao 19/-6,18 ; sans-taa 19/-6,49 ; sans-taa-demi 19/-6,14 ;
  nuages-pleins 20/-6,63 ; composition-sans-profondeur 20/-6,09 (+ bord clair +14,6 à 2 points) ; sans-historique 3/+3,9
  (bord clair du TAA à 3 points). Intel 003 : sans-hist 3/+3,0, compo 20/-5,77. iPhone 004 : sans-hist 6/-1,33, compo 19/-3,89.
  => mécanisme : historique des nuages (VolumetricClouds resolve). Images : .nzd/causes/halo/images/*.png (gain 8).
- chaine2 lancée (18:2x) : attend le verrou GPU (prechauffage-voix test:images).
- (fin) Largeur interpolée (plancher entier 1 -> 0,09) ; planchers posés (halo 0,09, haloEcart 0,036) ; avant refait ;
  rapport --verifier 190/190 ; npm run check vert ; Version 0.606 ; commit 82395a4. Mission halo terminée.
