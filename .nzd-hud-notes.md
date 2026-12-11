# Notes du chantier HUD du F-15 (copie nzd-hud-f15, branche chantier/nuages-hud-f15, partie de 7369016)

## 11/12/2026
- Étape 1 : patch du banc (tools/hud-f15.mjs : --fixe, --virage=°/s, --sortie=nom, --zoom) relu et appliqué tel quel ;
  ajouté : le banc prend le verrou GPU (tools/verrou-gpu.mjs), il ne le prenait pas.
- Cause vérifiée dans le code : Graphics.js, composeur RenderPass -> AO -> nuages -> OverlayPass -> TemporalAAPass -> halo
  -> exposition -> sonde -> finale ; F15Cockpit : HUD (canvas, symboles des armes compris : F15Hud._weapons, même canvas)
  marqué markOverlay, depthWrite false ; TemporalAA : caméra décalée (jitterCamera) pendant tout composer.render, sortie du
  TAA = historique de l'image suivante (targets[_index]), reprojection par la profondeur de la scène (celle du décor derrière
  le HUD, qui n'écrit pas la sienne) : le HUD est décalé, mêlé à l'historique et reprojeté.
- Correction préparée (copie en attente .nzd-hud-staging/, non servie, tant que les captures « avant » attendent le verrou
  GPU, tenu par le check:full de lot-08-poids) : calque HUD_LAYER (Overlay.js, markHud), HudPass (Graphics.js) après
  l'exposition, caméra remise sans décalage (taa.restoreCamera), cible RGBA8 à part effacée à chaque image, posée par
  FinalPass après le tone mapping, avant sRGB et tramage ; occlusion : profondeur de la scène lue par le shader du HUD
  (onBeforeCompile, discard) ; sans texture de profondeur (préréglages sans TAA), demandée à Graphics au premier dessin.
- Test : tests/hud-apres-taa.test.js ; tests/f15-hud.test.js adapté (attendait OVERLAY_LAYER = l'ancien ordre).
- Captures « avant » (1er essai) : panneau P des performances (profil du navigateur de mesure, anomalies image-longue et
  voix) affiché par-dessus le verre du HUD ; et entre les deux bancs séparés, un check:full d'une autre copie a repris le
  verrou. Banc corrigé : #perf masqué ; tools/hud-f15-serie.mjs prend le verrou une fois pour arrêt + virage.
- Captures (sorties/hud-f15-2026-12-05, gros plans 200 × 225, tools/hud-f15-nettete.mjs : netteté = |gradient du vert|) :
  ancienne avant (avant la cause 2) -> apres-c2-avant : arrêt 2,67 -> 3,40, virage 2,66 -> 3,25 (déjà meilleur ; le premier
  essai avait le panneau P sur le verre).
  1re correction (HUD posé après le tone mapping) : traits plus fins mais 15 à 45 % de vert en moins au sommet des traits
  (couverture partielle, plus de facteur d'exposition ×1,8 ni de tone mapping) -> rangée dans apres-v1-tonemap-*.
  Correction retenue (HUD posé dans la passe finale là où il était dans l'image de la scène, avant exposition et tone
  mapping) : apres-c2-avant -> apres : arrêt netteté 3,40 -> 4,01 (+18 %), contraste 67 -> 75, étalement 51 -> 44 % ;
  virage 3,25 -> 3,85 (+18 %), contraste 62 -> 69, étalement 45 -> 38 %. Liseré sombre du renforcement de netteté du TAA
  (59,132,170 à côté d'un trait) disparu. comparaison-arret.png, comparaison-virage.png : avant | après, ×3.
- Occlusion par les montants : la symbologie reste entre les montants du collimateur dans la vue par défaut ; aucune capture
  ne montre un montant devant un symbole (il faudrait déplacer la tête) : couverte par le test Node seulement.
- npm run check vert (681 tests). check:full à faire en fin de chantier (Graphics, simulator.js, rendu).
