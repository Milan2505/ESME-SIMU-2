# Inventaire du ménage du dépôt (US-035, 19/12/2026)

- **Lu sur** : main `06d6740` (v0.980), copie `ESME-SIMU-2-chantiers/US-035-menage` ; copies, branches, `sorties/` et
  `.git` commun relevés le 19/12/2026 entre 12:10 et 12:30.
- **Au relevé, rien n'avait été supprimé, déplacé ni modifié** hors de la branche `chantier/US-035-menage` : aucune branche, copie,
  étiquette ni objet git touché ; aucun navigateur, aucun test de bout en bout.
- **Demandes fusionnées ici** : US-035 (inventaire du code mort, 11/12) et la demande de l'analyste du 16/12/2026
  (17:51, « ménage complet du dépôt », relais `sorties/relais/session-unique.md`), dont la liste à couvrir reprend le
  plan du workflow « menage-inventaire-et-recits » (fichiers suivis, branches et copies, sorties de tests, historique).
- **Déjà fait ailleurs, repris sans le refaire** : `sorties/code-mort/inventaire.md` (code mort au 11/12, `0fb8c6c`),
  `docs/historique-git.md` (stratégie validée : clone partiel tout de suite, réécriture ciblée plus tard, pas de LFS),
  US-143 (14 vieilles branches supprimées ou archivées le 16/12), US-017 (copies `verif-*`), US-004.6 (historique).
- **Décisions de Milan du 19/12/2026** : plan validé, exécuté le jour même (section suivante). Les tableaux plus bas
  restent l'état relevé avant l'exécution, avec les chiffres d'origine ; les corrections du contre-examen sont dans
  « Exécution du 19/12/2026 ».

## Exécution du 19/12/2026

Faite entre 12:45 et 13:10, toutes les commandes git depuis la copie `fusion` (HEAD = main `06d6740`). Relais de
reprise et journaux : `sorties/relais/menage-2026-12-19.md`, `-copies.log`, `-branches.log`. Aucun navigateur, aucun
`git push`, `merge`, `gc`, `prune` ni `fetch --prune`.

**Contre-examen indépendant** (3 vérificateurs, en lecture seule, avant l'exécution). Corrections retenues :

- Ligne 5 : **10 copies** avec un `mesures/` à ranger (pas 11 : celui de `fusion` reste en place), **46,1 Mo**
  (46 120 128 octets, pas 52 Mo) ; `prechauffage-voix/mesures` a 6 sous-dossiers de plus que listés (`complet-3-` et
  `complet-4-interrompu`, `sauve`, `sauve2`, `sous-verrou-ville-mer`, `tout-sous-verrou`) : rangé en entier.
- Relevés hors `mesures/` que l'inventaire ne voyait pas : `v590-mesure/test-results/mesure-f15-cabine/` (20 fichiers,
  cités par `docs/images-premier-vol.md:27`), `chargement-robuste.json` de `lot-08-poids` et `opt-lot02` (seuls relevés
  de test:chargement des lots 2 et 8).
- Ligne 7 : il ne manquait pas qu'un fichier de test : le commit `c93df02` entier (correction rejetée du 11/12, avec le
  banc `tools/mesure-resolution-ipad.*`) n'était porté par aucune référence ni aucun reflog.
- Ligne 13 : 4 têtes distantes n'étaient tenues que par `refs/remotes` (perdues au premier `fetch --prune`).
- Lignes 16 et 17 : deux fichiers sont cités par `docs/backlog.md:530-535` : `sorties/volets-checkfull-2.log` et
  `ESME-SIMU-2-chantiers/check-full-f15.log` ; gardés sur place.
- Ligne 18 **réfutée** : `US-149-acoups-chargement/test-results/mesure-chargement-ipad/` contient des relevés cités par
  la recherche d'US-149 et une **jonction** (`copies/618627f/node_modules` → `US-149/node_modules`) ; ne jamais vider
  `test-results/` d'une copie par une suppression récursive. Règle de `npm run menage` : épargner `test-results/mesure-*/`
  et retirer les jonctions d'abord.
- `docs/hangar-enquete.md` l. 371-376 : 6 citations de code en chemins absolus dans la copie `hangar`, en plus des
  l. 255 et 377.
- § 4.1 : total publié (185 542 octets) juste, explication fausse : tous les `.m4a`/`.ogg` morts, `cessna.glb`, les `.glb`
  des maisons, `light-square-cross` et `kenney_city_colormap.png` sont publiés. § 4.2 : `soundUrls`, `SOUND_FORMATS` et
  `sceneTargetSamples` sont **vivants** (imports dynamiques des tests) : à retirer de la liste du code mort.
- Reflogs des branches supprimées : versions d'avant rebase, sujets tous dans main ; rien d'utile perdu. 13 références
  `refs/agents/*/checkpoints/turn/0` dans le `.git` commun : à examiner avant toute suppression (non touchées).
- Perte déjà subie (16/12) : `sorties/relais/chantier-diagnostic-2026-12-11.md:64-65` cite des notes d'enquête de
  copies retirées ce jour-là, introuvables.

**Fait :**

1. **Relevés mis à l'abri** dans `sorties/mesures/<copie>/` (`mesures/<x>` → `<copie>/<x>`, comme `US-131-rebonds` ;
   autres relevés à leur chemin dans la copie), nombre de fichiers et octets comparés un à un : hangar 32 fichiers,
   prechauffage-voix 83, lot-14-r44, diagnostic-2026-12-10, opt-lot10, diagnostic-2026-12-11, gel-qualite-vol,
   US-040-badin-r44 24 chacune, f15-telephone 4, verif2-2026-12-11-1 4 ; `v590-mesure/test-results/mesure-f15-cabine/`
   20 ; les 2 `chargement-robuste.json` ; les 4 `journal-lecon-*.txt` d'`US-154-pale-reculante` ; le test non suivi de
   `verif-2026-12-11-2` (= `c93df02`) et son `.last-run.json` ; le patch `esmeDebug` de `reference`. Chemins corrigés
   dans `docs/hangar-enquete.md` (l. 9-11, 255, 371-377 : code cité en `3e4f187:<chemin>`) et
   `docs/images-premier-vol.md` (l. 27, 81).
2. **Étiquettes locales** : `archive/diagnostic-2026-12-11-2` (`c93df02`), `archive/prechauffage-avant-regroupement`
   (`8066ea9`), `archive/f15-telephone` (`943986d`), `archive/outillage-rapide` (`f811053`), `archive/lot-12-checklist`
   (`5c3e088`), `archive/sauvegarde-f15-telephone-2026-12-06-soir` (`a957a72`, contient la tête de `-2026-12-06`).
   Bundle `sorties/sauvegardes/archive-2026-12-19.bundle` (202 598 200 octets, SHA-256 `fbd8be49…2753b03a`) : les 9
   étiquettes `archive/*` et `milan/consignes`, `git bundle verify` OK.
3. **Copies** : 17 jonctions `node_modules` retirées par `rmdir` (lot-12-checklist et f15-telephone d'abord ;
   `fusion/node_modules` : 122 entrées avant et après) ; aucune autre jonction dans les 82 copies ni dans leurs 62
   `node_modules` réels. **82 copies supprimées** (§ 1.2, 1.3, 1.5, 1.6, 1.7 et `etiquette-programme`), chacune revérifiée à l'instant : tête dans main (ou `git cherry` sans « + »), état
   propre (écarts connus des `verif-*` et de `reference` vérifiés identiques à main ou mis à l'abri), ignorés abrités,
   aucun lien, aucun stash. Aucun refus, aucun reste. **Branches** : 95 supprimées par `git branch -d`, 6 par `-D`
   (`opt-lot12`, `priorites`, `regles-verrou`, `v590-mesure`, `v590-pas`, `sauvegarde/prechauffage-avant-regroupement`
   après son étiquette). Restent 11 copies et 9 branches locales (main, `milan/consignes`, US-035, 149, 153, 155, 157,
   `nuages-vs2`, `nuages-zero-defaut`).
4. **Zip** `sorties/sauvegardes/sorties-anciennes-2026-11.zip` (312 483 912 octets) : 1 069 fichiers, 318 663 775
   octets (92 éléments de `sorties/` de la ligne 16, hors `volets-checkfull-2.log`, brouillon `methode/` compris ;
   `outils/` 665 fichiers ; 24 fichiers épars des chantiers hors `check-full-f15.log` ; 6 du dossier parent), relu et
   comparé fichier par fichier (taille et SHA-256). Liste : `sorties-anciennes-2026-11.liste.txt`. **Rien n'est
   supprimé** : Milan confirme d'abord la copie sur son Drive.
5. **Planches** `horizon_*.png` et `Maquette.png` : `git mv` vers `docs/maquettes/` (dessinées par Milan, `db07738`) ;
   `EXCLUDED_FILES` de `tools/publication.mjs` allégé (docs/ n'est pas publié ; toujours 1 185 fichiers publiés).
6. **Captures de `nuages-vs2`** : décision « hors de main » (carte US-016 et US-016.16 du backlog) ; leurs 540 objets
   sont tous dans les étiquettes `archive/nuages-*`. Branche non touchée.

**Gain mesuré** : 33,36 Go libres de plus sur C: (`df`, avant et après les suppressions, zip de 0,31 Go écrit entre
les deux), soit ≈ 33,7 Go rendus par les copies (31,4 Gio).

**Reste :**

- Milan : confirmer le zip sur le Drive, puis supprimer les fichiers zippés (liste ci-dessus) ; supprimer sur GitHub les
  16 branches distantes (§ 2.2) et, s'il le veut, y pousser les 9 étiquettes `archive/*` ; `git gc` et verrous
  `stale-maintenance*` de `.git` ; copier `archive-2026-12-19.bundle` sur le Drive.
- Non fait (hors du plan du 19/12) : `optimisation-notes/` (ligne 17, « ranger »), jonctions des `node_modules` des
  copies gardées (ligne 19), `docs/captures/claude-chat-30-11/` et `docs/etat-des-lieux-nuages-2026-11-30.md` (§ 4.3).
- Code mort (lignes 20 et 21) : dernier chantier, avec les corrections du contre-examen ci-dessus.

## Tableau court pour Milan

| # | Groupe | Taille | Proposition | Raison |
|---|---|---|---|---|
| 1 | Copies actives : `fusion` (main), US-149, US-153, US-155, US-157, US-035 | 2,8 Go | garder | chantiers ouverts ou dans le train |
| 2 | Nuages : copies `nuages-vs2`, `nuages-zero-defaut` (+ `.nzd` 6,2 Go), `nzd-reference`, `nzd-cible-b882a1d` | 7,0 Go | garder | mesures de vs2 (règle) |
| 3 | Copies des récits fusionnés US-001, 109, 148, 150, 151, 152, 154 | 2,8 Go | supprimer | branches dans main ; leurs relevés sont des captures de check:full, régénérables |
| 4 | 63 autres copies dont la branche est dans main | 26,4 Go | supprimer, après le n° 5 | tout leur code est dans main (`merge-base --is-ancestor`) |
| 5 | Dossiers `mesures/` de 11 copies (test:images, hangar, préchauffage) | 52 Mo | ranger dans `sorties/mesures/<copie>/` | relevés cités par `docs/hangar-enquete.md` et `docs/images-premier-vol.md` |
| 6 | 4 copies sur branches non fusionnées au contenu déjà dans main (`priorites`, `regles-verrou`, `v590-mesure`, `v590-pas`) | 0,9 Go | supprimer (copie et branche) | `git cherry main` : tous leurs patchs sont dans main |
| 7 | 3 copies `verif-*` (US-017) | 0,6 Go | supprimer, après copie d'un fichier | seul `tests/resolution-prereglage-auto.test.js` (enquête rejetée `c93df02`) manque à main |
| 8 | 4 copies détachées du 30/11 (`nuages-832`, `nuages-avant`, `ref-480`, `reference`) | 0,7 Go | supprimer (patch de `reference` gardé) | commits dans main, citées nulle part |
| 9 | Copie `etiquette-programme` | 0,2 Go | à décider | branche dans main, rien en propre ; gardée naguère « pour US-128/US-130 » |
| 10 | 95 branches locales fusionnées (71 avec copie, 24 sans) | 0 | supprimer (`git branch -d`) | contenues dans main |
| 11 | Branches locales non fusionnées : `sauvegarde/prechauffage-avant-regroupement`, `opt-lot12` | 0,1 Mo | archiver la 1re en étiquette, supprimer la 2e | 8 patchs d'essai propres à la 1re ; `opt-lot12` déjà dans main |
| 12 | Branche `milan/consignes` (tête de l'ancienne copie) | 0 | garder | consignes de Milan, hors de main |
| 13 | 16 branches distantes (7 fusionnées ; 9 non fusionnées : contenu dans main ou une étiquette, ou « travail en cours » et sauvegardes du 06/12) | 0 en local | supprimer sur GitHub (Milan) ; étiquettes d'abord pour les 5 qui ont des patchs propres | poussée interdite à Claude |
| 14 | Étiquettes `archive/*` (3) | 37 Mo propres | garder | sauvées dans `sorties/sauvegardes/archive-nuages-2026-12-16.bundle` |
| 15 | `sorties/` en usage (train, relais, sauvegardes, cloudflare, code-mort, mesures, relevés cités) | 0,25 Go | garder | cités par CLAUDE.md, le backlog, les docs |
| 16 | `sorties/` : 78 captures, logs et essais du 29-30/11 | 0,26 Go | archiver (zip sur le Drive) puis supprimer | jamais cités ; chantiers fusionnés ; séries retenues dans `docs/captures/` |
| 17 | Fichiers épars du dossier des chantiers (`outils/` du 01/12, logs du 03-06/12, `optimisation-notes/`) | 52 Mo | ranger (`optimisation-notes`) ; archiver le reste | seul `optimisation-notes/synthese.md` est cité (backlog) |
| 18 | `test-results/` et `playwright-report/` des copies gardées | 1,1 Go | supprimer à la fusion du récit | régénérables (US-155 seul : 0,9 Go) |
| 19 | `node_modules` réels des copies gardées | 1,0 Go | à décider : jonction vers `fusion/node_modules` | 155 Mo par copie ; les nuages ont peut-être besoin de leurs propres versions |
| 20 | Assets morts sur main (22 fichiers) | 0,49 Mo (0,19 publiés) | supprimer (chantier code mort) | inventaire du 11/12 revérifié ; lot 8 a ajouté 7 copies compressées mortes |
| 21 | Code mort JS, CSS, outillage (inventaire du 11/12 + 12 exports nouveaux) | — | supprimer en dernier chantier | rien de retiré depuis le 11/12 |
| 22 | Images de travail à la racine (`horizon_*.png`, `Maquette.png`) | 0,31 Mo | à décider : `docs/` ou supprimer | plus publiées depuis le lot 8 ; lues par aucun fichier |
| 23 | Sources suivies non publiées (sons d'origine, `cabin.blend`, sources d'aérodromes, WAV du troll) | 62 Mo | garder | sources de `tools/sons.mjs` et des GLB |
| 24 | Historique git : paquets 196 Mo + 41 Mo d'objets en vrac | 0,24 Go | garder ; ne pas verser les 540 captures de `nuages-vs2` dans main | +35 Mo d'historique sinon ; réécriture = US-004.6 |
| 25 | Ancienne copie `ESME-SIMU-2` (tête détachée `eda032b`) | 0,18 Go + `.git` | garder | elle porte le `.git` commun de toutes les copies |

**Total récupérable** (disque du poste) :

| Proposition | Lignes | Taille |
|---|---|---|
| Supprimer | 3, 4, 6, 7, 8, 10, 18, 20 (et 11 pour `opt-lot12`) | **≈ 32,5 Go** (dont 7,3 Go de `node_modules` en double et 10,5 Go de sorties de Playwright) |
| Archiver puis supprimer | 11 (étiquette), 16, 17 (hors `optimisation-notes`) | **≈ 0,31 Go** |
| Ranger | 5, 17 (`optimisation-notes`) | ≈ 53 Mo déplacés, rien de gagné |
| À décider | 9, 19, 22 | jusqu'à 1,2 Go de plus |
| Garder | 1, 2, 12 à 15, 23 à 25 | ≈ 10 Go de copies + 0,25 Go de `sorties/` + 0,27 Go de `.git` |

Le poids du **site publié** ne change presque pas (122,2 Mo publiés ; 0,19 Mo d'assets morts) : le lot 8 a déjà sorti
les sources, sons d'origine, docs et tests de la publication (`tools/publication.mjs`).

---

## 1. Copies de travail (git worktree)

Commandes : `node tools/menage/refs.mjs <sortie>` (`git worktree list --porcelain` : 93 copies, aucune
« prunable » ; `git merge-base --is-ancestor <branche ou tête> main` ; `git -C <copie> status --porcelain --ignored`) ;
tailles par `du -sk` (voir « Méthode ») ; cibles des jonctions par `Get-Item node_modules` (PowerShell). Tailles en Mo
(1 Mo = 1 048 576 octets), node_modules réels compris.

Aucune copie n'a de modification suivie non commitée, sauf `reference` (1 ligne de `simulator.js`, `esmeDebug`) et
`verif-2026-12-11-1` (diff de `tests/e2e/entree-carte.spec.js`, **identique** au fichier de main : rien à garder).

### 1.1 À garder

| Copie | Branche | Dans main | Taille | Contenu ignoré notable | Raison |
|---|---|---|---|---|---|
| `fusion` | main | — | 355 | `mesures/images-vol` 4 Mo | main extraite, train, `npm run fusion` |
| `US-035-menage` | chantier/US-035-menage | (ce document) | 194 | jonction → fusion | ce chantier |
| `US-149-acoups-chargement` | chantier/US-149-acoups-chargement | non (2) | 537 | test-results 187 Mo | P1 ouvert (pistes 1 et 2) |
| `US-153-pales-poutre` | chantier/US-153-pales-poutre | non (1) | 350 | — | P1 ouvert (code lancé le 19/12) |
| `US-155-cadence-basse` | chantier/US-155-cadence-basse | non (9) | 1 228 | test-results 886 Mo | dans le train (check:full du 19/12 12:07) |
| `US-157-sonde-asynchrone` | chantier/US-157-sonde-asynchrone | non (9) | 195 | jonction → fusion | P1 ouvert |
| `nuages-vs2` | chantier/nuages-vs2 | non (17) | 387 | — | US-016, chantier vivant |
| `nuages-zero-defaut` | chantier/nuages-zero-defaut | non (24, étiquette `archive/`) | 6 232 | `.nzd/` 6,2 Go (relevés bruts) | gardée jusqu'à la fin de vs2 (US-143, règle) |
| `nzd-reference` | détachée `d40d305` | oui | 258 | test-results 4 Mo | référence du banc des nuages (règle) |
| `nzd-cible-b882a1d` | détachée `b882a1d` | non (étiquette) | 291 | — | cible du banc des nuages (règle) |

### 1.2 Copies des récits fusionnés (connues comme à supprimer)

US-001-archive, US-109-note-sprint, US-148-decrochage-ailerons, US-150-autorotation-taux, US-151-vh-hoge,
US-152-regulateur-altitude, US-154-pale-reculante : 7 copies, **2 898 Mo** (node_modules réels 1 088, test-results 257,
playwright-report 192). Branches dans main (`merge-base --is-ancestor` : oui). Leurs « relevés » : `test-results/`
identique dans les 7 (67 PNG de tests visuels, 4 journaux `journal-lecon-*.txt` des leçons, `.last-run.json` «
passed ») et `playwright-report/` : sorties du dernier check:full, dont le résultat fait foi dans
`.git/esme-verifications/<commit>.json` (89 relevés, 148 Ko). Aucun n'est cité par un document. **Proposition** :
supprimer ; si Milan veut garder une trace, copier les 4 journaux des leçons d'une seule copie (quelques Ko) dans
`sorties/mesures/US-15x/` avant.

### 1.3 Autres copies dont la branche est dans main (63)

Toutes : branche (ou tête détachée) contenue dans main, aucune modification suivie, aucun fichier non suivi.
Total **27 001 Mo** dont node_modules réels 6 155 Mo, test-results 4 666 Mo, playwright-report 4 471 Mo, `mesures/`
45 Mo. Les plus lourdes : `lot-14-r44` 2 332 (test-results et rapport 1,98 Go : traces .zip d'échecs du 13/12),
`US-040-badin-r44` 2 063, `gel-qualite-vol` 1 755, `diagnostic-2026-12-11` 1 737.

Copies (branche entre parenthèses si le nom diffère) : US-007-ci, US-008-chantiers, US-009-fumee, US-010-pas-manques,
US-040-badin-r44, US-135-gel-grave, alarmes-hud, amorceur2 (amorceur), backlog-instables, backlog-recits-1512,
backlog-statuts-1612, backlog-suite, bugs, bugs-3, bugs-suite, ci-annotations, ci-historique, ci-linux, ciel-stabilite,
config-claude, diag-nuit (diagnostic-nuit), diagnostic (diagnostic-continu), diagnostic-2026-12-04, -05, -06, -10, -11,
f15-nan-iphone, f15-telephone, gel-qualite-vol, hangar, hud-f15, journal-panneau, lot-08-poids, lot-11-pannes,
lot-12-checklist, lot-14-r44, lot-15-nuit, lot-16-cameras, lot9, meteo-multi, methode, multi-fluide
(multijoueur-fluide), multi-tampon (peripheriques-suite), net-gzip, net-hors-ligne, opt-lot02 (opt-lot02-r), opt-lot06,
opt-lot10 (opt-lot10-r), opt-lot12 (opt-lot12-r), outillage-rapide, panneau-p, parcours (parcours-nuit),
prechauffage-voix, rapport-v767-recits, rapports-issues, train-detection, turnstile-diagnostic, us142-occurrence, v590,
verrou (verrou-fusion), verrou-gpu-tous, volets-f15.

**Proposition** : supprimer, après le rangement des `mesures/` (§ 1.4). Ordre imposé par les jonctions (§ 1.8).

### 1.4 Dossiers `mesures/` (ignorés par git) à ranger avant suppression

| Copie | Taille | Contenu | Cité par |
|---|---|---|---|
| hangar | 12,0 Mo | `hangar/*.json`, `images-vol/` | `docs/hangar-enquete.md:9-11` |
| prechauffage-voix | 8,3 Mo | `complet-1` à `-4`, `diag`, `images-vol`, `logs` | `docs/images-premier-vol.md:81` |
| lot-14-r44 | 4,9 Mo | `images-vol` | — |
| diagnostic-2026-12-10 | 4,1 Mo | `images-vol` | `docs/hangar-enquete.md:255, 377` |
| opt-lot10, diagnostic-2026-12-11, gel-qualite-vol, US-040-badin-r44 | 4,0 Mo chacune | `images-vol` | backlog (relevés du 15/12 de gel-qualite-vol) |
| verif2-2026-12-11-1 | 65 Ko | `ref-chromium-*.log` | — |
| f15-telephone | 48 Ko | `images-vol` | — |

**Proposition** : ranger dans `sorties/mesures/<copie>/` (52 Mo), puis corriger les deux chemins absolus de
`docs/hangar-enquete.md` (l. 255 et 377) dans le même commit.

### 1.5 Copies sur des branches non fusionnées, contenu déjà dans main

| Copie | Branche | Commits hors main | `git cherry main` | Taille | Proposition |
|---|---|---|---|---|---|
| priorites | chantier/priorites `9246dfc` | 1 | `-` (patch dans main) | 193 | supprimer copie et branche (`-D`) |
| regles-verrou | chantier/regles-verrou `119fa64` | 1 | `-` | 254 | idem |
| v590-mesure | chantier/v590-mesure `6d860f2` | 3 | `-` × 3 | 255 | idem |
| v590-pas | chantier/v590-pas `0b4ab40` | 1 | `-` | 254 | idem |

### 1.6 Copies de vérification `verif-*` (récit US-017)

| Copie | Tête | Dans main | Taille | Fichier propre | Proposition |
|---|---|---|---|---|---|
| verif-2026-12-11-1 | `28af4d6` | non, mais `git cherry` `-` | 240 | diff de `entree-carte.spec.js` = main (`cmp`) | supprimer |
| verif-2026-12-11-2 | `0fb8c6c` | oui | 197 | `tests/resolution-prereglage-auto.test.js` (158 lignes) **absent de main** | copier le fichier dans `sorties/archives/verif-2026-12-11-2/`, puis supprimer |
| verif2-2026-12-11-1 | `618627f` | oui | 201 | `tests/e2e/entree-carte.spec.js` identique à main | supprimer (après § 1.4) |

Leurs jonctions `node_modules` pointent vers `diagnostic-2026-12-11-1` et `-2`, copies déjà retirées (US-143) :
jonctions mortes, à retirer d'abord quand même.

### 1.7 Autres copies détachées

| Copie | Tête | Dans main | Taille | Cité | Proposition |
|---|---|---|---|---|---|
| nuages-832 | `832cf80` (30/11) | oui | 178 | non (`git grep`) | supprimer |
| nuages-avant | `8ba9881` (30/11) | oui | 171 | non | supprimer |
| ref-480 | `ee1e467` (30/11) | oui | 175 | non | supprimer |
| reference | `3186b04` (30/11) | oui | 169 | non | garder la ligne modifiée (`git diff > sorties/archives/reference-esmeDebug.patch`), puis supprimer |
| etiquette-programme | chantier/etiquette-programme `8c3b6e9` (= tête de lot-14-r44) | oui | 193 | non | **à décider** : rien en propre ; une nouvelle branche depuis main suffit pour US-128/US-130 |
| ESME-SIMU-2 (ancienne copie principale) | détachée `eda032b` (= `milan/consignes`) | non (1) | 180 + `.git` 273 | CLAUDE.md, mémoire | **garder** : elle porte le `.git` commun de toutes les copies ; son `.claude/settings.json` sert à la session qui la prend pour dossier de travail ; `node_modules` vide |

### 1.8 Jonctions `node_modules` : ordre de suppression

Une jonction suivie par une suppression récursive viderait la cible (risque « copie effacée » du registre des
risques). Cibles relevées :

- vers `ESME-SIMU-2/node_modules` (vide) : amorceur2, bugs, bugs-3, bugs-suite, ciel-stabilite, diagnostic, meteo-multi,
  multi-tampon, nuages-832, nuages-avant, ref-480, reference ;
- vers `fusion/node_modules` : lot-12-checklist, US-035-menage, US-157-sonde-asynchrone ;
- vers `prechauffage-voix/node_modules` : f15-telephone (donc retirer la jonction de f15-telephone **avant** de
  supprimer prechauffage-voix) ;
- vers des copies disparues : les trois `verif-*`.

Procédure (US-017, US-143) : `rmdir <copie>\node_modules` (retire la jonction seule), puis `git worktree remove`, jamais
`rm -rf`.

### 1.9 `node_modules` en double

70 copies ont un `node_modules` réel (75 ou 155 Mo) : 8,3 Go en tout. Après le ménage, il en resterait 1,0 Go dans les
copies gardées. US-035-menage et US-157 montrent qu'une jonction vers `fusion/node_modules` suffit pour `npm run check`.
**À décider** : faire de la jonction la règle des nouvelles copies (le train et `tools/chantiers.mjs` ne créent pas de
copie) ; ne pas toucher aux copies des nuages, qui ont pu figer leurs versions (75 Mo : arbre plus ancien).

---

## 2. Branches et étiquettes

Commande : `git for-each-ref refs/heads refs/remotes refs/tags`, puis pour chacune `git merge-base --is-ancestor <ref>
main`, `git rev-list --count main..<ref>` et `git cherry main <ref>` (« + » = patch absent de main). Relevé complet :
110 branches locales, 17 distantes (`origin/main` compris, hors `origin/HEAD`), 3 étiquettes. Aucune remise (`git stash list` vide), aucun
`refs/original`.

### 2.1 Branches locales

- **95 fusionnées** (hors main et les branches vivantes) : 71 avec une copie (§ 1.2 à 1.7), 24 sans copie :
  cabines-transparents, chargement-robuste, hud-armes, interpolation, multi-tampon, nuages, nuages-couverture,
  nuages-vitesse, opt-lot01, opt-lot02, opt-lot03, opt-lot04, opt-lot07, opt-lot08, opt-lot10, opt-lot11, opt-lot13a,
  pas-fixe-systemes, pc-utilisable, rendu-lisse, rendu-realiste, resolution-hysteresis, taa-nettete, tramage
  (`chantier/` devant chaque nom). **Proposition** : `git branch -d` (refuse d'elle-même une branche non fusionnée).
- **Non fusionnées** :

| Branche | Date | Hors main | Patchs absents (`cherry +`) | Copie | Proposition |
|---|---|---|---|---|---|
| chantier/US-149, US-153, US-155, US-157 | 19/12 | 2, 1, 9, 9 | idem | oui | garder (vivantes) |
| chantier/nuages-vs2 | 13/12 | 17 | 17 | oui | garder (US-016) |
| chantier/nuages-zero-defaut | 13/12 | 24 | 23 | oui | garder jusqu'à la fin de vs2, puis supprimer (étiquette `archive/nuages-zero-defaut` au même commit `f48a03a`) |
| chantier/priorites, regles-verrou, v590-mesure, v590-pas | 05-13/12 | 1 à 3 | 0 | oui | supprimer (§ 1.5) |
| chantier/opt-lot12 | 12/12 | 2 | 0 | non | supprimer (`-D`) |
| sauvegarde/prechauffage-avant-regroupement | 05/12 | 30 | 8 | non | archiver : étiquette `archive/prechauffage-avant-regroupement`, puis supprimer la branche ; 0,1 Mo propre |
| milan/consignes | 07/12 | 1 | 1 (`docs/consignes/01` à `03`, `.claude/settings.local.json.avant-2026-12-06`) | ancienne copie | garder (branche de Milan) |

### 2.2 Branches distantes (GitHub)

| Branche | Hors main | `cherry +` | Contenu ailleurs | Proposition |
|---|---|---|---|---|
| origin/chantier/bugs, bugs-3, bugs-suite, ciel-stabilite, nuages, nuages-couverture, rendu-realiste | 0 | 0 | main | supprimer sur GitHub |
| origin/chantier/lot-11-pannes, volets-f15 | 6, 1 | 0 | main (autres hachages) | supprimer |
| origin/chantier/US-152-regulateur-altitude | 3 | 1 (`0be3984`, même sujet que `4dc9588` de main) | main | supprimer |
| origin/chantier/nuages-zero-defaut `5a3836a` | 21 | 20 | contenue dans l'étiquette `archive/nuages-zero-defaut` | supprimer |
| origin/chantier/f15-telephone, outillage-rapide | 1, 4 | 1, 1 (« travail en cours, arrêt jusqu'à jeudi » du 06/12) | versions finales fusionnées | archiver en étiquette, puis supprimer |
| origin/chantier/lot-12-checklist | 4 | 3 (lot 12 écrit, check rouge, 06/12) | lot 12 fusionné depuis (`e6992cb`) | archiver en étiquette, puis supprimer |
| origin/sauvegarde/f15-telephone-2026-12-06, -soir | 4, 6 | 2, 3 | f15-telephone fusionnée le 10/12 | archiver en étiquette, puis supprimer |

`git push` est interdit à Claude (`.claude/settings.json`) : la suppression sur GitHub (`git push origin --delete …`)
et la poussée des étiquettes sont à faire par Milan, ou à autoriser une fois.

### 2.3 Étiquettes

`archive/nuages-zero-defaut` (`f48a03a`), `archive/nuages-variante-sans-c1` (`b882a1d`), `archive/nuages-hud-f15`
(`2d12572`) : 33 à 37 Mo d'objets propres chacune (`git rev-list --objects <tag> --not main`), presque tous partagés
avec `nuages-vs2` (35,5 Mo propres, mêmes captures). Sauvegardées dans
`sorties/sauvegardes/archive-nuages-2026-12-16.bundle` (192 Mo, `git bundle verify` OK le 16/12). **Garder.**

---

## 3. Sorties hors git

### 3.1 `sorties/` (512 Mo)

| Élément | Taille | Date | Cité par | Proposition |
|---|---|---|---|---|
| `chaine/` (train, `logs/` : 147 journaux) | 30 Mo | 19/12 | CLAUDE.md, `tools/train.mjs`, `docs/sprints/sprint-1.md`, backlog | garder (en usage) |
| `relais/` | 0,1 Mo | 19/12 | `docs/methode.md` | garder (règle) |
| `sauvegardes/archive-nuages-2026-12-16.bundle` | 192 Mo | 16/12 | `docs/sprints/sprint-1.md:115` | garder (copie sur le Drive de Milan) |
| `cloudflare/` | < 0,1 Mo | 15/12 | `relais/LISEZMOI.md:131` | garder ; peut contenir de quoi lire des secrets : jamais dans git |
| `code-mort/` | 1,7 Mo | 12/12 | backlog | garder jusqu'au chantier de suppression |
| `mesures/US-131-rebonds/` | 3,5 Mo | 16/12 | backlog (US-131) | garder |
| `hud-f15-2026-12-05/`, `hud-f15-2026-12-06/` | 14,8 Mo | 05-06/12 | `docs/archive/nuages/notes/` | garder |
| `diagnostic-2026-12-10/` | 2,1 Mo | 10/12 | `docs/diagnostics/2026-12-10.md:145` | garder |
| `check-full-diagnostic-2026-12-11.log` | 0,2 Mo | 11/12 | backlog | garder |
| `methode/methode-de-travail.md` | 12 Ko | 11/12 | non ; brouillon de `docs/methode.md` (102 lignes contre 129) | supprimer |
| `fusion-chantier3/`, `v590-etranger-2250/`, `flap-frozen.mjs`, `resout*.mjs`, `retire-etranger.mjs`, `volets-*` (scripts et logs) | 0,4 Mo | 05-06/12 | non | archiver avec la ligne suivante |
| 78 captures, logs et essais du 29-30/11 (`tau-*`, `cr-v250`, `bandes-avant`, `warp`, `taa`, `fix-*`, `cmp-*`, `perf-*`, `var*`, `dpr15*`, `calque-*`, `meteo1-2`, `lum`, `olive`, `prov`, `*.jpg`, `*check*.txt/log`, `VolumetricClouds.js`, `VC-nouveau.js`, `CloudMap.js`…) | 261 Mo | 29-30/11 | non (`git grep` des noms dans main) | archiver (zip vers le Drive) puis supprimer |

### 3.2 Dossier des chantiers, hors copies

| Élément | Taille | Date | Cité | Proposition |
|---|---|---|---|---|
| `optimisation-notes/` (synthèse et notes des lots 1 à 13a) | 0,7 Mo | 11/12 | backlog l. 35 | ranger dans `sorties/optimisation-notes/` (et corriger le chemin du backlog) |
| `outils/` (84 fichiers : `sonde-ciel/` 46 Mo, `res-nuit-*.json`, `*.fix.js`, scripts `.cjs`) | 50 Mo | 29/11-01/12 | non | archiver puis supprimer |
| `check-full-*.log` (9), `check-f15.log`, `check-pv.log`, `images-*.log` (4), `iphone-*.log` (4), `parcours-e2e.log`, `vol-lot9.log`, `base-charge.log`, `crlf.txt`, `bisect-nuages*` | 1,0 Mo | 29/11-06/12 | non | archiver puis supprimer |
| Dossier parent `IronCraft 25/` : `base-charge.log`, `robuste-*.log`, `chargement-robuste-50.json` | 52 Ko | 02/12 | non | archiver puis supprimer |
| `ESME-SIMU-2-sources/` (relief, OSM, LFMA, étoiles) | — | 29/11-10/12 | `docs/provence-sources.md` | garder (sources des données de la Provence) |

### 3.3 Sorties de Playwright dans les copies

`test-results/` 6,1 Go et `playwright-report/` 4,7 Go dans 93 copies, régénérés à chaque lancement. Dans les copies
supprimées, ils partent avec elles (comptés au § 1). Dans les copies gardées : 1,1 Go (US-155 0,9 Go, US-149 0,2 Go),
**à supprimer à la fusion du récit**. Règle possible pour `npm run menage` : sorties de plus de 14 jours.

### 3.4 `.git` commun (`ESME-SIMU-2/.git`, 273 Mo)

| Élément | Taille | Constat | Proposition |
|---|---|---|---|
| `objects/pack/` (4 paquets) | 196 Mo | `git count-objects -vH` | garder |
| Objets en vrac | 41 Mo (4 767) | dont 4,4 Mo inatteignables (`git fsck --unreachable` : 446 blobs, 308 commits, 851 arbres) | `git gc` le jour du ménage : gain estimé 10 à 40 Mo (non mesuré) |
| `worktrees/` (92 entrées) | 16 Mo | une par copie ; avertissement « garbage found: .git/worktrees/fusion/refs » | partent avec `git worktree remove` |
| `esme-verifications/` | 148 Ko (89 relevés) | verrou de fusion | garder |
| `stale-maintenance-lock-claude`, `stale-maintenance.lock-claude` | 0 o | verrous de maintenance renommés le 03/12 | supprimer (Milan : écriture dans `.git` interdite à Claude) |
| `logs/` (reflogs) | 0,6 Mo | `git reflog expire --dry-run --all` : rien | garder |

---

## 4. Fichiers suivis dans main

`node tools/publication.mjs` : 190,1 Mo suivis (1 855 fichiers), **122,2 Mo publiés** (1 185 fichiers). Non publiés :
sons d'origine (127 fichiers, 48 Mo, sources de `tools/sons.mjs`), `asset/blender/` 7,1 Mo, `docs/` 7,5 Mo (dont
`docs/captures/` 6,4 Mo), `asset/troll/what-is-love.wav` 5,2 Mo, `asset/airport/source/` 1,6 Mo, `tests/` 2,7 Mo,
`tools/` 0,6 Mo.

### 4.1 Assets morts (inventaire du 11/12 revérifié sur `06d6740`)

Les 15 fichiers « sûrs » du 11/12 sont toujours là et toujours lus par personne (`git grep -F <nom>` hors
`js/AssetHashes.js` : seulement LICENSE, commentaires « plus utilisés » de `StallWarning.js`, `F15Warnings.js` et
le `.mtl`/`.obj` morts eux-mêmes). Le lot 8 (fusionné) a ajouté leurs 7 copies compressées, mortes aussi :
`light-square-cross.obj.gz`, `cricket.m4a/.ogg`, `stall_voice.m4a/.ogg`, `betty-ows-overload.m4a/.ogg`.
**22 fichiers, 488 592 octets, dont 185 542 publiés** (les `.m4a`/`.ogg` de `betty-ows-overload`, publiés parce qu'un
son d'origine compressé l'est toujours). `.gitignore` n'ignore toujours pas `__pycache__/` ni `*.pyc`.

Changement depuis le 11/12 : `horizon_*.png` (4) et `Maquette.png` ne sont **plus publiés** (`EXCLUDED_FILES` de
`tools/publication.mjs`, « planches de dessin de l'horizon, lues par aucun fichier du site ») : ils passent de « à
vérifier » à « à décider » (ranger dans `docs/` ou supprimer, 312 868 octets).

### 4.2 Code mort (modules, membres, CSS, outillage)

Scripts du 11/12 relancés sur une copie (`sorties/code-mort/outils/`, copiés hors de `sorties/` pour ne rien y
écrire) :

- `analyse-js.mjs` : **206 modules, tous atteints** (195 le 11/12 ; 11 nouveaux : `AudioTarget`, `ContextLoss`,
  `HeliInstructorPilot`, `R44Limits`, `R44WeightBalance`, `R44WeightBalancePage`, `ReportRelay`, `SoundFormats`,
  `StaticMatrices`, `Turnstile`, `lessons/autorotation`). 143 exports jamais importés (135 le 11/12).
- **12 exports superflus nouveaux** (utilisés dans leur fichier, jamais importés) : `HELI_INSTRUCTOR`
  (HeliInstructorPilot.js:36), `VNE_HEAVY_LB`, `VNE_HEAVY_REDUCTION`, `VNE_ENGINE_OFF_REDUCTION` (R44Limits.js:37-39),
  `R44_IN`, `r44Items` (R44WeightBalance.js:185), `R44_CRUISE_GPH` (R44WeightBalancePage.js:229), `PUBLIC_HOST`,
  `QUEUE_DAYS` (ReportRelay.js:17, 21) ; à vérifier, car leur nom paraît dans un test : `soundUrls`, `SOUND_FORMATS`
  (AudioUnlock.js:117), `sceneTargetSamples` (Graphics.js:551).
- **Sortis de la liste** : `Net.versionedUrl` (lu par `tests/net.test.js` par l'espace de noms) ; `ReliefGrid`,
  `CoverGrid`, `ProvenceGround` (Provence.js).
- Sondage de 21 éléments « sûrs » du 11/12 (exports morts, CSS, `tabletApi`, `holdBrake`, `forgetRemote`,
  `resetExposure`, `getStallSpeed`, `longFrames`…) : **tous encore présents** ; rien n'a été supprimé depuis.
- `refs-outils.mjs` : les trois outils « à vérifier » du 11/12 (`mesure-menu-programmes.mjs`,
  `sonde-premiere-image.mjs`, `sonde-retour-menu.mjs`) n'ont toujours aucune référence ; `generate-troll-music.py`
  non plus (jugé vivant le 11/12 : cité par la doc, à revérifier).
- La colonne « chantier ouvert » du 11/12 est périmée : `lot-08-poids`, `lot-14-r44`, `optimisation`, `optimisation-2`,
  `diagnostic-2026-12-11` sont fusionnés ou supprimés. Chantiers ouverts aujourd'hui qui touchent des fichiers de
  l'inventaire : `nuages-vs2` (`js/Graphics.js`, `js/VolumetricClouds.js`, `tools/scintillement.mjs`, `.gitignore`,
  `eslint.config.js`) ; US-155/US-157 (`js/AnomalyMonitor.js` : `forgetRemote`, paramètre `id` de `remoteRate` ;
  `simulator.js` ; `js/sim/Diagnostic.js`).
- CSS et membres internes : scripts non relancés en entier (le sondage ne montre aucun changement) ; à relancer au
  début du chantier de suppression.

**Proposition** : inchangée, suppression en dernier chantier (ordre du § « Ordre de suppression » de
`sorties/code-mort/inventaire.md`), avec les 12 exports nouveaux au groupe 5.

### 4.3 Docs et captures suivies

| Élément | Taille | Cité par | Proposition |
|---|---|---|---|
| `docs/captures/avant`, `apres`, `avant-30-11`, `apres-30-11`, `nuages-anciens`, `nuages-nouveaux` | 6,1 Mo | `docs/captures/README.md`, `docs/rendu-realiste.md`, `docs/etat-des-lieux-nuages-2026-11-30.md` | garder (références visuelles du rendu) |
| `docs/captures/claude-chat-30-11/` (4 JPG) | 0,28 Mo | aucun fichier | à décider : citer dans le README ou supprimer |
| `docs/etat-des-lieux-nuages-2026-11-30.md` | 12 Ko | aucun fichier | ranger dans `docs/archive/nuages/` |
| Autres docs (`lot-11-*`, `lot-14-*`, `hangar-enquete`, `images-premier-vol`, `rendu-realiste`, `diagnostics/`, `recherches/`, `archive/`) | 1,0 Mo | 2 à 30 citations chacune | garder |

### 4.4 Gros fichiers suivis et publiés

Tous lus par le jeu (`git grep` des noms et des gabarits) : vidéos du menu 1080p et 720p (`MainMenu.js:157`), GLB
ordinateur et mobile, `KarTech.obj` (7,0 Mo, gardé publié pour Safari avant 16.4 à côté de son `.obj.gz` de 1,8 Mo :
décision du lot 8, `tools/obj-gz.mjs`). Rien à supprimer ; le poids est l'affaire d'US-004.5 (KTX2).

---

## 5. Historique git

Mesuré le 19/12 (`git count-objects -vH`, `git rev-list --objects --all | git cat-file --batch-check`), pendant le
check:full d'US-155 (aucune mesure en temps réel en cours) :

- Paquets 195,9 Mo (inchangé depuis le 11/12) + 41 Mo en vrac. Objets atteignables : 225 Mo sur disque.
- Atteignable depuis main : 186,6 Mo, dont 128,0 Mo pour l'arbre actuel ; **≈ 58 Mo ne vivent que dans l'historique
  de main** (57,4 Mo le 11/12 : `docs/captures/` anciennes 36,7 Mo, anciens fichiers du R44, `.blend1`, `vendor/`).
- Hors main : 38,5 Mo, presque tout dans les branches et étiquettes des nuages (captures `.webm` et `.jpg`).
- Plus gros objets : vidéos du menu (7,0 et 6,1 Mo), `what-is-love.wav` 5,2 Mo, `truman.glb` 4,1 Mo, sons d'ambiance
  WAV 3,7 et 3,4 Mo ; plus gros chemins hors main : `simulator.js` (396 versions, 4,1 Mo), ancien `truman.glb`,
  `cabin.blend` et `.blend1`, anciennes livrées du R44.

**Constat nouveau** : `chantier/nuages-vs2` ajoute **540 fichiers dans `docs/captures/nuages-zero-defaut/`**
(captures et vidéos du banc, ≈ 37 Mo). Fusionnée telle quelle, elle alourdirait l'historique de main d'environ 20 %
pour toujours. **Proposition** : avant la fusion de vs2 (US-016.16), retirer ces captures de la branche (elles restent
dans l'étiquette `archive/nuages-zero-defaut` et le bundle) et ne garder qu'un tableau et quelques images réduites.

Stratégie de `docs/historique-git.md` inchangée : clone partiel des nouveaux postes ; réécriture ciblée un jour où tout
est fusionné (US-004.6, poussée forcée par Milan) ; pas de LFS.

---

## Méthode et limites

- Scripts de relevé, en lecture seule, gardés pour `npm run menage` : `tools/menage/refs.mjs` (branches, étiquettes,
  copies), `tools/menage/historique.mjs` (poids de l'historique), `tools/menage/suivis.mjs` (fichiers suivis,
  publication, citations des docs et des captures). Scripts du code mort : `sorties/code-mort/outils/`
  (`analyse-js.mjs`, `refs-outils.mjs`), relancés sur une copie hors de `sorties/`.
- Tailles des copies (poste libre exigé, commande lourde) : pour chaque copie,
  `du -sk --exclude=node_modules --exclude=.git <copie>`, plus `du -sk <copie>/node_modules` s'il n'est pas une
  jonction, et `du -sk` de `test-results`, `playwright-report`, `mesures`, `.nzd`. Arrondies au Mo. Le total peut
  différer un peu de `du` sur le disque entier (fichiers partagés, NTFS).
- « Dans main » veut dire : la tête est un ancêtre de main. « Patch dans main » : `git cherry` le trouve sous un autre
  hachage. Un patch « + » peut tout de même être dans main sous une autre forme (rebase avec conflit, regroupement).
- Citations cherchées par `git grep -F <nom>` dans main seulement, pas dans les relais ni la mémoire des sessions.
- La copie `US-155-cadence-basse` et la chaîne évoluent pendant la journée : leur taille est celle de 12:15.
- Rien n'a été mesuré sur GitHub (pas de jeton) : les branches distantes sont celles du dernier `git fetch`.

## Suite proposée (après les décisions de Milan)

1. Ranger (§ 1.4, 3.2) et archiver (§ 2.1, 2.2, 3.1, 3.2) : rien ne se perd.
2. Supprimer les copies par lots, jonction d'abord, `git worktree remove` ; puis `git branch -d` des branches fusionnées.
3. Milan : branches distantes et étiquettes sur GitHub, verrous de `.git`, `git gc`.
4. Récit à écrire : `npm run menage` (liste d'abord, puis seulement ce qui est récupérable : branches dans main, copies
   fusionnées sans `mesures/`, sorties de plus de 14 jours), appuyé sur ce document.
5. Chantier du code mort en dernier (§ 4.1, 4.2).
