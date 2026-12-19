# US-155 — Cadence basse du F-15 sur Provence au téléphone : rejeu et première piste

16/12/2026. Récit US-155 (`docs/backlog.md`). Constat de Milan : iPhone 16 Pro, carte Provence, F-15 : la cadence
chute fortement, aucune anomalie, aucun rapport. Le 15/12, carte Mer : panneau P à 20 i/s et 19 ms de JS par image.

## Ce qui a été rejoué

Banc : `tools/mesure-vol.mjs` (Chromium avec fenêtre sur la vraie carte graphique, joueur ordinaire sans `?test=1`,
verrou GPU), options ajoutées par ce récit :

- `--telephone` : profil iPhone 16 Pro dans Chromium (874 × 402 points en paysage, densité 3, tactile, agent
  utilisateur d'iPhone, 5 points de contact : le jeu prend ses chemins de téléphone) ;
- `--joueur` : réglages choisis par le jeu lui-même (préréglage du poste, qualité et résolution automatiques, limite
  d'images) ;
- `--cpu-lent=N` : processeur ralenti N fois (CDP), pour un JS de téléphone ;
- `--sans-sonde` : sonde de l'image du diagnostic coupée pendant la mesure (`js/OutputProbe.js`) ;
- relevés en plus : triangles par image, rapport de pixels et préréglage chaque seconde, i/s du panneau P, anomalies
  de performance notées pendant la mesure.

Trajectoire imposée de l'outil : 4 km avant la piste principale, dans son axe, 1 000 ft, vitesse constante (F-15 :
485 kt, cabine ; C172 : 100 kt, cabine), 5 s de mise en route puis 60 s mesurées. Poste : portable, RTX 5070 Ti
Laptop et carte graphique intégrée Intel (`--gpu=intel`).

**Ce n'est pas l'iPhone** : on ne juge que des rapports entre cas, pas des valeurs absolues.

## Mesures (60 s de vol, profil téléphone)

### 1. Réglages du jeu (`--joueur`), RTX 5070 Ti

Le jeu choisit **Bas** sur ce profil : limite à 30 i/s, résolution automatique au plus haut (×1,5, 1311 × 603), pas
d'ombres ni d'anticrénelage, nuages 0,5 « léger », qualité automatique active.

| Cas | i/s (panneau P) | seconde la plus basse | appels / image | triangles / image | résolution |
| --- | --- | --- | --- | --- | --- |
| F-15, Provence | 30,0 | 29,7 | 247 | 341 k | ×1,5 |
| C172, Provence | 30,0 | 29,5 | 694 | 1 141 k | ×1,5 |
| F-15, Campagne | 30,0 | 29,6 | 240 | 247 k | ×1,5 |

Les trois cas tiennent la limite de 30 i/s sur ce poste. **Conséquence pour le détecteur** : un téléphone en Bas tourne
au mieux à 29,5-30 i/s ; un seuil d'alerte à 30 i/s sans tenir compte de la limite aurait levé une alerte à chaque vol
sur téléphone. D'où le seuil ramené à 90 % de la limite du joueur (27 i/s en Bas), confirmé par Milan le 16/12/2026 ; une anomalie grave ne crée pas d'issue GitHub d'elle-même (bouton seulement, décision du même jour).

### 2. Bas imposé, images non plafonnées, résolution fixe ×1,5 (coût brut)

| Cas | Carte graphique | i/s | 1 % low | JS ms/image | GPU ms/image | appels | triangles | images > 33 ms (durée, dont JS) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-15, Provence | RTX 5070 Ti | 232,9 | 80,5 | 3,56 | 1,51 | 240 | 318 k | 0 |
| C172, Provence | RTX 5070 Ti | 160,5 | 78,8 | 5,80 | 2,30 | 694 | 1 140 k | 0 |
| F-15, Campagne | RTX 5070 Ti | 214,2 | 78,1 | 3,89 | 1,58 | 231 | 237 k | 0 |
| F-15, Provence | Intel intégrée | 191,8 | **31,2** | 3,81 | 1,91 | 238 | 310 k | **25 (65 ms, dont JS 10)** |
| C172, Provence | Intel intégrée | 133,4 | 35,8 | 6,27 | 3,14 | 694 | 1 139 k | 11 (48 ms, dont JS 8) |
| F-15, Campagne | Intel intégrée | 176,3 | 44,8 | 4,50 | 1,90 | 231 | 237 k | 1 (40 ms, dont JS 13) |

Diagnostic du jeu pendant ces mesures (Intel) : F-15 sur Provence, `image-longue` × 36 (jusqu'à 86 ms) ; C172 sur
Provence × 11 (jusqu'à 88 ms) ; F-15 sur Campagne : aucune.

### 3. Processeur ralenti ×4 (JS de téléphone), RTX 5070 Ti

| Cas | i/s | 1 % low | JS ms/image | GPU ms/image | appels | triangles | images > 33 ms (durée, dont JS) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-15, Provence | 29,9 | 14,1 | 30,1 | 5,8 | 236 | 297 k | 635 (45 ms, dont JS 36) |
| C172, Provence | 19,6 | 10,2 | 48,2 | 13,7 | 694 | 1 139 k | 1 174 (51 ms, dont JS 48) |
| F-15, Campagne | 36,2 | 17,9 | 24,4 | 4,9 | 230 | 234 k | 292 (41 ms, dont JS 34) |

Avec un JS de téléphone, les trois cas deviennent limités par le processeur. Le F-15 sur Provence passe sous 30 i/s
(29,9) quand il tient 36 i/s sur la Campagne : **+5,7 ms de JS par image sur Provence (+23 %)**. Le C172 sur Provence
est plus lourd encore (cabine : 694 appels, 1,1 M triangles) : la chute n'est pas propre au F-15, Milan la voit sur
l'appareil qu'il pilote.

### 4. Profil du processeur et sonde de l'image du diagnostic (Intel intégrée)

Profil (CDP, `--profil=12`, 60 s), temps propre des fonctions les plus coûteuses :

| Fonction | F-15, Provence | F-15, Campagne | C172, Provence |
| --- | --- | --- | --- |
| `getBufferSubData` (relecture de la sonde de l'image, `OutputProbe.js:190` → three.js `readRenderTargetPixelsAsync`) | **8 542 ms** | 4 004 ms | 1 760 ms |
| `updateMatrixWorld` (three.js) | 6 961 ms | 8 683 ms | 5 009 ms |
| `projectObject` (three.js) | 5 080 ms | 5 125 ms | 4 705 ms |
| `setProgram` (three.js) | 3 914 ms | 4 132 ms | 7 198 ms |
| `texSubImage2D` | 1 370 ms | 1 555 ms | — |

`getBufferSubData` est la lecture de la vignette 32 × 18 de la sonde de l'image (`js/OutputProbe.js`, diagnostic en
temps réel : NaN, valeurs aberrantes, scintillement), faite toutes les 4 images, hors du rappel de l'image (minuteur de
three.js après la barrière) : elle n'est pas comptée dans le « JS ms/image » du banc ni du panneau P. Sous Chromium, elle
attend le processus GPU ; par relecture : ~3,1 ms sur F-15 Provence, ~1,6 ms sur F-15 Campagne, ~1,0 ms sur C172
Provence.

Mesure qui tranche, même session, F-15 sur Provence, Intel, Bas, profil téléphone (sonde coupée par
`esmeDebug.graphics.probe.onFrame = null`, option `--sans-sonde`) :

| Cas | i/s | 1 % low | images > 33 ms (durée, dont JS) |
| --- | --- | --- | --- |
| F-15, Provence, avec la sonde | 206,0 | 30,0 | 29 (68 ms, dont JS 10) |
| F-15, Provence, **sans la sonde** | **262,3** | **44,1** | **8 (114 ms, dont JS 115)** |
| F-15, Campagne, avec la sonde (mesures 2 et 4) | 170,5 à 176,3 | 44,8 à 49,5 | 1 à 3 |
| F-15, Campagne, **sans la sonde** | **250,7** | **97,7** | 4 (38 ms, dont JS 36) |

Sans la sonde : **+27 % d'i/s sur F-15 Provence, +42 à +47 % sur F-15 Campagne**, et les images longues dont le temps
est hors du JS du jeu (20 à 29 par minute sur F-15 Provence, ~65-73 ms) disparaissent ; restent 8 images de ~114 ms
toutes passées dans le JS du jeu, propres à Provence (4 de 38 ms sur la Campagne).

## Première piste chiffrée

1. **La sonde de l'image du diagnostic coûte le plus** : sa relecture synchrone (`getBufferSubData` toutes les 4
   images) prend 8,5 s par minute de vol du F-15 sur Provence sur la carte graphique intégrée (2,1 fois plus que sur la
   Campagne) ; la couper donne +27 % d'i/s sur F-15 Provence et efface les 20 à 29 images longues par minute dont le
   temps est hors du JS du jeu. Sur l'iPhone (Safari, Metal), une relecture qui attend la carte graphique toutes les
   4 images est la cause la plus probable d'une cadence qui tombe de 30 à ~20 i/s (une image ratée sur deux
   rafraîchissements avec la limite de 30 i/s du préréglage Bas) : **à vérifier sur l'iPhone de Milan** avant toute
   correction (réglage de test pour couper la sonde, ou relevé F9 avec et sans).
2. Ensuite, le JS du jeu : avec un processeur de téléphone (×4), F-15 Provence 30,1 ms de JS par image contre 24,4 ms
   sur la Campagne (+23 %) et 8 images de ~114 ms par minute, toutes dans le JS, propres à Provence. Le profil ne
   désigne pas encore de fonction propre à Provence : les matrices des pièces du F-15 (`aircraft.updateMatrixWorld`,
   `simulator.js:1404` : ~6 s par minute) et le parcours de la scène (`projectObject` : ~5 s) coûtent autant sur les
   deux cartes. À profiler image par image après la piste 1.

Le 15/12 sur la carte Mer (20 i/s, 19 ms de JS au panneau P) va dans le même sens : 19 ms de JS ne remplissent pas
une image de 50 ms ; le reste est ailleurs que dans le JS mesuré, comme la relecture de la sonde.

Mesure non faite : WebKit (profil `webkit-iphone`) : rendu logiciel à ~10 i/s sous Windows, aucun rapport entre cas
fiable ; Safari sur iPhone réel : à faire par Milan.

## Récit séparé proposé

### US-1xx — Sonde de l'image du diagnostic sans relecture bloquante (cadence du F-15 sur Provence au téléphone)

- Récit : En tant que joueur sur téléphone, je veux que le diagnostic en temps réel ne coûte presque rien à la
  cadence, afin que le F-15 sur Provence tienne ses 30 i/s.
- Priorité : Haute (P1, suite d'US-155) · Points : 3 · Niveau : A (rendu : passe de la sonde, relecture GPU ;
  check:full, test:anomalies et test:images exigés) · ENF : ENF-4.
- Constat : `docs/recherches/US-155-cadence-basse.md` (relecture `getBufferSubData` de `js/OutputProbe.js` : 8,5 s
  par minute sur F-15 Provence, Intel ; +27 % d'i/s sans elle).
- Critères d'acceptation (Gherkin, à relire par Milan) :
  - Étant donné l'iPhone de Milan, F-15 sur Provence en Bas, quand la sonde est coupée par un réglage de test, alors la
    cadence moyenne sur 60 s est relevée avec et sans elle (relevé F9 ou panneau P) : la piste est confirmée ou
    écartée avant le code.
  - Étant donné le profil téléphone de `tools/mesure-vol.mjs` sur la carte graphique intégrée, F-15 sur Provence, quand
    la sonde est active, alors les i/s sont à moins de 5 % de ceux sans la sonde (`--sans-sonde`) et aucune image
    de plus de 33 ms n'a son temps hors du JS du jeu à cause d'elle.
  - Les détecteurs de la sonde restent justes : NaN, valeurs aberrantes et scintillement provoqués toujours relevés
    (`tests/e2e/anomalies.spec.js`, `tests/e2e/reflet-mer.spec.js`), `npm run test:anomalies` sans fausse alerte.
  - `npm run check:full` sans échec nouveau face à main.
- Pistes de correction (à choisir après la mesure sur l'iPhone) : relecture moins fréquente (groupe de 4 images
  consécutives une fois par seconde au lieu de toutes les 4 images), lecture faite plusieurs images après la barrière,
  sonde allégée sur `memoryLimited()`.

Second récit possible, après celui-ci : JS du F-15 sur Provence (+23 % face à la Campagne au processeur de téléphone,
images de ~114 ms dans le JS), à profiler.

## Détecteur « cadence-basse » vérifié dans le vrai jeu

`tests/e2e/anomalies-cadence.spec.js` (C172 en vol, Campagne, chaque image tenue 70 ms de plus pendant 16 s) :
`cadence-basse` grave notée, 18,3 i/s de moyenne, 12,4 au plus bas, 826 appels, 355 k triangles, instantané pris,
message au joueur montré.

Fichiers des relevés (non versionnés) : `test-results/mesure-vol/2026-12-16T17-03-51-730Z.json` (réglages du jeu),
`2026-12-16T17-10-14-696Z.json` (RTX), `2026-12-16T17-14-25-900Z.json` (Intel), `2026-12-16T17-52-08-079Z.json` (processeur ×4), `2026-12-16T17-53-34-685Z.json` et `2026-12-16T18-23-50-469Z.json` (profils), `2026-12-16T18-28-43-454Z.json` et `2026-12-16T18-30-09-215Z.json` (sans et avec la sonde).

## Instantané d'une anomalie grave qui figeait l'image (19/12/2026)

Constat : check:full n° 1 de la branche (3afa912), `tests/e2e/qualite-vol-ipad.spec.js:44` (Chromium, iPad 1180 × 788
en densité 2, F-15 en cabine sur Provence, Moyen puis Bas, temps réel, trois simulateurs à la fois, commandes disque
lourdes en même temps sur le poste) : « plus longues images après la baisse : 3004 ms (+7378 ms), 2384 ms (+10382 ms),
686 ms, 211 ms, 151 ms ». Vert rejoué seul.

Lecture : 7378 + 3004 = 10382 : l'image de 2384 ms commence à la fin exacte de celle de 3004 ms. Une image de plus de 1 s
en vol est un gel grave (US-135, `AnomalyThresholds.js` freeze) ; une anomalie grave demande un instantané, pris d'un bloc
dans l'image suivante (`js/Diagnostic.js` instantSnapshot : `toDataURL` de l'image du jeu en pleine taille, cibles des
nuages relues par `readRenderTargetPixels`, converties point par point en JavaScript, quatre `toDataURL`). La première
image (3004 ms) vient de la charge du poste (pas de l'instantané) ; la seconde est l'instantané du gel. Ce n'était pas une
« cadence-basse » : rejoué seul, le test ne note qu'un gel alerte au départ (1285 ms, avant le vol), aucune cadence-basse,
aucun instantané ; la cadence-basse grave d'US-155 prend le même instantané, d'où la mesure ci-dessous.

Envoi automatique (`js/ReportSender.js`) écarté : mode test sans relais (aucun envoi), et le rapport envoyé est l'entrée
réduite à une liste fermée de champs (`AnomalyReport.js`, 4 Ko au plus, aucune image) ; les images ne partent qu'avec
« Envoyer le rapport » (clic du joueur).

Mesure : `tests/e2e/instantane-ipad.spec.js` (cadence-basse grave provoquée par les seuils du mode test, F-15 en cabine
sur Provence, Moyen, nuages volumiques actifs, temps réel, lancé seul, RTX 5070 Ti ; sonde `requestAnimationFrame` comme
qualite-vol-ipad). WebKit sous Windows : rendu logiciel à ~5-10 i/s, durées indicatives seulement.

| Cas | Instantané (fil principal) | Plus longue tranche | Plus longue image autour | Durée jusqu'à la fin |
| --- | --- | --- | --- | --- |
| Avant, Chromium iPad (image 1770 × 1182, nuages 1180 × 788) | 531 ms d'un bloc (image 129, nuages 401) | 531 ms | 544 ms (médiane 17 ms) | 531 ms |
| Avant, WebKit iPhone 13 (390 × 664, indicatif) | 283 ms d'un bloc (image 102, nuages 181) | 283 ms | 440 ms (médiane 199 ms) | 283 ms |
| Avant, WebKit iPad de qualite-vol-ipad (cadence-basse grave du banc lent, indicatif) | 793 ms d'un bloc (image 305, nuages 488) | 793 ms | — | 793 ms |
| Après, Chromium iPad | 94 ms en tout, réparti | 14,6 ms | 29 ms (médiane 17 ms) | 513 ms |
| Après, Chromium iPad (second lancement, lot des e2e touchés) | 34 ms en tout, réparti | 3,3 ms | 30 ms (médiane 17 ms) | 613 ms |
| Après, WebKit iPhone 13 (indicatif ; chemin de secours, pas d'OffscreenCanvas) | 332 ms en tout | 174 ms (canvas.toBlob, synchrone sous WebKit) | 247 ms (médiane ~190 ms) | 1 806 ms |

Étapes de la correction (Chromium, plus longue tranche) : relecture asynchrone et fil de calcul seuls : 21,7 ms, mais
contexte du poste lu dans l'image (gl.getParameter : attend la carte graphique) 22,5 à 34,9 ms, et getBufferSubData d'une
cible entière (7,4 Mo) jusqu'à 36 ms ; contexte dans la tâche suivante, chaînes de la carte graphique lues une fois au
chargement, relecture par morceaux de 1 Mo : 14,6 ms.

WebKit de Playwright sous Windows n'a pas l'encodage hors du fil principal (OffscreenCanvas et convertToBlob absents :
l'instantané y note `encodage : 'fil principal'`) : il prend le chemin de secours, dont le PNG (canvas.toBlob) reste
synchrone sous WebKit. Safari 16.4 et plus (seuls admis par le jeu, index.html) ont OffscreenCanvas et convertToBlob dans
un fil de calcul : chemin du fil de calcul attendu sur l'iPhone, **non vérifié sur un vrai iPhone** (à lire dans un
rapport : `instantanes[].encodage`, `tranche`).

Correction : voir `js/Diagnostic.js` (instantSnapshot), `js/SnapshotWorker.js`, `js/SnapshotPixels.js`. Même contenu
qu'avant (image du jeu et cibles des nuages en PNG, adresses data:) ; l'instantané est gardé, et noté au journal, une fois
fini (quelques centaines de ms plus tard).

## Relecture du 19/12/2026 : corrections

La relecture a rejeté a0775a4. Corrections (un commit chacune) :

1. **Instantané sans réseau** : le fil de calcul était créé à chaque anomalie ; hors ligne (sw.js revérifie `js/` auprès
   du serveur), son script ne se chargeait pas et l'instantané entier était perdu (journal `instantane-impossible`). Il
   est maintenant créé une seule fois, au chargement de la page (`js/SnapshotChannel.js`, `prepareSnapshotWorker`), et
   essayé (contexte 2D d'OffscreenCanvas et PNG) ; s'il échoue (création refusée, script illisible, onerror, réponse
   d'erreur, contexte 2D refusé), l'encodage se replie sur le fil principal, par tranches, sans rien perdre (le fil rend
   les données reçues). `sw.js` inchangé : rien n'est plus demandé au réseau pendant l'instantané, et garder des fichiers
   de `js/` sans empreinte dans le cache risquerait de servir un fil d'une autre version que la page. Test : cas hors ligne
   de `tests/e2e/instantane-ipad.spec.js` (rouge avant), `tests/instantane-fil.test.js`.
2. **Tranche de la relecture des nuages** : chaque `getBufferSubData` attend que le processus de la carte graphique ait
   traité ce qui le précède ; lu juste après l'image du jeu, il en payait le traitement (8 à 31,5 ms, quelle que soit la
   taille du morceau). Morceaux de 1 Mo lus carte graphique au repos (barrière attendue sans bloquer, aucune image
   commencée depuis) :

   | Variante (même vol, alternées) | Plus longue tranche | Lecture au total | Plus longue image autour |
   | --- | --- | --- | --- |
   | 1 Mo juste après l'image | 8 à 21,6 ms | 36 à 96 ms | 22 à 138 ms |
   | 512 Ko juste après l'image | 8,3 à 14,7 ms (31,5 ms une fois sur 5 lancements seuls) | 66 à 112 ms | — |
   | 64 Ko juste après l'image | 12 à 15 ms | 302 à 566 ms | — |
   | 1 Mo au repos (retenu) | 1,5 à 5,6 ms (13 ms une fois sur 10) | 20 à 40 ms | 19 à 33 ms |
   | 2 Mo au repos | 2,6 à 5,1 ms | 18 à 24 ms | — |

   Cinq lancements seuls de suite (`instantane-ipad`, Chromium, iPad) : tranche 2,5 / 2,8 / 5,3 / 2,9 / 2,6 ms. La
   tranche (≤ 30 ms) n'est plus jugée que banc non chargé, comme les durées d'image.
3. **Rapport pendant l'encodage** : « Envoyer le rapport » (panneau P, boîte d'erreur du chargement) attend les
   instantanés en cours ou demandés, 3 s au plus ; instantanés rangés dans l'ordre où ils ont commencé
   (`js/SnapshotStore.js`). L'envoi automatique anonyme ne joint aucun instantané : il n'attend pas.
4. **Contexte WebGL perdu puis rendu pendant la relecture** : relecture abandonnée, plus aucun appel sur le tampon ni les
   barrières de l'ancien contexte (`tests/instantane-contexte.test.js`).

### WebKit et iPhone : vérification à faire par Milan

WebKit de Playwright sous Windows n'a ni OffscreenCanvas ni convertToBlob : il prend le chemin de secours (fil
principal), dont le PNG par `canvas.toBlob` reste synchrone sous WebKit : plus longue tranche ~150 à 175 ms (mesure
indicative, rendu logiciel à ~5-10 i/s). L'objectif ne change pas : Safari 16.4 et plus (seuls admis par le jeu) ont
OffscreenCanvas et convertToBlob dans un fil de calcul, et doivent prendre le fil de calcul. Ce n'est vérifiable que sur
un vrai appareil.

Vérification sur l'iPhone (Safari, version publiée de la branche ou de main après fusion) :

1. lancer un vol (F-15 sur Provence, par exemple), ouvrir le panneau P ;
2. attendre une anomalie grave en vol (cadence-basse grave : F-15 sur Provence, comme dans le constat d'US-155 ; ou un
   gel) : le voyant devient rouge (une page mise en arrière-plan ne compte pas : page cachée non jugée) ;
3. attendre 2 s, puis « Envoyer le rapport » et ouvrir le fichier `esme-rapport-<version>-<date>.json` ;
4. lire dans `instantanes[]` :
   - `encodage` doit valoir **« fil de calcul »** (« fil principal » : Safari prend le chemin de secours ; `repli` en
     donne la raison s'il y a eu un repli) ;
   - `tranche` : plus longue tranche de travail sur le fil principal (ms) ; attendu de l'ordre de 5 ms, au plus 30 ms ;
   - `capture.image` (adresse data: en PNG) et `capture.clouds` présents.

Si `encodage` vaut « fil principal » sur l'iPhone, ou si `tranche` dépasse 30 ms, le noter sur la carte US-155 : le
chemin de secours devrait alors être revu (PNG réparti, ou instantané réduit sur iPhone).

## 5. Sonde de l'image après US-157 (19/12/2026)

Récit US-157 (`docs/backlog.md`). Même banc et mêmes réglages que le § 4 : `node tools/mesure-vol.mjs f15-provence
--telephone --preset=bas --gpu=intel --seconds=60` (Bas imposé, images non plafonnées, résolution fixe ; ce jour le
canvas mesuré est de 874 × 402 à ×1,00), avec ou sans `--sans-sonde`. « Avant » : `js/OutputProbe.js` et
`js/Graphics.js` du commit 3afa912 (relecture de three.js) ; « après » : la sonde de la branche. Relevés ajoutés à l'outil
par ce récit : vignettes relues et images relues pendant la mesure, attente moyenne de `getBufferSubData` par lecture,
avertissements WebGL de la console depuis l'ouverture de la page, `--essai-relecture`.

### Ce que fait la relecture de three.js 0.174 (`readRenderTargetPixelsAsync`)

Lu dans `node_modules/three/build/three.module.js` : à chaque relecture, nouveau tampon (`createBuffer`, `bufferData`
STREAM_READ), `readPixels` dedans, `fenceSync`, **`flush` forcé**, puis barrière consultée par `clientWaitSync` toutes
les 4 ms dans un minuteur (`probeAsync`, `three.core.js`), et `getBufferSubData` **dans ce minuteur**, entre deux images.

### Ce que fait Chromium de `getBufferSubData` (source de Chromium, et mesure)

Chromium sert normalement `getBufferSubData` sans aller-retour vers le processus GPU quand la barrière posée après
l'écriture a été vue passée (« copie de lecture » remplie par le processus GPU, `readback_buffer_shadow_tracker.cc`,
requête `GL_READBACK_SHADOW_COPIES_UPDATED_CHROMIUM` de `WebGLFenceSync`). Ce chemin rapide a été **perdu** par crrev
7cc1fc6 (main #1635266, 22/05/2026 : `getBufferSubData` passé par `GetBufferSubDataCHROMIUM`) et **rétabli** par crrev
a5925e0 (#1759706, 02/12/2026 : « Every read after a completed fence now blocks on the GPU process, which stalls for
tens of milliseconds on Intel HD/UHD 630 (ANGLE D3D11) »). Le Chromium 160 de Playwright 1.65.1 est entre les deux.

Mesure qui le confirme (`--essai-relecture`, en vol, F-15 sur Provence, Intel, 15 lectures par cas, tampon de la taille
de la vignette) :

| Façon d'attendre | `getBufferSubData`, médiane | plus long |
| --- | --- | --- |
| barrière vue passée, lecture à l'image suivante | 1,6 ms | 9,1 ms |
| barrière vue passée, lecture dans la même tâche | 1,7 ms | 8,7 ms |
| sans barrière (3 images après `readPixels`) | 2,1 ms | 9,7 ms |

Avec ou sans barrière, chaque lecture attend le processus GPU. La console relève de plus « READ-usage buffer was
written, then fenced, but written again before being read back » à chaque barrière quand un même tampon est réutilisé
sans `bufferData` (copie de lecture jamais rendue par le chemin lent) : 256 messages, puis « too many errors, no more
errors will be reported to the console for this context ». Corrigé dans la branche (tampon redéfini avant chaque copie).

### Essai 1 : anneau de tampons, barrière consultée au début de l'image (vignette toutes les 4 images)

| Cas (60 s) | i/s | 1 % low | images > 33 ms | lectures | `getBufferSubData` (profil) |
| --- | --- | --- | --- | --- | --- |
| avant | 111,0 et 159,0 | 35,4 et 45,2 | 1 et 0 | 1 114 et 1 519 | 4 986 ms pour 1 518 lectures (3,3 ms) |
| après l'essai 1 | 138,1 et 154,0 | 42,9 et 49,4 | 0 et 0 | 2 072 et 2 311 | 6 764 ms pour 2 291 lectures (2,95 ms) |
| sans la sonde | 196,4 et 164,0 | 77,2 et 62,2 | 3 et 0 | 0 | — |

L'anneau ne saute plus de groupe (toutes les images sondées, au lieu d'environ 2 sur 3), mais chaque lecture coûte
toujours ~3 ms : la barrière n'évite pas l'attente dans ce Chromium. Écarté tel quel.

### Essai 2 : 32 images par lecture (au lieu de 4), mêmes tampons et même barrière

Une lecture coûte un aller-retour quelle que soit sa taille : 32 images par vignette relue (cible 32 × 576, 72 Ko),
toutes les images toujours sondées et consécutives, 8 fois moins de lectures. Trois séries alternées (avant, après, sans
la sonde), 13 h 09 à 13 h 25 :

| Série | avant : i/s · 1 % low · > 33 ms | après : i/s · 1 % low · > 33 ms · attente par lecture | sans la sonde : i/s · 1 % low · > 33 ms |
| --- | --- | --- | --- |
| 1 | 130,0 · 15,7 · 46 | 178,7 · 57,3 · 3 · 5,0 ms (335 lectures) | 194,8 · 80,4 · 1 |
| 2 | 150,6 · 43,7 · 7 | 123,4 · 56,2 · 1 · 3,1 ms (231 lectures) | 177,5 · 81,9 · 0 |
| 3 | 167,9 · 51,0 · 0 | 172,3 · 26,3 · 28 · 12,8 ms (324 lectures) | 207,2 · 79,5 · 2 |
| moyenne | **149,5 · 36,8 · 18** | **158,1 · 46,6 · 11** | **193,2 · 80,6 · 1** |

Profil de l'après (60 s, 272 lectures) : `getBufferSubData` n'est plus dans les 12 fonctions les plus coûteuses
(< 1,2 s ; attente relevée par la sonde : 0,72 s), contre 5,0 s (avant, cette session) et 8,5 s (§ 4).

Lecture : l'attente de relecture passe de ~4 à 5 s par minute (cette session ; 8,5 s au § 4) à 0,7 à 4,2 s ; l'après fait +6 % d'i/s et +27 % de
1 % low face à l'avant en moyenne, mais reste à **−18 % d'i/s face à la sonde coupée** : le critère « à 5 % au plus de
la cadence sans la sonde » n'est **pas atteint sur ce banc**. Le banc est bruité (sans la sonde : 177 à 207 i/s d'une
série à l'autre ; série 2 de l'après à 7,4 ms de JS par image contre ~5 ms ailleurs), et une lecture faite au début
de l'image attend parfois longtemps (série 3 : 12,8 ms en moyenne, 28 images > 33 ms).

Hypothèses non vérifiées, pour la suite :
- reste de l'écart dû à la passe de la sonde elle-même à chaque image (changement de cible, 576 points) : à séparer par
  une mesure « sonde dessinée sans lecture » ;
- lecture placée au début de l'image : attend tout ce que le processus GPU n'a pas fini de l'image précédente (images
  non plafonnées : il n'est jamais libre) ; avec une limite d'images (30 i/s en Bas sur téléphone), il est libre entre
  deux images et l'attente devrait tomber à l'aller-retour seul : à mesurer avec `--joueur` ou sur l'iPhone ;
- Chromium contenant #1759706 : lecture servie sans attente, à remesurer quand Playwright l'embarquera.

WebKit (iPhone) : non mesuré ici (rendu logiciel sous Windows). `getSyncParameter` et `getBufferSubData` y sont des
appels synchrones vers le processus GPU : au plus une consultation de barrière par image pendant une lecture en cours,
et une lecture toutes les 32 images (~1 par seconde à 30 i/s) au lieu de toutes les 4 images plus une consultation
toutes les 4 ms. Mesure de Milan : voir la carte US-157.

Fichiers des relevés (non versionnés, `test-results/mesure-vol/` de la copie US-157-sonde-asynchrone) :
`2026-12-19T11-43-15-176Z.json` à `2026-12-19T11-54-11-482Z.json` (essai 1 et profils), `2026-12-19T12-04-42-270Z.json`
(essai de relecture), `2026-12-19T12-11-22-550Z.json` à `2026-12-19T12-24-51-322Z.json` (essai 2, séries alternées et
profil).

### Sensibilité de l'alerte « scintillement » (relectures de US-157)

Le scintillement est jugé sur trois images consécutives (seuils inchangés : `js/AnomalyThresholds.js`, `flicker`, plus
de 12 des 24 derniers jugements). La sonde d'avant (3afa912) relisait 4 images à la fois et sautait une image chaque
fois que sa relecture n'était pas finie à l'image suivante : sa sensibilité dépendait du taux d'images relues. La sonde
de US-157 relit toutes les images, consécutives, à toute cadence.

Taux réels de la sonde d'avant dans les tests (troisième relecture, 19/12/2026) : relevé « sonde : {lectures, images} »
de l'e2e `anomalies.spec` (vrai simulateur, carte graphique du poste) dans les 58 journaux de check:full du 12 au
19/12/2026 (`../ESME-SIMU-2-chantiers/sorties/chaine/logs/check-full-*.log`) : 4 × lectures / images = **95,2 à
99,4 % des images relues, 98,5 % au milieu**. Exemples : `check-full-diagnostic-2026-12-11-1.log:1165` (217 lectures,
877 images : 99,0 %), `check-full-backlog-statuts-1612-1.log:1345` (223, 900 : 99,1 %),
`check-full-US-155-cadence-basse-1.log:1443` (224, 910 : 98,5 %), `check-full-US-010-pas-manques-1.log:1285` (247,
1 028 : 96,1 %), `check-full-US-035-menage-1.log:1442` (218, 916 : 95,2 %). Le taux de 2 images sur 3 venait de
mesure-vol (F-15 sur Provence, Intel, Bas non plafonné, 1 114 relectures pour environ 6 660 images), pas des tests :
test:anomalies ne relève pas ce taux. iPhone : non mesuré ; en Bas, le jeu y est plafonné à 30 i/s, et la carte
graphique, libre entre deux images, devrait finir la relecture avant l'image suivante (toutes relues), à vérifier.

Rejeu (`tests/sonde-scintillement.test.js`, tableau complet : `node tools/sonde-sensibilite.mjs`) : vraie sonde et vrai
moniteur de 3afa912 (`tests/helpers/us157-avant/`) contre ceux de la branche, même faux contexte WebGL (relecture de
three.js transcrite, `tests/helpers/sonde-salves.js`) ; une barrière sur K passée une image après sa pose, les autres
aussitôt : l'ancienne sonde saute une image toutes les 4K + 1 ; salves d'alternance 0,3 / 0,6 sur un vol à 0,4,
décalées sur une période entière. Plus courte salve alertée, en images (décalages alertés pour 11 images) :

| Images relues par la sonde d'avant | Avant US-157 | Chaque image (retenu, `FLICKER_EVERY` = 1) | Une sur 2 | Une sur 3 |
| --- | --- | --- | --- | --- |
| Toutes | 11 (12/12) | 11 (12/12) | 23 | 35 |
| 99 % (une sautée sur 101) | 11 (86/101 ; 14 images : 101/101) | 11 (101/101) | 23 | 35 |
| 96 % (une sautée sur 25) | 11 (10/25 ; 14 images : 25/25) | 11 (25/25) | 23 | 35 |
| 95 % (une sautée sur 21) | 11 (6/21 ; 14 images : 21/21) | 11 (21/21) | 23 | 35 |
| 2 sur 3 (mesure-vol, information) | 35 | 11 | 23 | 35 |

Alternance qui dure : image qui déclenche l'alerte 12 images après son début, avant (12 à 15 aux taux de 95 à 99 %) et
après (chaque image jugée) ; alerte levée à la lecture du groupe de 32, 15 à 46 images après son début (12 à 18 avant),
datée de l'image qui la déclenche.

Décision (19/12/2026) : chaque image relue jugée (`FLICKER_EVERY` = 1). Aux taux des tests et toutes relues, la plus
courte salve alertée reste celle d'avant (11 images) ; aucune salve plus courte n'est alertée (aucune ne peut l'être :
une salve de n images donne au plus n + 2 jugements vus, il en faut 13) ; chaque salve alertée avant l'est encore, à la
même image ou plus tôt ; les salves de 11 à 13 images qu'une image sautée cachait à la sonde d'avant sont alertées.
Une sur 3 (deuxième relecture) gardait la sensibilité de mesure-vol, pas celle des tests : 3 fois moins sensible
(35 images) ; une sur 2 (première relecture) : 23 images.
