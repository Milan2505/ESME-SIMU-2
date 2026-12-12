# Registre des risques du simulateur de vol ESME (AMDEC)

Écrit au sprint 0 d'après la méthode de travail (`docs/methode.md` § 1 et § 7), le backlog (`docs/backlog.md`) et les
constats du 11/12/2026. Cahier des charges : [docs/cahier-des-charges.md](cahier-des-charges.md).

- **Date de relecture : 11/12/2026** (première écriture).
- **Règle : le registre est relu à chaque rétrospective** (dimanche, méthode § 4). Pour chaque risque : G et P revus
  d'après ce qui s'est passé dans le sprint, détection et mesure mises à jour, récits US-xxx ajoutés ou fermés. Un
  risque nouveau constaté pendant le sprint est ajouté le jour même, avec G et P proposés, et confirmé à la
  rétrospective. Un risque éteint reste dans le tableau avec la mention « éteint le <date> » et sa raison. La
  relecture est notée au § 6 et dans la note de sprint.

## 1. Échelles

C = G × P (de 1 à 16). Le registre est trié par criticité décroissante ; à criticité égale, par gravité.

| Note | Gravité (G) | Probabilité (P) |
| --- | --- | --- |
| 1 | Gêne invisible pour le joueur, rattrapée sans effort | Jamais constatée, seulement envisagée |
| 2 | Fonction dégradée ou contournable ; heure de travail perdue | Constatée une fois |
| 3 | Vol, partie ou fusion impossible ; journée de travail perdue ou refaite | Constatée plusieurs fois |
| 4 | Le site ne démarre plus, page rechargée ou écran noir chez un ami ; travail perdu | Constatée chaque semaine, ou à chaque occasion |

Seuils d'action : C ≥ 9, un récit de priorité Haute traite le risque dans le sprint en cours ou le suivant ; C de 6 à
8, un récit existe dans le backlog trié ; C ≤ 4, surveillance à la rétrospective.

## 2. Registre trié par criticité

« Nouveau » : risque constaté le 11/12/2026 ; G et P proposés par l'équipe, à confirmer par Milan à la rétrospective
du 13/12. Les numéros US-107 à US-116 sont proposés au § 5, à reporter dans le backlog à la suite de US-106.

| Id | Composant | Mode de défaillance | Effet | G | P | C | Détection | Mesure | US qui le traitent |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-01 | Rendu iPhone | Mémoire au-delà de 400 Mo | Safari recharge la page sans message (arrêt brutal) | 4 | 3 | 12 | Inventaire mémoire (`window.__sim.memory`), `tests/e2e/iphone.spec.js` à chaque étape, arrêt brutal relevé au démarrage suivant (`Journal.js`) | Budget bloquant (`IPHONE_BUDGET`), `memorySaving()`, mode mémoire réduite après 2 arrêts brutaux de suite, tas JavaScript compté | US-013, US-005.1, US-005.16, US-005.17, US-004.5, US-023, US-005.12, US-005.18 |
| R-02 | Organisation | Chantiers parallèles sur les mêmes fichiers | Conflits, tests instables, travail refait (ex. chantier nuages à 136 commits de retard sur main) | 3 | 4 | 12 | Tableau des chantiers (fichiers touchés, retard sur main) | 3 récits ouverts au plus, train de fusion, branches en pause déclarées, copies mortes retirées | US-001, US-008, US-017, US-016.4 |
| R-03 | Vérification (nouveau) | Tests de bout en bout instables sous charge : alerte « pas-manques » à l'entrée en vol (`pannes.spec.js:108`, `anomalies.spec.js:130`), multijoueur (`multijoueur-fluide.spec.js:57`, `pannes.spec.js:469`) | `check:full` rouges sans lien avec le chantier : fusions refusées (US-003, deux fois US-004.1 le 11/12), 10 à 40 min de vérification perdues, tentation d'assouplir un test | 3 | 4 | 12 | Relevés `esme-verifications/<commit>.json` ; test rouge dans check:full, vert rejoué seul | Cause trouvée par mesure (délai de stabilisation du détecteur `missed`) ; banc corrigé dans `tests/helpers/` seulement si la faute est au banc ; 3 simulateurs au plus ; verrou GPU ; plafond de 3 check:full rouges par récit puis rapport | US-010, US-011, US-002, US-008 |
| R-04 | Agents (nouveau) | Limite d'utilisation de 5 h atteinte (vers 2 M de jetons) : agent coupé en plein travail | Travail non commité perdu, vérification ou chaîne de mesure laissée tourner sans maître (voir R-07), chantier à moitié sans note de reprise | 3 | 4 | 12 | Agent sans rapport final ; branche sans commit récent ; tâches de fond sans session | 3 ou 4 agents successifs par workflow, un commit chacun ; commit au fil de l'eau (règle du 29/11) ; notes de reprise sur disque ; budget de jetons par récit dans la note de sprint | US-114, US-001 |
| R-05 | Publication | Régression mise en ligne | Fonction cassée en jeu chez les amis | 3 | 3 | 9 | Test de fumée en ligne (à créer) ; rapports des amis (panneau P, envoi automatique) | Intégration continue à chaque push ; bêta (`/beta/`) d'abord ; promotion et retour arrière par étiquette git en une commande | US-007, US-008, US-009, US-004.2 |
| R-06 | Budget IA | Limite hebdomadaire atteinte | Chantiers arrêtés jusqu'à la remise à zéro | 3 | 3 | 9 | Suivi de consommation | Budget de jetons par sprint et par récit, sessions courtes, plafond de 3 check:full rouges | US-001, US-008 |
| R-07 | Machine (nouveau) | Tâches de fond laissées par des sessions arrêtées (check:full, chaînes de mesure des nuages, bancs) qui gardent la carte graphique | Vérifications coupées ou rouges, mesures GPU fausses, `test:images` non valable (poste non libre) ; le 11/12 : check:full lancé vers 13:40 sans relevé, check:full du lot 1 coupé de l'extérieur | 3 | 3 | 9 | `tests/e2e/poste-libre.js` (attend la fin des autres bancs) ; verrou GPU ; liste des processus Node et navigateurs au début de session | Lister les tâches orphelines à la reprise et demander à Milan avant d'en arrêter une ; tout lancement de navigateur sous le verrou GPU ; arrêt par identifiant de tâche seulement | US-002, US-113 |
| R-08 | Rendu | NaN, erreur WebGL, contexte perdu | Écran noir | 4 | 2 | 8 | Journal ESME, diagnostic en temps réel (sonde d'image `OutputProbe` : NaN et luminance), erreurs WebGL relevées | Reprise du contexte, préréglage plafonné (Ultra → Haut sur iPhone), garde anti-NaN, message « incompatible » ; arbre du § 3 | US-005.5, US-018, US-019, US-108, US-112 |
| R-09 | Organisation | Commit hors branche, copie effacée | Travail perdu | 3 | 2 | 6 | `git status` en début de session | Toujours une branche, `git worktree` hors des dossiers temporaires, push quotidien de la branche, copies retirées par `git worktree remove` seulement | US-017 |
| R-10 | Multijoueur | Relais public indisponible ou saturé | Parties impossibles | 3 | 2 | 6 | Test de charge (à créer) ; pastille de qualité de liaison ; `rejected` au diagnostic | 3 relais publics essayés tour à tour (`js/Relays.js`) ; relais de secours et message clair (§ 4) | US-107, US-111, US-011 |
| R-11 | Machine | Veille, batterie, Roblox pendant les tests | Vérifications coupées ou rouges | 2 | 3 | 6 | Journal des vérifications | Mode performances, poste réveillé, verrou GPU sur tous les tests | US-002, US-022 |
| R-12 | Chargement (nouveau) | Premier vol iPhone en 4G au-delà de 45 s (44,7 s mesurés après le lot 8 : marge de 0,3 s) | ENF-5 manquée dès qu'un fichier grossit ; ami qui croit le jeu bloqué | 2 | 3 | 6 | `node tools/mesure-poids.mjs` (lot 8) à chaque récit qui touche au poids | Budget de téléchargement par récit ; Cessna préchargé une seule fois ; `mqtt` importé au besoin ; précache hors ligne | US-004.1, US-005.2, US-005.17, US-004.4, US-028 |
| R-13 | Réalisme (nouveau) | Valeur « non relu » fausse (vol, systèmes, pannes, KAP 140) | Comportement irréaliste appris par l'élève ; objectif produit manqué | 2 | 3 | 6 | Inventaire des « non relu » ; tests de performances contre le POH | Source primaire citée (figure, page) ; tolérances jamais assouplies | US-034, US-037, US-057 |
| R-14 | Réseau | Fichier non reçu (R44 au réveil) | Appareil indisponible | 2 | 2 | 4 | Événements réseau (`Net.js`, diagnostic) | Attente du retour du réseau, rechargement à la demande, « Réessayer » qui nomme le fichier | US-004.4, US-049 |
| R-15 | Service worker (nouveau) | Cache d'une version précédente servi avec des modules de la nouvelle (mise en ligne pendant une partie) | Modules incompatibles : erreur au démarrage, écran noir | 4 | 1 | 4 | `tests/service-worker.test.js` ; `npm run test:chargement` (mise en ligne simulée au milieu, `?sw=1`) ; test de fumée (version affichée) | Copie d'une version précédente revérifiée d'abord ; empreinte `?h=` dans les adresses | US-009, US-004.4 |

## 3. Arbre de défaillance « écran noir chez un ami »

Événement redouté : un ami ouvre le jeu (ou est en vol) et ne voit plus qu'un écran noir, sans message utile. Porte
OU : une seule cause de base suffit.

```
                         ÉCRAN NOIR CHEZ UN AMI
                                   |
                                  (OU)
     +-------------+-------------+-------------+---------------------+
     |             |             |             |                     |
  Mémoire         NaN        Erreur WebGL   Fichier manquant   Service worker
  saturée      (physique     ou contexte    (réseau, CDN,       périmé
  (onglet      ou rendu)     perdu          publication)        (versions
  tué)                                                           mêlées)
```

Un test par branche, existant ou à créer :

| Branche | Causes de base connues | Tests existants | État | Récit qui comble le trou |
| --- | --- | --- | --- | --- |
| Mémoire saturée | Budget iPhone dépassé, tas JS non compté, appareil Android ≤ 4 Go | `tests/e2e/iphone.spec.js` (budget à chaque étape) ; `tests/journal.test.js` (arrêt brutal relevé) ; `tests/e2e/rechargements.spec.js` (rechargements bornés) ; `tests/memory-inventory.test.js` | Couvert sur iPhone émulé ; tas JS non compté ; aucun profil Android | US-013, US-005.16, US-116 |
| NaN | État de vol non fini, flamme du F-15, exposition automatique | `tests/f15-nan-iphone.test.js` ; sonde d'image (`OutputProbe`) dans `tests/e2e/anomalies.spec.js` | Couvert pour le F-15 et le rendu ; aucun test qui injecte un NaN dans l'état de vol de chaque appareil | US-112 |
| Erreur WebGL ou contexte perdu | Contexte perdu, restauration ratée, INVALID_VALUE 1281 (soleil en Ultra), INVALID_ENUM 1280 (Ville), navigateur sans WebGL 2 | `tests/e2e/contexte-perdu.spec.js` (ordinateur et iPad) ; `tests/e2e/webgl-soleil.spec.js` ; `tests/e2e/prereglages-vol.spec.js` | 1281 et 1280 ouverts ; `demarrage-incompatible.spec.js` jamais lancé (branche d'optimisation) | US-018, US-019, US-005.5 |
| Fichier manquant | Réponse coupée, 503, CDN des voix lent ou absent, fichier oublié à la publication | `tests/e2e/chargement-reessayer.spec.js` ; `tests/net.test.js`, `tests/net-hors-ligne.test.js` ; `tests/e2e/voix-cdn.spec.js` ; `npm run test:chargement` ; `tests/publication.test.js` (lot 8) | Couvert sur le serveur de test ; rien ne vérifie le site réellement en ligne | US-009 |
| Service worker périmé | Mise en ligne pendant une partie, cache d'une ancienne version | `tests/service-worker.test.js` ; `npm run test:chargement` (mise en ligne simulée, `?sw=1`) | Couvert, mais seulement dans un test de 40 min lancé à la main | US-009 (version affichée = version publiée) |

Règle : toute nouvelle cause d'écran noir constatée (rapport d'un ami, diagnostic de nuit) est ajoutée à sa branche
avec un test, rouge avant la correction, vert après.

## 4. Atténuations et chaos engineering

### Partitionnement

Une panne d'une fonction annexe ne doit jamais couper le vol.

- Existant : file des messages de l'ATC protégée (`js/ATC.js` : erreur relevée, file continuée) ; voix réalistes
  absentes ou lentes → voix de l'ordinateur et messages écrits, vol possible (`tests/e2e/voix-cdn.spec.js`) ;
  joueur malveillant sans effet sur la page des autres (`tests/e2e/multijoueur-hostile.spec.js`) ; journal illisible
  ou plein sans effet sur le jeu (`tests/journal.test.js`).
- À faire (US-109) : une exception levée dans la mise à jour par image du multijoueur, de l'ATC, des voix ou des
  nuages est attrapée à la frontière du module, relevée une fois au diagnostic, le module est mis en sommeil et le vol
  continue ; un test par module.

### Fusibles par fonction lourde

- Existant : réglages manuels (Nuages, Rendu des nuages « coupé », Lissage temporel), préréglages Très bas et Bas,
  `memorySaving()` (voix neuronales non préchargées, ciel étoilé à la demande), plafond Haut sur iPhone.
- À faire (US-110) : fusible automatique par fonction lourde (nuages volumiques, voix neuronales, ombres) : coupé de
  lui-même après des erreurs répétées ou un coût mesuré au-delà du budget, avec un mot au joueur et une entrée au
  journal ; réarmé au vol suivant. Repli sur un préréglage plus bas plutôt qu'un écran noir (ENF-8).

### Relais multijoueur de secours

- Existant : trois relais MQTT publics essayés tour à tour (`js/Relays.js` : HiveMQ, EMQX, Mosquitto).
- À faire (US-111) : un relais de secours supplémentaire (choisi par Milan), un message clair quand aucun relais ne
  répond (« multijoueur indisponible, le vol solo continue »), un test sur relais local coupé ; test de charge à
  16 clients (US-107, ENF-7).

### Chaos engineering

Prolongement de `npm run test:anomalies` (US-108) : un test injecte des pannes pendant un vol et vérifie que le jeu
continue.

| Panne injectée | Moyen dans le test | Attendu |
| --- | --- | --- |
| Perte du réseau 30 s | `context.setOffline(true)` puis `false` | Vol continu, fichiers demandés reçus après le retour du réseau, aucun essai brûlé |
| Relais multijoueur coupé | Relais local arrêté | Message clair, vol solo continu, reconnexion au retour |
| Contexte WebGL perdu | `WEBGL_lose_context` | Image rendue ou rechargement propre vers le menu, jamais d'écran noir |
| Mémoire saturée | Plafond simulé de l'inventaire en mode test | Mode mémoire réduite ou rechargement propre, journal à jour |
| Exception dans l'ATC ou les voix | Crochet du mode test (`window.__sim`) | Module en sommeil (US-109), vol continu |
| NaN dans l'état de vol | Crochet du mode test | Appareil remis dans un état sûr (US-112), image non noire |

Critères communs : la sonde d'image (`OutputProbe`) ne voit ni image noire ni NaN ; l'appareil avance ; chaque panne
injectée est relevée une fois au journal ; aucune anomalie en plus de celles injectées. Lancé avec `test:anomalies`
(hors `check:full`, pour la durée), sous le verrou GPU.

## 5. Récits à créer (proposés, à reporter dans le backlog à la suite de US-106)

| US | Titre | Récit (je veux … afin de …) | Pts | Niv | Risques | ENF |
| --- | --- | --- | --- | --- | --- | --- |
| US-107 | Test de charge multijoueur à 16 clients | (mainteneur) 16 clients MQTT simulés sur relais local, afin de prouver qu'une partie pleine reste fluide | 3 | B | R-10 | ENF-7 |
| US-108 | Test de chaos pendant le vol | (mainteneur) un vol où l'on injecte perte réseau, relais coupé, contexte perdu, mémoire saturée, exception et NaN, afin de prouver que le jeu continue | 5 | A | R-08, R-01, R-10 | ENF-8 |
| US-109 | Partitionnement : modules annexes isolés | (joueur) que multijoueur, ATC, voix et nuages tombent seuls sans couper le vol, afin de finir mon vol | 3 | B | R-08, R-10 | ENF-8 |
| US-110 | Fusibles automatiques des fonctions lourdes | (joueur sur un appareil modeste) que nuages volumiques, voix et ombres se coupent d'eux-mêmes en cas d'erreurs ou de coût excessif, avec un mot, afin de ne jamais voir un écran noir | 5 | A | R-08, R-01 | ENF-8, ENF-2 |
| US-111 | Relais de secours et message clair | (ami en multijoueur) un relais de plus et un message quand aucun ne répond, afin de savoir que le solo reste possible | 2 | B | R-10 | ENF-7 |
| US-112 | Garde anti-NaN de l'état de vol | (joueur) un appareil remis dans un état sûr si un calcul donne NaN, avec une entrée au journal, afin de ne jamais perdre l'image ni l'avion | 3 | B | R-08 | ENF-8 |
| US-113 | Tâches orphelines listées à la reprise | (mainteneur) la liste des check:full, chaînes et bancs encore en vie au début de chaque session, afin de libérer la carte graphique avec l'accord de Milan | 2 | E | R-07, R-03 | — |
| US-114 | Reprise après coupure d'un agent | (Milan) une note de reprise et un commit par agent, et des workflows de 3 ou 4 agents successifs, afin qu'une coupure à la limite de 5 h ne perde rien | 2 | E | R-04, R-06 | — |
| US-115 | Fluidité téléphone mesurée | (Milan) une mesure de 30 i/s tenus sur un vrai téléphone ou un profil émulé fixé, afin de juger ENF-2 sur une mesure | 3 | E | R-01 | ENF-2 |
| US-116 | Profil Chrome Android dans les tests | (ami sur Android) un parcours e2e en profil Android (`deviceMemory` 4), afin que mon navigateur soit vérifié comme celui de l'iPhone | 3 | A | R-01 | ENF-6, ENF-1 |

## 6. Relectures

| Date | Occasion | Changements |
| --- | --- | --- |
| 11/12/2026 | Écriture (sprint 0) | Contenu initial de la méthode (§ 1) ; nouveaux risques du 11/12 : R-03 (tests instables sous charge), R-04 (limite de 5 h), R-07 (tâches de fond orphelines), R-12, R-13, R-15 ; G et P des nouveaux risques proposés, à confirmer par Milan à la rétrospective |
