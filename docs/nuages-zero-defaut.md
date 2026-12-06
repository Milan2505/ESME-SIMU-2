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
| défauts | `tools/nuages/defauts.mjs` (défauts provoqués, contrôle du masque, déterminisme, métriques refaites hors navigateur : §3.8, §3.9), `tests/nuages-defauts.test.js` | oui |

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
- `halo` (4, ajouté le 05/12/2026, dossier `causes/halo/`) : halo autour de l'avion signalé par un joueur. C172 en vue
  extérieure dans la couche (`dans`, météo `jour100`, midi, Campagne), manœuvre `palier-virage` : 1,5 s de palier (avion
  fixe à l'écran, nuage qui défile), mise en virage à 20°/s jusqu'à 30° (1,5 s), 1 s de virage tenu, puis la phase fixe
  (rien ne défile). Profils : `halo-001` RTX Ultra, `halo-002` RTX Haut, `halo-003` Intel Ultra (la capture du joueur
  vient d'une puce Intel), `halo-004` iPhone Ultra (sans TAA : l'historique des nuages seul). Les quatre sont aussi dans
  les lots `rtx` (001, 002), `intel` (003) et `iphone` (004) de la matrice complète : 265 scénarios en tout (rtx 131,
  intel 27, iphone 27 ; série « avant » 190). `palier-virage` est une manœuvre « écrite » (`MANOEUVRES_ECRITES`) : la
  construction gloutonne ne la choisit jamais, aucun autre scénario n'a changé (identifiants et combinaisons des 261
  d'avant identiques) ; exclusion `palier-virage-hors-couche` (seulement `dans`) ; mouvement de 4 s
  (`MOUVEMENT_PROPRE` : deux secondes ne tiennent pas une mise en virage plausible pour un 172). `avecSilhouette(s)` :
  scénarios où la sonde relève la silhouette (§3.4).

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
- Déterminisme (04/12/2026) : tout état qui entre dans l'image est imposé depuis la page, par la sonde, à la première
  image de la stabilisation (`s.caler`) : la date (`DATE_MESURE`, 21 juin 2026 12 h UTC : horloge de la nappe
  `CloudLayer.clock`, vent `Wind.now`, tout `Date.now` du jeu) ; le temps écoulé des horloges du jeu
  (`THREE.Clock.elapsedTime` = `TEMPS_JEU`, relevées par leur `getDelta` : eau, arbres, feux) ; le compteur de la marche
  des nuages (`clouds3d._frame`, décalage du bruit bleu) et le rang du décalage du lissage temporel (`taa._frame`,
  Halton 8) ; `Math.random` du jeu (graine du scénario, pendant la stabilisation aussi) ; le reste de pas de physique.
  À la moitié de la stabilisation, l'exposition automatique repart de l'image (`graphics.exposure.reset()`) : sa zone
  morte (pas de 1,4 % par image arrondi à zéro en demi-flottant sous ± 3,5 % d'écart) la laissait à 0,240 ou 0,255
  pour la même image selon ce que la page avait montré avant. Chaque calage est noté dans `etat.notes`. Les nuages
  volumiques n'ont pas d'horloge propre. Preuve et chiffres : §3.9.
- Placement (04/12/2026, lot `repetabilite`) : le pilote place l'appareil AVANT que la sonde impose la date. La nappe
  dérive sur `Date.now` et le calage « sous » / « dessus » lit ses surfaces (`CloudLayer.surfacesAt`) : l'appareil
  n'était pas à la même hauteur d'un lancement à l'autre (R44 sous la nappe : caméra à 270,2 / 268,2 / 268,9 m). Le
  pilote met donc la nappe où elle sera au milieu du mouvement mesuré (`options.date` = `DATE_MESURE`, par l'`update`
  du jeu, horloge remplacée le temps de l'appel) avant de choisir la trajectoire ; `repere.nappeCalee`.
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
  gpu: null | { passes: { rendu: [ms], nuages: [ms], taa: [ms], ..., marche: [ms], resolution: [ms], composition: [ms],
                          nappe: [ms], bouffees: [ms] },
                nuages: [ms], image: [ms], ips, ecartees, enAttente, disponible },   // segment de coût seulement
}
```

Silhouette de l'appareil piloté (05/12/2026, halo autour de l'avion ; `demarrer({ silhouette: true })`, demandée par le
banc pour les scénarios où `avecSilhouette(s)`, jamais dans le segment de coût) : `silhouettes: [{ image, x, y, largeur,
hauteur, luminance, silhouette }]` et `silhouetteReglages`. Masque exact en pleine résolution, lu sur la profondeur de la
scène de la même image : points à moins de 60 m de la caméra (`SILHOUETTE.distance` ; vue extérieure dans la couche,
l'appareil piloté est le seul objet si proche), un point par texel, sans prise multiple ; dessinée avec le décalage du
TAA (± 0,25 point). Recadrée sur la boîte de la silhouette élargie de 56 points (`marge`), avec la luminance Rec. 709 de
l'image finale du même recadrage ; 15 relevés par seconde de jeu (`parSeconde` : une image sur 4 à 60 i/s, une sur 2 à
30 i/s, la dernière comprise ; chaque relevé porte la silhouette de SON image). Écart : pas à chaque image, la taille
d'un relevé gardé passait de ~12 à ~50 Mo ; avec 15 par seconde, 18,7 Mo pour `halo-001` (4 s de mouvement). Sans
profondeur de la scène lisible : note dans `etat.notes`, halo sans objet. Gardée par `--garder`, relue par
`--remesurer` ; `--masques` écrit aussi `<id>.silhouette-<phase>.png` (dernier relevé de chaque phase, bord de la
silhouette en noir).

Segment de coût : les images tournent par trois sortes (rang de l'image modulo 3 ; une requête
`EXT_disjoint_timer_query_webgl2` ne s'imbrique pas dans une autre) : 0, l'image entière (`graphics.render`) ; 1, chaque
passe du composeur (`rendu`, `ao`, `nuages` = passe volumique entière, `transparents`, `taa`, `halo`, `exposition`,
`sondeJeu`, `finale`) ; 2, chaque passe des nuages : les trois dessins plein écran de la passe volumique (`marche`,
`resolution` de l'historique, `composition` sur l'image de la scène : `clouds3d.march / resolve / composite`, enveloppés
par instance) et les deux objets dessinés dans la passe `rendu` (`nappe` : `cloudLayer.mesh`, `bouffees` :
`clouds.mesh`, par `onBeforeRender` / `onAfterRender` de leurs maillages, chaînés à ceux du jeu). Une série par passe,
une valeur par image où elle a été dessinée (ms au µs). `gpu.nuages` : somme des passes des nuages de chaque image de
sorte 2 (0 si aucune n'y est dessinée ; vide si aucune ne l'a été de tout le segment) ; `gpuNuages` en est la médiane
(pas la somme des médianes). Une requête « disjoint » écarte toute son image (`ecartees`). Contrôle (`coherenceCout`,
écrit dans chaque passage de `cout.json`) : somme des passes du composeur ≤ image entière (+5 % ou 0,05 ms) ; passe
volumique = ses trois dessins (±10 % ou 0,05 ms). Vérifié le 04/12/2026 : Ultra (cout-001) volumique 0,97 ms = marche
0,89 + résolution 0,01 + composition 0,06 ; composeur 4,61 ≤ image 5,15 ms ; Bas (rtx-010) pas de passe volumique,
bouffées 0,01 ms, composeur 2,04 ≤ image 2,17 ms.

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
mouvement ; caméra immobile pendant la phase fixe (1 mm, 0,001°) ; état du pilote lisible après la mesure (sinon ces
contrôles ne se feraient pas) ; scénario à avions distants : tous connus du réseau, leur modèle affiché, et deux au
moins dans l'image sans être cachés par l'appareil piloté (`etat.distants` : `ecran`, `cadre`, `masque`, relus par un
rayon de la caméra vers chaque avion) ; scénario à événement : l'événement fait par le pilote (`controles.evenement`,
avec son effet). Ces contrôles sont gardés dans `metriques.json` (`etat.controles`, calculés par `banc.controles`) ;
l'état du jeu à la fin de la mesure (couverture, graine, préréglage, résolution, vue) dans `etat.finPilote`. Un scénario
en échec garde l'état de son dernier relevé refusé (`etat`).

Le cadrage `detail` est choisi par une règle déterministe (`choisirCadre`) sur le masque de la première image
mesurée : fenêtres essayées de 8 en 8 points de l'image réduite, notées par classes de 0,05 (moitié nuage, moitié
ciel, sans avion ni cabine), la plus près du centre à classe égale : le choix ne dépend pas du bruit du masque. Il est
écrit dans `metriques.json` (`etat.detail` : x, y, largeur, hauteur) : le même à chaque passage ((416, 192) pour
e2e-002, (288, 256) pour e2e-001, 3 passages et 3 lancements). Pour deux séries à comparer point par point, le banc
impose le cadrage de la première. L'écart de départ du pilote est gardé exact (`pilote.ecartDepart`, 0 m), et non
arrondi au compte rendu.

### 3.5 Métriques (`metriques.mjs`, pur)

`mesurer(releve, scenario)` → `{ valeurs: { nom: valeur | null }, sansObjet: { nom: raison }, details }`. `METRIQUES`
décrit la liste fermée (23 noms depuis le 06/12/2026 : unité, sens, description) ; `seuils.mjs` couvre exactement ces noms. Toutes se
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
| `gpuNuages`, `gpuImage`, `ips` | segment de coût : médiane, image par image, de la somme des passes des nuages (marche, résolution, composition, nappe, bouffées) et médiane de l'image entière (ms), i/s |
| `halo`, `haloEcart` | (05/12/2026) halo autour de l'avion, sur les relevés `silhouettes` : largeur en points de l'image pleine résolution de la bande autour de la silhouette où le nuage s'écarte d'au moins 1 niveau du nuage voisin plus loin ; plus grand écart du profil (valeur absolue ; signé dans `details.halo`) ; pire du palier et du virage |
| `lignesFixes` | (06/12/2026) traits fins figés à l'écran à travers le nuage, scénarios du halo : sur la moyenne du palier (relevés `silhouettes`, avion fixe à l'écran), nuage à plus de 8 points de l'avion, part (%) des points dans un groupe fin et allongé de points à plus de 2 niveaux de la médiane 7 × 7 |

Halo (`halo`, `HALO` de `metriques.mjs`) : de chaque point du bord extérieur de la silhouette (distance euclidienne
exacte de 1 à 1,5 point, `distanceSilhouette`), un rayon le long de la normale (gradient de la distance) ; luminance lue
(bilinéaire) tous les points jusqu'à 48. Rayon écarté s'il sort du recadrage ou se rapproche d'une autre partie de
l'appareil (hauban, train, dérive : distance à la silhouette < distance parcourue − 1,5), et, quand un masque des nuages
est relevé, si son bout (48 points) n'est pas dans le nuage (opacité < 0,2 sur la prise la plus proche) : points de
nuage seulement. Référence du « nuage voisin plus loin » : droite des moindres carrés sur 32 à 48 points (un fond en
dégradé n'est pas un halo) ; rayon écarté si cette droite monte ou descend de plus de 0,3 niveau par point (`penteMax` :
bord d'un nuage ou lueur du soleil au bout du rayon, où une droite ne vaut rien ; ajouté après l'essai sans historique,
où la lueur près du saumon droit donnait un faux liseré clair de 27 points) ; écart signé à cette droite de 1 à 31 points. Moyenne par secteur de la normale (haut, bas,
gauche, droite : un liseré d'un seul côté n'est pas noyé dans les autres ; 200 rayons au moins sur la phase) et par
phase (temps de l'image : palier 0,5 à 1,5 s, virage 2 à 4 s, fixe 4,5 à 5,5 s). Largeur d'un secteur : dernière
distance, à partir de 3 points (bord anticrénelé : 1 point, plus le décalage du TAA), jusqu'où l'écart garde son signe et
au moins 1 niveau sans interruption, fin interpolée entre deux points (en points entiers, la largeur sautait d'un point
d'un passage à l'autre sur la même image : 19 / 20 / 20). `halo` et `haloEcart` : pire secteur du palier et du virage ; la phase fixe (rien ne
défile) est dans les détails, pour le diagnostic. Tests (`tests/nuages-metriques.test.js`) : liseré sombre de 12 points
d'un seul côté (sous l'avion), liseré clair de 6 et 18 points tout autour, mesurés à ± 1 point ; sans liseré : 0 malgré
le bord anticrénelé (couverture de 16 prises), le dégradé oblique du nuage et un bruit de ± 2 niveaux ; sans silhouette,
ou silhouettes hors des phases : sans objet ; référence hors du nuage : rayons écartés ; lueur de +40 niveaux au bout
des rayons sous le stabilisateur : 0 (26 points sans `penteMax`), et un vrai liseré à côté garde sa largeur. Limites : une
structure claire large et douce (tache de 25 points de rayon sous l'aile, essai à la main) fausse encore la droite de
référence ; la valeur se lit avec le profil par secteur (`details.halo`). Limite : la phase fixe vue après
le virage peut montrer une structure du nuage figée (bord de nuage) que rien ne moyenne : elle ne compte pas dans la
valeur.

Lignes fixes (`lignesFixes`, `LIGNES_FIXES` de `metriques.mjs`, 06/12/2026) : traits fins clairs ou sombres à travers le
nuage, le long des crêtes du relief vu sous la couche, que la relecture de la cause 2 a vus sur les images à contraste
×8 et mesurés à la main (`.nzd/verif/lignes.mjs`) ; `lignesH` ne les voit pas (ni horizontaux ni longs de 96 points).
Moyenne des relevés de silhouette du palier (0,5 à 1,5 s, même recadrage), points de nuage (opacité ≥ 0,2 sur la prise
du masque la plus proche) à plus de 8 points de la silhouette ; écart e de chaque point à la médiane de son voisinage
7 × 7 (une médiane garde un dégradé et un bord droit, net ou doux, et retire un trait de 1 à 3 points) ; points à plus
de 2 niveaux (consigne de l'utilisateur) groupés par 8 voisins de même signe ; un groupe est une ligne s'il s'étend sur
6 points au moins, garde une épaisseur moyenne ≤ 2,5 points et s'allonge (moments principaux λ1 ≥ 9 λ2). Valeur : part
des points retenus dans une ligne ; `details.lignesFixes` : `palier` (`brute` : part de tous les points à plus de
2 niveaux, la mesure de la relecture ; `p999` : 99,9e centile de |e| ; `lignes` : nombre de groupes), `fixe` (même
mesure sur la phase fixe) et `cadrage` (cadrage `detail`, phase fixe), ces deux-là non jugés. Choix mesurés sur les
relevés gardés : la phase fixe (15 relevés de silhouette) ne sépare pas le moteur de la référence (halo-001 : 0,02 % sur
d40d305, 0,03 % à 8b16d7d ; iPhone : 0,42 % sur la référence, bruit) ; le cadrage `detail` des lots cause-N contient la
texture fine du sol et des sommets vue à travers un nuage mince (10 à 28 % des points à plus de 2 niveaux, p99,9 de 9 à
27 niveaux), qui se compare d'une copie à l'autre et non à un seuil ; au palier, référence 0,000 % sur les 4 profils,
8b16d7d 0,16 / 0,14 / 0,23 / 0 % (`brute` 1,09 / 1,06 / 1,89 / 0,38 %, les chiffres de la relecture), variante sans
rejet par la distance de la scène 0 / 0,01 %. Séries du lot `halo` remesurées sur leurs relevés gardés (06/12/2026) :
`avant` (d40d305) 0 / 0 / 0 / 0 % ; `apres` (8b16d7d) 0,157 / 0,128 / 0,226 / 0 % (3 dépassements de plus) ; état
après la cause 13 (b882a1d, copie `nzd-cible-b882a1d`, mission de mesure du 06/12/2026) 0 / 0 / 0 / 0 %. Tests (`tests/nuages-metriques.test.js`) : trait de 4 niveaux d'un et
de deux points (clair et sombre) sous l'avion mesuré à 20 % près et seul dépassé ; sans trait, trait de 1,5 niveau : 0 ;
bords de nuage net, doux, rond, dégradé oblique : 0 ; grain figé de 1,25 niveau d'écart type (11 % des points à plus
de 2 niveaux) : 0 ; un trait d'un point posé sur un bord net : vu. Limite : au-delà du seuil de `grainFige`, des
alignements de hasard comptent (1,1 % pour un grain figé de 2 niveaux d'écart type, 2,9 % à 2,5).

Chaque métrique a deux tests Node : un cas sain (séquence de synthèse lisse, translatée, tramée à ± 0,5 niveau) sous le
seuil et un défaut injecté (bruit par image, palier, ligne, image isolée, fantôme qui décroît, cellule qui clignote,
à-coup vertical, pompage) au-dessus, avec une valeur attendue à 20 % près ; un test croisé vérifie que chaque défaut ne
dépasse que ses propres seuils. Les fuites trouvées par les défauts provoqués dans le moteur (§3.9) ont chacune le
leur : exposition à travers la courbe de ton, nuages absents d'une prise du masque, remise au milieu de la phase
fixe, traînée lente, pompage sans ciel, blocs en désaccord, nuages lointains sur 1 % de l'image.

Écarts, avec leur raison :

- Images lissées 3 × 3 pour les scintillements, les sautes et les traînées : le tramage de la passe finale, fixe à
  l'écran, faisait sinon un plancher de 0,45 niveau en mouvement.
- Variation lente retirée avant les écarts, par tranche de niveaux (`transfert`, `transfertsLents`) : médiane de l'écart
  à l'image de référence par tranche de 16 niveaux, puis médiane glissante ± 3 images dans le temps, bornée à 3 % du
  niveau par image (10 % jusqu'à l'image convergée des traînées). L'adaptation de l'exposition n'est ni un
  scintillement ni une traînée ; elle est jugée par `pompage`. Un gain unique ne suffisait pas : l'exposition agit
  avant la courbe de ton, un nuage presque blanc bouge moins qu'un gris (défaut `exposition-dents` : traînées 209,
  scintillement fixe 0,43 avec le gain ; 2,1 et 0,14 par tranche). Une image isolée n'est pas retirée (la médiane
  dans le temps la laisse). Limite : aux 3 premières images d'une phase la fenêtre est tronquée, une rampe y laisse
  jusqu'à 1,5 fois son pas.
- Masque fixe : points dans le nuage sur au moins 3 prises du masque sur 4 (`PRISES_FIXES`), et non sur toutes : une
  seule prise sans nuage (défaut `nuages-absents`, image tombée sur une prise) vidait le masque et plus rien n'était
  mesuré (sautes 0,096 au lieu de 31,5). En mouvement, une prise presque vide entre deux pleines est écartée.
- Les paires d'une saute comptée sortent de la moyenne et du centile des scintillements : une image isolée est une
  saute, pas un scintillement.
- Phase fixe : dérive constante des nuages au vent recalée avant le calcul (cause 8), sinon elle passait pour du
  scintillement. Elle n'est retenue que si le vecteur médian des blocs dépasse la moitié du minimum et se retrouve à
  30 % près sur l'intervalle d'avant : une remise à zéro au milieu de la phase fixe (blocs dispersés, vecteur médian
  nul) passait pour une dérive (traînées 6 → 19,6).
- `monteeIrregularite` : pire écart et non écart type (un à-coup isolé d'un point donnait 0,09 en écart type). Une
  paire dont les blocs de la compensation ne s'accordent pas (3e quartile de leur écart au plan commun > 0,4 point,
  `MONTEE_DESACCORD`) n'est pas jugée, la tendance se prend sur les paires jugées (5 voisines au moins), et il faut
  20 paires jugées : quand l'appareil entre dans le nuage, le déplacement mesuré n'a plus de sens (e2e-001 : 0,85 à
  1,74 selon le passage ; 0,155 à 0,164 ensuite). Limite : un à-coup pendant que l'appareil est dans le nuage n'est
  pas vu. Seul le déplacement vertical est jugé : une image figée en virage ou en palier ne se voit pas (§3.9).
- Traînées : somme et durée suivies jusqu'au début de la fenêtre du plancher (59 images au lieu de 29 : la durée
  plafonnait, un historique 5 fois plus lent ne montait la somme que de 1,8 fois), et arrêtées à la première image
  revenue au plancher : ce qui remonte ensuite (remise au milieu de la phase fixe) n'est pas un reste de l'image
  d'avant l'arrêt.
- `lignesH`, `lignesV` : valeur en niveaux et non rapport au bruit (un rapport monte quand le grain baisse, à ligne égale).
- `bandes` : part des points près d'une marche, et non « sur un palier » : indépendante de la largeur des paliers.
- `clignotementLointain` : la présence par cellule de la sonde vient de la distance lue dans la marche de l'image
  courante, bruitée ; une cellule de nuage mince changeait d'état 121 fois en 210 images, image affichée stable
  (valeurs de 479 à 3 000 pour un seuil de 1). `presenceLointaine` juge la distance sur la part lointaine de l'opacité
  (`opacite / totale`) en moyenne glissante ± 15 images, avec hystérésis (0,6 / 0,4), et la présence sur l'opacité
  affichée (`totale` > 0,05, gardée jusqu'à 0,03) : seul un nuage qui apparaît et disparaît à l'écran bascule.
  Elle se mesure dès que les nuages lointains couvrent 1 % des cellules de l'image (`LOINTAIN_MIN_PART`, 8,4 cellules
  sur 840 ; 3e quartile du nombre de cellules par image, que le clignotement lui-même ne fait pas baisser) : à 20
  cellules, 7 scénarios sur 12 du lot rtx étaient sans objet, dont 5 avec des nuages lointains à l'image (§3.9).
- `pompage` : phase fixe seulement (en mouvement le contenu hors nuages change). Quand moins de `MIN_POINTS` points
  sont hors nuages (appareil dans le nuage), il se mesure sur toute l'image (`details.pompage.touteLImage`).

Limites connues : les lignes ne se cherchent que dans `detail` ; les marches à moins de 11 points d'écart ne comptent
pas comme bandes ; `monteeIrregularite` ne juge ni l'intérieur d'un nuage ni le déplacement horizontal ; à moins de
10 cellules lointaines, le défaut `lointain-cache` peut faire repasser `clignotementLointain` sans objet (rtx-014) ;
dans la brume de la tempête en « Bas », le masque couvre des bouffées que la brume cache à l'image (planche
`masque-eclair-bas`) : métriques mesurées sur une image presque unie, sans effet sur les seuils.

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
fichier). Planchers mesurés par le lot `repetabilite` (§3.9, « Répétabilité et planchers ») et écrits dans le champ
`plancher`, arrondis au-dessus à 2 chiffres : le plus grand écart d'un passage à la médiane de son scénario, 6 scénarios,
6 passages par scénario, un lancement du navigateur par passage. Coût : plancher de `gpuNuages` (0,022) et de
`gpuImage` (0,082) = bruit du rapport B / A de deux mesures de la même copie (part), lot `cout` (§3.9, « Coût ») ;
`ips` : `null` (seuil absolu). `verifierPlanchers()` juge aussi les seuils relatifs (marge `facteur - 1` contre 3 fois le
plancher) et rend trois métriques à revoir, `lignesH` (0,7 contre 0,31), `trainees` (1 contre 0,36) et `gpuImage`
(marge 0,10 contre 0,082) : leur bruit n'a pas été résorbé, les seuils n'ont pas bougé (aucun seuil modifié, rien au
§5) ; le test `tests/nuages-seuils.test.js` écrit cette liste, une quatrième métrique bruyante ou un seuil déplacé le
fait échouer.

Seuils ajoutés le 05/12/2026 avec leur métrique (aucun seuil existant touché), écrits d'après la perception avant de
voir les mesures de la copie de référence : `halo` ≤ 2 points (base (a) : un niveau d'écart le long d'un bord net se
voit ; une bande qui ne dépasse pas de 2 points le bord anticrénelé se confond avec lui, base (d)) ; `haloEcart` ≤ 1
niveau (base (a) : un niveau est le plus petit écart affichable, un liseré d'un niveau le long de toute une aile se voit
déjà). Planchers mesurés ensuite (lot `halo` joué 3 fois sur la copie de référence, §3.9, « Halo autour de l'avion ») :
`halo` 0,09 point, `haloEcart` 0,036 niveau ; seuils à 22 et 28 fois leur plancher, aucun ne bouge.

Seuil ajouté le 06/12/2026 avec sa métrique (aucun seuil existant touché) : `lignesFixes` = 0 % (consigne de
l'utilisateur du 05/12/2026 : « lignes claires à 0 % (> 2 niveaux) » ; aucune ligne admise, comme `sautesNombre`).
Plancher 0 : lot halo joué 3 fois sur la copie de référence d40d305 (`.nzd/mesure-c2/plancher-ref`, relevés gardés
`.nzd/releves/plancher-lignes/halo`, `--planchers`) : 0,000 % aux 12 passages, comme la série « avant » du lot halo
(remesurée par `--remesurer` sur ses relevés gardés, seule `lignesFixes` change) ; points à plus de 2 niveaux 0 à
0,002 %, 99,9e centile de l'écart 1,13 à 1,25 niveau.

### 3.7 Pilote (`pilote.mjs`)

`avantChargement(page)` avant `page.goto` ; `preparer(page, scenario, options)` après le début du vol (`startFlight` de
`tools/captures.mjs`) → `{ description, compose, repere }` : graine (`newWind`), météo et couverture, heure, appareil
placé par rapport à un nuage connu du champ (positions lues dans le champ de la partie, pas devinées), caméra ; options
`tenue`, `attente`, `graineEvenement`, `tournants`. `evenement(page, nom)`, `etat(page)`. Il pose `window.__nzd.depart`.
La trajectoire est une fonction pure du temps simulé écoulé depuis le départ (`etatTrajectoire`, `planTrajectoire`,
testées par Node), appliquée après la physique (`controls.afterTick`, comme `tools/stabilite.mjs`) ; à la fin du
mouvement l'avion est figé net sur place (phase fixe). Manœuvres : vitesses et taux du §3.2, assiette et inclinaison
cohérentes avec la trajectoire (pas d'attitude impossible : le diagnostic continu juge aussi le vol). `palier-virage`
(05/12/2026, 95 kt) : palier de 1,5 s, inclinaison qui monte de 20°/s jusqu'à 30°, puis tenue ; virage coordonné à chaque
instant (taux g tan(phi) / V), cap intégré exactement, position par la règle du point milieu au pas de 1/480 s au plus
(`etatTrajectoire`, champs `palier` et `roulis` du plan ; test « palier puis virage » de `tests/nuages-pilote.test.js`).
Positions : sous la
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
- Retirés de même (04/12/2026), parce qu'ils passent devant les nuages sans en être et changent à chaque image : la
  symbologie du HUD du F-15 en cabine (`jetCockpit.hud.mesh` ; le verre teinté du collimateur, fixe, reste), les traits
  de pluie de l'orage (`Storm.rainMesh`) et les gouttes du pare-brise du Cessna (pièce `cabinOnly` dont le matériau
  porte `uIntensity`). Mesurés avec les nuages, ils comptaient pour du scintillement et des sautes. Les éclairs
  (`bolt`, éclat du ciel) restent : l'événement `eclair` se mesure toujours (saut de luminance de 119 niveaux relevé).
- Éclairs naturels retenus dès le premier `preparer` : un éclair tiré au hasard fausserait sautes et pompage. Seul
  l'événement `eclair` en tire un.
- Avions distants placés autour d'un nuage présent dans le cadre, et non du nuage de référence (souvent hors du
  cadre) : devant, dans et derrière lui, sur la ligne de visée. Choix en deux temps (04/12/2026). D'abord une règle
  d'angles, pour que les avions existent pendant l'attente du décor. Puis, caméra installée derrière l'appareil tenu au
  départ, `P.replacerDistants` refait le choix avec la vue réelle : des rayons de la caméra vers l'avion « devant » et
  l'avion « dans » (le point et quatre voisins à 5 % de la distance), l'appareil supposé au début, au milieu et à la fin
  de sa trajectoire ; un nuage dont la visée passe par le fuselage, une aile, la planche de bord ou un montant de
  verrière n'est pris qu'à défaut. Avant cela, le nuage « le plus près de l'axe du nez » mettait les trois avions
  exactement derrière le Cessna piloté en vue extérieure (mj-001, mj-005) et sous la planche de bord en cabine (mj-002,
  mj-003) : « dans l'image », jamais visibles. `repere.nuageDistants` : `choix`, `candidats`, `libres`.
- Nuit : la météo du scénario reçoit l'éclairage de la météo « nuit » et garde sa couverture, sa nappe et sa pluie.

### 3.8 Banc (`banc.mjs`) et comparaison (`rapport.mjs`)

```
node tools/nuages/banc.mjs --lot=<nom> --serie=<avant|apres|nom> [--copie=<dossier>] [--scenario=<id>[,<id>…]] [--reprise]
                           [--repetitions=N] [--sans-captures] [--sortie=<dossier>] [--profil=rtx|intel|iphone] [--masques]
                           [--garder] [--releves=<dossier>]
node tools/nuages/banc.mjs --remesurer --lot=<nom> --serie=<nom> [--sortie=<dossier>] [--releves=<dossier>]
node tools/nuages/banc.mjs --planchers --lot=repetabilite --serie=<nom> [--sortie=<dossier>]
node tools/nuages/banc.mjs --cout --copies=<A>,<B> [--tours=3] [--lot=cout] [--sortie=<dossier>] [--calme-max=s]
                           [--images-cout=900] [--chauffe=2000] [--scenario=…] [--profil=…]
node tools/nuages/banc.mjs --simulation --lot=<nom> --serie=<nom>      (relevés de synthèse, aucun navigateur)
node tools/nuages/rapport.mjs [--avant=<dossier>] [--apres=<dossier>] [--sortie=<dossier>] [--verifier]
```

- Sorties d'une série dans `docs/captures/nuages-zero-defaut/<série>/` : par scénario une image (`<id>.jpg`, 960 points de
  large, proportions du canvas gardées : 960 × 510 sur ordinateur, canvas de 1280 × 680 ; 960 × 444 en profil iPhone ;
  qualité `QUALITE_JPEG` = 0,75 de `media.mjs`) et une séquence courte du cadrage `detail` (`<id>.webm`, VP9 encodé par WebCodecs dans une page du navigateur ; repli
  `<id>.gif` sans perte) ; `metriques.json` (commit mesuré, carte graphique par profil, date, puis par scénario :
  valeurs, sans objet, verdict, état avec ses contrôles et le compte rendu du pilote, fichiers, durée). Écrit après
  chaque scénario : `--reprise` saute ce qui est fait ; plusieurs lots joués avec `--reprise` dans la même série s'y
  ajoutent (`lots`, `ordre` cumulés : la série « avant » réunit rtx, intel, iphone et multijoueur). Budget : 45 Mo par
  série complète de 261 scénarios, soit 172 Ko par scénario, `metriques.json` compris (`taille.pourSerie` dans
  `metriques.json`, ligne « taille » du banc). Mesuré le 04/12/2026, lot `e2e` (5 scénarios, RTX et iPhone, Ultra) : JPEG
  0,82 et séquence visée 170 Ko : 167 Ko par scénario sans le JSON (images 11 à 42 Ko, séquences 112 à 150 Ko) ;
  JPEG 0,75 et séquence visée 120 Ko (`OCTETS_SEQUENCE`) : 140 Ko par scénario JSON compris (images 9 à 35 Ko,
  séquences 93 à 110 Ko, JSON ~10 Ko), soit 36,5 Mo pour 261 (marge de 19 % pour les scènes plus chargées). Images et
  séquences regardées dans la page du rapport : nuages nets à 0,75, aucune différence visible avec 0,82 ; séquence
  lisible (gris du cadrage, bords des nuages nets) ; qu'un grain d'un ou deux niveaux survive à VP9 à ce débit n'est
  pas vérifié : les métriques se lisent sur les relevés, la séquence sert à voir. Les séries des lots `cause-N` vont dans
  `docs/captures/nuages-zero-defaut/causes/cause-NN/<avant|apres>/`.
- `--garder` : le relevé brut de chaque scénario valable est écrit dans `.nzd/releves/<série>/` (lots
  `cause-N` : sous-dossier `cause-NN` ; `--releves` : autre dossier) : `<id>.releve.gz`, passages suivants
  `<id>.passage-N.releve.gz` (`v8.serialize` puis gzip, comme `defauts.mjs --garder` ; 4 à 12 Mo chacun, hors dépôt). Le
  dossier est noté dans `metriques.json` (`releves`). `--remesurer` refait valeurs, passages, dispersion et verdicts d'une
  série sur ses relevés gardés, sans navigateur, avec les métriques et les seuils du moment (`remesure` : date, commit du
  banc, scénarios changés) ; l'état relevé et les images ne bougent pas ; un scénario sans relevé garde ses valeurs, il
  est nommé et le code de sortie vaut 1. But : une métrique corrigée après la série « avant » s'y réapplique sans la
  rejouer. La série « avant » se joue donc avec `--garder`.
- `--repetitions=N` : la liste entière est jouée N fois, chaque passage dans son propre lancement du navigateur (deux
  séries à comparer sont deux lancements : c'est ce bruit-là qu'il faut connaître, pas celui de deux mesures à la suite
  dans la même page). Valeurs = médiane des passages ; `essais` (valeurs de chaque passage), `dispersion` (étendue),
  `passages`. `metriques.json` est écrit après chaque passage ; `--reprise` rejoue un scénario dont il manque un passage.
- `--planchers` : plancher de bruit de chaque métrique d'une série à plusieurs passages (`banc.planchers` : le plus
  grand écart d'un passage à la médiane de son scénario, tous scénarios confondus ; une métrique à portée n'est jugée
  que sur les scénarios où elle se juge), tableau contre les seuils et `<série>/planchers.json`. Les valeurs se
  reportent à la main dans `seuils.mjs`.
- `--masques` (pour regarder, hors budget et hors rapport) : `<id>.masque.png`, `<id>.masque-detail.png`,
  `<id>.detail.png` et `<id>.ecart-fixe.png` (écart moyen d'une image fixe à la suivante, × 16 : où ça scintille).
- Une page par (profil, carte, préréglage, appareil, mode de résolution) ; les scénarios d'une même page s'enchaînent
  sans rechargement. Mesuré : 21 s pour le premier scénario d'une page, 8,7 s pour les suivants ; lot `e2e` 1,5 min ;
  lot `rtx` (129 scénarios, 24 pages) estimé à 24 min.
- Un scénario non valable (§3.4) est rejoué une fois, puis noté en échec avec sa raison : jamais ignoré en silence.
  Code de sortie 1 s'il reste un échec. Délai de garde : 120 s par scénario.
- Série normale : pas de segment de coût, `gpuNuages`, `gpuImage` et `ips` sont sans objet. Coût : segment à part
  (`--cout`), en temps réel, sans lecture d'image, 900 images après 2 s de chauffe, temps GPU par passe
  (`EXT_disjoint_timer_query_webgl2` ; image entière, passes du composeur et passes des nuages mesurées chacune une image
  sur trois, §3.4). Comparaison de deux copies par tours, alternance fine : à chaque tour et pour chaque scénario, les deux copies
  l'une après l'autre (A puis B aux tours impairs, B puis A aux tours pairs), chaque passage dans son propre lancement
  du navigateur ; avant chaque paire, le banc attend une machine calme (charge processeur < 15 %, pas d'autre Chromium
  de mesure ; `--calme-max` secondes au plus) et marque `perturbe` sinon. Verrou commun de la carte graphique (05/12/2026,
  `tools/verrou-gpu.mjs`, fichier dans le dossier `.git` commun) : toute série et tout relevé de coût le prennent avant
  leur premier navigateur et le gardent jusqu'à leur sortie ; un autre banc qui le tient (n'importe quelle copie du dépôt)
  les fait attendre (`ESME_VERROU_GPU_ATTENTE` minutes au plus, 60 par défaut). Les tests Playwright du chantier sur la
  carte graphique passent par le même verrou : `node tools/nuages/sous-verrou.mjs -- npx playwright test <spec>
  --project=chromium` (verrou pris avant la commande, hérité par elle, rendu à sa fin). Raison : le premier relevé de coût de la
  cause 1 a tourné pendant un test Playwright d'un autre chantier sur la même carte (image 7,4 à 7,9 ms au lieu de 5,9 à
  6,0 ms sur la RTX), que l'attente d'une machine calme n'avait pas vu. Résultat par scénario et par passe (passes
  du composeur, passes des nuages, `gpuNuages`, `image`, `ips`) : médiane des tours de chaque copie, rapport B / A
  (médiane des rapports tour par tour) et son bruit (demi-étendue des rapports / rapport médian), écrits dans
  `cout.json` (`docs/captures/nuages-zero-defaut/<série, cout par défaut>/` ou `--sortie`) avec chaque passage (séries
  image par image, contrôle `coherence`). Le bruit du rapport doit rester sous 3 % pour juger les 10 % : tenu pour
  `gpuNuages` (2,2 % au plus), pas pour `gpuImage` sur la RTX et en profil iPhone (8,2 % au plus), mesures au §3.9.
  Durée : ~45 s par passage (lancement du navigateur, chargement, placement, 2 s de chauffe, 900 images), soit ~36 min
  pour le lot `cout` en 3 tours.
- `rapport.mjs` : la page montre l'image entière (480 points de large) et la séquence du cadrage agrandie 2 fois
  (512 × 288) ; `--verifier` (Chromium sans fenêtre) : `rapport.mjs --avant=.nzd/essai-a
  --apres=.nzd/essai-b --sortie=.nzd/essai-rapport-ab --verifier` le 04/12/2026 : 5 scénarios,
  10 images et 10 WebM lus (256 × 144, 3,50 s).

#### Série « avant » : les commandes, dans l'ordre (écrites le 04/12/2026, pas encore lancées)

Sur la copie de référence (`main` d40d305, `../ESME-SIMU-2-chantiers/nzd-reference`, jamais modifiée), mesurée depuis
la copie de travail (banc du commit qui porte ce paragraphe ou plus récent ; aucun fichier du jeu changé par rapport à la
référence). Poste calme, un seul navigateur, rien d'autre de lancé ; chaque commande se relance telle quelle après une
coupure (`--reprise` saute ce qui est fait ; code de sortie 1 s'il reste un échec : relancer une fois, puis lire la
raison dans `metriques.json`). Avant tout : `cd` dans la copie de travail et
`R="C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/nzd-reference"` (Git Bash ; le chemin a une espace :
guillemets autour de chaque option qui le porte). Durées : estimation de `matrice.duree`
(25 s par page, 8 s de préparation, images à la cadence) ; mesuré à côté : lot `e2e` 1,4 min pour 5 scénarios sur
3 pages, ~45 s par passage de coût.

| # | Commande (depuis la copie de travail) | Sortie | Durée estimée |
|---|---|---|---|
| 1 | `node tools/nuages/banc.mjs --lot=rtx --serie=avant "--copie=$R" --garder --reprise` | `docs/captures/nuages-zero-defaut/avant/` (129 scénarios, 23 pages) | 39 min |
| 2 | `node tools/nuages/banc.mjs --lot=intel --serie=avant "--copie=$R" --garder --reprise` | même dossier (26) | 13 min |
| 3 | `node tools/nuages/banc.mjs --lot=iphone --serie=avant "--copie=$R" --garder --reprise` | même dossier (26) | 13 min |
| 4 | `node tools/nuages/banc.mjs --lot=multijoueur --serie=avant "--copie=$R" --garder --reprise` | même dossier (5) | 3 min |
| 5 | `node tools/nuages/banc.mjs --lot=cause-N --serie=avant "--copie=$R" --garder --reprise`, N = 1 à 13, une commande par lot | `docs/captures/nuages-zero-defaut/causes/cause-NN/avant/` (3 à 5 chacun, 59 en tout) | 1,5 à 2,8 min chacune, 31 min en tout |
| 6 | `node tools/nuages/banc.mjs --cout "--copies=$R,$R" --tours=3 --serie=cout-avant` | `docs/captures/nuages-zero-defaut/cout-avant/cout.json` (8 scénarios, 48 passages) | 36 min |
| 7 | `node tools/nuages/rapport.mjs --verifier` | `docs/captures/nuages-zero-defaut/comparaison.md`, `index.html` (série « avant » seule) | 1 min |

Total : ~2 h 20. Lot `repetabilite` : pas rejoué (planchers déjà mesurés sur le même moteur, §3.9 ; il mélangerait 3
passages par scénario dans la série « avant »). Lot `e2e` : test de bout en bout, hors série. Relevés gardés dans
`.nzd/releves/avant/` (et `…/avant/cause-NN/`) : 4 à 12 Mo chacun, ~2 Go pour la série, hors dépôt.
Taille attendue des sorties dans `docs/captures/` : ~140 Ko par scénario, ~26 Mo pour les 186 scénarios de
`avant/` et ~8 Mo pour les 59 des causes. Puis vérifier : `metriques.json` de `avant/` porte `lots` = rtx, intel,
iphone, multijoueur et 186 scénarios, 0 échec ; `cout-avant/cout.json` sans passage perturbé ni incohérent.
Les seuils de coût ne se jugent pas sur une série normale (pas de segment de coût) : après une correction, le coût se
compare par `node tools/nuages/banc.mjs --cout "--copies=$R,<copie de travail>" --tours=3 --serie=cout-apres`, rapport
B / A de `gpuNuages` ≤ 1,10 (bruit 2,2 % au plus) et, sur la carte Intel, de `image`.
- `--copie` donne le serveur et le commit mesurés ; les préréglages (`PRESETS` de `startFlight`) sont ceux de la copie
  de travail.
- `rapport.mjs` : `comparaison.md` (tableau avant / après par métrique : médiane, pire cas, scénarios au-dessus du seuil)
  et `index.html` (mêmes vues côte à côte, images et séquences, filtre par dimension, sans dépendance), écrits dans le
  dossier parent de la série « avant ». `--verifier` ouvre la page dans Chromium et contrôle chaque image et séquence.

Validation (`tools/nuages/defauts.mjs`, `tests/nuages-defauts.test.js`) : `node tools/nuages/defauts.mjs
[--scenario=a,b] [--defauts=x,y] [--temoins=3] [--garder]` joue chaque scénario sans défaut (témoins), puis avec chaque
défaut posé dans la page (enveloppe de `graphics.render`), et dit pour chaque métrique qui a bougé : OK (attendue,
au moins 3 fois la médiane des témoins et seuil passé), RATÉ, admis (avec la raison écrite dans `DEFAUTS`), INATTENDU,
sans objet, hors portée. `--garder` range les relevés (`*.releve.gz`) ; `--refaire=<dossier>` refait métriques et
tableau hors navigateur sur ces relevés (code de sortie 1 s'il reste un RATÉ ou un INATTENDU). `--masques` : contrôle du
masque (13 cas, une planche PNG par cas : image, masque, masque posé sur l'image). `--determinisme [--passages=3]
[--lancements=3]` : le même scénario rejoué dans la même page et dans d'autres lancements, dispersion de chaque
métrique et écart point à point du cadrage. Les scénarios d'une liste peuvent changer d'appareil : `ouvrirPage` oublie
l'appareil retenu par le jeu (`localStorage['avion']`), sinon une page de Cessna ouverte après une page de F-15
partait en F-15 (« appareil f15 en vol, c172 demandé »).

### 3.9 Validation du banc avant la référence

1. Métriques : tests Node du §3.5. Fait (76 tests des modules du banc au 04/12/2026).
2. Dans le moteur : chaque défaut provoqué fait monter sa métrique et pas les autres ; ciel clair : masque vide ; nuit :
   masque non vide. Fait (04/12/2026) : déterminisme, défauts provoqués, masque et clignotement lointain ci-dessous.
   Tests Node : 73 tests des modules du banc.
3. Répétabilité : lot `repetabilite`, 3 passages par jet, un lancement du navigateur par passage ; plancher de chaque
   métrique reporté dans `seuils.mjs`. Fait (04/12/2026, « Répétabilité et planchers » ci-dessous) : 11 métriques à
   7 fois ou plus sous leur seuil, 4 identiques à tous les passages, 2 à revoir (`lignesH`, `trainees`).
4. Coût : bruit du rapport de deux mesures de la même copie. Fait (04/12/2026, « Coût » ci-dessous) : `gpuNuages` 2,2 %
   au plus (jugeable), `gpuImage` 8,2 % au plus sur la RTX et en profil iPhone, 1,1 % sur la carte Intel (à revoir).
5. Un scénario de chaque lot joué en entier, relevé gardé. Fait (04/12/2026, « Un scénario de chaque lot » ci-dessous).

Essai de fumée de l'assemblage (04/12/2026) : lot `e2e` sur la copie de travail (5 scénarios valables), deux scénarios
sur la copie de référence, dix scénarios du lot `rtx` sur quatre pages (Bas, Moyen, Haut, Ultra ; Campagne et Provence ;
C172, F-15, R44 ; nuit, tempête, éclair, cran de résolution) : tous valables, cadence tenue (3,5 s simulées pour 210 ou
105 images), caméra immobile en phase fixe.

Trouvé par le banc, à instruire (cause 14) : au changement de météo par la fenêtre Météo, le canvas du jeu change de
largeur le temps d'une image (1280 → 1295 → 1280), d'où deux remises « taille » des deux historiques en plus de la remise
« carte ».

#### Déterminisme (04/12/2026, `defauts.mjs --determinisme`, RTX, Ultra)

e2e-002 (C172, virage à 30°) et e2e-001 (F-15, montée) joués 3 fois dans la même page, puis dans 3 lancements du
navigateur. Écart point à point du cadrage `detail` contre le premier passage (niveaux, moyenne sur l'image), première
image puis dernière image mesurée ; cible : moins de 0,3 niveau.

| Scénario | Avant, même page | Avant, lancements | Après, même page | Après, lancements |
|---|---|---|---|---|
| e2e-002 | 1,09 puis 0,30 | 0,20 à 0,26 puis 0,22 à 0,29 | 0,17 puis 0,04 | 0,07 à 0,08 puis 0,02 |
| e2e-001 | 1,02 à 1,05 puis 0,14 à 0,16 | 0,34 à 0,46 puis 0,05 à 0,08 | 0,27 puis 0,09 | 0,12 à 0,13 puis 0,005 |

Avant : exposition à 0,240 au premier passage d'une page, 0,255 aux suivants. Après : la même à chaque passage
(0,238450 pour e2e-002, 0,140589 pour e2e-001), même cadrage. Dispersion des métriques (les trois valeurs, étendue
rapportée à la médiane), métriques d'aujourd'hui refaites sur les relevés gardés des deux séries :

| Métrique | Avant, même page | Avant, lancements | Après, même page | Après, lancements |
|---|---|---|---|---|
| e2e-002 `trainees` | 8,12 / 7,76 / 8,52 (9 %) | 8,12 / 6,30 / 9,59 (41 %) | 7,96 / 8,01 / 7,97 (0,6 %) | 7,96 / 8,03 / 8,01 (0,9 %) |
| e2e-002 `traineesImages` | 10 / 8 / 12 | 10 / 7 / 13 | 10 / 10 / 10 | 10 / 10 / 10 |
| e2e-002 `monteeIrregularite` | 0,133 / 0,121 / 0,131 (10 %) | 0,133 / 0,183 / 0,122 (45 %) | 0,187 / 0,183 / 0,181 (3 %) | 0,187 / 0,182 / 0,192 (6 %) |
| e2e-002 `scintillementFixeP99` | 0,288 / 0,273 / 0,275 (6 %) | 0,288 / 0,277 / 0,258 (11 %) | 0,262 / 0,266 / 0,267 (2 %) | 0,262 / 0,262 / 0,267 (2 %) |
| e2e-002 `lignesH` | 0 / 0 / 0 | 0 / 0 / 0,227 | 0 / 0 / 0 | 0 / 0 / 0 |
| e2e-002 `pompage` | 0,006 / 0,004 / 0,004 (53 %) | 0,006 / 0,006 / 0,006 (9 %) | 1 % | 4 % |
| e2e-002 `sautes` | 0,094 / 0,104 / 0,132 (36 %) | 0,094 / 0,113 / 0,112 (17 %) | 0,100 / 0,116 / 0,108 (15 %) | 0,100 / 0,103 / 0,122 (22 %) |
| e2e-001 `trainees` | 4,18 / 4,92 / 4,88 (15 %) | 4,18 / 4,24 / 4,29 (3 %) | 4,29 / 4,98 / 4,98 (14 %) | 4,294 / 4,297 / 4,296 (0,1 %) |
| e2e-001 `monteeIrregularite` | 0,181 / 0,175 / 0,168 (7 %) | 0,181 / 0,145 / 0,158 (23 %) | 0,159 / 0,155 / 0,156 (2 %) | 0,159 / 0,164 / 0,160 (3 %) |
| e2e-001 `sautes` | 0,461 / 0,493 / 0,513 (11 %) | 0,461 / 0,552 / 0,497 (18 %) | 0,568 / 0,558 / 0,560 (2 %) | 0,568 / 0,574 / 0,574 (1 %) |
| e2e-001 `bandes` | 0,034 / 0,037 / 0,040 (16 %) | 0,034 / 0,033 / 0,039 (17 %) | 0,034 / 0,037 / 0,037 (8 %) | 0,034 / 0,033 / 0,033 (1,5 %) |

Les autres métriques sont à moins de 2,2 % après. Restes : le premier scénario d'une page n'est pas identique aux
suivants (contour de l'avion et sol, 3 niveaux au plus ; `trainees` d'e2e-001 : 4,29 au premier passage, 4,98 ensuite),
non corrigé ; `sautes` d'e2e-002 bouge de 0,02 pour une valeur de 0,1 et un seuil de 1. Avec les métriques d'avant ce
lot, `monteeIrregularite` d'e2e-001 allait de 0,85 à 1,74 d'un passage à l'autre (seuil 0,5) : paires mesurées pendant
que l'appareil entre dans le nuage (§3.5).

#### Défauts provoqués (04/12/2026, relevés gardés, `refaire-4.log`, `refaire-4b.log`)

Témoin → avec le défaut, sur e2e-002 (C172, virage, nuages de flanc), e2e-005 (C172, palier, coucher), e2e-001 (F-15,
montée, finit dans le nuage), et sur rtx-063 et rtx-080 (F-15 au-dessus des nuages, nuages au-delà de 8 km). 3 témoins
par scénario. « Vue » : au moins 3 fois la médiane des témoins et seuil passé.

| Défaut | Métrique attendue | e2e-002 | e2e-005 | e2e-001 | Autres |
|---|---|---|---|---|---|
| `sans-historique` | `scintillementFixe` | 0,064 → 1,07 | 0,097 → 1,38 | 0,054 → 0,179 (sous le seuil) | |
| | `scintillementFixeP99` | 0,266 → 5,07 | 0,605 → 9,19 | 0,078 → 0,337 (sous le seuil) | |
| | `scintillementMouvement` | 0,183 → 1,20 | 0,114 → 1,31 | 0,332 → 0,759 (× 2,3) | |
| | `scintillementMouvementP99` | 0,619 → 2,55 | 0,525 → 6,92 | 1,05 → 2,25 (× 2,1) | |
| `remise` | `remisesInattendues` | 0 → 3 | 0 → 3 | 0 → 3 | |
| `nuages-absents` (phase fixe) | `sautes`, `sautesNombre` | 0,110 → 31,5 ; 0 → 1 | 0,079 → 49,9 ; 0 → 1 | 0,562 → 35,8 ; 0 → 1 | |
| `nuages-absents-mouvement` | `sautes`, `sautesNombre` | 0,110 → 28,4 ; 0 → 1 | 0,079 → 58,9 ; 0 → 1 | 0,562 → 36,8 ; 0 → 1 | |
| `saut-camera` | `monteeIrregularite` | 0,191 → 4,34 | 0,057 → 4,34 | 0,157 → 4,31 | rtx-063 : 0,154 → 5,30 ; rtx-080 : 0,225 → 3,87 |
| `image-figee` | `monteeIrregularite` | hors portée (0,191 → 0,138) | hors portée (0,057 → 0,058) | non vue (0,157 → 0,154) | rtx-063 : 0,154 → 0,734 ; cabine : sans objet |
| `historique-lent` | `traineesImages` | 10 → 45 | 9 → 41 | 14 → 30 (× 2,1) | |
| `historique-lent-sans-boite` | `trainees` | 7,94 → 43,4 | 11,8 → 100 | 4,98 → 15,6 | |
| | `traineesImages` | 10 → 51 | 9 → 51 | 14 → 27 (× 1,9) | |
| `lointain-cache` | `clignotementLointain` | sans objet (1,3 cellule) | sans objet (3,5) | sans objet (0,3) | rtx-063 : 0 → 8 327 ; rtx-080 : 0 → 8 174 ; rtx-014 : sans objet avec le défaut |
| `exposition-dents` | `pompage` | 0,006 → 0,206 | 0,003 → 0,218 | 0,029 → 0,215 | |

Aucune métrique ne bouge sans raison physique écrite (`admises` de `DEFAUTS`, 0 INATTENDU). Ce qui n'est pas vu :

- e2e-001 : 7 attendues sous le critère. Le F-15 entre dans le nuage à la fin du mouvement et s'arrête dedans : image
  presque unie (grain figé 0,506, le plancher du tramage), rien à faire scintiller ni traîner ; les mêmes défauts sont
  vus sur e2e-002 et e2e-005. Non vérifié à l'œil.
- `image-figee` : `monteeIrregularite` ne juge que le déplacement vertical. En virage (e2e-002) et en palier (e2e-005)
  les nuages ne montent pas à l'écran : hors portée. Sur e2e-001 les blocs sont en désaccord au moment du défaut
  (appareil dans le nuage) : paires non jugées. Vue sur rtx-063 (0,25 point par image, tenue 3 images : 0,98 au
  relâchement). En vue cabine le défaut ne fige pas l'image : la caméra tenue dans le monde sort de la cabine (rtx-080 :
  écart brut de 17 niveaux d'une image à l'autre) ; il n'y est plus joué.
- `historique-lent` : l'attendue est la durée et non la somme. La boîte du voisinage 3 × 3 borne l'écart de
  l'historique à l'image courante : la trace dure 4,5 fois plus longtemps mais la somme ne monte que de 2,2 à 3,9 fois
  (7,94 → 30,6 ; 11,8 → 31,0 ; 4,98 → 11,1). Sans la boîte, la somme monte de 3,1 à 8,5 fois.
- `lointain-cache` sur rtx-014 (9 cellules lointaines, juste au-dessus de 1 % de l'image) : avec le défaut, 8 cellules
  au 3e quartile, la métrique repasse sans objet.

Fuites trouvées et corrigées dans `metriques.mjs` (§3.5), chacune avec son test Node rouge sur les métriques d'avant :
variation lente par tranche de niveaux, masque fixe sur 3 prises sur 4 et prise vide écartée, sautes sorties des
scintillements, dérive au vent, désaccord des blocs, pompage quand tout est nuage, fenêtre et fin des traînées,
clignotement lointain dès 1 % de l'image.

Traînées des témoins (7,9 sur e2e-002, 11,8 sur e2e-005, 21 et 28 sur rtx-063 et rtx-080, pour un seuil de 1) :
regardées sur les images de l'écart à l'image convergée (× 16). Taches cohérentes de 8 points environ, aux mêmes
endroits que les fantômes de `historique-lent-sans-boite` et à la moitié de leur amplitude ; 59 % de l'énergie à
l'échelle 9 × 9 contre 30 à 38 % en régime établi ; écart de 0,95 à 0,99 niveau à l'arrêt, revenu au plancher (0,25) en
16 images, alors que l'écart d'une image à la suivante reste petit. C'est le reste de l'image d'avant l'arrêt (mélange
de l'historique à 1/10), pas du bruit : la métrique reste telle quelle, aucun seuil n'a changé, et la copie de
référence dépassera ce seuil. À corriger dans le jeu par le chantier.

#### Masque (04/12/2026, `defauts.mjs --masques`, planches regardées)

| Cas | Attendu | Mesuré | Verdict |
|---|---|---|---|
| ciel clair, Ultra | vide | 0,0 % de l'image, opacité max 0 ; 2 métriques mesurées (remises, pompage) | OK |
| jour 60 %, Ultra | non vide | 42,6 à 49,9 %, opacité max 253 | OK |
| nuit, météo réelle, Ultra | non vide | 60,1 à 60,5 %, opacité max 254 ; avion écarté | OK |
| nuit, jour 60 %, Ultra | non vide | 50,6 à 51,7 % | OK |
| nuageux, sous la nappe, Ultra | non vide | 40,2 à 40,6 % | OK |
| nuageux, au-dessus de la nappe, Ultra | non vide | 50,3 à 50,4 % | OK |
| nuageux, Bas | non vide | 32,7 à 33,4 %, bouffées | OK |
| bouffées, Bas | non vide | 40,4 à 41,3 % | OK |
| bouffées, Bas, nuit | non vide | 45,1 à 46,1 % | OK |
| ciel clair, Bas | vide | 0,0 %, opacité max 0 | OK |
| tempête, sous les nuages, Moyen, cabine du Cessna | non vide, sans pluie | 34,6 à 35,2 % (34,4 à 35,9 % sur 3 lancements) ; traits de pluie et gouttes du pare-brise absents de la planche | OK |
| tempête, Bas, événement éclair | non vide, éclair mesuré | 10,4 à 10,9 % ; saut de luminance de 119 niveaux à l'image de l'éclair | OK |
| F-15 en cabine, Ultra | non vide, sans HUD | 17,2 à 28,6 % ; symbologie absente, arceaux de la verrière écartés | OK |

La part du masque de la tempête change d'un lancement à l'autre (34,4 à 35,9 %), et le cadrage du cas de l'éclair
aussi (31,9 ou 46,2 % de nuage) : la météo Tempête garde un état qui n'est pas imposé (§3.3 ne le prouve que sur
jour 60 %). Instruit le 04/12/2026 : c'était la nappe (`CloudLayer`), qui dérive sur l'heure réelle pendant le
placement ; nappe calée par le pilote (§3.3), cause11-004 (tempête, éclair) rejoué dans 3 lancements : masque 36,79 %
aux trois, cadrage identique (écart ≤ 0,009 niveau). Première passe : la planche de la tempête montrait encore la pluie une fois `Storm.rainMesh` retiré : c'étaient les
gouttes du pare-brise de la cabine (§3.7), retirées ensuite.

#### Clignotement lointain (04/12/2026, 12 scénarios du lot rtx, Campagne, Ultra)

Avec un minimum de 20 cellules : 5 mesurés (rtx-027 : 25 cellules, rtx-063 : 55, rtx-080 : 62, rtx-096 : 81,
rtx-111 : 31), 7 sans objet, dont 5 avec des nuages lointains à l'image (rtx-014 : 9,0 cellules en moyenne ; rtx-043 :
4,3 ; rtx-052 : 3,0 ; rtx-125 : 5,5 ; rtx-056 : 3,2) et 2 sans aucun (rtx-018, rtx-105). Avec 1 % de l'image
(8,4 cellules) : 6 mesurés, rtx-014 en plus ; les 4 autres restent sous 1 %. Valeurs de la copie de travail :
0 sur rtx-027, rtx-063, rtx-080 ; 3,5 sur rtx-096 (1 bascule) ; 36,7 sur rtx-111 (4 bascules), à instruire par le
chantier.

#### Un scénario de chaque lot (04/12/2026, relevés gardés, `--garder`)

20 scénarios joués en entier, tous valables une fois le pilote corrigé ; l'événement se lit dans le relevé, les avions
distants sont dans l'image et non cachés.

| Lot | Scénarios | Relevé |
|---|---|---|
| intel | intel-014, intel-020, intel-026 | carte « Intel(R) Graphics (0x7D67) » ; intel-026 : cran de résolution 1,3 → 1,2 à l'image 29, 2 remises attendues |
| iphone | iphone-010, iphone-015 | iphone-015 (F-15 à 6 km, nuit, cabine) : 4,9 % de nuage dans le cadrage, 9 métriques sans objet |
| multijoueur | mj-001 à mj-005 | 3 avions demandés, 3 présents, 3 affichés, 3 non cachés ; mj-002 (jour 100 %) : les trois derrière des nuages (transmittance de jeu 0) |
| cout | cout-001, cout-005 | série normale (le coût GPU ne se mesure pas ici) |
| cause-7 | cause07-001 (météo), cause07-002 (couverture 1,44 → 2,56), cause07-003 (graine) | remise « carte » à l'image de l'événement (météo : plus deux remises « taille », cause 14 du §3.9) ; saute 64, 33, 22,9 |
| cause-10 | cause10-001 (préréglage Haut → Bas) | image 59 : volumiques et TAA coupés, bouffées ; saute 28 ; aucune remise relevée pour 2 attendues |
| cause-2 | cause02-005 (réglage) | remises « reset » et « taille » à l'image 59 ; saute 2,1 |
| cause-11 | cause11-004 (éclair) | luminance moyenne du cadrage 62,5 → 144 à l'image 59 |
| cause-12 | cause12-005 (résolution, iPhone) | cran 1,5 → 1,4 à l'image 29 ; saute 22 ; aucune remise relevée |
| cause-13 | cause13-001 | Provence, à 30 025 m de l'origine : scintillement fixe 1,11, 21 sautes |

Corrigé à cette occasion (banc et pilote, pas le jeu) :

- avions distants « dans l'image » mais derrière l'appareil piloté (mj-001, mj-005) ou sous la planche de bord (mj-002,
  mj-003) : placement en deux temps avec des rayons réels (§3.7), scénario non valable sous 2 avions non cachés ;
- état du pilote illisible (`P.etat` plantait sur une étiquette, erreur avalée) : les contrôles étaient sautés en
  silence ; le scénario est maintenant non valable, avec la raison ;
- événement : un scénario à événement sans fiche de l'événement dans le relevé est non valable (§3.4).

Images regardées : intel-020 (nuit, F-15, nuages nets), mj-001 (étiquette « Distant 1 » devant un nuage, au-dessus de
l'aile), cause10-001 (bouffées après le passage en Bas), cause13-001 (Provence).

#### Répétabilité et planchers (04/12/2026, lot `repetabilite`, un lancement du navigateur par passage)

```
node tools/nuages/banc.mjs --lot=repetabilite --serie=repetabilite --repetitions=3 --garder --sortie=.nzd/repetabilite
node tools/nuages/banc.mjs --planchers --lot=repetabilite --serie=repetabilite --sortie=.nzd/repetabilite
```

Trois jets :

1. Premier jet (6 scénarios × 3 lancements) : `lignesH` 0,73 et `trainees` 0,713, les deux sur rep-004 (R44 en
   stationnaire sous la nappe). Cause : l'appareil était placé à une autre hauteur à chaque lancement (caméra à
   270,170 / 268,214 / 268,906 m), parce que le calage « sous » lit la nappe, qui dérive sur l'heure réelle tant que la
   sonde n'a pas imposé la date. Corrigé dans le pilote (§3.3 : nappe calée avant le placement). Les 5 autres
   scénarios : caméra identique au millimètre, images à 0,0 – 0,2 niveau près.
2. rep-004 rejoué (3 lancements) : caméra à 267,862 m aux trois, `trainees` 0,050 ; `lignesH` encore 0,298
   (1,82 / 2,12 / 1,80).
3. Lot entier rejoué avec le code final (3 lancements) : toutes les métriques à 7 fois ou plus sous leur seuil
   (`lignesH` 0,017, `trainees` 0,135). Mais rep-001 (F-15, montée à travers) y rend 4,998 aux trois lancements contre
   4,297 aux trois du premier jet, à placement identique.

Plancher retenu : le cumul des jets joués avec le même placement, 6 passages par scénario (jets 1 et 3 ; rep-004 :
jets 2 et 3), soit le plus grand écart vu. Écrit dans `seuils.mjs` arrondi au-dessus.

| Métrique | Plancher mesuré | Seuil | Seuil / plancher | Scénario du plus grand écart | Verdict |
|---|---|---|---|---|---|
| `scintillementFixe` | 0,00052 | 0,5 | 967 | rep-005 | bon |
| `scintillementFixeP99` | 0,0096 | 1 | 104 | rep-005 | bon |
| `scintillementMouvement` | 0,0058 | 0,75 | 128 | rep-003 | bon |
| `scintillementMouvementP99` | 0,019 | 1,5 | 80 | rep-005 | bon |
| `grain` | 0,0057 | 1,5 | 265 | rep-004 | bon |
| `grainFige` | 0,0061 | 1,5 | 245 | rep-004 | bon |
| `bandes` | 0,0043 | 0,05 | 11,5 | rep-001 | bon |
| `lignesH` | 0,304 | 0,7 | 2,3 | rep-004 | à revoir |
| `lignesV` | 0 | 0,7 | – | rep-001 et rep-002 (seuls scénarios où elle se mesure, 0 partout) | bon, sur une valeur nulle |
| `sautes` | 0,141 | 1 | 7,1 | rep-003 | bon |
| `sautesNombre` | 0 | 0 | – | – | bon |
| `trainees` | 0,351 | 1 | 2,85 | rep-001 | à revoir |
| `traineesImages` | 0,5 | 6 | 12 | rep-001 | bon |
| `clignotementLointain` | 0 | 1 | – | rep-003, rep-004, rep-005 (0 partout) | bon, sur une valeur nulle |
| `monteeIrregularite` | 0,0046 | 0,5 | 108 | rep-001 (hors portée, rep-003 : 0,022) | bon |
| `pompage` | 0,00064 | 0,05 | 79 | rep-001 | bon |
| `remisesInattendues` | 0 | 0 | – | – | bon |
| `gpuNuages` | 0,022 (part) | marge 0,10 | 4,5 | lot `cout` | bon (§3.9, « Coût ») |
| `gpuImage` | 0,082 (part) | marge 0,10 | 1,2 | lot `cout` | À REVOIR : attentes de la carte comptées dans le temps de l'image (RTX, iPhone) |
| `ips` | non mesuré (seuil absolu) | 30 | – | lot `cout` | bruit du rapport 1,2 à 15 % (§3.9) |

Les deux métriques à revoir (seuils intacts) :

- `lignesH`, rep-004 : 2,10 / 2,10 / 2,12 / 1,82 / 2,12 / 1,80. La valeur vient d'une seule ligne du cadrage (y = 40,
  107 à 109 points), au bas de la nappe vue de dessous en rasant : stries horizontales et bord déchiqueté du masque.
  Deux points de plus ou de moins à −17 niveaux déplacent la moyenne de la ligne de 0,3. Le masque diffère de 5 points
  d'un lancement à l'autre et l'image d'un niveau sur 2 à 4 % des points (horizon, sol) : reste de non-déterminisme du
  décor sur cette page (Moyen, R44, nuageux, soir), non trouvé. Sur les scénarios sous le seuil, le bruit est de 0,013
  (rep-005) et 0,00014 (rep-003) : le plancher absolu est mesuré sur une valeur trois fois au-dessus du seuil. À
  reprendre : exiger plus de points par ligne au bord du masque, ou trouver l'état non imposé.
- `trainees`, rep-001 : deux états stables, 4,297 (aussi `bandes` 0,0328, `grain` 0,5711, `pompage` 0,0276, 13 images)
  et 4,998 (0,0406, 0,5800, 0,0289, 14 images), identiques aux trois lancements d'un jet, différents d'un jet à l'autre ;
  rep-001 seul dans son navigateur, 3 lancements : 4,297. Placement identique ; entre les deux états : un niveau sur
  15 % de l'image à la fin, l'exposition différente à une image, `tempsSimule` différent au dernier bit. Le lot
  « défauts » avait vu les mêmes deux valeurs sur e2e-001 (4,29 au premier passage d'une page, 4,98 aux suivants).
  Cause non trouvée. Dans un même jet : 0,135 au plus. À reprendre avant de juger une traînée à moins de 0,7 près.

Tant que ces deux points sont ouverts, un écart de `lignesH` ou de `trainees` entre deux séries ne se lit qu'au-delà
de leur plancher, et une comparaison se fait dans le même jet.

#### Coût (04/12/2026, lot `cout`, `banc.mjs --cout`, les deux copies au même moteur)

Coût par passe, copie de référence, médiane des tours (ms par image, temps GPU). `gpuNuages` = marche + résolution de
l'historique + composition (+ nappe et bouffées quand elles sont dessinées à part) ; la marche fait 87 à 97 % du coût
des nuages.

| Scénario | Profil | Marche | Résolution | Composition | `gpuNuages` | Image entière | i/s |
|---|---|---|---|---|---|---|---|
| cout-001 C172 au-dessus, Ultra | rtx | 0,88 | 0,01 | 0,06 | 0,96 | 4,6 | 193 |
| cout-002 C172 dans un nuage, Ultra | rtx | 2,06 | 0,01 | 0,06 | 2,14 | 5,0 | 187 |
| cout-003 F-15 rapide sous la couche, Ultra | rtx | 0,87 | 0,01 | 0,06 | 0,95 | 3,9 | 207 |
| cout-004 F-15 rapide au-dessus, Provence, Haut, cabine | rtx | 0,56 | 0,01 | 0,06 | 0,63 | 2,4 | 333 |
| cout-005 C172 dans un nuage, Ultra | intel | 17,5 | 0,2 | 1,1 | 19,0 | 36,8 | 26 |
| cout-006 F-15 rapide sous la couche, Moyen | intel | 9,0 | 0,2 | 0,8 | 10,0 | 19,1 | 51 |
| cout-007 | iphone | – | – | – | 1,25 | 4,4 | 180 |
| cout-008 | iphone | – | – | – | 3,05 | 5,9 | 160 |

Le profil iPhone tourne sur la carte du PC avec les réglages d'un iPhone : ses i/s ne sont pas celles d'un iPhone, seul
le rapport entre deux copies s'y lit.

Bruit du rapport B / A, A = B = copie de référence (demi-étendue des rapports des tours / rapport médian) :

| Jet | `gpuNuages` | Image entière | i/s |
|---|---|---|---|
| 1 : 3 tours, 300 images, A en entier puis B | 0,2 à 0,7 % | 0,2 à 6,9 % | 1,2 à 6,7 % |
| 2 : 5 tours, 900 images, alternance fine A B / B A (rtx, iphone) | 0,2 à 2,2 % | 2,7 à 8,1 % | 3,2 à 15 % |

- `gpuNuages` : rapport médian entre 0,997 et 1,008, bruit 2,2 % au plus : la limite de + 10 % de la consigne se juge.
- Image entière et i/s : bruit jusqu'à 8 % (15 % pour les i/s) sur la RTX et en profil iPhone ; il vient de la passe de
  rendu de la scène (± 43 % d'un passage à l'autre : attentes de soumission comptées dans le temps GPU), pas des
  nuages. Allonger le segment et alterner plus finement n'y change rien. Sur la carte Intel, 1,1 % au plus. L'image
  entière ne juge donc pas un écart de 10 % sur la RTX : on y lit le coût des nuages, et l'image entière sur Intel.
- Référence contre copie de travail (même moteur, dossiers différents), tours 1 et 2 seulement (mesure coupée par la
  limite d'utilisation) : `gpuNuages` 0,95 / 0,96, 2,15 / 2,13, 0,95 / 0,94, 0,63 / 0,65 (rtx), 10,07 / 10,05,
  18,79 / 18,98 (intel) : rapport de 1 au bruit près, aucun biais dû au dossier mesuré.

Budget lu sur ces chiffres : + 10 % de `gpuNuages` valent 0,06 à 0,21 ms sur la RTX et 1,0 à 1,9 ms sur la carte Intel,
où les nuages coûtent déjà la moitié de l'image (19 ms sur 37 en Ultra dans un nuage, 26 i/s).

#### Corrections du banc après la série « avant » (05/12/2026)

Deux défauts du banc trouvés en relisant la série « avant ». Les 15 scénarios touchés ont été rejoués sur la copie de
référence (mêmes graines) ; le reste de la série n'a pas changé. La série compte 186 scénarios valables sur 186, dont
156 dépassent au moins un seuil (avant correction : 185 valables, 160 en dépassement).

- Bascule de vue comptée pour une saute en Bas. La mesure n'écartait la paire d'images d'une coupure de vue que si le
  moteur relevait une remise à zéro (nuages volumiques ou TAA). En Bas ni l'un ni l'autre ne tourne : l'image de la
  bascule (rang 59 à 60 i/s, 29 à 30 i/s) comptait pour une saute de 6 à 126 niveaux dans 12 scénarios. La bascule est
  maintenant écartée d'après le scénario lui-même (`imageBascule`, `metriques.mjs`), et le banc refuse un relevé où le
  pilote n'a pas basculé à cette image (`controles`, `valable`). Après rejeu : sautes de 0,01 à 0,55 dans ces 12
  scénarios, autres métriques inchangées. `sautes` dépasse son seuil dans 49 scénarios au lieu de 60.
- `rtx-086` (F-15, piqué à 25° sous la couche, Provence, Moyen) n'était pas mesuré : à 30 km de l'origine, la
  trajectoire passait à 115 m sous le relief aux quatre ancres. Le pilote essaie maintenant des ancres de repli (rayons
  de 25 à 5 km, relief le plus bas d'abord), seulement quand aucune ancre préférée ne tient le sol à 20 m : le placement
  des autres scénarios ne change pas. `rtx-086` est mesuré à 26,2 km de l'origine, à 221 m du sol au plus bas
  (`repere.ancreDeRepli` dans `metriques.json`) : 7 dépassements, dont traînées 57 et 9 sautes.

#### Halo autour de l'avion (05/12/2026)

Signalé par un joueur (capture sur une puce Intel) : en vue extérieure, C172 dans la couche, un liseré sombre et flou de
10 à 20 points suit la silhouette, sous les ailes, autour de la dérive, des haubans et du stabilisateur, surtout vers le
bas ; le reste du nuage est propre. Lot `halo` (§3.2), métrique `halo` / `haloEcart` (§3.5), seuils ≤ 2 points et
≤ 1 niveau (§3.6). Aucune ligne du moteur changée par cette mission : la correction revient à la cause 2.

Mesures (relevés gardés, une passe ; largeur en points, écart en niveaux, signé : négatif = plus sombre que le nuage
voisin ; pire du palier et du virage) :

| Scénario | Référence (`avant`, copie de référence d40d305, moteur d'origine) | Juste avant (fcaca60 : causes 13 et 1 faites) |
|---|---|---|
| `halo-001` RTX Ultra | 20,19 / −6,17 (palier gauche, virage gauche ; fixe 19 / −5,3) | 19,54 / −6,18 (palier gauche, virage gauche) |
| `halo-002` RTX Haut | 19,98 / −6,25 (fixe 19 / −5,3) | 19,09 / −6,18 (même image qu'en Ultra) |
| `halo-003` Intel Ultra | 20,76 / −5,86 (fixe 19 / −7,4) | 20,46 / −5,80 (palier gauche, virage gauche) |
| `halo-004` iPhone Ultra (sans TAA) | 19,56 / −3,90 (palier bas, virage bas) | 19,50 / −3,89 (palier bas, virage bas) |

Le liseré est le même avant et après les causes 13 et 1 en palier et en virage. Seule différence : dans la référence, la
phase fixe (rien ne défile, après le virage) en montrait encore un (19 points, −5 à −7 niveaux) ; juste avant, la phase
fixe n'a plus de liseré (écart de +1,5 à +1,8 niveau sur tout le profil : la structure du nuage vu après le virage).

Images à contraste renforcé (moyenne des relevés de silhouette du palier, nuage − médiane, × 8 ;
`causes/halo/essais/` : référence, juste avant, essais, iPhone juste avant) : des traînées sombres partent du
stabilisateur, des saumons et du train, en éventail, dans le sens où le nuage défile par rapport à l'avion (vers le bas
et vers l'extérieur en palier), longues de 15 à 30 points ; au-dessus de l'aile presque rien. Les traînées sont là sur
les trois profils, iPhone compris (sans TAA).

Essais sur la copie de travail, un mécanisme coupé à la fois depuis la page (`.nzd/causes/halo/essai.mjs`, aucune ligne
du moteur changée), `halo-001` sauf mention ; relevés gardés, relus avec la métrique finale (`.nzd/causes/halo/refaire.mjs`) :

| Essai | Ce qui change | Halo (points / niveaux) | Lecture |
|---|---|---|---|
| base (juste avant) | — | 19,54 / −6,18 | traînées sombres |
| sans AO | `uAO = 0` dans le TAA et la passe finale | 19,62 / −6,18 | identique : l'occlusion ambiante n'y est pour rien |
| sans TAA | réglage `taa` coupé (marche alors à un point par pixel) | 19,98 / −6,49 | identique : ni le TAA ni l'agrandissement de la demi-résolution |
| sans TAA, demi-résolution | TAA coupé, marche gardée à 0,5 | 19,92 / −6,14 | identique |
| nuages pleins | TAA gardé, marche à pleine résolution (`setScale(1)`) | 20,17 / −6,63 | identique : pas l'agrandissement |
| composition sans profondeur | agrandissement en tente seul (`uHasDepth = 0`) | 20,18 / −6,09 ; Intel 20,20 / −5,77 ; iPhone 19,52 / −3,89 | traînées identiques, plus un bord clair de +8 à +15 niveaux à 2 points (l'avion bave sur le nuage) : la composition attentive à la profondeur fait déjà son travail |
| sans historique | historique des nuages remis à zéro à chaque image (`_historyValid = false`) | 3,88 / +3,9 ; Intel 3,69 / +3,0 ; iPhone 6,47 / −1,3 | traînées disparues sur les trois profils ; restent le grain brut de la marche et, avec le TAA, un bord clair de +3 à +4 niveaux à 3 points du bord (haut et bas) |

Mécanisme : l'historique des nuages (passe de résolution de `VolumetricClouds.js`, `RESOLVE_SHADER`). L'avion reste fixe
à l'écran pendant que le nuage défile ; un point de nuage qui sort de derrière l'avion est reprojeté (distance de la
marche ou plan à mi-altitude) vers une place de l'image précédente qui était sur l'avion. L'historique y contient la
marche arrêtée à la profondeur de l'avion (60 m : presque pas de nuage, peu de lumière, transmittance haute). Le
voisinage de l'image courante ne limite cet historique que par une boîte par composante (minimum et maximum des voisins
de même profondeur) : le coin « peu de lumière, transmittance haute » de la boîte reste admis, plus sombre qu'aucun
voisin. Mêlé à 1/10 image après image, il s'efface sur ~10 images × le défilement en points par image : 15 à 30 points
en traînée, dans le sens du défilement (le côté de l'avion d'où sort le nuage). Rien ne vérifie que l'historique relu a
été calculé à la même profondeur de scène que le point courant (la boîte filtre les voisins courants par `tHit.g`, pas
l'historique). Ce détail du mécanisme est lu dans le shader, pas mesuré séparément : les essais prouvent l'historique
des nuages, pas lequel de ses deux défauts (reprojection sur l'avion, boîte trop large) pèse le plus. Pour la cause 2
(reprojection : profondeur, rejet, boîte YCoCg, mélange adaptatif) : rejeter ou désaccentuer l'historique dont la
profondeur de scène diffère du point courant (désocclusion), boîte dans un espace qui ne fabrique pas un coin sombre et
transparent, et regarder le bord clair laissé par le TAA à 3 points (sans historique des nuages, 3,88 points / +3,9
niveaux : il dépasse seul les deux seuils). Mesure après : `node tools/nuages/banc.mjs --lot=halo --serie=apres
--sortie=<dossier>` (sans `--copie` : copie de travail), à comparer à la colonne « juste avant ».

Planchers (lot `halo` joué 3 fois sur la copie de référence, `--repetitions=3`, puis `--planchers`) : `halo` 0,09 point (`halo-001` : 20,9 / 20,8 / 20,8 ; le seuil de 2 points vaut 22 planchers), `haloEcart` 0,036 niveau (pire de deux séries de 3 passages ; seuil = 28 planchers) ; les autres métriques du lot restent au niveau du lot `repetabilite` (traînées 0,0024, sautes 0,011). Première série en largeur entière : plancher 1 point (19 / 20 / 20), plus que le tiers du seuil : d'où la fin de bande interpolée (§3.5).

Ce qui a changé dans le banc : manœuvre `palier-virage` (C172, palier 1,5 s, mise en virage à 20°/s jusqu'à 30°, 1 s
tenue ; 4 s de mouvement, puis 1,5 s fixe), jouée seulement dans les lots écrits (aucun scénario d'avant n'a changé
d'identifiant : 261 + 4) ; silhouette relevée par la sonde (§3.4), hors du segment de coût ; métrique et seuils ;
`--masques` écrit `<id>.silhouette-<phase>.png`. Le lot `halo` ajoute ~19 Mo de relevé gardé par scénario RTX
(12,5 Mo Intel, 9,1 Mo iPhone).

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
| 13 précision | Calcul des shaders refait en 32 bits (image de 1 080 points de haut, plan proche à 0,1 m, F-15 à 250 m/s) : à 30 km de l'origine, rayon de la marche faux de 19,4 points au pire, qui change de 12,6 points d'une image à la suivante ; historique reprojeté à 24,1 points de sa place (66,5 et 91,3 à 100 km ; encore 2,3 et 2,6 à 2 km, carte Campagne). Le défaut est dans l'inverse de la projection en coordonnées du monde (deux termes de ±150 000 dont la somme doit rendre 1,5), pas dans les lectures : à rayon exact, carte lue à 3 mm, bruit à 0,007 texel. Lot `cause-13` (Provence, à 30 km) : 001 F-15 au-dessus : scintillement fixe 1,11 (seuil 0,5), en mouvement 1,62 (0,75), 21 sautes ; 002 C172 cabine : 0,99, 1,07, 7 sautes ; 003 R44 : scintillement fixe P99 3,48 (1) ; 005 iPhone : 1,10, 0,83 ; 004 (12 km, aucun nuage vu) : rien. | `js/VolumetricClouds.js` : rayon qui part de l'origine (`q = dir × t`), matrices relatives à la caméra de l'image composées en double précision (`cameraRelativeMatrices`), caméra réduite au pavé de la carte (`mapOrigin`) et à la période de chacune des 7 lectures du bruit (`noiseOrigins`, table `NOISE_READS`, seule source du GLSL) ; seule coordonnée du monde envoyée : l'altitude de la caméra (`uAltitude`) ; plus de `uCamera` dans les trois shaders. | Lot `cause-13`, 4 scénarios avec nuages, médiane (pire cas), avant -> après : scintillement fixe 1,04 (1,11) -> 0,072 (0,192) ; P99 5,54 (6,56) -> 0,316 (0,992) ; en mouvement 0,95 (1,62) -> 0,10 (0,169) ; P99 5,22 (7,43) -> 0,28 (0,82) ; sautes 1,00 (3,53) -> 0,026 (0,036) ; nombre de sautes 3,5 (21) -> 0 (0). Dépassements : 23 -> 8. Restent, démasqués (l'historique tient enfin ; mêmes niveaux que le moteur d'origine sur Campagne, lot `e2e` : traînées 5 à 17, grain 1 à 2) : traînées 5,7 / 10,6 / 3,8 (seuil 1 ; avant 8,7 / 2,7 / 0 : cause 2), grain et grain figé du F-15 1,86 / 1,83 et de l'iPhone 2,97 / 2,92 (seuil 1,5 ; avant 1,63 / 1,38 et 2,11 / 1,68 : image nette au lieu de baveuse, causes 1, 5 et 12). Lot `e2e` (Campagne), référence -> corrigé : 4 scénarios RTX aux mêmes valeurs (scintillement fixe 0,0646 -> 0,0639, grain 0,974 -> 0,971, sautes 0,090 -> 0,095) sauf le coucher (scintillement fixe 0,136 -> 0,094, grain 2,00 -> 2,12) ; iPhone F-15 rapide : scintillement fixe 0,26 -> 0,22, grain 3,92 -> 4,50 (même effet qu'en Provence, en petit : l'erreur du rayon est proportionnelle à la distance à l'origine). Coût `gpuNuages` B / A : 0,997 (RTX), 1,000 (Intel). | `tests/volumetric-precision.test.js` (formulation d'origine hors budget à 30 et 100 km, formulation du moteur à moins de 0,001 point à 0, 30 et 100 km ; mêmes lectures qu'avec la position absolue ; aucune uniforme au-delà de la portée des nuages), `tests/volumetric-clouds.test.js` adapté (`uAltitude`), `tests/e2e/nuages-rendu.spec.js` et `stabilite.spec.js` verts sans refaire les références | `fix(scenery): nuages volumiques calculés relativement à la caméra` |
| 1 double accumulation | Lot `cause-1` (Campagne : montée du F-15 à 5 000 ft/min à travers la couche en vue extérieure et en cabine, F-15 au-dessus, virage serré le long d'un flanc, montée du C172), « juste avant » (b882a1d ; « avant » d'origine au même niveau) : traînées 4,6 à 19,3 (seuil 1) sur 7 à 21 images (seuil 6) : taches qui restent après l'arrêt de la caméra (historique des nuages à 1/10, puis TAA qui les accumulait une seconde fois, reprojetés à la profondeur du décor derrière eux : retard doublé) ; irrégularité de la montée jusqu'à 0,167 (à-coups au rythme du décalage du TAA : la marche lisait la projection décalée, rayons et matrice précédente portaient deux décalages différents, historique relu jusqu'à un quart de texel à côté). | `js/Graphics.js` : `clouds3d.setProjection(projection)` avant `taa.jitterCamera()` ; `js/VolumetricClouds.js` : `setProjection`, marche, reprojection et composition sur la projection sans décalage (`_projection`), transmittance seule dans l'alpha de l'image (`blendDstAlpha` Zero) ; `js/TemporalAA.js` : n'accumule et ne renforce que la part du pixel que les nuages laissent voir (alpha), le reste vient de l'image courante, déjà accumulée par l'historique des nuages (variante A : nuages exclus du TAA, un seul historique). Variantes mesurées sur tout le lot : A 16 dépassements (10 métriques visées hors seuil) ; B (plus d'historique des nuages avec le TAA, TAA reprojeté à leur profondeur) 28 (22) : traînées 0,1 à 2,3 mais scintillement fixe jusqu'à 1,07, en mouvement 0,76 à 1,26, 5,9 sautes ; B2 (B, voisinage du TAA au pas d'un texel de nuage) 18 (13). Mélange fixe 1/20 rejeté (traînées 7,9 à 31,4). | Lot `cause-1`, médiane (pire cas), juste avant -> après : traînées 8,1 (19,3) -> 6,7 (10,8) ; images de traînée 14 (21) -> 9 (16) ; montée 0,095 (0,167) -> 0,047 (0,127) ; scintillement fixe 0,066 (0,079) -> 0,207 (0,236), P99 0,318 (0,424) -> 0,858 (1,279) ; en mouvement 0,226 (0,331) -> 0,307 (0,385) ; grain 1,22 (1,55) -> 1,55 (1,99) ; sautes 0,056 (0,626) -> 0,106 (0,783). Dépassements 12 -> 16, non maquillés : le bruit de la marche n'est plus divisé une seconde fois (P99 fixe > 1 sur 004 et 005) et le grain que le double filtre noyait se voit : cause 2 (mélange adaptatif), causes 3 et 5. Lot `e2e` : iPhone identique ; coucher : traînées 11,2 -> 5,0 mais P99 fixe 0,58 -> 2,60 ; flanc du C172 : scintillement fixe 0,064 -> 0,200, grain 0,97 -> 1,32. Coût `gpuNuages` B / A sous le verrou de la carte graphique, cumulé depuis le moteur d'origine : 1,008 (RTX), 1,004 (Intel). | `tests/volumetric-accumulation.test.js` (5 tests, 4 échouent sans la correction), `tests/e2e/nuages-rendu.spec.js` et `stabilite.spec.js` verts sans refaire les références | `fix(scenery): nuages volumiques accumulés une seule fois, marche sans le décalage du TAA` |
| 2 reprojection (halo compris) | Lot `cause-2` (Campagne : F-15 rapide le long d'un flanc, F-15 en virage serré sous la couche en cabine, C172 en virage à 45° le long d'un flanc, F-15 en piqué de 25° au-dessus, C172 en palier le long d'un flanc avec un réglage changé en vol), « juste avant » (82395a4) : 22 dépassements ; traînées 7,27 / 8,43 / 8,96 / 5,22 / 3,80 (seuil 1) sur jusqu'à 11 images (seuil 6) ; scintillement fixe P99 1,01 (1,58) ; grain 1,50 (1,69). Lot `halo` (C172 en palier puis en virage dans la couche, vue extérieure ; ajout du 05/12) : liseré de 19,5 / 19,1 / 20,5 / 19,5 points à −6,2 / −6,2 / −5,8 / −3,9 niveaux (RTX Ultra, RTX Haut, Intel, iPhone ; seuils 2 points et 1 niveau). Mécanisme prouvé par l'agent du halo (§3.9) : historique des nuages relu sur l'avion (marche arrêtée à quelques mètres : sombre, transparent) et admis par la boîte min / max par composante. Une fois ce liseré sombre corrigé, un liseré clair de 2 à 3 points (+3 à +4 niveaux, PC seulement) restait ; essais un mécanisme à la fois (`.nzd/causes/cause-02/essai.mjs`, `halo-001`, points / niveaux) : sans bloom 4,08 / 3,36 ; sans lissage temporel, nuages à demi-résolution 4,65 / 3,36 ; sans historique des nuages (code d'origine) même liseré à 2 et 3 points ; TAA gardé, nuages à pleine résolution 0 / 0,83. Il venait donc de la demi-résolution. Cause : le filtre en tente de la composition (4 lectures bilinéaires à ±0,5 texel, empreinte de 3 × 3 texels) était pris dès que les quatre texels voisins étaient à la distance du pixel. Il lisait encore un texel calculé sur l'avion, presque transparent, à 2 ou 3 points de lui. | `js/VolumetricClouds.js`, passe de résolution : reprojection à la profondeur des nuages vus la plus proche du voisinage de même distance de scène (bords compris), sinon plan à mi-altitude, jusqu'à 18 km (plus de plafond à 9 km) ; historique relu en Catmull-Rom quand les 5 points de lecture sont sur la même surface de la scène, sinon bilinéaire limité aux texels à la distance du texel (`readHistory`), part gardée = accord des distances de scène (désocclusion : bord de l'avion, d'une crête) × accord de vitesse (historique relu à sa propre profondeur : `velocityAgreement`) ; seconde cible de l'historique (RG demi-flottants : distance de reprojection, distance de scène) ; boîte moyenne ± k écart type en YCoCg (k de 1,5 image stable à 1,25 en mouvement), historique ramené vers la moyenne ; mélange de 0,08 image stable à 0,15 selon le déplacement en texels, accéléré quand l'historique s'écarte de la moyenne ; moyenne du voisinage dans l'image courante selon la part de l'historique (`CLOUD_HISTORY`, parties pures exportées). Composition : distance de scène comparée aussi aux quatre points du filtre en tente (écart > 3 % : branche attentive à la profondeur) ; couronne de 4 × 4 texels quand aucun des quatre voisins n'est à la distance du pixel (traits plus fins qu'un texel). Essais rejetés : voisinage du TAA limité à la distance du pixel (aucun effet, TAA laissé d'origine) ; moitié du pixel de bord composée avec les nuages de derrière (aucun effet). Réglages essayés : v1 à v9, `.nzd/notes-cause-02.md`. | Lot `cause-2`, juste avant -> après, par scénario : traînées 7,27 / 8,43 / 8,96 / 5,22 / 3,80 -> 6,63 / 4,40 / 9,30 / 3,07 / 5,57 (médiane 7,27 -> 5,57, pire 8,96 -> 9,30) ; images de traînée 0 / 11 / 3 / 8 / 0 -> 0 / 3 / 1 / 3 / 0 ; scintillement fixe P99 médiane 1,01 -> 1,40, pire 1,58 -> 1,58 ; en mouvement P99 médiane 0,86 -> 1,14, pire 1,79 -> 2,00 (004 : 1,03 -> 2,00, voir « reste ») ; grain médiane 1,50 -> 1,43, pire 1,69 -> 1,62 ; dépassements 22 -> 20. Lot `halo`, juste avant -> après (`docs/captures/nuages-zero-defaut/causes/halo/apres`) : halo 19,5 / 19,1 / 20,5 / 19,5 points -> 4,32 / 3,72 / 0 / 3,40 ; écart −6,18 / −6,18 / −5,80 / −3,89 -> +1,13 / +1,08 / +0,66 / −1,04 niveau ; plus aucun bord vu sur les images à contraste ×8 (palier et virage, les 4 profils) ni sur la dernière image, à comparer à la capture du joueur. Les 3,7 à 4,3 points de RTX sont un écart large et plat (+0,4 à +1,1 niveau du côté droit sur 16 points). Celui de l'iPhone est une rampe sombre sous l'avion (−1,1 -> 0 sur 30 points), aussi là sans historique des nuages (7,16 / −1,36) : cause non trouvée. Scintillement fixe P99 du lot `halo` 1,52 -> 0,84 ; en mouvement 0,60 -> 0,97 ; P99 de l'Intel 0,72 -> 1,53 ; traînées 10,8 / 10,8 / 8,2 / 10,1 -> 12,5 / 12,5 / 9,7 / 6,9 ; dépassements 21 -> 16. Non-régression, lot `cause-1` : traînées 3,56 / 6,73 / 7,68 / 10,8 / 1,97 -> 0,66 / 2,81 / 4,49 / 5,78 / 2,14 ; images de traînée 11 / 16 / 5 / 9 / 0 -> 0 / 5 / 0 / 2 / 0 ; mais une saute d'une image dans la montée du F-15 à travers la couche (001 : 0,68 -> 1,08, 002 : 0,78 -> 1,46, image 72 et 75 ; ni le rejet par la vitesse ni la lecture selon la surface, essais) ; P99 en mouvement 001 1,17 -> 1,54 ; dépassements 16 -> 17. Lot `e2e` : 22 -> 24 ; iPhone traînées 6,0 -> 2,1, images 7 -> 0, P99 en mouvement 1,05 -> 1,67 ; coucher P99 fixe 2,60 -> 2,81, en mouvement 1,91 -> 2,45. Coût `gpuNuages` B / A, cumulé depuis le moteur d'origine (`nzd-reference`, 3 tours sous le verrou) : 1,035 (RTX), 1,017 (Intel) ; passe de résolution 0,20 -> 0,34 ms et composition 1,31 -> 1,54 ms sur l'Intel. Restent : traînées au-dessus de 1 partout (une part vient de l'exposition automatique : figée, 11,4 -> 9,7 sur 003) ; P99 en mouvement du piqué au-dessus de la couche (004 : ~2 ; essais sans rejet par la vitesse 2,02, Catmull-Rom partout 2,09, tente non comparée 1,99, boîte à 2,5 écarts types 1,90, sans moyenne du voisinage 2,07 : déjà 1,84 dès la première version, origine non isolée) ; saute de la montée du F-15 ; 005 : sautes 1,5 et remises inattendues dues à la touche P du réglage changé en vol, déjà là avant. | `tests/volumetric-history.test.js` (10 tests : distance de reprojection, rejets, boîte YCoCg, mélange, moyenne du voisinage ; modèle d'une grille de la passe de résolution, halo sombre −0,077 -> 0,001 ; modèle d'une ligne, liseré clair dû au Catmull-Rom +0,016 -> −0,001 ; modèle de la composition, pixel de ciel à 2 points de l'avion 0,31 -> 0,15 et trait plus fin qu'un texel ; texte des shaders), `tests/volumetric-accumulation.test.js` et `tests/volumetric-precision.test.js` adaptés au nouveau texte ; `tests/e2e/nuages-rendu.spec.js` et `stabilite.spec.js` verts sans refaire les références | `fix(scenery): historique des nuages reprojeté et rejeté selon la profondeur, halo (cause 2)` |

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
- `test-results/` est le dossier de sortie de Playwright, qui le vide au début de chaque lancement (`npx playwright test`,
  `npm run test:e2e`, `check:full`) : rien de durable n'y vit. Le dossier de travail du banc est `.nzd/` (ignoré par git :
  relevés bruts gardés, essais, notes de reprise des agents). Le 05/12/2026, un test de bout en bout lancé dans la copie
  du chantier a ainsi effacé `test-results/nzd/` : notes, journaux des essais du §3.9 et relevés bruts de la série
  « avant » (les captures et `metriques.json` de `docs/captures/` sont intacts ; les relevés bruts se refont en rejouant
  la série sur la copie de référence avec `--garder`).
