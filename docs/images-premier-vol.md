# Images longues de la première minute de vol (mesure du 04/12/2026)

Critère (`tests/e2e/images-vol.spec.js`) : aucune image vue par le joueur de plus de 100 ms dans la première minute de
vol, pour le C172, le F-15 et le R44, sur les cartes Campagne, Ville, Mer et Provence, profils ordinateur et iPhone ; ni
« pas-manques » ni « image-longue » de plus de 100 ms au diagnostic continu pendant cette minute. Les trois appareils
sont permis sur les quatre cartes : aucune combinaison impossible dans le jeu (sur Mer, le C172 vole toujours sur le modèle
simplifié, sans effet ici).

Rapport d'origine : iPhone, v587, F-15 sur la Ville en vue extérieure, 4 images figées de 0,4 à 1,6 s (étape « rendu »)
dans les 30 premières secondes, et un trou de 11,5 s sans image vers le hangar.

Mesure et attribution du 04/12/2026 (sections « Résultats » à « Reproductibilité » : état AVANT correction), puis
corrections des causes A, B et C (section « Corrections », mesures après). Branche `chantier/net-prechauffage`.

## F-15 en cabine à 583 kt sur Provence (rapport v590, mesure du 05/12/2026 sous le verrou)

Rapport : v590 (main d40d305), Radeon RX 6900 XT, Ultra, Provence, multijoueur ; image de 193 ms en cabine du F-15 à
583 kt. Question : la correction H (7b94a79, rebasée en 15b228e : flammes de la postcombustion en un seul programme) la
supprime-t-elle ?

Banc `tools/mesure-f15-cabine.mjs` (en tête : scénario complet), sous le verrou de la carte graphique (attendu derrière
`tools/nuages/banc.mjs`), poste libre avant et pendant chaque essai (aucun essai « poste partagé ») : Chromium avec
fenêtre, RTX 5070 Ti (Direct3D 11), images au rythme de l'écran, profil neuf, préréglage du joueur (Ultra), Provence par
les vrais boutons, F-15 choisi au hangar, départ en vol Sainte-Victoire ; dès l'arrivée : 3 000 ft, 580 kt indiqués
(626 kt au plus), vue cabine aussitôt, MIL puis postcombustion à +10 s (flammes allumées à +10,0 s), vue extérieure de
+45 à +60 s, temps réel. Essais entrelacés entre versions (essai 1 de chaque version, puis 2, puis 3), même banc et même
sonde pour toutes ; relevés `test-results/mesure-f15-cabine/` (non versionnés ; ceux du 05/12 rangés le 19/12/2026 dans
`ESME-SIMU-2-chantiers/sorties/mesures/v590-mesure/test-results/mesure-f15-cabine/`).

| Version | Pire image (ms), essais 1 / 2 / 3 | > 100 ms | Images longues (> 50 ms) | Programmes dessinés pour la 1re fois en vol |
|---|---|---|---|---|
| d40d305 (main, v590 du joueur) | 213 / 217 / 242 | 1 / 1 / 2 | 213 à 242 ms à +0,2 s en cabine (« etat-programmes » : `knob-freq-volume` 87 à 101 ms et `StandbyCompassFrameMount` 84 à 97 ms) ; 58 à 129 ms à +3,6 s (dôme du ciel, `SphereGeometry / ShaderMaterial`, cause A) | 3 flammes à +10,1 s ; 9 de +3 à +3,6 s (ombres, sprite, dôme du ciel) |
| 9e7bee7 (juste avant B) | 213 / 229 | 1 / 1 | 213 à 229 ms à +0,2 s, mêmes deux programmes | |
| c0f0f54 (B seule) | 67 / 50 | 0 / 0 | 67 ms à +3,4 s (« javascript » : `FlightRecorder.record` 54 ms) | |
| 15b228e^ = 5a30078 (avant H) | 33 / 38 / 33 | 0 / 0 / 0 | aucune | 3 flammes à +10 s, sans image > 50 ms |
| 15b228e (avec H) | 46 / 33 / 29 | 0 / 0 / 0 | aucune | 1 flamme à +10 s, sans image > 50 ms |
| 95ba1c8 (H, I, J) | 38 / 38 / 38 | 0 / 0 / 0 | aucune | aucun |

Conclusion (mesurée) : l'image se reproduit sur d40d305 (213 à 242 ms ici, 193 ms chez le joueur), toujours à +0,2 s du
passage en cabine ; ce n'est pas la postcombustion (flammes dessinées pour la première fois à +10 s sans image de plus de
50 ms, à toutes les versions qui les dessinent en vol). C'est la cause B (verres des instruments de la cabine recompilés
sans lumières par la passe des transparents) : présente en 9e7bee7, absente en c0f0f54 (mêmes programmes, même
instant), donc déjà supprimée avant H ; 15b228e^ et 15b228e n'ont aucune image de plus de 50 ms. H réduit les flammes de
3 à 1 programme et I les retire du vol (95ba1c8 : plus aucun programme dessiné pour la première fois en vol), sans
effet mesurable sur la durée des images sur ce poste. Supposé, non mesuré : sur la Radeon du joueur, le premier dessin
des flammes (compilées 12 s avant) pourrait coûter plus ; 95ba1c8 ne le fait plus en vol de toute façon. Aucune image
de plus de 100 ms sur 95ba1c8 : rien à corriger. Réserve : mode test (multijoueur et arbres EZ-Tree coupés).

## Mesures du 05/12/2026 sous le verrou de la carte graphique (causes G à J)

Toutes les mesures de cette section sont faites sous le verrou commun de la carte graphique (`tools/verrou-gpu.mjs`,
pris par `npm run test:images` pour tout le lancement) : aucun autre banc de mesure sur la carte graphique pendant (le
banc des nuages d'un autre chantier, `tools/nuages/banc.mjs`, a été attendu plusieurs fois : lignes « attend la carte
graphique » des relevés). Les mesures Ville / Mer du matin (avant le verrou) ne comptent plus.

Ville et Mer refaites d'abord, avant toute attribution (C172, F-15, R44, profils ordinateur et iPhone, Chromium) : aucune
image de plus de 100 ms en ordinateur ; une en iPhone (Mer, C172, 117 ms à +38,1 s en cabine, « javascript » sans
travail WebGL, non reproduite à la mesure suivante avec profil du processeur : cause F). Programmes dessinés pour la
première fois pendant la minute de vol : flammes de la postcombustion du F-15 (+3,6 s), HUD du F-15 (premier passage en
cabine, +30,2 s), kart du décor (+9 s, F-15 sur la Ville), ombre d'une pièce des aérodromes (+9,7 s, F-15 sur la Ville),
traînée de fumée (+37,7 s, C172 sur la Ville). Puis `npm run test:images` en entier : seule image de plus de 100 ms,
F-15 sur Provence au profil iPhone, 200 ms à +0,2 s (cause J).

| Cause | Mécanisme | Correction | Commit |
|---|---|---|---|
| G, variantes de nuit et état de rendu du jeu | la compilation des variantes de nuit, faite dans l'état de rendu de la scène, y changeait la liste des lumières : chaque matière éclairée recalculait la clé de son programme au dessin suivant | compilation de nuit dans une scène dérivée (`Object.create(scene)`), son propre état de rendu (`nightScene`, `js/sim/WorldLoading.js`) | 20dbc18 |
| H, flammes de la postcombustion en trois programmes | longueur du cône écrite dans le texte du shader : trois couches, trois programmes | longueur en uniforme (`uLength`, `js/F15Model.js`) : un seul programme | 7b94a79 |
| I, programmes compilés mais jamais dessinés avant le vol | un programme compilé et déjà utilisé (`getUniforms`) n'a pas encore été dessiné ; son premier dessin tombait en vol : pièces cachées de l'appareil (flammes, HUD), lots de particules vides, kart (dessiné à moins de 600 m), aérodrome hors de portée de vue ; passe d'ombre : three.js 0.174 dessine avec une matière de profondeur commune dont il change face et texture sans changer sa version, et ne reprend le programme de la combinaison de l'objet que si autre chose change (instances, os) : une combinaison pouvait n'être dessinée qu'en vol, selon l'ordre de dessin | `drawOnce` (`js/sim/WorldLoading.js`) : scène dessinée une fois dans une cible de 8 × 8 de même format que celle du rendu, caméra sur un calque à part posé sur les objets choisis et sur les lumières vues (même clé qu'en vol), sans tri par le champ, passe d'ombre comprise, chaque objet qui fait ombre faisant reprendre le programme de sa combinaison (`onBeforeShadow`) ; au préchauffage (une fois par aérodrome) et au choix de l'appareil (`prepareAircraft` : appareil, pièces cachées montrées, puis tout le décor) ; l'appareil du départ préparé comme au hangar sous l'écran de chargement | 8563511 |
| J, toute la scène recompilée à l'arrivée d'objets | `checkNewShaders` (`js/sim/Warmup.js`) compilait toute la scène dès que le nombre d'objets changeait : paramètres et clé de programme de chaque matière (~120 ms au profil iPhone), dans la première image du vol (profil : `getProgramCacheKey`, `getProgram`, `getParameters`, `countSceneObjects`) | seuls les objets arrivés sont compilés (objets déjà comptés retenus) | 622746b |

G tient : aucune image « etat-programmes » ni recalcul de clés dans les premières secondes de vol, sur aucune carte,
aucun profil (mesures ci-dessous). H tient : les flammes ne sont plus qu'un programme, dessiné pour la première fois au
hangar avec la correction I (plus aucun programme dessiné pour la première fois en vol). Banc : la sonde nomme
maintenant l'objet dessiné et l'âge du programme au premier dessin (`tests/e2e/sonde-images.js`, commit dac5ef8 ; c'est
ce qui a distingué « compilé au premier usage » de « compilé d'avance, jamais dessiné »).

Hors critère, toujours là : image du choix de la carte ou du hangar au vol de 183 à 1 250 ms (Mer, F-15 : textures au
choix de la carte ; F-15 au hangar : « etat-programmes », 400 à 650 ms) ; cause D inchangée.

### Tableau final : pire image de la première minute de vol (ms, Chromium, carte graphique)

Passage complet sous le verrou (`npm run test:images`, relevés `mesures/complet-1/` de la copie `prechauffage-voix`, rangés le 19/12/2026 dans
`ESME-SIMU-2-chantiers/sorties/mesures/prechauffage-voix/complet-1/`, code de 8563511 : causes G, H, I),
préréglage du joueur (Ultra en ordinateur), plus Provence iPhone refaite après J (622746b). Seuil : 100 ms.

| Carte | Profil | C172 | F-15 | R44 |
|---|---|---|---|---|
| Campagne | ordinateur | 33 | 17 | 33 |
| Campagne | iPhone | 50 | 50 | 50 |
| Ville | ordinateur | 67 | 17 | 33 |
| Ville | iPhone | 50 | 50 | 67 |
| Mer | ordinateur | 17 | 33 | 33 |
| Mer | iPhone | 50 | 50 | 50 |
| Provence | ordinateur | 33 | 50 | 33 |
| Provence | iPhone | 83 | 200 avant J, 67 après J | 50 |

Aucun programme dessiné pour la première fois en vol, sur aucune carte, aucun profil, WebKit compris (sonde du premier
dessin). WebKit sous Windows (projet `webkit-iphone`) : pires images de 378 à 499 ms, non jugées (durées non fidèles,
voir « Quel profil iPhone est fidèle »).

### Poste dégradé le soir du 05/12/2026 : mesures suivantes non comparables

Les passages complets suivants (après J) n'ont pas pu être menés au bout dans les mêmes conditions : vols ralentis de
bout en bout sur toutes les cartes (2 700 à 3 100 images par minute au lieu de 3 600, images « javascript » de 50 à
130 ms, une à deux images de 100 à 167 ms par vol), sans autre banc pendant le vol (relevé toutes les 10 s, ci-dessous)
et sans charge visible du poste. Le code n'est pas en cause : la copie du commit 8563511, celle du passage complet
ci-dessus (3 618 images, pire 33 ms en Campagne C172), refaite le même soir dans les mêmes conditions, donne la même
lenteur (Campagne : C172 2 982 images, pire 100 ms ; F-15 150 ms ; R44 83 ms). Essai à priorité normale (au lieu de
« inférieure à la normale ») : même lenteur, non retenu. Seule mesure rapide du soir (Campagne C172 avec profil du
processeur : 3 353 images) : une image de 100,1 ms à +0,2 s, `getBufferSubData` 81 ms, relecture de la sonde de
l'image du diagnostic (cause E). Cause de la dégradation non établie (état thermique ou énergétique du poste après une
journée de bancs de la carte graphique : hypothèse). À refaire sur poste reposé : `npm run test:images`.

### Banc : bancs intermittents (05/12/2026, c2ae837)

Un banc d'une autre copie relançait son navigateur à chaque essai (quelques secondes sans navigateur entre deux) sans
prendre le verrou : il passait entre les deux relevés du poste d'une mesure (avant et après le vol). Le banc exige
désormais un poste libre 30 s d'affilée avant de mesurer et relève les autres bancs toutes les 10 s pendant le vol
(`tests/e2e/poste-libre.js` : `waitFreeStation`, `watchBenches` ; `tests/poste-libre.test.js`). Depuis, ce banc prend
aussi le verrou commun (lignes « attend la carte graphique » des relevés).

### J : déclencheur gardé (ff050d8)

`checkNewShaders` ne compile que les objets arrivés (622746b) et reste déclenché par un nombre d'objets changé, comme
avant : des objets remplacés en vol par d'autres de mêmes matières (dalles du relief) ne suspendent pas le dessin.

## K. Arrivée d'un autre joueur en vol (rapport v590, mesures du 05/12/2026)

Rapport v590 (main d40d305) : Radeon RX 6900 XT, Ultra, Provence, multijoueur, image de 203 ms à l'apparition d'un
second joueur. Branche `chantier/v590-distant`.

Banc : test « multijoueur » de `tests/e2e/images-vol.spec.js` (commit 1c13a13) : partie créée par les vrais boutons sur
le relais local, premier appareil de la carte, trois autres joueurs simulés dans des workers qui arrivent pendant la
minute de vol (C172 à +5 s, F-15 à +12 s, R44 à +20 s, vue extérieure) et volent devant le joueur de 40 à 200 m
(`startRemotePlayer` : feux, étiquette, F-15 complet et fusionné) ; instants de création et de mise en service de
chaque avion distant relevés (`arrivees`). Toutes les mesures sous le verrou de la carte graphique, RTX 5070 Ti, Ultra,
profil ordinateur, Chromium.

Avant (1c13a13, code d'origine, profil du processeur) : sur les 4 cartes, des programmes des avions distants (et le
bouclier du joueur) dessinés pour la première fois en vol ; les images restent sous 100 ms sur cette carte graphique sauf
une, non liée à une arrivée.

| Carte (appareil du joueur) | Pire image | Programmes dessinés pour la première fois en vol |
|---|---|---|
| Campagne (C172) | 117 ms ×2 à +34,6 s, cabine, « javascript » (non liée à une arrivée, non revue ensuite) ; arrivée du F-15 : 50 ms (+12,7 s, pétales du F-15, getProgramInfoLog 30 ms) et 67 ms « hors image » (+12,8 s) ; arrivée du R44 : 50 ms (+20,8 s, vitre du R44 envoyée, 30 ms) | sprite (+5,6 s), pétales du F-15 et leur ombre (+12,6 s, ombre compilée à son premier dessin), bouclier (+15,1 s) |
| Ville (F-15) | 50 ms | sprite (+5,6 s), bouclier (+11,4 s) |
| Mer (F-15) | 33 ms | sprite (+5,4 s), bouclier (+5,8 s) |
| Provence (R44) | 83 ms (+45,3 s, sprite d'un avion distant compilé à +5,3 s, getProgramInfoLog 70 ms) ; second passage : 33 ms | bouclier (+0,3 s), ombre des pétales (+12,4 s), pétales et sprite (+45,2 s) |

Mécanisme (mesuré) : l'avion distant n'était que compilé (`prepareForDisplay` : compileAsync et textures), caché le
temps de la compilation : ni sa passe d'ombre (programme d'ombre des pétales compilé à son premier dessin), ni son
premier dessin (cause I : premier dessin d'un programme compilé, encore coûteux sous ANGLE), ni les textures peintes du
Cessna (immatriculation et livrée peintes par tranches APRÈS l'envoi des textures), ni les textures d'un R44 chargé en vol
(chargé à la demande, `onHeliNeeded`). Le bouclier du joueur (multijoueur seulement) n'était jamais dessiné avant le
décollage. Le plus coûteux : le premier dessin des pétales des tuyères du F-15 (maillage à os), 20 ms au fil principal
puis 89 ms au processus graphique de Chromium (relevé par une instrumentation temporaire de `prepareHidden`, `getError`
après chaque premier dessin, 65068da), même dessiné seul. Sur la Radeon du rapport, 203 ms : même mécanisme supposé
(premier dessin plus lent selon la carte graphique et le pilote, non mesuré ici). D'où le critère ajouté au test
multijoueur (4095ff2) : aucun programme dessiné pour la première fois en vol, jugé aussi dans Chromium.

| Correction | Commit |
|---|---|
| `prepareHidden` (`js/sim/WorldLoading.js`, ex `prepareForDisplay` pour les avions distants) : peinture du Cessna finie (`C172Model.paintingDone`), images chargées, shaders et textures, passe d'ombre (`compileShadows`), fin de compilation, premier usage par tranches, premier dessin (`drawOnce`, option `ancestors`) d'un maillage par combinaison pas encore dessinée (programme, disposition des sommets, ombre) ; `RemotePlayers._prepare` attache les pièces détachées (F-15 complet ou fusionné, étiquette) à chaque étape (`attach`) | 3fc3f63 |
| premiers dessins un par image (par lots de 8 : 117 ms « hors image » à l'arrivée du F-15, getBufferSubData 88 ms) ; bouclier du joueur préparé caché au choix de l'appareil (`prepareCurrentAircraft`) | a7c25fb |
| R44 chargé et préparé à l'entrée dans une partie, comme le F-15 (sauf tablette et téléphone) | 65068da |
| F-15 et R44 chargés à la demande dessinés une fois à leur chargement (`prepareHidden(jetFrame)`, `prepareHidden(heliFrame)`) : au menu en multijoueur, au hangar en solo ; les F-15 distants, copies de ce modèle, n'ont plus de variante à faire en vol | 9a698fe |

Après (9a698fe, sans profil du processeur) : aucun programme dessiné pour la première fois en vol, sur aucune carte ; pire
image Campagne 50 ms, Ville 33 ms, Mer 67 ms (+34,5 s, cabine, « javascript », non liée à une arrivée), Provence 33 ms ;
avions distants montrés 0,1 à 0,9 s après leur création (caché pendant ce temps). Vols seuls inchangés (même lancement :
Campagne C172 33 ms, F-15 17 ms, R44 17 ms ; Provence sur a7c25fb : R44 33 ms, C172 50 à 83 ms selon le passage, F-15
17 ms). Étapes intermédiaires : 3fc3f63, Campagne 117 ms à l'arrivée du F-15 (premiers dessins par lots) ; a7c25fb,
Campagne 83 et 100 ms (pétales, même dessinés seuls) et 50 ms (vitre du R44 chargé en vol).

Reste (mesuré, 9a698fe, profil iPhone dans Chromium) : sur tablette et téléphone, le F-15 et le R44 ne sont pas chargés à
l'entrée dans la partie (mémoire, choix gardé) : un autre joueur en F-15 les fait charger en vol, et le premier dessin
des pétales s'y fait. Campagne (joueur en C172) : pétales dessinés pour la première fois à +12,8 s, deux images de
100 ms « hors image » à +12,5 et +12,9 s : test multijoueur ROUGE (programme au premier usage en vol). Provence (joueur
en R44) : vert, pire 100 ms à +12,6 s (seuil : plus de 100 ms). À décider : F-15 chargé à l'entrée dans la partie aussi
sur téléphone (budget mémoire de l'iPhone, tests/e2e/iphone.spec.js) ou préparation plus lente.

Décidé par Milan (06/12/2026) : F-15 chargé à l'entrée de chaque partie multijoueur, tablette et téléphone compris
(simulator.js, événement `status` ; R44 toujours à la demande sur ces appareils ; rien en solo). Préparé caché à la
demande seulement, l'à-coup restait : même caché, le premier dessin des pétales tombe en vol (mesure à la demande,
Campagne : `petalesL` à +12,9 s, images de 100 et 83 ms). Mesure après (chantier/f15-telephone, profil iPhone dans
Chromium, test:images « multijoueur ») : plus de pétales dessinés en vol ; Campagne pire 66,7 ms, Mer 66,7 ms, Provence
50,1 ms ; mémoire de l'iPhone après l'arrivée des trois autres joueurs (contrôle ajouté au test) : Campagne 336,7 Mo, Mer
262,4 Mo, Provence 383,3 Mo (budget 400 Mo).
Restent rouges, déjà là sur main (dd54def, même test, même mesure) :
- Ville (joueur en F-15) : textures 232 Mo > 200 Mo (total 381,8 Mo sur main, 381,9 Mo avec le préchargement : le
  F-15 du joueur est déjà chargé) ; livrées des avions distants et R44 chargé en vol à examiner ;
- Campagne : un programme (`Mesh InstancedBufferGeometry / ShaderMaterial`, créé au préchauffage) dessiné pour la
  première fois au premier passage en cabine (+34,6 s ; +38,5 s sur main), image de 66,7 ms au plus : sans lien avec
  l'arrivée des autres joueurs.

## L. Programmes encore dessinés pour la première fois en vol (US-014, 20/12/2026)

Relevés de test:images du 12/12 au 20/12 (journaux de la chaîne `images-*.log`, dont US-149 du 20/12) : deux
programmes seulement, toujours les mêmes (88 et 66 occurrences).

- **Copie de l'image lissée de HudPass** (`hors scène (tDiffuse) <- ? / Mesh BufferGeometry / ShaderMaterial`, le
  « (ombre) » de la sonde vient de la caméra orthographique du quad plein écran) : F-15 au premier passage en cabine
  (+30,1 à +30,5 s), profil ordinateur (Ultra, lissage temporel actif), les quatre cartes, compilé à cet instant
  (« programme créé 0,0 s avant »). Jugé seulement en multijoueur sur ordinateur (Ville et Mer : le F-15 y est le
  premier appareil). Cause : `HudPass` (HUD après la passe TAA, 06/12) copie l'image lissée par son propre quad
  (`COPY_SHADER`), absent de `Graphics.precompilePasses`. Correction en deux temps : copie ajoutée aux passes compilées
  d'avance quand le lissage temporel est actif (cible du composeur, même variante qu'en vol) ; compilée seulement, elle
  restait dessinée pour la première fois en vol (test ciblé, Ville, ordinateur : +30,6 s, « programme créé 81,0 s
  avant ») : `HudPass.warm` la dessine une fois dans la cible du préchauffage, appelé par `WorldLoading.drawOnce`.
  Tests : `tests/passes-precompilees.test.js`, `tests/prechauffage-particules.test.js`.
- **Particules** (`? / Mesh InstancedBufferGeometry / ShaderMaterial`, créé au préchauffage) : C172, profil iPhone
  (Chromium et WebKit), les quatre cartes, +34 à +38 s (WebKit : +63 à +73 s). Sonde détaillée (pile et parents de
  l'objet) : lot de fumée de l'explosion du crash (`CrashEffect`, groupe sans nom marqué passager), une particule,
  dessiné par OverlayPass : le C172 du banc s'écrase vers +34 s (virage de 0,45 rad à plein gaz après 30 s, consigne de
  montée de 12 m/s ; retour au départ 5 s après, d'où `crashed: false` à la fin de la minute). Causes dans
  `WorldLoading.drawOnce` : sur iPhone et iPad (un objet par combinaison, parmi les objets visibles), les lots de
  particules vides et cachés (impacts et leurres des armes, traînée de fumée : même programme) étaient sautés, alors
  qu'ailleurs ils sont montrés le temps du premier dessin ; et l'explosion du crash, groupe caché hors d'un crash,
  n'était dessinée d'avance sur aucun appareil (ordinateur couvert par le programme commun des impacts). Correction :
  lots vides cachés montrés aussi sur iPhone et iPad ; explosion du crash ajoutée aux objets cachés montrés le temps du
  premier dessin. Test : `tests/prechauffage-particules.test.js`.

Mesures ciblées (test:images filtré, un appareil, Chromium, 20/12/2026, chantier `US-014-programmes-en-vol`) :

| Cas | Avant | Copie compilée d'avance seulement | Après |
|---|---|---|---|
| iPhone, Campagne, C172 | 1 programme au premier usage en vol (+37 s, particules), pire 83 ms | | aucun, pire 67 ms |
| ordinateur, Ville, F-15 | 1 (+30,4 s, copie de HudPass, créée 0,0 s avant ; relevé US-149) | 1 (+30,6 s, créée 81 s avant) | aucun, pire 83 ms |

Hors critère, au dernier passage (F-15, Ville) : pire image du hangar au vol 1 133 ms (« etat-programmes », hangar ;
autres bancs sur le poste juste avant) contre 350 à 650 ms aux relevés précédents : à surveiller dans test:images.

## Corrections (04/12/2026, un commit par cause)

| Cause | Correction | Commit |
|---|---|---|
| A, programmes de nuit utilisés de jour | `keepCurrentPrograms` (`js/sim/WorldLoading.js`) : après la compilation des variantes de nuit, l'état de dessin de chaque matière (programme courant, uniformes, version des lumières) est remis ; le programme de nuit reste rangé dans ses variantes | fix(scenery): feux de nuit précompilés sans changer le programme de dessin du jour |
| B, verres de la cabine recompilés sans lumières | `OverlayPass` (`js/Graphics.js`) dessine avec les lumières visibles de la scène (posées sur sa racine, calque OVERLAY ajouté le temps du rendu) : même variante que dans la scène, et ces matières reçoivent de nouveau le soleil | fix(scenery): passe des transparents dessinée avec les lumières de la scène |
| C, pièces du F-15 et du R44 compilées au départ ; A bis, compilation des programmes de nuit en vol | phares cachés dès leur création ; `prepareForDisplay` compile avec les lumières de la scène seulement (three.js comptait aussi celles de l'objet, deux fois s'il est dans la scène) et envoie les textures par tranches ; `prepareAircraft` au choix de l'appareil au hangar (boutons grisés jusqu'à la fin : extérieur, cockpit, pièces cachées, passe d'ombre, attente de la fin de compilation, premier usage par tranches, variantes de nuit, 8 s au plus) ; `precompileNightLightsNow` sous l'écran de chargement pour l'appareil du départ | fix(scenery): appareil choisi au hangar prêt pour le vol, feux de nuit compilés hors du vol |

A bis : la cause A corrigée seule, les images « hors image » de 100 à 183 ms vers +4 s restaient (Campagne C172 : 183 ms
à +4,2 s) : la compilation des ~70 programmes de nuit occupait le processus graphique de Chromium (traduction ANGLE,
compilation Direct3D) même sans premier usage. Faite hors du vol, elle ne gêne plus.

Mesures après (ordinateur, Chromium, Ultra, `--workers=1`, poste libre) :

| Carte | C172 | F-15 | R44 |
|---|---|---|---|
| Campagne | 33 ms (0 > 50) | 17 ms (0 > 50) | 33 ms (0 > 50) |
| Ville | 33 ms (0 > 50) | 17 ms (0 > 50) | 17 ms (0 > 50) |
| Mer | 17 ms (0 > 50) | 17 ms (0 > 50) | 133 ms (2 > 100) : poste partagé, voir plus bas |
| Provence | 33 ms (0 > 50) | 50 ms (0 > 50) | 33 ms (0 > 50) |

Avant : 67 à 300 ms (tableau « Résultats »). Plus aucune image « etat-programmes » dans la première minute de vol, sur
aucune carte ni aucun profil ; pas de « pas-manques » dans Chromium.

Hors critère, toujours là : l'image du départ (hangar -> vol, avant la première image du vol) reste de 250 à 433 ms pour
le F-15 et le R44 (« etat-programmes », programmes du décor vus pour la première fois depuis la piste) ; le choix de la carte
(cause D) n'a pas changé.

**Poste partagé** : pendant les mesures du profil iPhone et du R44 sur Mer, un autre chantier faisait tourner son banc de
rendu (`tools/nuages/banc.mjs`, carte graphique pleine) sur le même poste. Les images restantes sont toutes « hors image »
ou « lecture » (fil principal inactif, processus graphique occupé : cause E), sans travail du jeu ; mesurées poste libre,
les mêmes combinaisons n'en ont aucune. Le profil iPhone est à refaire poste libre (voir la fin de la section).

## Banc

- Partie par les vrais boutons (carte, aérodrome, hangar, appareil, départ), une page par carte, les trois appareils se
  suivent par le hangar (ordre changé d'une carte à l'autre : chaque appareil est au moins une fois le premier vol de la
  page). Vol en temps réel, pilote de test au pas de la physique ; 30 s en vue extérieure, 15 s en cabine (à +30 s),
  15 s dehors.
- Sonde `tests/e2e/sonde-images.js` : chaque image (intervalle entre deux images dessinées), travail WebGL par sorte
  d'appel, appels lents nommés (objet, géométrie, matière), clé de cache three.js des programmes compilés au premier
  usage et ce qui la distingue du programme de même nom le plus proche, taille de l'image rendue ; profil du processeur
  par CDP (`ESME_IMAGES_CPU=1`, Chromium).
- Poste : Core Ultra 7 270HX + RTX 5070 Ti (Direct3D 11 par ANGLE), mesure seule sur le poste (`--workers=1`).
- Profils : ordinateur = Chromium, préréglage que le jeu choisit (Ultra) ; iPhone = réglages d'iPhone 13 à l'horizontale
  (user agent iOS, tactile, 844 × 390 en densité 3 : `memoryLimited`, `memoryLimitedPhone`, préréglage Bas, 30 i/s)
  dans Chromium (carte graphique du PC) et dans WebKit (projet `webkit-iphone`).
- Relevés bruts : `mesures/images-vol/*.json` (non versionnés) ; tableau : `node tools/images-vol-resume.mjs [--detail]`.

### Quel profil iPhone est fidèle

- **WebKit de Playwright sous Windows : pas fidèle pour les durées.** Carte annoncée « Apple GPU » (masquée), rendu à
  ~10-11 i/s sur toutes les cartes et tous les appareils : chaque image dure plus de 50 ms (620 à 726 images en 60 s),
  et « pas-manques » sort presque partout pour cette seule raison (1 s perdue en 60 s est atteinte avec des images de
  ~110 ms). Il expose `KHR_parallel_shader_compile`. Utile seulement pour vérifier que les mêmes programmes sont compilés
  au premier usage (c'est le cas : `petalesL`, `fusion (2)`, verres du F-15) et pour la mémoire.
- **Chromium aux réglages d'iPhone : fidèle pour savoir quelles images sont longues et pourquoi** (mêmes branches du code
  que sur iPhone : préréglage Bas, 30 i/s, textures et OBJ sur le fil principal, résolution automatique), pas pour leur
  durée sur un A15 : la compilation d'un programme y est plusieurs fois plus lente que sur la RTX (rapport non mesuré, pas
  d'iPhone au banc). Les images de 0,4 à 1,6 s du rapport sont compatibles avec les causes A et C ci-dessous multipliées
  par ce rapport. Prise en charge de `KHR_parallel_shader_compile` par Safari iOS : non relu.

## Résultats

Pire image de la première minute de vol (ms), nombre d'images de plus de 50 et de 100 ms ; « carte -> vol » : pire image
du choix de la carte (ou de l'arrivée au hangar) au premier instant du vol, hors critère. Dernière mesure de chaque
combinaison ; entre parenthèses, la mesure précédente quand elle diffère (voir « Reproductibilité »).

| Profil | Carte | Appareil | 1er vol | Pire | > 50 | > 100 | Carte -> vol (ms, étape) |
|---|---|---|---|---|---|---|---|
| ordinateur (Chromium, Ultra) | Campagne | C172 | oui | 100 (83) | 5 | 0 | 183 hangar |
| ordinateur | Campagne | F-15 | | 200 (317) | 5 (11) | 2 (9) | 483 départ |
| ordinateur | Campagne | R44 | | 300 (117) | 10 (6) | 4 (1) | 117 |
| ordinateur | Ville | F-15 | oui | 217 | 6 | 4 | 300 hangar |
| ordinateur | Ville | R44 | | 100 | 2 | 0 | 117 |
| ordinateur | Ville | C172 | | 83 | 1 | 0 | 217 |
| ordinateur | Mer | F-15 | oui | 217 | 2 | 1 | 433 départ |
| ordinateur | Mer | C172 | | 150 | 2 | 2 | 83 |
| ordinateur | Mer | R44 | | 100 | 1 | 0 | 83 |
| ordinateur | Provence | R44 | oui | 100 | 2 | 0 | 233 départ |
| ordinateur | Provence | C172 | | 67 | 1 | 0 | 150 |
| ordinateur | Provence | F-15 | | 117 | 3 | 1 | 400 départ |
| iPhone (Chromium, Bas) | Campagne | C172 | oui | 50 | 1 | 0 | 150 |
| iPhone (Chromium) | Campagne | F-15 | | 200 | 4 | 3 | 283 départ |
| iPhone (Chromium) | Campagne | R44 | | 183 | 9 | 4 | 100 |
| iPhone (Chromium) | Ville | F-15 | oui | 200 (233) | 2 (14) | 1 (7) | 200 départ |
| iPhone (Chromium) | Ville | R44 | | 67 (417) | 1 (8) | 0 (2) | 83 |
| iPhone (Chromium) | Ville | C172 | | 50 (267) | 1 (11) | 0 (4) | 100 |
| iPhone (Chromium) | Mer | F-15 | oui | 233 | 13 | 4 | 333 départ |
| iPhone (Chromium) | Mer | C172 | | 200 | 12 | 5 | 67 |
| iPhone (Chromium) | Mer | R44 | | 50 | 2 | 0 | 33 |
| iPhone (Chromium) | Provence | R44 | oui | 133 | 6 | 2 | 167 |
| iPhone (Chromium) | Provence | C172 | | 50 | 3 | 0 | 33 |
| iPhone (Chromium) | Provence | F-15 | | 367 | 5 | 4 | 317 départ |
| iPhone (WebKit Windows, Bas) | toutes | tous | | 130 à 681 | 618 à 726 (toutes) | 17 à 458 | 111 à 3 702 (carte) |

Diagnostic continu : « pas-manques » n'est sorti que sous WebKit (toutes les cartes, ~10 i/s), jamais dans Chromium ;
« image-longue » > 100 ms sort pour les images longues ci-dessous ; « tache-longue » 254 à 307 ms isolées. Il n'y a
pas d'autre source de « pas-manques » que les images longues : `js/sim/Diagnostic.js` ajoute (durée − 0,1 s) de chaque image de
plus de 0,1 s en phase vol, et l'anomalie sort au-delà de 1 s en 60 s (`AnomalyThresholds.js`, `physics.missed`). Supprimer
les images de plus de 100 ms supprime donc aussi « pas-manques » ; sur iPhone, les 4 images de 0,4 à 1,6 s du rapport
suffisent à la déclencher.

## Causes, par ordre d'effet

### A. Précompilation des feux de nuit : programmes « de nuit » utilisés de jour (+3,5 à +4,5 s, tous appareils, toutes cartes)

Reproduit à chaque mesure ordinateur, chaque appareil, chaque carte : 1 à 4 images de 50 à 183 ms entre +3,5 et
+4,5 s de vol, toutes « etat-programmes » (`getProgramInfoLog` dans le profil : attente de la fin de compilation).

- Déclencheur : `precompileNightLights` (`js/sim/WorldLoading.js`, appelé par `drawFrame`, `simulator.js` ~ligne 3985)
  attend 3 s après le début du vol, rend visibles les feux de nuit de l'appareil (phares d'atterrissage et de roulage,
  feux de bout d'aile, anticollision, plafonnier de la cabine du C172), appelle `renderer.compile` sur un maillage par
  matière (2 programmes neufs par image), puis recache les feux.
- Mécanisme (three.js 0.174, `lib/three@0.174.0/build/three.module.js`) : `compile` -> `prepareMaterial` -> `getProgram`
  (~ligne 16000-16105) écrit `materialProperties.currentProgram = program` (le programme de nuit) et
  `uniformsList = null`. Pour une matière éclairée, l'image suivante voit `lightsStateVersion` changer et reprend le
  programme du jour. Pour une matière **sans lumières** (`MeshBasicMaterial`, `PointsMaterial`, `ShaderMaterial` sans
  `lights`), `needsLights` est faux : rien ne fait changer de programme, l'image suivante dessine avec le programme de
  nuit tout juste lancé ; son premier usage (`getUniforms` -> `onFirstUse`, ~ligne 6470) lit `getProgramInfoLog`, qui
  attend la fin de la compilation : image figée, malgré `KHR_parallel_shader_compile`.
- Preuve par les clés (nombre de projecteurs `numSpotLights`, de lumières ponctuelles `numPointLights`) : programmes en
  cause avec 4 projecteurs (F-15 : 2 bouts d'aile + 2 phares), 5 projecteurs et 3 ponctuelles (C172 : + plafonnier,
  + anticollision), 2 projecteurs (R44 : 2 phares) ; le vol de jour en a 0. Objets en cause : dôme du ciel
  (`? / Mesh SphereGeometry / ShaderMaterial`, présent dans presque tous les vols), disque du soleil ou de la lune
  (`? / Mesh CircleGeometry / ShaderMaterial`, 148 ms sur Mer C172), balises des aérodromes
  (`aerodromes / Mesh SphereGeometry / MeshBasicMaterial` jusqu'à 183 ms, `aerodromes / Points / PointsMaterial`),
  `ville / Mesh CylinderGeometry / MeshBasicMaterial` (109 ms), `? / Mesh PlaneGeometry / MeshBasicMaterial`,
  `? / Mesh InstancedBufferGeometry / ShaderMaterial`.
- Effet secondaire probable : les ~70 programmes de nuit traduits par le processus graphique de Chromium (ANGLE) juste
  après ; image de 200 ms sans travail du fil principal à +5 s (Campagne F-15, première mesure) et relecture bloquée de
  206 ms à +3,6 s (iPhone Chromium, Ville C172, première mesure). Non reproduit à la mesure suivante.
- Piste de correction (pour l'agent qui corrigera) : autour de `renderer.compile`, garder et remettre
  `renderer.properties.get(material).currentProgram` (et `uniformsList`, `lightsStateVersion`) de chaque matière ; ou
  ne pas toucher aux matières sans lumières (leur clé dépend pourtant du nombre de lumières : la variante de nuit sera
  aussi nécessaire la nuit). Même piège possible partout où l'on compile avec d'autres lumières que celles du dessin
  (`compileScene`, `prepareForDisplay`, `compileWithHiddenParts`).
- En profil iPhone (Bas), pas d'image longue à +3,5 s à la dernière mesure : moins d'objets en cause au préréglage Bas,
  compilation rapide sur la RTX ; sur un vrai iPhone, ces programmes sont compilés bien plus lentement (voir fidélité).

### B. Vue cabine : verres des instruments recompilés sans lumières (+30 s, F-15 partout, R44)

Reproduit à chaque mesure, chaque carte, chaque profil, au premier passage en cabine (+30,2 à +31,1 s) : F-15 200 à
250 ms (deux programmes de ~100 ms : `knob-freq-volume / ac3dmat1_all-interior-0.jpg.003` (matière
`white.001_all-interior-0.jpg`) et `StandbyCompassFrameMount / white_f-15-standby-compass.rgb`) ; R44 100 ms
(`m0__vitreAD / transparent_texture.png`, Provence) ; C172 : `glas / glass-exterior.002` et
`? / Mesh PlaneGeometry / MeshStandardMaterial` aussi recompilés, sous 50 ms.

- Mécanisme : en vue cabine, `updateCabinOverlay` (`simulator.js` ~ligne 1695) marque les transparents de la cabine
  (`markOverlay`, `js/Overlay.js`) ; `OverlayPass` (`js/Graphics.js` ligne 47-82) les dessine dans sa propre `Scene`
  (`_root`), caméra sur `OVERLAY_LAYER` : aucune lumière n'y est collectée, les clés de ces programmes ont toutes les
  lumières à 0 (`…,0,0,0,0,0,0,0,0,0,0,0,2,…`) : nouvelle variante pour chaque matière, compilée au premier dessin.
  Le préchauffage de la vue « cabine » (`warmUpWorld`, `compileScene`) compile ces matières avec les lumières de la
  scène, pas la variante de la passe.
- Remarque : ces matières éclairées (`MeshStandardMaterial`) sont donc dessinées sans soleil en cabine (environnement
  seulement) ; voulu ou non, à vérifier par l'agent qui corrigera.

### C. F-15 et R44 : pièces compilées au premier dessin du départ (−0,2 à +0,3 s)

F-15 : 200 à 483 ms au départ (hangar -> vol, toutes cartes, tous profils) ; quand l'image tombe juste après le début du
vol, elle entre dans le critère (Campagne et Ville, première mesure : 200 et 150 ms à +0,2-0,3 s). Programmes :
`fusion (2) / ac3dmat1_all-interior-0.jpg.009` (cockpit, 77 à 112 ms), `master-caution-button-on /
ac3dmat13_all-interior-0.jpg` (143 ms, Mer), `petalesL / SkinnedMesh / Common_common.png.001` (pétales de la tuyère, 24 à
125 ms ; aucun programme de ce nom avant), variante d'ombre (`MeshDepthMaterial` avec `map` et `alphaTest`, « hors
scène (…alphaMap,alphaTest) », 19 à 34 ms), `knob-freq-volume` (7 à 9 ms). WebKit : mêmes programmes (282 ms au départ,
Ville). R44 : `m2__interieur / DefaultWhite_interior.png` 197 ms au départ (Provence, ordinateur).

- Les programmes existent déjà, mais pour un autre nombre de projecteurs : clé `fusion (2)` « #37 4 -> 0 » (4 projecteurs
  au moment de la compilation, 0 en vol). `prepareForDisplay(jetFrame)` et `prepareForDisplay(jetCockpit.group)`
  (`setupJet`, `simulator.js` ~ligne 1352) compilent dès le chargement du F-15 au hangar, avec les lumières visibles à cet
  instant. Or les `SpotLight` des phares (`cessnaLandingLight`, `jetLandingLight`, `heliLandingLight` et les phares de
  roulage, `simulator.js` ~ligne 1181-1217) sont visibles par défaut (three.js), et `applyLights` ne règle que la paire de
  l'appareil en cours ; en outre `renderer.compile(objet, caméra, scène)` compte deux fois les lumières d'un objet déjà
  dans la scène (three.js ~ligne 15302-15345 : lumières de la scène, puis de l'objet). Origine exacte des 4 projecteurs à
  confirmer par l'agent qui corrigera (relever `renderer.info.programs` juste après `prepareForDisplay`).
- `petalesL` (maillage à os) et `m2__interieur` : « aucun programme de même nom » : jamais compilés avant le départ (à
  vérifier : matière remplacée après `prepareForDisplay`, ou maillage absent de l'arbre à ce moment).

### D. Lissage temporel compilé au choix de la carte (hors critère)

`hors scène (tCurrent,tHit,tHistory,uInverseViewProjection,uPreviousViewProjection)` : programme de la passe TAA
(`js/TemporalAA.js`), 135 à 174 ms au choix de la carte ou de l'aérodrome, ordinateur (Ultra). Non couvert par
`Graphics.precompilePasses` au menu (TAA peut-être pas encore actif). Hors première minute de vol.

### E. Images sans travail du fil principal (« hors image », relectures) : non reproduites

Images de 100 à 417 ms où le fil principal attend : profil « (idle) », `drawElements` bloqué 229 ms, ou
`getBufferSubData` de 60 à 256 ms. `getBufferSubData` vient de la sonde de l'image du diagnostic
(`js/OutputProbe.js`, `readRenderTargetPixelsAsync` de three.js : barrière, puis relecture) ; dans Chromium, la relecture
est un aller-retour synchrone avec le processus graphique : elle attend tout ce qu'il a en file (traduction de
programmes, envois de textures). Cas : Campagne F-15 ordinateur +14,1 à +14,7 s (150 + 317 + 233 ms, première mesure),
iPhone Chromium Ville et Mer (première mesure : 7 à 12 images de 100 à 417 ms à +2 à +58 s). Refaites aussitôt seules,
ces mesures n'en montrent plus aucune (Ville iPhone : 1 image > 100 ms au lieu de 13 ; Campagne F-15 : rien à +14 s) :
charge du poste ou du processus graphique pendant la première mesure. Taille de l'image rendue relevée à chaque image
(`taille`) : constante pendant tout le vol (1280 × 680 ordinateur, 1266 × 585 iPhone), la résolution automatique n'est pas
en cause. À surveiller : la relecture d'`OutputProbe` transforme une file chargée du processus graphique en image figée.

### F. Images isolées du fil principal, non reproduites

R44 Campagne ordinateur (seconde mesure) : 300 ms à +47,5 s (« javascript », tâche longue de 307 ms ; profil : tri des
objets de three.js 61 ms, le reste non échantillonné), 183 ms à +37,5 s (cabine), 67 ms à +34,7 s (`projectObject`).
Non vues à la première mesure ni sur les autres cartes ; ramasse-miettes absent du profil. Cause non établie.

## Trou de 11,5 s vers le hangar (iPhone, v587)

Non reproduit sur le poste. Pires images du choix de la carte au vol : Chromium 483 ms (F-15, départ : cause C) ;
WebKit 3,7 s au choix de la carte (Campagne, premier vol de la page : minuterie `continueMapChoice` de
`js/sim/MainMenu.js` ligne 225 202 ms, variantes sans lumières de `glass-exterior.002` 120 ms et
`? / PlaneGeometry / MeshStandardMaterial` 118 ms, texture `glass-alpha.png` 67 ms ; le reste : rendu logiciel). Pistes
sur un vrai iPhone, non mesurées : au choix du F-15 au hangar, `setupJet` charge ~11 Mo (modèle et cockpit), décode les
textures sur le fil principal (pas d'ImageBitmap sur iPhone / iPad), les réduit (`capTextureSize`), puis
`prepareForDisplay` envoie toutes les textures (`initTexture`, synchrone) et compile tous les programmes du F-15 et de
son cockpit (synchrone si Safari n'a pas `KHR_parallel_shader_compile`). Mesure à faire sur un iPhone (relevé F9,
`js/Diagnostic.js`) avant toute correction.

## Reproductibilité

Chaque combinaison a été mesurée une fois, Campagne ordinateur et Ville iPhone deux fois. Causes A, B et C : à chaque
mesure, mêmes programmes, mêmes instants (±0,5 s). Causes E et F : présentes à une mesure seulement.
