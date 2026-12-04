# Chantier « nuages zéro défaut »

Branche `chantier/nuages-zero-defaut`, copie de travail `../ESME-SIMU-2-chantiers/nuages-zero-defaut`. Ouvert le 03/12/2026
sur `main` 0f0bda3. Copie de référence « avant », jamais modifiée : `../ESME-SIMU-2-chantiers/nzd-reference` (même commit).

## 1. Objectif et règles

Plus aucun scintillement, grain, bande, saute, traînée, clignotement ni pixelisation des nuages, dans toutes les
situations (PC RTX et Intel, tablette, iPhone, solo et multijoueur), sans perte de qualité visible ni d'i/s mesurable :
coût GPU des nuages ≤ coût actuel + 10 %.

Ordre imposé : le banc de mesure d'abord (§3), la référence « avant », puis les causes une par une (§4), chacune vérifiée
par la mesure avant d'être corrigée, avec un test Node et un commit qui porte sa mesure avant / après. Validation finale :
matrice « après » entièrement sous les seuils, test e2e `nuages-zero-defaut`, détecteurs du diagnostic continu sans fausse
alerte, `check:full` et `test:initiation` verts, fusion par `npm run fusion`.

Les seuils (§3.6) sont écrits avant les corrections. Un seuil ne bouge plus ensuite, sauf erreur de métrique démontrée et
notée au §5.

## 2. État des lieux au départ

Lecture du code (rien de mesuré, à vérifier au banc) :

- `docs/nuages-zero-defaut/lecture-lumiere.md` : lumière, nuit, tempête, atmosphère (20 hypothèses, 16 pièges).
- `docs/nuages-zero-defaut/lecture-diagnostic.md` : diagnostic continu, sonde de sortie, remises à zéro (13 hypothèses, 16 pièges).

Constats relus dans le code :

- Ordre des passes (`js/Graphics.js`) : rendu, occlusion ambiante, nuages volumiques (`clouds3d`), transparents (`overlay`),
  TAA, halo, exposition automatique, sonde, passe finale. `taa.jitterCamera()` décale la projection avant tout le composeur :
  la marche des nuages et sa reprojection lisent la projection décalée (cause 1), puis le TAA reprojette les pixels de
  nuage avec la profondeur du décor derrière eux.
- `js/VolumetricClouds.js` : bruit 32³ généré sur le fil principal, lectures à 380, 700, 420, 160, 60 et 24 m ; 96 pas,
  portée 18 km ; pas dans le vide `max(bigStep, t × 0,025)` ; décalage de départ par bruit bleu sur le premier pas
  seulement ; détail coupé net à 4 000 m ; marche vers le soleil de 4 pas sur 213,7 m (l'en-tête annonce 6 pas, ~270 m),
  sans détail, décalage commun aux 4 pas, tourné par 0,75487767 (presque 3/4) ; reprojection sur la profondeur des nuages
  ou le plan d'altitude moyenne, plafonnée à 9 000 m ; boîte min / max 3 × 3 ; mélange 1/10 ; numéro d'image modulo 1 024 ;
  caméra et matrices en coordonnées du monde (flottants 32 bits).
- `js/CloudField.js` : 72 nuages par pavé de 11,2 km (rayon 5 600 m), largeur 300 à 1 500 m ; `js/CloudMap.js` : carte 512².
- Remises à zéro de l'historique : changement de carte des nuages (météo, couverture, graine), de taille, de réglage en
  vol (touche P, préréglage automatique), cran de résolution automatique quand le TAA est actif.
- Les accumulations sont réglées par image, pas par seconde : un banc à cadence libre (plusieurs centaines d'i/s sur RTX)
  sous-estime ce que voit un joueur à 30 ou 60 i/s. D'où la cadence imposée du banc (§3.3).

Outillage mesuré le 03/12/2026 (Core Ultra 7 270HX, RTX 5070 Ti Laptop, Intel Graphics), Ultra, C172, Campagne, vue
extérieure : RTX 177,7 i/s, 2,40 ms de GPU par image ; Intel 27,4 i/s, 17,54 ms. `tools/scintillement.mjs nuages-cote` :
grain des nuages 2,46 (RTX), 3,31 (profil iPhone). `npm run check` : 551 tests verts.

## 3. Banc de mesure

Le banc est extérieur au moteur : il s'injecte dans la page (`addInitScript`, `window.esmeDebug`, `window.__sim`) et
mesure n'importe quelle copie du site (`--copie=<dossier>`), donc aussi la copie de référence. Aucune ligne du jeu ne
change pour lui. Tout ce qui est calcul pur (matrice, métriques, seuils) est testé par Node et repris par le test e2e.

Assemblé le 04/12/2026 : les signatures et formats ci-dessous sont ceux du code. Les écarts à la spécification du
03/12/2026 sont marqués « Écart » avec leur raison.

### 3.1 Fichiers et lots

| Lot | Fichiers | Navigateur |
|---|---|---|
| matrice | `tools/nuages/matrice.mjs`, `tests/nuages-matrice.test.js` | non |
| métriques | `tools/nuages/metriques.mjs`, `tools/nuages/seuils.mjs`, `tests/nuages-metriques.test.js`, `tests/nuages-seuils.test.js` | non |
| sonde | `tools/nuages/sonde.mjs` (relevé dans la page, horloge imposée) | oui |
| pilote | `tools/nuages/pilote.mjs` (placement, manœuvres, météo, heure, caméra, événements, avions distants), `tests/nuages-pilote.test.js` (trajectoires, accord avec la matrice) | oui |
| banc | `tools/nuages/banc.mjs` (lanceur), `tools/nuages/media.mjs` (PNG, GIF, WebM, JPEG), `tools/nuages/rapport.mjs` (comparaison), `tests/nuages-banc.test.js`, options `--matrice` de `tools/scintillement.mjs` et `tools/stabilite.mjs` | oui |

`tools/` n'est pas vu par ESLint : les tests Node importent ces modules, c'est eux qui en gardent la syntaxe.
Les usages actuels de `tools/scintillement.mjs` et `tools/stabilite.mjs` restent inchangés ; `--matrice=<lot>` y délègue
au banc (mêmes options que `banc.mjs`).

### 3.2 Scénario et matrice (`matrice.mjs`, pur)

Un scénario est un objet figé :

```js
{
  id,            // unique, stable, lisible : 'rtx-017-f15-montee5000-travers-jour60-midi-campagne-ultra-ext'
  lots,          // lots qui le contiennent
  appareil,      // 'c172' | 'f15' | 'r44'
  manoeuvre,     // c172 : 'montee' (700 ft/min) | 'palier' | 'virage30' | 'virage45' | 'descente'
                 // f15 : 'rapide' (250 m/s en palier) | 'montee5000' (ft/min) | 'pique25' | 'virage-serre' ; r44 : 'stationnaire'
  position,      // 'sous' | 'dans' | 'travers' | 'dessus' | 'flanc' | 'dessus1500' | 'alt6km' | 'alt12km'
  meteo,         // 'jour30' | 'jour60' | 'jour100' | 'nuageux' | 'tempete' | 'reelle'
  heure,         // 'midi' | 'soir' | 'coucher' | 'aube' | 'nuit'
  carte,         // 'campagne' | 'provence'
  prereglage,    // 'bas' | 'moyen' | 'haut' | 'ultra'
  profil,        // 'rtx' | 'intel' | 'iphone'
  camera,        // 'cabine' | 'exterieure' | 'changement' (bascule de vue au milieu du mouvement)
  joueurs,       // avions distants injectés (0 hors famille multijoueur)
  evenement,     // null | 'meteo' | 'couverture' | 'graine' | 'prereglage' | 'eclair' | 'resolution' | 'reglage' (touche P)
  cadence,       // images par seconde imposées : 60 (rtx), 30 (intel, iphone)
  graine,        // graine du vent, donc des nuages, et de Math.random
  images,        // { stabilisation, mouvement, fixe } en images à la cadence du scénario (2 s, 2 s, 1,5 s)
  remisesAttendues, // remises à zéro PERMISES pendant la mesure (pas exigées) : [{ cible: 'nuages' | 'taa', raison }]
}
```

Exports : `VALEURS`, `MANOEUVRES`, `CADENCES`, `SECONDES`, `GRAINES` (`base`, `evenement`), `JOUEURS_MULTI`, `DUREES`,
`PAIRES`, `DIMENSIONS_COUVERTURE`, `EXCLUSIONS`, `exclusion(combinaison)`, `appareilDe(manoeuvre)`, `verifier(scenario)`,
`LOTS` (`description`, `taille`, `dureeMax`, `dossier`, `passages`), `construire()`, `lot(nom)` (liste ordonnée pour
limiter les rechargements : profil, carte, préréglage, appareil), `scenario(id)`, `tous()`, `couverture(liste)` (valeurs
et paires manquantes), `duree(liste)` (estimation en secondes).

Le produit complet des dimensions fait 172 800 cas : il n'est pas jouable. La matrice est couvrante et déterministe
(mêmes scénarios à chaque appel, aucune date, aucun tirage : construction gloutonne, la combinaison la moins jouée
gagne) ; 261 scénarios en tout :

- `rtx` (129 scénarios, 24 pages ; mesuré : 24 min, voir §3.8) : chaque valeur de chaque dimension présente ; les 61
  paires manœuvre × position jouables deux fois chacune, météo × heure, préréglage × caméra ; cartes 65 / 64, caméras
  44 / 45 / 40 ; 7 scénarios d'événement.
- `intel` et `iphone` (26 scénarios chacun, les mêmes combinaisons au profil près) : tous les préréglages, toutes les
  positions, toutes les météos, F-15 rapide compris.
- `multijoueur` (5) : 3 avions distants placés devant, dans et derrière un nuage (cause 9).
- `repetabilite` (6 scénarios représentatifs, joués 3 fois par le banc) : bruit de mesure de chaque métrique.
- `cause-1` … `cause-13` (3 à 5 scénarios chacun, ≤ 5 min) : la situation qui montre le mieux chaque cause, avec ses
  événements (changement de météo, de couverture, de graine, de préréglage, éclair, cran de résolution, touche P).
  Trois scénarios sont partagés entre `multijoueur` et `cause-9` (préfixe `mj-`).
- `cout` (8) : scénarios du relevé de coût GPU (§3.8), les trois profils, F-15 rapide et C172 dans un nuage compris.
- `e2e` (5, mesuré : 1,5 min) : montée F-15 à travers la couche, flanc en C172, iPhone, changement de météo, coucher.

Combinaisons écartées, chacune avec sa raison dans le module (`EXCLUSIONS`) : C172 et R44 à 6 et 12 km (plafonds),
R44 hors « sous », « dans », « flanc », « dessus ». « Très bas » n'a pas de nuages : hors matrice. Écart, trois
exclusions de plus : « travers » seulement avec une vitesse verticale (montée, descente, montée 5 000, piqué : un palier
ou un virage à altitude constante ne traverse pas la couche) ; l'éclair seulement en tempête ; pas d'événement avec la
caméra « changement » (la remise permise au changement de vue masquerait une remise fautive de l'événement).

Remises permises : changement de vue : `nuages` et `taa` (profil iphone : `nuages` seulement, pas de TAA) ; événements
`prereglage` et `resolution` : `nuages` et `taa` sur PC ; `meteo`, `couverture`, `graine`, `reglage`, `eclair` : aucune
(ces scénarios montrent donc des remises inattendues dans la série « avant » : voulu, causes 7 et 10).

### 3.3 Profils, cadence imposée, répétabilité

- `rtx` : Chromium avec fenêtre, carte NVIDIA (réglages de `tools/mesure-commun.mjs`), fenêtre 1280 × 720, densité 1,5,
  résolution du jeu figée à 1 (sauf événement `resolution` : automatique). Le canvas du jeu fait alors 1280 × 680.
- `intel` : le même avec `--force_low_power_gpu`.
- `iphone` : réglages d'iPhone sur la carte du PC, comme `tools/scintillement.mjs --iphone` (pas de TAA, 844 × 390).
- Cadence imposée : chaque image dessinée avance le jeu d'exactement 1 / cadence seconde, quelle que soit la durée réelle
  de l'image (`requestAnimationFrame`, `performance.now` et `Date.now` vus par le jeu suivent cette horloge ; horloge de la
  nappe et du vent comprise). Le temps réel ne sert qu'au relevé de coût. L'horloge n'est armée que pendant la mesure
  (stabilisation comprise) ; `setTimeout` reste en temps réel.
- Écart : la limite d'i/s du préréglage est levée (`fps: 0`) : Bas limite à 30 i/s et le jeu sautait une image sur deux
  de la cadence 60 du profil rtx. L'événement `prereglage` garde de même la limite en cours.
- Écart : l'hélice (et son disque) et les rotors de l'appareil piloté sont retirés de la scène par le pilote. Ils balaient
  les nuages et ne sont pas un défaut des nuages : en cabine du 172, sur un ciel de bouffées, ils donnaient un
  scintillement de 13 niveaux et 35 sautes ; sans eux le même scénario est sous les seuils.
- Même graine, même trajectoire (fonction du temps simulé), mêmes images : un scénario rejoué donne les mêmes métriques
  au bruit de la carte graphique près, mesuré par le lot `repetabilite`. La sonde remet à zéro le reste de pas de
  physique au départ (`controls._tickDebt`) : mêmes pas de 1/120 s à chaque passage.
- Mode joueur (pas de `?test=1`), réseau coupé, diagnostic continu actif mais interface neutralisée
  (`localStorage['esme-rapports-propose'] = 'non'`).

### 3.4 Relevé de la sonde (`sonde.mjs`)

Côté Node : `installer(page, { cadence })` avant le chargement (rien n'est armé) ; `armer(page, cadence)`,
`desarmer(page)`, `attendreImages(page, n)` : horloge imposée hors mesure ;
`demarrer(page, { stabilisation, mouvement, fixe, cout, scenario, cadence, cadre, masqueTousLes })` (`cadre: { x, y }`
impose le cadrage `detail`, pour comparer deux séries point par point) ; `arreter(page, { delai, garderHorloge })` →
relevé ; `capture(page)` → image finale (Buffer PNG du canvas WebGL, sans l'interface) ; `etat(page)`. Après les images
de stabilisation, la sonde appelle `window.__nzd.depart?.()` (posé par le pilote) avant la physique de la première image
mesurée.

```js
{
  version: 1, scenario, cadence,
  plein: { largeur, hauteur },                    // image finale entière, réduite par moyenne (320 de large ; 320 × 170 en rtx)
  detail: { largeur, hauteur, x, y, partNuage, impose },   // cadrage en pixels natifs de l'image finale (256 × 144), choisi
                                                  // sur un bord de nuage, hors avion et cabine, à la première image mesurée
  images: [{ phase: 'mouvement' | 'fixe', t, plein: Uint8Array, detail: Uint8Array,   // t = (i + 1) / cadence
             camera: { position, quaternion, fov, aspect }, exposition }],  // exposition : luminance adaptée (null si coupée)
  masques: [{ image, plein: Uint8Array, detail: Uint8Array }],   // opacité des nuages 0-255, une image sur 6, première et dernière comprises
  lointain: { colonnes, lignes, seuil, presence: [Uint8Array], opacite: [Uint8Array], part: [Uint8Array], totale: [Uint8Array] } | null,
                                                  // par image et par cellule de 8 × 8 points de `plein` (0-255) : opacite = opacité vue
                                                  // au-delà de 8 km par la marche de l'image, part = part des prises au-delà,
                                                  // totale = opacité affichée ; null si non mesurable (bouffées, nappe : raison dans etat.notes)
  remises: [{ image, cible: 'nuages' | 'taa', raison }],   // raisons du moteur : carte, taille, reset, cache, coupure, debut
  anomalies: [...],                               // entrées du diagnostic continu nées pendant la mesure
  etat: { phaseJeu, phases, volumiques, taa, rendu: [l, h], ratio, images, erreurs, notes, imagesSautees, imagesRedessinees,
          nuagesDessines, taaDessine, test, tempsSimule, tempsReel },
  gpu: null | { passes: { nuages: [ms], taa: [ms], ... }, image: [ms], ips, ecartees, enAttente, disponible },   // segment de coût seulement
}
```

Luminance : Rec. 709 sur les valeurs sRGB 8 bits du canvas final (après exposition, tone mapping et tramage : ce que voit
le joueur). Masque : jamais un seuil de luminance de l'image (faux la nuit). Volumiques : transmittance de la cible des
nuages ; bouffées « Léger » et nappe : ces objets dessinés seuls dans une petite cible (calque privé, caméra à part),
occultés par la profondeur de la scène. Les remises à zéro s'écoutent sans prendre la place du diagnostic
(`onHistoryReset` n'a qu'un emplacement : chaîné).

Un relevé par image AFFICHÉE : quand le canvas change de taille, le jeu redessine tout de suite dans son `ResizeObserver`,
après le rendu de la boucle ; la sonde défait alors le premier relevé de l'image (`etat.imagesRedessinees`).

Le relevé d'un scénario n'est valable (`banc.valable`) que si : `phaseJeu === 'vol'` pendant toute la mesure ; aucune
erreur de page ; le nombre d'images demandé ; cadence tenue (aucune image sautée, temps simulé = images / cadence à
10⁻⁶ s près) ; pilote parti à l'appel de `depart()` à moins de 0,2 m de son point de départ et figé à la fin du
mouvement ; caméra immobile pendant la phase fixe (1 mm, 0,001°). Ces contrôles sont gardés dans `metriques.json`
(`etat.controles`, calculés par `banc.controles`).

### 3.5 Métriques (`metriques.mjs`, pur)

`mesurer(releve, scenario)` → `{ valeurs: { nom: valeur | null }, sansObjet: { nom: raison }, details }`. `METRIQUES`
décrit la liste fermée (20 noms : unité, sens, description) ; `seuils.mjs` couvre exactement ces noms. Toutes se
calculent sur les points du masque (opacité ≥ 0,2), bords exclus quand la définition le dit. Unités : niveaux de
luminance sur 255 sauf mention. Formule exacte de chacune : en tête de sa fonction dans le module.

| Nom | Définition |
|---|---|
| `scintillementFixe`, `scintillementFixeP99` | caméra fixe (fenêtre : min(60, 2/3 de la phase fixe) dernières images, cadrage `detail`, images lissées 3 × 3) : écart absolu d'une image à la suivante, moyenne sur les points et les images ; 99e centile des points (2 000 points au moins) |
| `scintillementMouvement`, `scintillementMouvementP99` | phase mouvement : même écart après compensation du mouvement (recherche par blocs, Lucas-Kanade sous le pixel, image précédente rééchantillonnée), sur l'intérieur du masque transporté par le champ : ce qui reste n'est pas du déplacement |
| `grain` | énergie de haute fréquence à l'intérieur des nuages (masque érodé de 3 points) : écart type de l'image moins son lissage 5 × 5, médiane sur les images fixes |
| `grainFige` | la même sur la moyenne temporelle des images fixes : motif qui ne se moyenne pas |
| `bandes` | indice de marches : part des points intérieurs à 8 points au plus d'une marche franche (0,6 à 4 niveaux, bordée de paliers), sur la moyenne temporelle lissée |
| `lignesH`, `lignesV` | lignes horizontales et verticales : plus grand écart moyen d'une ligne (d'une colonne) d'au moins 96 points intérieurs à la cubique de ses 4 voisines, en niveaux ; 0 sous 4,5 écarts types du bruit sans structure |
| `sautes`, `sautesNombre` | image isolée : excès de l'écart d'une image à la précédente sur la médiane locale des écarts (4 avant, 4 après) ; pire valeur et nombre d'excès de plus d'un niveau ; sans objet avec l'événement `eclair` ; images d'une remise permise non jugées |
| `trainees`, `traineesImages` | après l'arrêt net du mouvement : somme, sur les images 2 à 30 de la phase fixe, des écarts à l'image convergée (moyenne des 20 dernières images fixes) au-dessus du plancher (médiane des 10 images qui précèdent ces 20) ; nombre d'images avant de passer sous 2 fois le plancher |
| `clignotementLointain` | nuages au-delà de 8 km : bascules de présence d'une cellule (présent, absent, présent ou l'inverse en 4 images au plus) par millier de cellules lointaines et par seconde ; présence refaite par `presenceLointaine` (voir écarts) |
| `monteeIrregularite` | montées et descentes : déplacement vertical des nuages à l'écran d'une image à la suivante (composante verticale de la compensation) ; pire écart à sa tendance (médiane glissante ± 3), en points |
| `pompage` | exposition : plus grande variation relative par seconde de la luminance moyenne hors nuages, phase fixe |
| `remisesInattendues` | remises à zéro de l'historique (nuages et TAA) en plus de `remisesAttendues`, appariées par cible |
| `gpuNuages`, `gpuImage`, `ips` | segment de coût : médiane du temps GPU de la passe des nuages et de l'image entière (ms), i/s |

Chaque métrique a deux tests Node : un cas sain (séquence de synthèse lisse, translatée, tramée à ± 0,5 niveau) sous le
seuil et un défaut injecté (bruit par image, palier, ligne, image isolée, fantôme qui décroît, cellule qui clignote,
à-coup vertical, pompage) au-dessus, avec une valeur attendue à 20 % près ; un test croisé vérifie que chaque défaut ne
dépasse que ses propres seuils.

Écarts, avec leur raison :

- Images lissées 3 × 3 pour les scintillements, les sautes et les traînées : le tramage de la passe finale, fixe à
  l'écran, faisait sinon un plancher de 0,45 niveau en mouvement.
- Gain global lent retiré avant les écarts (± 3 % par image au plus) : l'adaptation de l'exposition n'est ni un
  scintillement ni une traînée ; elle est jugée par `pompage`.
- Phase fixe : dérive constante des nuages au vent recalée avant le calcul (cause 8), sinon elle passait pour du
  scintillement.
- `monteeIrregularite` : pire écart et non écart type (un à-coup isolé d'un point donnait 0,09 en écart type).
- `lignesH`, `lignesV` : valeur en niveaux et non rapport au bruit (un rapport monte quand le grain baisse, à ligne égale).
- `bandes` : part des points près d'une marche, et non « sur un palier » : indépendante de la largeur des paliers.
- `clignotementLointain` : la présence par cellule de la sonde vient de la distance lue dans la marche de l'image
  courante, bruitée ; une cellule de nuage mince changeait d'état 121 fois en 210 images, image affichée stable
  (valeurs de 479 à 3 000 pour un seuil de 1). `presenceLointaine` juge la distance sur la part lointaine de l'opacité
  (`opacite / totale`) en moyenne glissante ± 15 images, avec hystérésis (0,6 / 0,4), et la présence sur l'opacité
  affichée (`totale` > 0,05, gardée jusqu'à 0,03) : seul un nuage qui apparaît et disparaît à l'écran bascule.
- `pompage` : phase fixe seulement (en mouvement le contenu hors nuages change).

Limites connues : les lignes ne se cherchent que dans `detail` ; les marches à moins de 11 points d'écart ne comptent
pas comme bandes ; le HUD du F-15 en cabine et la pluie de la tempête passent devant les nuages et sont mesurés avec eux.

### 3.6 Seuils (`seuils.mjs`, pur) : le seul fichier de seuils

`SEUILS[nom] = { max | min | relatif: { serie: 'avant', facteur }, unite, justification, plancher, portee? }` ;
`limite(nom, scenario, reference)` ; `juger(valeurs, scenario, reference)` →
`{ ok, depassements: [{ nom, valeur, limite, seuil }], nonJuges: [{ nom, raison }] }` ; `verifierPlanchers()` (seuils à
moins de 3 fois leur plancher). Règles :

- chaque seuil s'appuie sur la perception (écart visible : 1 niveau sur 255 dans un dégradé lisse, contraste temporel
  visible vers 0,5 à 1 % à 10-30 Hz, un point d'écran pour un à-coup) et sur le plancher de bruit mesuré par le lot
  `repetabilite` (un seuil est au moins 3 fois au-dessus du plancher, sinon la métrique est à revoir) ;
- coût : `gpuNuages` et `gpuImage` ≤ 1,10 × la série « avant » du même scénario (non jugés sans référence) ; `ips` ≥ 30
  en F-15 rapide sur iPhone ;
- la justification est écrite dans le fichier, en clair ; les seuils sont fixés avant la série « avant » complète et ne
  sont pas réglés pour faire passer un résultat.

État au 04/12/2026 : aucun chiffre de perception n'a été relu dans une source (tous marqués « non relu » dans le
fichier) ; `plancher` vaut `null` partout, à remplir par le lot `repetabilite` (§3.9 point 3).

### 3.7 Pilote (`pilote.mjs`)

`avantChargement(page)` avant `page.goto` ; `preparer(page, scenario, options)` après le début du vol (`startFlight` de
`tools/captures.mjs`) → `{ description, compose, repere }` : graine (`newWind`), météo et couverture, heure, appareil
placé par rapport à un nuage connu du champ (positions lues dans le champ de la partie, pas devinées), caméra ; options
`tenue`, `attente`, `graineEvenement`, `tournants`. `evenement(page, nom)`, `etat(page)`. Il pose `window.__nzd.depart`.
La trajectoire est une fonction pure du temps simulé écoulé depuis le départ (`etatTrajectoire`, `planTrajectoire`,
testées par Node), appliquée après la physique (`controls.afterTick`, comme `tools/stabilite.mjs`) ; à la fin du
mouvement l'avion est figé net sur place (phase fixe). Manœuvres : vitesses et taux du §3.2, assiette et inclinaison
cohérentes avec la trajectoire (pas d'attitude impossible : le diagnostic continu juge aussi le vol). Positions : sous la
base, dans le nuage, à travers la couche pendant le mouvement, juste au-dessus des sommets, le long d'un flanc à moins de
300 m, 1 500 m au-dessus des sommets, 6 km et 12 km d'altitude. Sur Provence, l'appareil est à 30 km de l'origine
(cause 13). Un placement imparfait ne jette pas : `repere.placementTenu`, `repere.densite`, `repere.garde`.

Heures : hauteur et azimut du soleil réglés en gardant les aérosols de la météo en cours (soir 15°, coucher 4°, aube 2°
à l'est, nuit avec l'éclairage et la lune de la météo « nuit »). Toute heure autre que midi est composée par le pilote et
marquée `compose: true` (le jeu n'a pas de réglage de l'heure). Météo réelle : un METAR fixe, sans réseau
(`METAR_REEL`). Événements : déclenchés dans le pas de physique qui franchit le milieu du mouvement, par le vrai chemin
du jeu (bouton de la fenêtre météo, curseur de couverture, liste des préréglages, touche P, éclair à graine, cran de
`adaptResolution`). Avions distants : comme `tools/mesure-vol.mjs --distants`.

Écarts, avec leur raison :

- Midi : soleil de la météo, non touché (40° en jour, 50° en nuageux, tempête et réelle) : une combinaison que le joueur
  peut obtenir.
- Coucher : 4° fixe, le « puis 0° » n'est pas fait.
- Tenue avant le départ et après l'arrêt : position et assiette figées, mais le modèle garde la vitesse de sa
  trajectoire (`tenue: 'vitesse'`), sinon badin, HUD du F-15 et pluie changeraient pendant la phase fixe.
- Caméra figée avec l'appareil : la pose que le jeu lui donne à la première image fixe est gardée pour les suivantes
  (`graphics.render` enveloppé). Sans cela la caméra de poursuite finissait de tourner après un virage et ce reste de
  mouvement passait pour une traînée (190 contre 7 sur le même virage à 30°).
- Hélice et rotors retirés de la scène (`retirerTournants`, §3.3), trouvés sans nom de pièce : tout objet proche de
  l'appareil dont la matrice locale tourne de plus de 0,05 rad par image ; liste dans `repere.piecesRetirees`.
- Éclairs naturels retenus dès le premier `preparer` : un éclair tiré au hasard fausserait sautes et pompage. Seul
  l'événement `eclair` en tire un.
- Avions distants placés autour du nuage présent le plus près de l'axe du nez, et non du nuage de référence (souvent
  hors du cadre).
- Nuit : la météo du scénario reçoit l'éclairage de la météo « nuit » et garde sa couverture, sa nappe et sa pluie.

### 3.8 Banc (`banc.mjs`) et comparaison (`rapport.mjs`)

```
node tools/nuages/banc.mjs --lot=<nom> --serie=<avant|apres|nom> [--copie=<dossier>] [--scenario=<id>[,<id>…]] [--reprise]
                           [--repetitions=N] [--sans-captures] [--sortie=<dossier>] [--profil=rtx|intel|iphone] [--masques]
node tools/nuages/banc.mjs --cout --copies=<A>,<B> [--tours=3] [--lot=cout] [--sortie=<dossier>] [--calme-max=s]
node tools/nuages/banc.mjs --simulation --lot=<nom> --serie=<nom>      (relevés de synthèse, aucun navigateur)
node tools/nuages/rapport.mjs [--avant=<dossier>] [--apres=<dossier>] [--sortie=<dossier>] [--verifier]
```

- Sorties d'une série dans `docs/captures/nuages-zero-defaut/<série>/` : par scénario une image (`<id>.jpg`, 960 × 540)
  et une séquence courte du cadrage `detail` (`<id>.webm`, VP9 encodé par WebCodecs dans une page du navigateur ; repli
  `<id>.gif` sans perte) ; `metriques.json` (commit mesuré, carte graphique par profil, date, puis par scénario :
  valeurs, sans objet, verdict, état avec ses contrôles et le compte rendu du pilote, fichiers, durée). Écrit après
  chaque scénario : `--reprise` saute ce qui est fait. Budget : 45 Mo par série (mesuré : 170 à 210 Ko par scénario,
  soit 25 à 31 Mo pour 150). Les séries des lots `cause-N` vont dans
  `docs/captures/nuages-zero-defaut/causes/cause-NN/<avant|apres>/`.
- `--masques` (pour regarder, hors budget et hors rapport) : `<id>.masque.png`, `<id>.masque-detail.png`,
  `<id>.detail.png` et `<id>.ecart-fixe.png` (écart moyen d'une image fixe à la suivante, × 16 : où ça scintille).
- Une page par (profil, carte, préréglage, appareil, mode de résolution) ; les scénarios d'une même page s'enchaînent
  sans rechargement. Mesuré : 21 s pour le premier scénario d'une page, 8,7 s pour les suivants ; lot `e2e` 1,5 min ;
  lot `rtx` (129 scénarios, 24 pages) estimé à 24 min.
- Un scénario non valable (§3.4) est rejoué une fois, puis noté en échec avec sa raison : jamais ignoré en silence.
  Code de sortie 1 s'il reste un échec. Délai de garde : 120 s par scénario.
- Série normale : pas de segment de coût, `gpuNuages`, `gpuImage` et `ips` sont sans objet. Coût : segment à part
  (`--cout`), en temps réel, sans lecture d'image, 300 images après 2 s de chauffe, temps GPU par passe
  (`EXT_disjoint_timer_query_webgl2`, passes du composeur enveloppées, image entière et passes mesurées une image sur
  deux). Comparaison de deux copies par tours alternés (A, B, A, B…) ; le banc attend une machine calme (charge
  processeur < 15 %, pas d'autre Chromium de mesure) et marque `perturbe` sinon. Le bruit du rapport B / A doit rester
  sous 3 % pour juger les 10 %. Résultat : `docs/captures/nuages-zero-defaut/cout/cout.json`.
- `--copie` donne le serveur et le commit mesurés ; les préréglages (`PRESETS` de `startFlight`) sont ceux de la copie
  de travail.
- `rapport.mjs` : `comparaison.md` (tableau avant / après par métrique : médiane, pire cas, scénarios au-dessus du seuil)
  et `index.html` (mêmes vues côte à côte, images et séquences, filtre par dimension, sans dépendance), écrits dans le
  dossier parent de la série « avant ». `--verifier` ouvre la page dans Chromium et contrôle chaque image et séquence.

### 3.9 Validation du banc avant la référence

1. Métriques : tests Node du §3.5. Fait (60 tests des modules du banc).
2. Dans le moteur : chaque défaut provoqué fait monter sa métrique et pas les autres (historique des nuages coupé :
   scintillement ; remise à zéro forcée : remises ; nuages lointains cachés une image sur 8 : clignotement ; image figée
   puis relâchée : sautes), ciel clair : masque vide ; nuit : masque non vide. Fait à l'assemblage : masque de nuit non
   vide, remises du changement de météo relevées ; le reste est à faire.
3. Répétabilité : lot `repetabilite`, 3 passages ; plancher de chaque métrique reporté dans `seuils.mjs`. À faire.
4. Coût : bruit du rapport de deux mesures de la même copie. À refaire sur une machine calme.

Essai de fumée de l'assemblage (04/12/2026) : lot `e2e` sur la copie de travail (5 scénarios valables), deux scénarios
sur la copie de référence, dix scénarios du lot `rtx` sur quatre pages (Bas, Moyen, Haut, Ultra ; Campagne et Provence ;
C172, F-15, R44 ; nuit, tempête, éclair, cran de résolution) : tous valables, cadence tenue (3,5 s simulées pour 210 ou
105 images), caméra immobile en phase fixe.

Trouvé par le banc, à instruire (cause 14) : au changement de météo par la fenêtre Météo, le canvas du jeu change de
largeur le temps d'une image (1280 → 1295 → 1280), d'où deux remises « taille » des deux historiques en plus de la remise
« carte ».

## 4. Causes : ordre de correction

Toutes les causes passent par le même shader : elles se corrigent l'une après l'autre.

| Groupe | Causes (numéros de la consigne) |
|---|---|
| A. Historique | 13 précision relative à la caméra ; 1 une seule accumulation, marche sans décalage du TAA ; 2 reprojection (profondeur, rejet, boîte YCoCg, mélange adaptatif) |
| B. Matière | 3 bruit 128³ et 32³ hors du fil principal, détail filtré par la distance ; 5 marche (pas bornés, saut guidé par la carte, bruit bleu sur tous les pas) ; 6 lumière (6 pas, détail, décalage par pixel, diffusion multiple stable) |
| C. Champ | 4 répétition ; 8 dérive au vent sur l'horloge partagée ; 7 fondu au changement de météo ; 9 cohérence vu / jeu |
| D. Raccords | 10 nappe, bouffées et volumiques ; 11 exposition, coucher, nuit, éclairs ; 12 iPhone et iPad |
| 14 | toute autre cause trouvée par la mesure, documentée au §5 avant d'être corrigée |

Par cause : mesure du lot `cause-N` avant, correction, test Node de la cause, mesure après, `npm run check`,
`sh tools/version.sh`, un commit dont le message porte les chiffres avant / après ; relecture indépendante (code et
nouvelle mesure). Les références de `tests/e2e/nuages-rendu.spec.js` se refont volontairement après les avoir regardées.

## 5. Journal des causes

| Cause | Preuve (mesure avant) | Correction | Mesure après | Test | Commit |
|---|---|---|---|---|---|

## 6. Pièges connus

- `tests/volumetric-clouds.test.js` dépend du texte exact du shader.
- `npm run test:anomalies` (~75 min) est dû dès que `AnomalyThresholds.js`, `AnomalyMonitor.js`, `OutputProbe.js` ou
  leurs branchements changent ; jamais pendant une mesure.
- Essais déjà ratés, à ne pas refaire : bruit de gradient entrelacé puis bruit blanc pour le décalage de la marche
  (bandes, nid d'abeille, grain), remplacés par le bruit bleu.
- Un appui sur P, un clic sur le voyant ou tout `settings.set` pendant une mesure la fausse (remise à zéro des deux
  historiques, résolution automatique remise au maximum).
- Les outils qui règlent l'heure par `graphics.setAtmosphere` sans `mie` changent les aérosols (soleil à 4° 1,7 fois
  plus fort) : le pilote garde ceux de la météo.
- Éclairs tirés par `Math.random` : reproductibles seulement avec la graine du banc.
