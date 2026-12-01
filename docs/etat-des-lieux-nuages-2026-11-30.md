# ESME-SIMU-2 : état des lieux des nuages volumiques

Date : 30/11/2026, 22 h 30. Source lue : dépôt GitHub `Milan2505/ESME-SIMU-2` (dernier push 21:37). Le dossier local n'était pas connecté à la session : si Claude Code a des modifications non commitées depuis 21:37, elles ne sont pas vues ici.

## 1. État du dépôt

| Branche | Dernier commit | Contenu |
|---|---|---|
| `main` | ee1e467, 30/11 07:25 (v480) | Nuages cumulus variés, visibilité météo, ciel et coucher corrigés. Base de tout le reste. |
| `chantier/nuages-couverture` | 07c7243, 30/11 21:37 (v482) | Chantier en cours de Claude Code : 2 commits de correction des nuages épais. |
| `chantier/bugs-suite` | 816a531, 30/11 20:28 | 11 correctifs divers (KAP 140, compas, ATC, multijoueur, nuages désactivés vraiment coupés, qualité abaissée gardée). Non fusionnée. |
| `chantier/bugs` | df7f7f5, 30/11 19:44 | Image figée au passage à la nuit (contenue dans bugs-suite). |
| `chantier/nuages`, `chantier/rendu-realiste` | déjà fusionnées dans `main` | Rien de plus. |

Vérifications sur `chantier/nuages-couverture` : `npm run lint` propre, 413 tests unitaires verts. Les deux chantiers (nuages et bugs) partent de `main` et touchent des fichiers différents : fusion sans conflit attendue.

Taille : 298 Mo clonés, dont 150 Mo d'`asset/`.

## 2. Ce que Claude Code fait en ce moment

Chronologie du 30/11 sur les nuages :

| Heure | Commit | Ce qu'il a changé |
|---|---|---|
| 07:25 | ee1e467 | Cumulus de 300 m à 1,5 km, base commune, bruit à l'échelle des nuages, visibilité 18 km, exposition partielle. |
| 18:40 | 832cf80 | Nuages épais (ciel à 100 %) : point de lecture aléatoire dans la marche vers le soleil (couches d'ombre en bandes), un ordre de diffusion multiple en plus (flancs moins noirs), pas de marche plafonné à 0,3 d'épaisseur optique (scintillement réduit de 13 à 18 %). |
| 21:37 | 07c7243 | Décalage de départ par pixel : hachage entier au lieu du bruit IGN (bandes, nid d'abeille) ; contour déformé aussi selon l'altitude (stries verticales vues de dessus) ; agrandissement de l'image demi-résolution par filtre en tente (bords en escalier). |

Symptômes qu'il dit avoir vus et traités : bandes horizontales, nid d'abeille, stries verticales, bords en escalier, couches d'ombre, scintillement.

Ce qu'il note lui-même comme restant (docs/rendu-realiste.md) : à l'intérieur d'un nuage, trous de ciel à bord net et liseré autour de l'avion (composition à demi-résolution sans tenir compte de la profondeur sur les bords).

Il n'existe aucun test automatique du rendu des nuages : toutes ses comparaisons sont faites à la main sur ta carte graphique, les captures ne sont pas commitées (`docs/captures/` contient les séries `avant`, `apres`, `avant-30-11`, `apres-30-11`, `nuages-anciens`, `nuages-nouveaux`, mais pas celles du 30/11 au soir).

### Mise à jour 22:30 : copie de travail locale (non poussée)

- Commit local 55766fc (22:12) : effets transparents (étiquettes, halos, fumées, explosions, éclairs) rangés sur un calque `Overlay.js` dessiné après les nuages ; avant, la passe des nuages les recouvrait.
- Non commité, dans `VolumetricClouds.js` : agrandissement de l'image demi-résolution pondéré par la profondeur, activé seulement là où l'opacité saute dans le voisinage ET où un objet est à moins de 300 m du texel (indicateur `gHit.g`). C'est la correction n° 1 de la section 6, mais limitée aux objets proches : elle traite le liseré autour de l'avion (D4), pas le halo des nuages sur les crêtes à 1 ou 3 km (D2, capture `nuages-max-cote`). Le critère devrait être la discontinuité de profondeur dans le voisinage 2 × 2, quelle que soit la distance, pas « objet à moins de 300 m ». Le coût qu'il redoute (3 ms sur GPU intégré) vient de la boucle 4 × 4 ; avec les 4 texels voisins seulement (poids bilinéaires × accord de profondeur) il tombe sous la milliseconde.
- Dossiers `docs/captures/tmp-dans*`, `tmp-new`, `tmp-old` : ses captures de travail de la vue « dans le nuage », non suivies.

## 3. Comment les nuages sont dessinés (pour comprendre les défauts)

1. `CloudField.js` : 72 cumulus par unité de couverture, tirés de la graine de la partie, sur un pavage de 11,2 km (identiques pour tous les joueurs).
2. `CloudMap.js` : rastérisés dans une texture 512 × 512 (un texel = 22 m) : couverture, base, épaisseur, opacité, le tout sur 8 bits.
3. `VolumetricClouds.js` (passe de post-traitement, après l'occlusion ambiante, avant le bloom) :
   - marche de rayons à demi-résolution (un pixel sur quatre), 96 pas au plus, bruit 3D de Perlin-Worley de 32³ texels sur 8 bits, lu à 5 échelles (420 m, 160 m, 60 m, 24 m, contour 380 et 700 m) ;
   - lumière : 4 pas vers le soleil (18 m à 270 m), Beer, diffusion multiple, deux lobes HG, effet poudre ;
   - profondeur de la scène lue à demi-résolution pour arrêter le rayon sur le relief et l'avion ;
   - résolution temporelle : historique reprojeté, borné au voisinage 3 × 3, mélangé à 1/10, plus une moyenne 3 × 3 à 50 % dès la première image ;
   - composition : filtre en tente (4 lectures) par-dessus l'image de la scène.
4. Actif seulement au niveau « Volumiques » (préréglages Moyen, Haut, Ultra) avec demi-flottants ; Bas a les nuages plats éclairés, Très bas les anciens.

## 4. Défauts constatés sur mes captures

Captures faites ici sur le commit 07c7243 (21:37), préréglage Ultra, 1280 × 720, rendu logiciel SwiftShader (même shader que ta carte, mais une image toutes les quelques secondes : l'historique temporel n'a presque pas eu le temps de s'accumuler ; les défauts de forme et de composition sont donc fiables, le grain l'est moins). Fichiers joints : `ultra-nuages-max-dessus.jpg`, `ultra-nuages-max-cote.jpg`, `ultra-nuages-max-sous.jpg`, `ultra-nuages-dans.jpg`.

| # | Défaut | Où | Gravité |
|---|---|---|---|
| D1 | Nuages flous : bords et relief internes fondus sur 4 à 6 pixels, alors que le relief et l'avion sont nets. Le ciel a l'air d'une photo floue collée derrière une scène nette. | Toutes les vues | Forte (c'est ce qui se voit en premier) |
| D2 | Nuages qui bavent sur le relief plus proche : halo laiteux de 5 à 10 pixels le long des crêtes et de l'avion quand un nuage est derrière. | `nuages-max-cote`, bord droit ; `nuages-dans`, liseré autour du Cessna | Forte |
| D3 | Sous un ciel à 100 % : plafond gris uniforme, sans relief ni variation, et à l'horizon les nuages s'arrêtent net sur une ligne droite au-dessus des montagnes, avec du ciel bleu clair derrière (limite de 9 km du rendu volumique, fondu de 6,3 à 9 km insuffisant quand on regarde à plat sous la couche). | `nuages-max-sous` | Moyenne à forte (très visible en vol bas, le cas le plus fréquent) |
| D4 | Dans un nuage : grain en points clairs sur fond gris (décalage de la marche visible), et le liseré clair de D2 autour de l'avion. | `nuages-dans` | Moyenne (déjà notée par Claude Code) |
| D5 | Dessous des nuages très sombres et plats, presque gris anthracite sous un soleil haut : contraste exagéré entre sommet blanc et base noire. | `nuages-max-sous`, `nuages-max-dessus` (nuages à gauche) | Moyenne (goût, mais MSFS n'a pas de bases aussi noires de jour) |

Ce que je n'ai pas pu vérifier ici : le scintillement image à image et les bandes en mouvement (il faut une vraie carte et une séquence). C'est sur ces deux points que tes captures ou une courte vidéo seront utiles.

## 5. Causes probables

| Défaut | Cause dans le code | Preuve |
|---|---|---|
| D1 flou | Trois flous empilés : demi-résolution (1), moyenne 3 × 3 à 50 % dans la passe de résolution (2, `RESOLVE_SHADER`, `mix(current, mean / 9.0, 0.5)`), filtre en tente à 0,75 texel à la composition (3, ajouté à 21:37). À 1280 × 720, le flou total vaut environ 5 pixels. Le (3) a été ajouté pour supprimer les escaliers, mais il traite la conséquence : les escaliers viennent du (1) composé sans tenir compte de la profondeur. | `VolumetricClouds.js` l. 306 et 337 à 339 |
| D2 halo sur le relief | La profondeur est lue à demi-résolution dans la marche (`tDepth` à `vUv`) : un texel demi-résolution couvre 2 × 2 pixels de la scène, dont une partie peut être du relief proche et l'autre du nuage lointain. Le résultat est ensuite agrandi par un filtre bilinéaire puis en tente qui mélange un texel « nuage » avec un texel « relief » sans regarder la profondeur. C'est le liseré que Claude Code a noté, aggravé par le filtre en tente. | `VolumetricClouds.js` l. 178 à 183 et composition |
| D3 ligne à l'horizon | `MAX_DISTANCE = 9000` m avec fondu de 70 à 100 % de cette distance, appliqué à la couleur et à la transmittance (`light *= 1 - edge ; T = mix(T, 1, edge)`). Vu de dessous à plat, la couche est traversée à 5 à 20 km : au-delà de 9 km les nuages disparaissent et laissent le ciel clair, alors que la perspective aérienne (visibilité 18 km) devrait les laisser visibles en gris pâle. Au-delà, rien ne prend le relais (les nuages plats « Léger » ne sont pas dessinés au niveau Volumiques). | `VolumetricClouds.js` l. 39, 264 à 266 |
| D4 grain dedans | Décalage de départ par pixel différent à chaque image, 96 pas au plus et pas de 3 à 4 m dans un nuage dense : près de la caméra le rayon s'arrête avant d'avoir traversé (96 × 4 m = 384 m) et la transmittance restante dépend du décalage du pixel. La borne du voisinage 3 × 3 empêche l'historique de lisser ce grain quand la caméra bouge. | `VolumetricClouds.js` l. 210 à 217 |
| D5 bases noires | `baseShade` descend à 0,35 sur le tiers bas et `ambient` au bas est `uSkyBottom × 0,55` : deux assombrissements multipliés. Le terme de diffusion multiple (qui éclaire les bases dans la réalité) est multiplié par `baseShade` aussi. | `VolumetricClouds.js` l. 239 à 245 |
| Nid d'abeille, bandes (déjà traités à 21:37) | Deux causes possibles, Claude Code n'en a traité qu'une. L'IGN remplacé par un hachage, oui. Mais le bruit 3D fait 32³ texels sur 8 bits, filtré en trilinéaire : l'interpolation trilinéaire d'une grille aussi grossière produit des arêtes en losanges et des alvéoles alignées sur la grille, que les rotations fixes ne suppriment pas, et la quantification sur 256 niveaux donne des paliers quand `remap` étire une plage étroite. Si le nid d'abeille revient dans tes captures après 21:37, c'est cette cause-là. | `VolumetricClouds.js` l. 37 et 396 à 406 |

## 6. Solutions proposées, dans l'ordre

Chaque point est indépendant et mesurable. Le budget visé reste celui du chantier : pas de perte d'i/s mesurable sur Moyen · Intel, iPhone non concerné (Bas n'a pas les volumiques).

1. **Composition qui respecte la profondeur** (règle D2, une bonne part de D1 et les escaliers qui ont motivé le filtre en tente). À la composition, lire la profondeur pleine résolution du pixel et les quatre texels demi-résolution voisins avec leur profondeur (la seconde sortie `gHit` existe déjà : y écrire aussi la distance de la scène lue par la marche) ; pondérer chaque texel par la proximité de profondeur (agrandissement bilatéral, « nearest-depth upsampling », technique standard des nuages demi-résolution de Guerrilla et d'Ubisoft). Retirer le filtre en tente et ramener la moyenne 3 × 3 de 50 % à 25 % ou moins. Coût : 4 lectures de plus par pixel plein écran, négligeable.
2. **Au-delà de 9 km : ne pas effacer les nuages** (règle D3). Deux options, la seconde est la bonne : (a) remplacer le fondu vers « rien » par un fondu vers la couleur de la brume avec la transmittance de la couche gardée (les nuages lointains deviennent gris pâle au lieu de disparaître) ; (b) pousser `MAX_DISTANCE` à la visibilité météo (18 km) avec des grands pas au-delà de 9 km (sans détail), et finir par le fondu vers la brume. Le pas `bigStep` est déjà plafonné à 140 m : 18 km se traversent en 64 pas quand on vise la couche à plat, dans le budget des 96.
3. **Bruit 3D de 64³ au lieu de 32³**, toujours sur 8 bits (262 ko au lieu de 32 ko, construction 8 fois plus longue : ~0,2 s au premier usage, à passer dans le worker ou à étaler), et bruit fin dans une seconde texture de 32³ (comme Schneider : forme et détail séparés). Supprime la cause résiduelle du nid d'abeille et des paliers. Coût GPU : nul (mêmes lectures).
4. **Marche bornée par l'épaisseur optique, pas par un compteur** (règle D4). Garder 96 pas, mais faire croître le pas dans un nuage dense avec la transmittance déjà accumulée (quand T < 0,3, pas × 2) et sortir à T < 0,03 ; et surtout faire tourner le décalage par pixel sur un motif 4 × 4 (Bayer) plutôt qu'au hasard : l'historique temporel converge alors en 16 images et le voisinage borné cesse de rejeter l'historique dans un nuage uniforme.
5. **Bases moins noires** (règle D5) : `baseShade` de 0,35 à 0,55, et ne plus multiplier la diffusion multiple par `baseShade` (c'est elle qui éclaire les dessous dans la réalité). Deux constantes, à juger sur la capture `nuages-max-sous`.
6. **Test automatique du rendu** (pour arrêter les allers-retours) : une capture de référence par vue nuages (les 8 vues existent déjà dans `tools/captures.mjs`) et un seuil d'écart (PSNR ou SSIM) dans `check:full`, avec mise à jour volontaire des références. Sans cela, chaque correction de Claude Code peut en défaire une autre sans qu'il le voie (c'est déjà arrivé : le filtre en tente de 21:37 aggrave le liseré noté le matin).

## 7. Consigne courte pour Claude Code (à coller)

```
Sur chantier/nuages-couverture, VolumetricClouds.js, quatre corrections, dans cet ordre, une capture
nuages-max-cote / nuages-max-sous / nuages-dans avant et après chacune (tools/captures.mjs, Ultra, RTX) :
1. Finir l'agrandissement pondéré par la profondeur déjà en cours (non commité) : le déclencher sur la
   discontinuité de profondeur du voisinage 2 x 2 (pas sur « objet à moins de 300 m »), 4 texels voisins
   seulement (poids bilinéaires x accord de profondeur), retirer le filtre en tente ailleurs, moyenne 3 x 3
   de la passe de résolution à 0,25. Juger sur nuages-max-cote (halo sur les crêtes) et nuages-dans (liseré).
2. MAX_DISTANCE à la visibilité météo (18 km max), grands pas sans détail au-delà de 9 km, fondu final
   vers la couleur de brume avec la transmittance gardée (plus de ligne d'horizon où les nuages s'arrêtent).
3. Bruit 3D : 64^3 pour la forme, 32^3 pour le détail (deux textures), construit hors de l'image.
4. Décalage par pixel sur motif Bayer 4 x 4 au lieu du hachage par image ; pas qui double quand T < 0,3.
Mesure i/s avant et après (tools/mesure-vol.mjs, Ultra RTX et Moyen Intel), check:full vert, pas d'autre
sujet. Ne pas changer les constantes de forme (dôme, tourelles, érosion).
```

## 8. Ce dont j'ai besoin de ton côté

- Une ou deux captures de ce que tu vois (avec préréglage, résolution, couverture et heure du jeu) : je compare avec mes 5 défauts et je dis lesquels y correspondent et s'il y en a d'autres.
- Si tu veux que je lise l'état exact de la copie de travail de Claude Code (modifications non commitées) : connecter le dossier du dépôt dans l'application Claude.
