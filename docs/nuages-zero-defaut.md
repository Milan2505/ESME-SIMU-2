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

### 3.1 Fichiers et lots

| Lot | Fichiers | Navigateur |
|---|---|---|
| matrice | `tools/nuages/matrice.mjs`, `tests/nuages-matrice.test.js` | non |
| métriques | `tools/nuages/metriques.mjs`, `tools/nuages/seuils.mjs`, `tests/nuages-metriques.test.js`, `tests/nuages-seuils.test.js` | non |
| sonde | `tools/nuages/sonde.mjs` (relevé dans la page, horloge imposée) | oui |
| pilote | `tools/nuages/pilote.mjs` (placement, manœuvres, météo, heure, caméra, événements, avions distants) | oui |
| banc | `tools/nuages/banc.mjs` (lanceur), `tools/nuages/rapport.mjs` (comparaison), options `--matrice` de `tools/scintillement.mjs` et `tools/stabilite.mjs` | oui |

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
  remisesAttendues, // remises à zéro légitimes pendant la mesure : [{ cible: 'nuages' | 'taa', raison }]
}
```

Exports : `VALEURS` (valeurs de chaque dimension), `lot(nom)` (liste ordonnée pour limiter les rechargements : profil,
carte, préréglage, appareil), `scenario(id)`, `tous()`, `couverture(liste)` (valeurs et paires manquantes), `LOTS`.

Le produit complet des dimensions fait 172 800 cas : il n'est pas jouable. La matrice est couvrante et déterministe
(mêmes scénarios à chaque appel, aucune date, aucun tirage hors graine fixe) :

- `rtx` (110 à 150 scénarios, ≤ 60 min) : chaque valeur de chaque dimension présente ; toutes les paires manœuvre ×
  position possibles, météo × heure, préréglage × caméra ; cartes et caméras réparties à parts égales.
- `intel` et `iphone` (20 à 30 scénarios chacun, ≤ 20 min) : tous les préréglages, toutes les positions, toutes les
  météos, F-15 rapide compris.
- `multijoueur` (4 à 6) : avions distants placés devant, dans et derrière un nuage (cause 9).
- `repetabilite` (6 scénarios représentatifs, joués 3 fois par le banc) : bruit de mesure de chaque métrique.
- `cause-1` … `cause-13` (3 à 6 scénarios chacun, ≤ 5 min) : la situation qui montre le mieux chaque cause, avec ses
  événements (changement de météo, de couverture, de graine, de préréglage, éclair, cran de résolution, touche P).
- `cout` (6 à 8) : scénarios du relevé de coût GPU (§3.8), les trois profils, F-15 rapide et C172 dans un nuage compris.
- `e2e` (5 ou 6, ≤ 4 min) : montée F-15 à travers la couche, flanc en C172, iPhone, changement de météo, coucher.

Combinaisons écartées, chacune avec sa raison dans le module (`EXCLUSIONS`) : C172 et R44 à 6 et 12 km (plafonds),
R44 hors « sous », « dans », « flanc », « dessus ». « Très bas » n'a pas de nuages : hors matrice.

### 3.3 Profils, cadence imposée, répétabilité

- `rtx` : Chromium avec fenêtre, carte NVIDIA (réglages de `tools/mesure-commun.mjs`), fenêtre 1280 × 720, densité 1,5,
  résolution du jeu figée à 1 (sauf événement `resolution`).
- `intel` : le même avec `--force_low_power_gpu`.
- `iphone` : réglages d'iPhone sur la carte du PC, comme `tools/scintillement.mjs --iphone` (pas de TAA, 844 × 390).
- Cadence imposée : chaque image dessinée avance le jeu d'exactement 1 / cadence seconde, quelle que soit la durée réelle
  de l'image (`requestAnimationFrame`, `performance.now` et `Date.now` vus par le jeu suivent cette horloge ; horloge de la
  nappe et du vent comprise). Le temps réel ne sert qu'au relevé de coût.
- Même graine, même trajectoire (fonction du temps simulé), mêmes images : un scénario rejoué donne les mêmes métriques
  au bruit de la carte graphique près, mesuré par le lot `repetabilite`.
- Mode joueur (pas de `?test=1`), réseau coupé, diagnostic continu actif mais interface neutralisée
  (`localStorage['esme-rapports-propose'] = 'non'`, voyant coupé).

### 3.4 Relevé de la sonde (`sonde.mjs`)

Côté Node : `installer(page, { cadence })` avant le chargement ; `demarrer(page, { mouvement, fixe, cout })` ;
`arreter(page)` → relevé ; `capture(page)` → image finale (PNG) ; `etat(page)`. Au début de la mesure la sonde appelle
`window.__nzd.depart?.()` (posé par le pilote) avant la physique de la première image mesurée.

```js
{
  version: 1, scenario, cadence,
  plein: { largeur, hauteur },                    // image finale entière, réduite par moyenne (320 de large)
  detail: { largeur, hauteur, x, y },             // cadrage en pixels natifs de l'image finale (256 × 144), choisi sur un
                                                  // bord de nuage à la première image mesurée, fixe ensuite
  images: [{ phase: 'mouvement' | 'fixe', t, plein: Uint8Array, detail: Uint8Array,
             camera: { position, quaternion, fov, aspect }, exposition }],
  masques: [{ image, plein: Uint8Array, detail: Uint8Array }],   // opacité des nuages 0-255, une image sur 6, première et dernière comprises
  lointain: { colonnes, lignes, presence: [Uint8Array] } | null, // par image et par cellule de 8 × 8 points de `plein` :
                                                  // nuage d'opacité > 0,05 au-delà de 8 km ; null si non mesurable (raison dans etat)
  remises: [{ image, cible: 'nuages' | 'taa', raison }],
  anomalies: [...],                               // entrées du diagnostic continu nées pendant la mesure
  etat: { phaseJeu, volumiques, taa, rendu: [l, h], ratio, images, erreurs, notes },
  gpu: null | { passes: { nuages: [ms], taa: [ms], ... }, image: [ms], ips },   // segment de coût seulement
}
```

Luminance : Rec. 709 sur les valeurs sRGB 8 bits du canvas final (après exposition, tone mapping et tramage : ce que voit
le joueur). Masque : jamais un seuil de luminance de l'image (faux la nuit). Volumiques : transmittance de la cible des
nuages ; bouffées « Léger » et nappe : ces objets dessinés seuls dans une petite cible (`esmeDebug.clouds`,
`esmeDebug.cloudLayer`). Le relevé d'un scénario n'est valable que si `phaseJeu === 'vol'` pendant toute la mesure, sans
erreur de page, avec le nombre d'images demandé. Les remises à zéro s'écoutent sans prendre la place du diagnostic
(`onHistoryReset` n'a qu'un emplacement : le chaîner).

### 3.5 Métriques (`metriques.mjs`, pur)

`mesurer(releve, scenario)` → `{ nom: valeur | null }` (null : sans objet, raison dans `sansObjet`). `METRIQUES` décrit la
liste fermée ; `seuils.mjs` couvre exactement ces noms. Toutes se calculent sur les points du masque (opacité ≥ 0,2),
bords exclus quand la définition le dit. Unités : niveaux de luminance sur 255 sauf mention.

| Nom | Définition |
|---|---|
| `scintillementFixe`, `scintillementFixeP99` | caméra fixe (60 dernières images de la phase fixe, cadrage `detail`) : écart absolu d'une image à la suivante, moyenne sur les points et les images ; 99e centile des points |
| `scintillementMouvement`, `scintillementMouvementP99` | phase mouvement : même écart après compensation du mouvement (recherche par blocs avec raffinement sous le pixel, image précédente rééchantillonnée) : ce qui reste n'est pas du déplacement |
| `grain` | énergie de haute fréquence à l'intérieur des nuages (masque érodé de 3 points) : écart type de l'image moins son lissage 5 × 5, médiane sur les images fixes |
| `grainFige` | la même sur la moyenne temporelle des images fixes : motif qui ne se moyenne pas |
| `bandes` | indice de marches : part des points intérieurs sur un palier (gradient nul) bordé d'une marche franche, sur la moyenne temporelle |
| `lignesH`, `lignesV` | lignes horizontales et verticales : écart type de la dérivée seconde des moyennes par ligne (par colonne) de l'intérieur des nuages, rapporté à celui attendu d'un bruit sans structure |
| `sautes`, `sautesNombre` | image isolée : écart d'une image à ses deux voisines au-dessus de la médiane locale des écarts (retour A-B-A ou saut) ; pire valeur et nombre |
| `trainees`, `traineesImages` | après l'arrêt net du mouvement : somme des écarts à l'image convergée (moyenne des 20 dernières images fixes) sur les images 2 à 30 de la phase fixe ; nombre d'images avant de passer sous 2 fois le plancher |
| `clignotementLointain` | nuages au-delà de 8 km : bascules de présence d'une cellule (présent, absent, présent ou l'inverse en 4 images au plus) par millier de cellules lointaines et par seconde |
| `monteeIrregularite` | montées et descentes : déplacement vertical des nuages à l'écran d'une image à la suivante (composante verticale de la compensation) ; écart type autour de sa tendance lissée, en points par image |
| `pompage` | exposition : plus grande variation relative par seconde de la luminance moyenne hors nuages pendant la mesure |
| `remisesInattendues` | remises à zéro de l'historique (nuages et TAA) hors `remisesAttendues` |
| `gpuNuages`, `gpuImage`, `ips` | segment de coût : médiane du temps GPU de la passe des nuages et de l'image entière (ms), i/s |

Chaque métrique a deux tests Node : un cas sain (séquence de synthèse lisse, translatée, tramée à ± 0,5 niveau) sous le
seuil et un défaut injecté (bruit par image, palier, ligne, image isolée, fantôme qui décroît, cellule qui clignote,
à-coup vertical, pompage) au-dessus, avec une valeur attendue à 20 % près.

### 3.6 Seuils (`seuils.mjs`, pur) : le seul fichier de seuils

`SEUILS[nom] = { max | min | relatif: { serie: 'avant', facteur }, unite, justification, plancher, portee? }` ;
`juger(metriques, scenario, reference)` → `{ ok, depassements }`. Règles :

- chaque seuil s'appuie sur la perception (écart visible : 1 niveau sur 255 dans un dégradé lisse, contraste temporel
  visible vers 0,5 à 1 % à 10-30 Hz, un point d'écran pour un à-coup) et sur le plancher de bruit mesuré par le lot
  `repetabilite` (un seuil est au moins 3 fois au-dessus du plancher, sinon la métrique est à revoir) ;
- coût : `gpuNuages` et `gpuImage` ≤ 1,10 × la série « avant » du même scénario ; `ips` ≥ 30 en F-15 rapide sur iPhone ;
- la justification est écrite dans le fichier, en clair ; les seuils sont fixés avant la série « avant » complète et ne
  sont pas réglés pour faire passer un résultat.

### 3.7 Pilote (`pilote.mjs`)

`preparer(page, scenario)` après le début du vol (`startFlight` de `tools/captures.mjs`) : graine (`newWind`), météo et
couverture, heure, appareil placé par rapport à un nuage connu du champ (positions lues dans le champ de la partie, pas
devinées), caméra. Il pose `window.__nzd.depart`. La trajectoire est une fonction pure du temps simulé écoulé depuis le
départ, appliquée après la physique (`controls.afterTick`, comme `tools/stabilite.mjs`) ; à la fin du mouvement l'avion est
figé net sur place (phase fixe). Manœuvres : vitesses et taux du §3.2, assiette et inclinaison cohérentes avec la
trajectoire (pas d'attitude impossible : le diagnostic continu juge aussi le vol). Positions : sous la base, dans le
nuage, à travers la couche pendant le mouvement, juste au-dessus des sommets, le long d'un flanc à moins de 300 m,
1 500 m au-dessus des sommets, 6 km et 12 km d'altitude.

Heures : hauteur et azimut du soleil réglés en gardant les aérosols de la météo en cours (midi 40°, soir 15°, coucher 4°
puis 0°, aube 2° à l'est, nuit avec la lune de la météo « nuit »). Une combinaison météo × heure qu'un joueur ne peut pas
obtenir par les menus est composée par le pilote et marquée `compose: true` dans le relevé. Météo réelle : un METAR fixe,
sans réseau. Événements : déclenchés à une image donnée du mouvement par le vrai chemin du jeu (fenêtre météo, curseur de
couverture, réglage, touche P, éclair à graine). Avions distants : comme `tools/mesure-vol.mjs --distants`.

### 3.8 Banc (`banc.mjs`) et comparaison (`rapport.mjs`)

```
node tools/nuages/banc.mjs --lot=<nom> --serie=<avant|apres|nom> [--copie=<dossier>] [--scenario=<id>] [--reprise]
                           [--repetitions=N] [--sans-captures] [--sortie=<dossier>]
node tools/nuages/banc.mjs --cout --copies=<A>,<B> [--tours=3]
node tools/nuages/rapport.mjs [--avant=<dossier>] [--apres=<dossier>]
```

- Sorties d'une série dans `docs/captures/nuages-zero-defaut/<série>/` : par scénario une image (`<id>.jpg`, 960 × 540)
  et une séquence courte du cadrage `detail` lisible dans un navigateur (`<id>.webm` ou image animée) ; `metriques.json`
  (commit mesuré, carte graphique, date, puis par scénario : métriques, verdict, état, fichiers). Écrit après chaque
  scénario : `--reprise` saute ce qui est fait. Budget : 45 Mo par série. Les séries des lots `cause-N` vont dans
  `docs/captures/nuages-zero-defaut/causes/cause-NN/<avant|apres>/`.
- Un scénario non valable (§3.4) est rejoué une fois, puis noté en échec avec sa raison : jamais ignoré en silence.
- Coût : segment à part, en temps réel, sans lecture d'image, 300 images après 2 s de chauffe, temps GPU par passe
  (`EXT_disjoint_timer_query_webgl2`, passes du composeur enveloppées). Comparaison de deux copies par tours alternés
  (A, B, A, B…) ; le banc attend une machine calme (charge processeur < 15 %, pas d'autre Chromium de mesure) et marque
  `perturbe` sinon. Le bruit du rapport B / A doit rester sous 3 % pour juger les 10 %.
- `rapport.mjs` : `docs/captures/nuages-zero-defaut/comparaison.md` (tableau avant / après par métrique : médiane, pire
  cas, scénarios au-dessus du seuil) et `index.html` (mêmes vues côte à côte, images et séquences, sans dépendance).

### 3.9 Validation du banc avant la référence

1. Métriques : tests Node du §3.5.
2. Dans le moteur : chaque défaut provoqué fait monter sa métrique et pas les autres (historique des nuages coupé :
   scintillement ; remise à zéro forcée : remises ; nuages lointains cachés une image sur 8 : clignotement ; image figée
   puis relâchée : sautes), ciel clair : masque vide ; nuit : masque non vide.
3. Répétabilité : lot `repetabilite`, 3 passages ; plancher de chaque métrique reporté dans `seuils.mjs`.
4. Coût : bruit du rapport de deux mesures de la même copie.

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
