# Méthode de travail ESME-SIMU-2 (11/12/2026)

Copie de travail du document de Milan (cours de génie logiciel appliqué au simulateur). Original : https://claude.ai/artifact/5Jrn8xD5fmhMcxSXxgoRw5

## 1. Registre des risques (AMDEC) : contenu initial de docs/risques.md

G = gravité, P = probabilité (1 à 4), C = G × P.

| Composant | Mode de défaillance | Effet | G | P | C | Détection | Mesure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Rendu iPhone | Mémoire au-delà de 400 Mo | Safari recharge la page | 4 | 3 | 12 | Inventaire mémoire, test iPhone | Budget bloquant, mode mémoire réduite après 2 arrêts brutaux |
| Rendu | NaN, erreur WebGL, contexte perdu | Écran noir | 4 | 2 | 8 | Journal ESME, anomalies | Reprise du contexte, préréglage plafonné, garde anti-NaN |
| Publication | Régression mise en ligne | Fonction cassée en jeu | 3 | 3 | 9 | Test de fumée (à créer) | Bêta d'abord, retour arrière en une commande |
| Organisation | Chantiers parallèles sur les mêmes fichiers | Conflits, tests instables, travail refait | 3 | 4 | 12 | Tableau des chantiers | 3 chantiers ouverts au plus, train de fusion |
| Organisation | Commit hors branche, copie effacée | Travail perdu | 3 | 2 | 6 | git status en début de session | Toujours une branche, push quotidien de la branche |
| Machine | Veille, batterie, Roblox pendant les tests | Vérifications coupées ou rouges | 2 | 3 | 6 | Journal des vérifications | Mode performances, verrou GPU sur tous les tests |
| Réseau | Fichier non reçu (R44 au réveil) | Appareil indisponible | 2 | 2 | 4 | Événements réseau | Attente du réseau, rechargement à la demande |
| Multijoueur | Relais public indisponible ou saturé | Parties impossibles | 3 | 2 | 6 | Test de charge (à créer) | Relais de secours, message clair |
| Budget IA | Limite hebdomadaire atteinte | Chantiers arrêtés | 3 | 3 | 9 | Suivi de consommation | Budget par sprint, sessions courtes |

## 2. Niveaux de criticité (inspirés de la DO-178C)

| Niveau | Effet d'une panne | Modules | Tests exigés avant fusion |
| --- | --- | --- | --- |
| A | Le site ne démarre plus ou plante l'appareil | Chargement, rendu, mémoire, service worker | Node + bout en bout PC et iPhone + test de fumée + mesure mémoire |
| B | Vol ou partie impossible | Modèle de vol, commandes, multijoueur | Node + bout en bout du parcours concerné |
| C | Fonction dégradée, contournable | Instruments, pannes, leçons, ATC | Node + un test de bout en bout de la fonction |
| D | Gêne visuelle ou sonore | Décor, nuages, sons | test:images ou test Node |
| E | Sans effet sur le joueur | Outils, documentation | npm run check |

Traçabilité : chaque récit a un identifiant US-xxx, repris dans la branche, le message de commit et le titre du test.

## 3. Cahier des charges : contenu initial de docs/cahier-des-charges.md

Objectif produit : « Un simulateur réaliste que mes amis lancent sur n'importe quel appareil et pilotent ensemble sans bug. »
Rôles : Milan = Product Owner (MOA) ; Claude Code = équipe (MOE) ; les amis = utilisateurs.

| Id | Exigence | Cible |
| --- | --- | --- |
| ENF-1 | Mémoire iPhone | 400 Mo au plus |
| ENF-2 | Fluidité téléphone | 30 images/s tenues |
| ENF-3 | Fluidité PC carte dédiée | 60 images/s en Ultra (à confirmer par Milan) |
| ENF-4 | Image longue | aucune au-delà de 100 ms en vol sur PC |
| ENF-5 | Premier vol en 4G | délai à fixer par Milan (question ouverte) |
| ENF-6 | Navigateurs | Chrome PC, Safari iPhone et iPad, Chrome Android |
| ENF-7 | Multijoueur | 16 joueurs par partie |
| ENF-8 | Disponibilité | jamais d'écran noir, repli sur un préréglage plus bas |

## 4. Organisation agile

- Backlog unique docs/backlog.md : identifiant US-xxx, récit « En tant que… je veux… afin de… », priorité, points (1, 2, 3, 5, 8 ; plus de 8 = épique à découper ; référence 1 point = panneau P refermable par Échap), niveau A à E, critères d'acceptation. Remplace feuille de route, consignes et fiches de relais (ancienne feuille de route gardée en archive).
- Sprint d'une semaine : lundi planification (objectif, points = vélocité moyenne) ; point quotidien ; 3 récits ouverts au plus ; dimanche revue (Milan joue la bêta PC + iPhone) puis rétrospective (une amélioration retenue, registre des risques relu).
- Vélocité = points acceptés en revue ; moyenne des 3 derniers sprints. Note de sprint : objectif, fait, estimation contre temps réel, décisions, risques.

Definition of Done :
- critères d'acceptation vérifiés ;
- un test porte l'identifiant du récit, rouge avant, vert après ;
- tests exigés par le niveau de criticité verts ;
- exigences non fonctionnelles touchées mesurées, sans régression ;
- journal ESME sans anomalie nouvelle sur un vol de 5 minutes ;
- backlog et note de sprint à jour ;
- version en bêta, test de fumée vert.

## 5. DevOps (sprints 1 et 2)

- GitHub Actions : npm run check à chaque push de branche ; une branche rouge n'entre pas dans le train.
- Tests navigateur sur le portable, dans le train de fusion.
- Bêta (canari) sur /beta/ ; promotion par étiquette git (ex. v0.80-amis) ; retour arrière en replaçant l'étiquette.
- À créer : test de fumée en ligne après chaque mise en ligne (menu, version, fichiers, zéro erreur console) ; test de charge multijoueur (16 clients MQTT simulés) ; mutation (Stryker) optionnelle sur A et B.

## 6. Plan

| Sprint | Objectif | Contenu |
| --- | --- | --- |
| 0 (jusqu'au 13/12) | Repartir propre | Finir les chantiers ouverts ; backlog, cahier des charges, risques ; DoD et niveaux dans CLAUDE.md |
| 1 (14 au 20/12) | Livrer sans attendre le portable | GitHub Actions, tableau des chantiers et train de fusion, test de fumée |
| 2 (21 au 27/12) | Livrer sans risque pour les amis | /beta/ et promotion, test de charge, première vélocité mesurée, épique multijoueur (consigne 03) découpée |

## 7. Compléments (reste du cours, ajouté le 11/12 à 14:25)

Ligne directrice (Uncle Bob) : Milan ne relit pas le code des agents ; il les entoure de contraintes extrêmes (tests unitaires, Gherkin, QA, métriques, mutation, couverture).

À intégrer au backlog et aux règles :
- Critères d'acceptation écrits avant le code et relus par Milan (dissonance du besoin). Format Gherkin (Étant donné / Quand / Alors) pour les récits de niveau A et B. Le train refuse une branche US-xxx dont le récit n'a pas de critères, ou, en A, B et sécurité, pas la mention « relu par Milan le JJ/MM » (et pas de Gherkin en A et B) (US-107).
- Boucle de travail : objectif et critère de réussite fixés avant ; plafond de 3 check:full rouges sur un même récit, puis arrêt et rapport ; budget de temps et de tokens par récit ; détection d'absence de progrès.
- Couverture Node (c8) avec seuils : 90 % des branches pour A, 80 % pour B, 60 % pour C.
- Vérification statique : lint + tsc --checkJs (types JSDoc) sur les modules A et B.
- Arbre de défaillance « écran noir chez un ami » : OU mémoire, NaN, erreur WebGL, fichier manquant, service worker périmé ; un test par branche.
- Atténuation : partitionnement (une panne du multijoueur ou de l'ATC ne coupe pas le vol), fusibles (interrupteur par fonction lourde : nuages, voix), relais multijoueur de secours.
- Chaos engineering : un test qui injecte perte réseau, contexte WebGL perdu, mémoire saturée, et vérifie que le jeu continue (prolongement de test:anomalies).
- Typologie : environ 15 anomalies pour 1000 lignes ; simulator.js (4226 lignes) à découper (lot 9) pour réduire les effets de bord.
- Maintenance : un créneau de bugs réservé dans chaque sprint (journal ESME, diagnostic de nuit, retours des amis).
- Réalisme (maîtrise du métier) : chaque récit de vol cite sa source (POH, manuel).
- TCO : budget tokens et temps machine dans la note de sprint.
- Étude des besoins : entretien de 30 min avec 3 amis (interviewer + scribe, compte rendu sans interprétation), chaque besoin devient un récit.
- Vision : « Design the box » une fois (une phrase + trois arguments), filtre du backlog.
- User story mapping par activité : préparer le vol, voler, apprendre, jouer à plusieurs, régler son appareil.
- Estimation initiale du backlog par extreme quotation ; planning poker ensuite.
- Dépendances entre épiques notées dans le backlog (chemin critique) ; après un récit à risque (rendu, nuages), un récit « marge » explicite.
- Incrément = étiquette git ; burn down (points restants par jour) dans la note de sprint.
- Plans DO-178C en version légère : CLAUDE.md = plan de développement et standard de code ; docs/methode.md = plan de vérification ; git + train = gestion de configuration ; note de sprint = Software Accomplishment Summary.
- Cycle en V réservé aux épiques lourdes : spécification puis tests d'acceptation écrits avant le code.

## 8. Priorités et budgets (accord de Milan du 13/12/2026)

Pourquoi : le 13/12/2026, 13 travaux tournaient en même temps et la limite hebdomadaire d'utilisation partait trop
vite. Règles reprises dans `CLAUDE.md` (section « Méthode de travail ») :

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

Tableau quotidien (dans le relais de la session, `sorties/relais/`), une ligne par travail :

| Classe | Travail (récit, branche) | État (en cours / en attente / en pause) | Agents | Depuis |
|---|---|---|---|---|
