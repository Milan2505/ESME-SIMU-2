# Simulateur de vol ESME

Simulateur de vol dans le navigateur (three.js, modules ES, aucun outil de construction) : site 100 % statique publié
par GitHub Pages depuis la branche `main`. Trois appareils (Cessna 172P, F-15C Eagle, Robinson R44), trois cartes
(Campagne, Ville, Mer avec porte-avions), multijoueur sans serveur (relais MQTT publics). Code et commentaires en
français. Chantiers : backlog unique `docs/backlog.md` (récits US-xxx) ; l'ancienne feuille de route est archivée
(`docs/archive/feuille-de-route.md`, historique seulement).

## Vérifier son travail (obligatoire)

Outillage : Node.js LTS ; une fois : `npm install`, puis `npx playwright install chromium webkit` pour les tests de bout en bout
(WebKit : parcours iPhone, `tests/e2e/iphone.spec.js`).
Le site reste statique : `package.json` ne sert qu'aux vérifications, rien de `node_modules` n'est publié.

| Commande | Contenu | Durée |
|---|---|---|
| `npm run lint` | ESLint, règles recommandées (`eslint.config.js`) sur tout le code (cache dans `node_modules/.cache`) | ~1 s |
| `npm test` | tests Node (`tests/*.test.js`) : modèles de vol, atmosphère, moteur et hélice, comportements réglés en jeu (non-régression), ILS, VOR, vent, masse et centrage, import map, performances C172P, décrochage du modèle réaliste, pannes programmables et leçons | ~3 s |
| `npm run check` | lint + tests Node : **à lancer après chaque modification** | ~5 s |
| `npm run test:e2e` | Playwright (`tests/e2e/`, sauf l'initiation complète) : le vrai simulateur dans Chromium sans fenêtre, sur la carte graphique détectée (sinon WebGL logiciel SwiftShader ; `ESME_E2E_GPU=0` l'impose), sans réseau ; 3 simulateurs en parallèle au plus, à priorité basse, en temps accéléré ; les leçons du lot 6 jouées en entier ; projet `webkit-iphone` : parcours iPhone dans WebKit (profil iPhone 13, cartes Campagne et Provence), mémoire sous le budget iPhone à chaque étape | ~10 min (carte graphique), ~40 min (SwiftShader) |
| `npm run check:full` | check + test:e2e (`tools/check-full.mjs`), résultat enregistré pour le commit vérifié (verrou de fusion) | ~10 min (carte graphique), ~40 min (SwiftShader) |
| `npm run fusion -- <branche>` | fusion dans main (avance rapide) et push, seulement si le dernier check:full enregistré est vert et porte exactement sur ce commit (`tools/fusion.mjs`) | quelques s |
| `npm run chantiers` | tableau des chantiers ouverts (US-008, `tools/chantiers.mjs`) : branche, US, copie, dernier commit, avance et retard sur main, intégration continue (« inconnu » sans réponse de GitHub), dernier relevé check:full, fichiers touchés ; signale deux chantiers sur un même fichier et plus de 3 chantiers ouverts ; `--sans-ci` : sans réseau | ~15 s |
| `npm run train` | train de fusion (US-008, `tools/train.mjs`, remplace `chaine.sh`) : file `file.txt` hors du dépôt (`../ESME-SIMU-2-chantiers/sorties/chaine`, `ESME_TRAIN_DOSSIER`), par piles de 2 ou 3 branches (US-188) : rebase, `version.sh` et check par branche, puis un seul check:full et les tests en plus sur le commit du haut, puis `npm run fusion` ; pile rouge : reprise une par une, non comptée ; `groupes non` dans la file : une à la fois ; branche rouge sortie avec ses échecs ; plafond de 3 check:full rouges par récit (rapport) ; tests instables signalés ; chaque fusion notée hors du dépôt pour la note de sprint (US-109, `sprints/sprint-N-fusions.md`) ; `--une-fois`, `--etat`, `--remettre <US>`, `--reporter-sprint N` (voir `.claude/rules/tests.md`) | ~35 min par branche |
| `npm run test:chargement` | Playwright : chargement robuste, 50 parties chargées d'affilée à travers le réseau simulé du serveur de test (4G partagée 1,1 Mo/s, latence 60 ms, 1 % de réponses coupées, 0,5 % de 503 ; `ESME_NET_*`, `ESME_LOADS`), mise en ligne simulée au milieu, cache vide et plein (`?sw=1`) : aucun message d'erreur toléré ; relevé dans `test-results/chargement-robuste.json` ; quand lancer : modification de `Net.js`, `Loading.js`, `sw.js`, des chargeurs ou de `lib/` | ~40 min |
| `npm run test:anomalies` | Playwright : diagnostic en temps réel, aucune fausse alerte sur 10 min de vol en temps réel par carte (4) et par préréglage (5), Cessna en vol au KAP 140 (carte Mer : pilote de test) (`tests/e2e/anomalies-vol.spec.js`, `ESME_ANOMALIES_MINUTES`) ; quand lancer : modification de `AnomalyThresholds.js`, `AnomalyMonitor.js`, `OutputProbe.js` ou des branchements du diagnostic | ~75 min |
| `npm run test:images` | Playwright : première minute de vol sans image de plus de 100 ms, C172, F-15 et R44 sur les 4 cartes, profils ordinateur et iPhone (`tests/e2e/images-vol.spec.js`, `playwright.images.config.js`, un simulateur à la fois, en temps réel ; hors de test:e2e et de check:full) ; poste libre exigé (`tests/e2e/poste-libre.js` : attend la fin de tout autre banc, sinon mesure non valable) ; WebKit : durées non jugées (~10 i/s sous Windows), programmes au premier usage en vol jugés ; quand lancer : modification du préchauffage (`js/sim/WorldLoading.js`, `prepareForDisplay`, `Graphics.js`, `Overlay.js`, modèles et cabines, lumières de la scène) : le train de fusion le décide d'après cette liste (US-187, `MOTIFS_IMAGES` de `tools/train-decisions.mjs` ; `extras=images` le force) ; résumé : `node tools/images-vol-resume.mjs` | ~1,8 h (23/12/2026, partie WebKit ~54 min) |
| `npm run test:initiation` | Playwright : initiation complète sur le modèle réaliste, chaque étape validée par sa condition, carte Campagne (`tests/e2e/initiation.spec.js`) et carte Provence à LFMA (`tests/e2e/initiation-provence.spec.js`, tour de piste publié), même pilote de test `initiation-driver.js` ; quand lancer : voir les règles ci-dessous ; en temps accéléré ×8 | ~4 min |
| `npm run test:fumee` | Playwright : test de fumée du site en ligne (US-009) : menu principal affiché, version de `js/Version.js` du commit vérifié, aucun fichier principal en erreur (page, modules, css, `lib/`, cibles de l'import map), console sans erreur (`tests/e2e/fumee.spec.js`, `tests/e2e/fumee-commun.js`, `playwright.fumee.config.js`, verrou GPU ; hors de test:e2e et de check:full) ; adresse `ESME_FUMEE_URL` (en ligne par défaut ; `local` : serveur de test) ; lancé par GitHub Actions après chaque publication (`.github/workflows/fumee.yml`, attente bornée de la version : `tools/fumee-attente.mjs`) ; preuve sur site cassé dans test:e2e (`tests/e2e/fumee-site-casse.spec.js`) ; quand lancer : à la main après une mise en ligne, ou pour vérifier le site publié | ~1 min |

Règles :
- Quand lancer quoi (décision du 20/11/2026) : pendant le travail, seulement `npm run check` ; `npm run check:full` une
  seule fois, juste avant le commit ; `npm run test:initiation` seulement si la leçon ou le vol du Cessna ont changé
  (`js/Initiation.js`, `js/ATC.js`, `js/RigidBodyModel.js`, `js/FlightModel.js`, `js/data/C172pAero.js`, `js/Cessna172.js`,
  `js/Propulsion.js`, `js/Atmosphere.js`, `js/InputRamp.js`, `js/PlaneControls.js`), une seule fois avant le commit. Les
  tests de bout en bout tournent en parallèle et en temps accéléré (`window.__sim.setTimeScale`, mode test seulement : même
  physique, pas de 0,1 s au plus ; radio et moniteur muets et accélérés).
- Ne jamais annoncer une tâche finie sans `npm run check` vert, et dire quels tests couvrent la modification (tests
  existants qui l'exercent, ou tests ajoutés). Pas de test qui la couvre : le dire aussi.
- `npm run check:full` est obligatoire quand la modification touche au rendu (Graphics, shaders, modèles 3D, cabines),
  à l'interface (`index.html`, `css/`, menus, fenêtres, tactile), au chargement (`Loading.js`, écran de chargement,
  assets, import map) ou à `simulator.js`, et toujours en fin de lot.
- Toute modification du modèle de vol (`FlightModel.js`, `RigidBodyModel.js`, `data/C172pAero.js`, `InputRamp.js`, `HeliModel.js`, `Cessna172.js`, `F15.js`, `PlaneControls.js`,
  `Atmosphere.js`, `Propulsion.js`)
  doit garder les tests de performances verts (`tests/perf-c172.test.js`) ou les faire passer au vert. Ne jamais
  assouplir une tolérance ni changer une source : elles viennent du manuel de vol du 172P (POH édition 1985,
  D1251-13, relu sur scan ; mêmes performances que 1981) et de la fiche FAA TCDS 3A12 (rév. 69, p. 13-14), chaque
  valeur avec sa figure et sa page. `tests/flight-regression.test.js` (envol sans saut, arrondi,
  vent de travers, relâchement du manche : bornes mesurées sur le modèle d'avant le lot 1) doit rester vert aussi.
- Variante de référence : Cessna 172P (1981, Lycoming O-320-D2J de 160 ch, 2 400 lb) partout : modèle 3D, sons, moteur,
  masse et centrage (`WeightBalance.js`), performances. Ce qui n'a pas été relu dans une source primaire est marqué
  « non relu » dans le code.
- Aucun test en `todo` aujourd'hui. Un todo
  ne se pose que pour un récit du backlog (`docs/backlog.md`), jamais pour faire passer une vérification.
- Un test qui échoue à cause du banc d'essai (automatisme de test, tolérance numérique de l'intégration) se corrige dans
  `tests/helpers/` ; un test qui échoue parce que le simulateur est faux reste rouge.
- Mode test du simulateur (`?test=1`, `window.__sim`), règles des tests e2e et liste des tests : `.claude/rules/tests.md`.

## Méthode de travail (depuis le 11/12/2026)

Backlog unique : `docs/backlog.md` (récits US-xxx). Exigences : `docs/cahier-des-charges.md` (ENF-x). Risques :
`docs/risques.md`, relu à chaque rétrospective.

- Traçabilité : chaque récit a un identifiant US-xxx, repris dans la branche (`chantier/US-xxx-<nom>`), le message de
  commit (`type(zone): US-xxx résumé`) et le titre du test qui le prouve.
- 3 récits ouverts au plus (branches de chantier non fusionnées), à partir du sprint 1 (14/12/2026).
- Niveaux de criticité, tests exigés avant fusion :

| Niveau | Effet d'une panne | Modules | Tests exigés |
|---|---|---|---|
| A | le site ne démarre plus ou plante l'appareil | chargement, rendu, mémoire, service worker | check:full (PC + iPhone, mémoire iPhone) + test de fumée |
| B | vol ou partie impossible | modèle de vol, commandes, multijoueur | Node + bout en bout du parcours concerné |
| C | fonction dégradée, contournable | instruments, pannes, leçons, ATC | Node + un test de bout en bout de la fonction |
| D | gêne visuelle ou sonore | décor, nuages, sons | test:images ou test Node |
| E | sans effet sur le joueur | outils, documentation | npm run check |

  En plus, toujours : check:full avant fusion (verrou de `npm run fusion`) et les tests longs exigés plus haut selon
  les fichiers touchés.
- Definition of Done d'un récit :
  - critères d'acceptation vérifiés ;
  - un test porte l'identifiant du récit, rouge avant, vert après ;
  - tests exigés par son niveau verts ;
  - exigences non fonctionnelles (ENF) touchées mesurées, sans régression ;
  - journal ESME sans anomalie nouvelle sur un vol de 5 minutes ;
  - backlog et note de sprint à jour ;
  - version en bêta et test de fumée vert (dès qu'ils existent, sprints 1-2).
- Critères d'acceptation en Gherkin (Étant donné / Quand / Alors) pour les récits de niveau A et B. Le train refuse une
  branche US-xxx sans critères dans sa fiche, ou en A, B et sécurité sans « relu par Milan le JJ/MM » (US-107).
- Plafond d'essais : 3 check:full rouges sur un même récit, puis arrêt et rapport à Milan (tests en échec, hypothèses,
  ce qui a été essayé). Un rouge ne compte pas dans les 3 essais seulement si (1) les tests en échec passent rejoués
  seuls, (2) ils échouent pareil sur main, (3) ils ne touchent aucun fichier modifié par le récit. Chaque test instable
  ainsi repéré devient un récit du backlog.
- Couverture Node (c8, branches) : 90 % pour les modules A, 80 % pour B, 60 % pour C (dès que c8 est en place).
- Priorités (accord de Milan du 13/12/2026) : chaque récit et chaque demande de Milan reçoit une classe dès son
  arrivée (P2 par défaut, Milan peut la monter) :
  | Classe | Contenu | Règle |
  |---|---|---|
  | P0 urgence | bug de niveau A en ligne (plantage, écran noir, gel > 5 s) ou chaîne de fusion cassée | passe devant tout, prend le verrou GPU en premier, peut suspendre un P2 ; un seul à la fois |
  | P1 sprint | récit engagé en planification, ou demande de Milan marquée prioritaire | 2 au plus |
  | P2 fond | inventaires, prototypes non engagés, relectures de confort, ménage | 1 au plus, si P0 et P1 laissent de la place |
  | P3 idée | backlog seulement | jamais commencé hors planification |
- Agents : 6 au plus en même temps, toutes classes confondues.
- Relecture indépendante : niveaux A et B, et tout ce qui touche à la sécurité ou aux secrets ; niveaux C, D et E :
  auto-vérification.
- Verrou GPU : P0, puis P1, puis P2 ; à priorité égale, ordre d'arrivée.
- Budget hebdomadaire (jauge donnée par Milan au point quotidien) : au-delà de 70 %, P0 et P1 seulement ; au-delà de
  85 %, P0 seulement.
- Relais : une ligne par travail en cours (classe, agents, depuis quand) ; au point quotidien : en cours / en attente /
  en pause.

## Git

- Quand check:full est vert, fusionne la branche du chantier dans main et pousse sans attendre ma confirmation (règle du
  02/12/2026), **seulement par `npm run fusion -- <branche>`** (verrou du 03/12/2026, après une fusion poussée sur un
  check:full rouge). `npm run check:full` enregistre son résultat pour le commit vérifié (`tools/check-full.mjs` :
  copie de travail propre au départ et à l'arrivée, même commit, check complet sans argument ; relevés dans
  `<.git commun>/esme-verifications/<commit>.json`, le dernier lancement fait foi) ; `npm run fusion` (`tools/fusion.mjs`)
  refuse tout commit sans relevé vert à lui, fusionne en avance rapide dans la copie où main est extraite
  (`../ESME-SIMU-2-chantiers/fusion`) et pousse. `.claude/settings.json` interdit `git merge`, `git push`, tout
  `git pull` qui fusionne ou rebase (seul `git pull --ff-only` est permis, règle du 03/12/2026 : deux postes ; `npm install`
  règle aussi `pull.ff only`), `git update-ref`, `git branch -f main`, `gh pr merge` et l'écriture dans `.git/` : un
  chantier se met à jour par `git rebase main` (conflit sur index.html, lignes générées des modules et de la version :
  `node tools/asset-hashes.mjs --resoudre`, US-173). Testé par `tests/fusion-verrou.test.js` (check rouge : fusion refusée, main et origin inchangées).
- Message de commit : une ligne au format `type(zone): résumé` (ex. `fix(carrier): brin d'arrêt tient plein gaz`),
  puis une ligne vide et le détail (ce qui change, pourquoi, tests qui le couvrent). Types : `feat`, `fix`, `perf`,
  `refactor`, `test`, `docs`, `chore`. Zones : `flight`, `heli`, `f15`, `carrier`, `atc`, `ui`, `audio`, `multi`,
  `scenery`, `terrain`, `tests`, `tooling`… **Jamais la réponse du chat comme message de commit.**
- Hook `commit-msg` versionné (`.githooks/`, activé par `npm install` : script `prepare`, `core.hooksPath`) : il met au
  format tout message qui n'y est pas, sans jamais refuser le commit (depuis le 22/11/2026 : type deviné d'après les mots,
  zone d'après les fichiers ; un message bien écrit reste la règle) (sauf les messages écrits par git : fusion, annulation, `fixup!`/`squash!`/`amend!` d'un
  message au format). Testé par `tests/commit-msg.test.js`. `npm install` règle aussi `commit.template` = `.gitmessage` (VS Code pré-remplit le message au format) ; `.vscode/settings.json` limite la première ligne à 100 caractères et donne le format au bouton de génération du message. Avec `core.hooksPath`, git ne lit plus `.git/hooks` : un hook
  local s'ajoute dans `.githooks/`.
- Ne pas committer `node_modules/`, `test-results/`, `playwright-report/`, `*.blend1` (voir `.gitignore`).
- Aucun travail ne vit hors du dépôt (règle du 29/11/2026, après la perte de deux chantiers dans un dossier temporaire
  vidé) : toute étape terminée, y compris par un agent ou une tâche de fond, est commitée sur une branche avant d'être
  annoncée. Pas de copie de travail dans un dossier temporaire : un travail en parallèle se fait dans un `git worktree`
  hors des dossiers temporaires (ex. `../ESME-SIMU-2-chantiers/<nom>`, branche `chantier/<nom>`), commité au fil de
  l'eau ; les scripts de mesure à garder vont dans `tools/`.

## Numéro de version (obligatoire après chaque modification)

Le numéro affiché au menu principal (« Version 0.N (date) ») vient de `js/Version.js`, généré par `tools/version.sh`
(N = nombre de commits, celui qu'on prépare compris).

À la fin de chaque tâche qui modifie le projet :
1. lancer `sh tools/version.sh` (après la dernière modification de fichier) ;
2. donner le numéro dans la réponse finale : « Version 0.N », N lu dans `js/Version.js`.

Ne jamais modifier `js/Version.js` à la main, ni les empreintes des modules d'index.html (carte d'import, `modulepreload`,
`esme-version` : écrites par `tools/version.sh`, US-173 ; après toute modification d'un module, `tests/module-empreintes.test.js`
reste rouge tant que `sh tools/version.sh` ou `node tools/asset-hashes.mjs` n'a pas été lancé).

## Carte de l'architecture

Site statique : `index.html`, `css/`, `simulator.js` (cœur, sections dans `js/sim/`), modules de `js/`, `sw.js`,
`manuel.*`, `asset/`, `data/`, `tools/`, `tests/`. Le détail de chaque partie est dans `.claude/rules/`, chargé
automatiquement quand tu lis ou modifies un de ses fichiers. **Avant de toucher une partie dont tu n'as encore ouvert
aucun fichier, lis sa règle** :
- `simulateur.md` : simulator.js, `js/sim/`, GameState, menus, interface, réglages, travail par image, menu sans saccade.
- `vol.md` : modèles de vol (FlightModel, RigidBodyModel, HeliModel), systèmes, pannes programmables (lot 11 :
  `Failures.js` et voisins, fenêtre Commandes > Pannes, leçon « Pannes » ; plan et « non relu » : `docs/lot-11-pannes.md`),
  armes, modèles 3D et cabines, sons, alarmes.
- `monde-rendu.md` : Graphics, TAA, nuages, éclairage, ciel, terrain, aérodromes, porte-avions, Ville, Provence, vent, météo.
- `nav-multi.md` : ILS, VOR, KAP 140, ATC, voix, multijoueur, périphériques, carnet de vols, leçons, initiation.
- `chargement-diagnostic.md` : Net.js, Loading.js, service worker, diagnostic temps réel, F9, équipe `/diagnostic`, mémoire iPhone.
- `tests.md` : mode test `?test=1` et `window.__sim`, PC utilisable pendant les tests, attentes en temps simulé, liste des tests.
