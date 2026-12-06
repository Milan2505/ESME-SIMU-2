# Notes de reprise : cause 13 (précision, calculs relatifs à la caméra)

ATTENTION : ces notes étaient dans test-results/nzd/notes-cause-13.md (nom donné par la mission). Le 05/12/2026 à 09:34,
`npx playwright test … > test-results/nzd/e2e-cause-13.log` (commande de la consigne) a vidé test-results/ en entier
(dossier de sortie de Playwright) : notes, journaux, scripts d'essai perdus. Réécrites ici de mémoire, dans .nzd/
(nouveau dossier de travail du banc, posé par l'orchestrateur : .gitignore, docs §3, tools/nuages/banc.mjs et
defauts.mjs modifiés par lui, NON commités à 09:37 : ne pas les mettre dans mon commit).
=> Tous mes journaux et essais vont désormais dans .nzd/ (jamais dans test-results/).

## Analyse

- js/VolumetricClouds.js d'origine : `uInverseViewProjection` = inverse(P · V) en coordonnées du monde, puis
  `far.xyz / far.w - uCamera`. near 0,1 m : les colonnes 2 et 3 de l'inverse valent ≈ ∓5 × position de la caméra
  (±150 000 à 30 km, pas de 1/64 en 32 bits) et leur somme doit rendre position / far (1,5) : rayon faux, le même pour
  toute l'image, différent à chaque image. Même inverse pour la distance de la scène (marche, composition) et la
  reprojection (résolution), plus `uPreviousViewProjection × (uCamera + dir × t)` en coordonnées du monde.

## Fait (non commité)

- js/VolumetricClouds.js : exports purs NOISE_ROTATIONS, NOISE_READS (7 lectures du bruit : rotation, période,
  décalage, part de l'altitude ; seule source du GLSL par noiseRead), noiseOrigins (NaN -> 0), mapOrigin,
  cameraRelativeMatrices ; shaders : q = dir × t, uAltitude (marche et résolution), uMapOrigin, uNoiseOrigin[7],
  matrices relatives ; plus de uCamera nulle part ; `ivec2 q` du bruit bleu renommé `pixel` ; render() remplit tout
  en double. En-tête du fichier : chiffres du test.
- tests/volumetric-precision.test.js + tests/helpers/float32.js (4 tests ; sans la correction : import en échec).
  tests/volumetric-clouds.test.js adapté (uCamera.y -> uAltitude).
- Chiffres du test (1080p, near 0,1, F-15 250 m/s, pire cas sur 40 images × 25 points) :
    origine 30 km : rayon 19,4 px, saute 12,6 px/image, point 62 m (à 3 km), carte 52 m, reprojection 24,1 px ;
    origine 100 km : rayon 66,5 px, reprojection 91,3 px ; origine 2 km (Campagne) : rayon 2,28 px, saute 1,81 px ;
    lectures seules (rayon exact) à 30 km : carte 3 mm, bruit 0,007 texel (le défaut est dans le rayon) ;
    relative (0, 30, 100 km) : rayon 0,0001 px, point 0,45 mm, carte 1,2 mm, bruit 0,0008 texel, reprojection 0,00025 px.
- npm run check vert à 01:10 (645 tests ; journal perdu : à relancer vers .nzd/check-cause-13.log avant le commit).
- Série « avant » finie à 09:33 (poste en veille de 01:22 à 09:02).
- Playwright nuages-rendu + stabilite (chromium) : code de sortie 0 à 09:37 (journal perdu : à relancer vers
  .nzd/e2e-cause-13.log).
- Mesure « avant » du lot (docs/captures/nuages-zero-defaut/causes/cause-13/avant/metriques.json) :
    002 C172 palier flanc cabine : scintMouv 1,07 (0,75) ; P99 7,43 (1,5) ; scintFixe 0,991 (0,5) ; P99 6,27 (1) ;
        trainees 8,72 (1) ; grain 0,991 ; sautes 1,87 (1) ; sautesNombre 7 (0)
    001 F-15 rapide dessus ext : scintMouv 1,62 ; P99 5,86 ; scintFixe 1,11 ; P99 4,8 ; trainees 2,68 ; grain 1,63 (1,5) ;
        sautes 3,53 ; sautesNombre 21
    004 F-15 alt12km : rien (pas de nuage vu : pompage seul)
    003 R44 stationnaire flanc ext : scintMouv 0,438 ; P99 2,88 (1,5) ; scintFixe 0,475 ; P99 3,48 (1) ; grain 1,04 ; sautes 0,117
    005 iPhone R44 stationnaire : scintMouv 0,826 (0,75) ; P99 4,58 ; scintFixe 1,1 (0,5) ; P99 6,56 ; grain 2,11 (1,5) ;
        grainFige 1,68 (1,5) ; lignesH 0,64 ; sautes 0,0838

## Reste

1. Playwright (journal dans .nzd/), 2. mesure après : --lot=cause-13 --serie=apres --garder, 3. lot e2e du banc avant
(copie de référence, --sortie=.nzd/causes/cause-13/e2e-avant) et après (--sortie=.nzd/causes/cause-13/e2e), 4. coût
(--sortie=.nzd/causes/cause-13/cout), 5. npm run check > .nzd/check-cause-13.log, 6. §5 du dossier (n'indexer que ma
ligne : le fichier porte aussi les modifications non commitées de l'orchestrateur), 7. sh tools/version.sh, commit
(message dans .nzd/commit-msg-cause-13.txt).

## Journal

- 09:41 : Playwright nuages-rendu + stabilite (chromium, RTX) : 15 passed, 3,1 min, .nzd/e2e-cause-13.log. Références
  d'images inchangées (pas de --update-snapshots).
- 09:44 : mesure « après » faite et gardée (docs/captures/…/cause-13/apres/, 5 scénarios, 0 échec). Avant -> après :
    002 : scintMouv 1,07 -> 0,071 ; P99 7,43 -> 0,256 ; scintFixe 0,991 -> 0,069 ; P99 6,27 -> 0,356 ; sautes 1,87 -> 0,028 ;
          sautesNombre 7 -> 0 ; trainees 8,72 -> 5,73 (reste > 1) ; grain 0,991 -> 1,11 ; grainFige 0,80 -> 1,08
    001 : scintMouv 1,62 -> 0,13 ; P99 5,86 -> 0,305 ; scintFixe 1,11 -> 0,075 ; P99 4,8 -> 0,277 ; sautes 3,53 -> 0,036 ;
          sautesNombre 21 -> 0 ; MAIS trainees 2,68 -> 10,6 ; traineesImages 0 -> 10 (6) ; grain 1,63 -> 1,86 ; grainFige 1,38 -> 1,83 (1,5)
    003 : scintMouv 0,438 -> 0,060 ; P99 2,88 -> 0,244 ; scintFixe 0,475 -> 0,060 ; P99 3,48 -> 0,269 ; MAIS trainees 0 -> 3,83 ;
          lignesH 0,245 -> 0,691 ; grain 1,04 -> 1,18
    005 (iPhone) : scintMouv 0,826 -> 0,169 ; P99 4,58 -> 0,82 ; scintFixe 1,1 -> 0,192 ; P99 6,56 -> 0,992 ; lignesH 0,64 -> 0 ;
          MAIS grain 2,11 -> 2,97 ; grainFige 1,68 -> 2,92
    004 : rien à voir (pas de nuage), inchangé.
  À VÉRIFIER : traînées et grain en hausse = état normal du moteur d'origine près de l'origine (historique qui
  marche enfin : causes 1, 2, 5) ? Comparer aux scénarios voisins Campagne de la série avant et au lot e2e avant/après.
- 09:50 : lot e2e du banc (Campagne) joué sur la copie de référence (.nzd/causes/cause-13/e2e-avant) et sur la copie
  corrigée (.nzd/causes/cause-13/e2e) : mêmes valeurs à quelques centièmes près sur les 4 scénarios RTX (ex. e2e-002 :
  scintFixe 0,0646 -> 0,0639, grain 0,974 -> 0,971, sautes 0,090 -> 0,095, trainees 7,97 -> 7,46) ; écarts au-delà du
  plancher : e2e-005 (coucher) scintFixe 0,136 -> 0,094, P99 0,859 -> 0,584, grain 2,00 -> 2,12 ; e2e-003 (iPhone F-15
  rapide) scintFixe 0,26 -> 0,224, grain 3,92 -> 4,5, grainFige 3,89 -> 4,44, trainees 5,1 -> 6,04. Même signe qu'en
  Provence, en plus petit (erreur du rayon proportionnelle à la distance à l'origine : 2 px à 2 km).
  Campagne, moteur d'origine : trainees 5 à 17, grain 1 à 2 : les traînées et le grain « en hausse » en Provence après
  correction sont l'état normal du moteur quand l'historique marche (causes 2, 5, 1), plus masqué par le tremblement.
  Images avant / après de cause13-001 regardées : mêmes nuages, flous et baveux avant, nets après.
- RESTE : coût, check (journal), §5, version, commit.
- 09:55 : coût (.nzd/causes/cause-13/cout/cout.json, 2 tours) : gpuNuages B / A = 0,997 (RTX : 2,13 -> 2,13 ms, bruit
  0,3 %) et 1,000 (Intel : 18,84 -> 18,83 ms, bruit 0,1 %) ; marche 0,997 et 1,000.
- ATTENTION : un autre que moi modifie en ce moment tools/nuages/{banc,metriques,pilote}.mjs et tests/nuages-*.test.js
  dans cette copie (non commités à 09:50 ; bascule de vue des scénarios « changement », ancres de repli : sans effet
  sur le lot cause-13) : ne pas les indexer.
- 10:05 : npm run check vert (646 tests, .nzd/check-cause-13.log ; attention : ESLint lit .nzd/, un .mjs posé là fait
  échouer le lint : script d'essai renommé .nzd/lire-c13.txt). Ligne du §5 écrite. sh tools/version.sh : Version 0.600.
  COMMIT FAIT : fe99e17 « fix(scenery): nuages volumiques calculés relativement à la caméra (cause 13, précision) »
  (message : .nzd/commit-msg-cause-13.txt). Les fichiers du banc modifiés par un autre (tools/nuages/banc.mjs,
  metriques.mjs, pilote.mjs, tests/nuages-banc.test.js, tests/nuages-metriques.test.js) sont restés hors du commit.
- CAUSE 13 TERMINÉE. Rien à reprendre.
