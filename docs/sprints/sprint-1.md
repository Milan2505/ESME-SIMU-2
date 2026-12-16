# Sprint 1 : du lundi 14/12 au dimanche 20/12/2026

Note de sprint (US-109, `docs/methode.md` § 4 et § 7 : objectif, fait, estimation contre temps réel, décisions,
risques, burn down, TCO ; note de sprint = Software Accomplishment Summary de la DO-178C en version légère).

**État : sprint en cours.** Note créée le mercredi 16/12/2026 à 14:45 avec ce qui est déjà fait ; à compléter le
dimanche 20/12 (revue, rétrospective, jours du 17 au 20/12, vélocité, fusions reportées par le train).

Sources : `sorties/chaine/chaine.log` (fusions, durées des check:full, rouges et tests instables),
`sorties/relais/session-unique.md` (décisions de Milan datées, jauge de budget), tableau du sprint 1 de
`docs/backlog.md` (engagement, réserve). Ce qui n'y figure pas est écrit « non mesuré », jamais estimé.

## Objectif

**Livrer sans attendre le portable** (`docs/methode.md` § 6) : finir et fusionner ce qui était déjà fait sur les
branches, puis GitHub Actions, tableau des chantiers et train de fusion, test de fumée.

## Engagement

40 points (tableau « Proposé pour le sprint 1 » de `docs/backlog.md`), dont 13 points déjà faits au sprint 0 (12 et
13/12) et engagés pour leur fusion et leur clôture. Réserve : 15 points (R1 à R3). Vélocité de référence : aucune
(premier sprint mesuré).

## Récits engagés : estimé contre réel

Temps réel : les heures de travail (agents et Milan) et les tokens n'ont pas été relevés au sprint 1 : « non mesuré ».
Seul le temps machine des check:full est mesuré (chaine.log, durée du check:full vert qui a permis la fusion ; les
rouges sont comptés à part, voir « TCO »).

| US | Récit | Pts | Statut | Version | check:full (vert) | Temps réel |
| --- | --- | --- | --- | --- | --- | --- |
| US-001 | Méthode de travail en place | 2 | En cours (fusionné v0.838 le 13/12 ; reste l'archive de la feuille de route) | 0.838 | 18 min (1110 s), sprint 0 | non mesuré |
| US-107 | Critères écrits avant le code et relus par Milan | 2 | Fait (16/12 14:42) | 0.945 | 33 min (n°2 ; n°1 rouge instable, US-131) | non mesuré |
| US-109 | Note de sprint : budget, TCO, burn down | 3 | Fait sur la branche (`chantier/US-109-note-sprint`, 16/12) | à la fusion | pas encore | non mesuré |
| US-002 | Verrou GPU sur tout lancement de navigateur | 1 | Fait (12/12, sprint 0) | 0.727 | 19 min (1149 s) | non mesuré |
| US-003 | Gel à l'entrée sur la carte Mer | 2 | Fait (13/12, sprint 0) | 0.845 | 18 min (1093 s) | non mesuré |
| US-004.1 | Lot 8 : fin et fusion du poids du site | 3 | Fait (12/12, sprint 0) | 0.735 | 18 min (1113 s) | non mesuré |
| US-005.1 à .5 | Optimisation série 1 : lots 1, 2, 13a, 12, 4 | 7 | Fait (12 et 13/12, sprint 0) | 0.737 à 0.756 | 21 + 18 + 18 + 24 + 20 min (6207 s) | non mesuré |
| US-007 | Intégration continue : `npm run check` à chaque push | 2 | Fait (15/12 21:53 ; verte sous Linux depuis v0.938, 16/12) | 0.896 | 28 min (1680 s) | non mesuré |
| US-008 | Tableau des chantiers et train de fusion | 5 | Fait (16/12 02:53) | 0.923 | 30 min (1819 s) | non mesuré |
| US-009 | Test de fumée en ligne | 3 | Fait (16/12 06:13) | 0.931 | 30 min (1823 s) | non mesuré |
| US-010 | Fiabiliser le détecteur pas-manques sous charge | 5 | Fait (15/12 23:07) | 0.908 | 31 min (1918 s) | non mesuré |
| US-134 | Gel de 13 s en vol (rapport iPad v767) | 5 | Corrigé (15/12 19:33) ; reste l'essai de Milan sur le vrai iPad : non compté fait | 0.880 | 20 min (1241 s) + test:images 90 min | non mesuré |

Réserve (hors des 40 points) : R1 US-006.2 (5) fait au sprint 0 (v0.824, 13/12) ; R2 US-005.6 à .11 (8) : lots 10, 3,
6, 7, 11 faits (v0.752 à v0.849, 13/12), lot 8 marqué « en cours » dans le backlog alors que chaine.log porte
« FUSIONNÉ lot08 : version 0.862 » le 13/12 20:16 (à trancher à la revue) ; R3 US-012.1 (2) en cours.

Hors engagement, fusionné pendant le sprint (P0 et P1 entrés en cours de sprint, demandes de Milan) : US-135 gel de
plus d'une seconde (3 pts, v0.916), US-143 inventaire des vieux chantiers (2 pts, v0.944), prototype des rapports vers
les issues GitHub (v0.891), échec Turnstile détaillé (v0.903, P0 redescendu en P1), suites d'US-007 (ci-historique,
ci-annotations, ci-linux, v0.934 à v0.938), correctif du train (train-detection, v0.940), récits et statuts du backlog
(v0.883, v0.918, v0.925, v0.942). Détail : section « Fusions ».

## Fait (au 16/12 14:45)

- 30 points sur 40 : 13 faits au sprint 0, 17 pendant le sprint (US-007, US-010 le 15/12 ; US-008, US-009, US-107 le 16/12).
- Restent 10 points : US-001 (2, archive de la feuille de route), US-109 (3, cette branche), US-134 (5, essai de Milan
  sur l'iPad).
- Objectif « livrer sans attendre le portable » : les trois récits DevOps sont faits (US-007, US-008, US-009) ;
  « Vérification » verte sur GitHub pour la première fois le 16/12 à 08:30 (3b69549) ; le train de fusion
  (`npm run train`) remplace l'ancienne `chaine.sh` depuis le 16/12 à 09:10.
- 18 fusions dans main du 14/12 au 16/12 14:42 (v0.880 à v0.945).

## Burn down (points restants sur 40, en fin de journée)

Un récit compte le jour de son statut « Fait » daté (fusion dans main). US-134 (« Corrigé ») ne compte qu'après l'essai
de Milan sur l'iPad. Les points restent à confirmer en revue (vélocité = points acceptés en revue, § 4).

| Jour | Fait ce jour | Points restants | Jauge de budget (Milan) |
| --- | --- | --- | --- |
| Départ (lundi 14/12, 0 h) | 13 pts faits au sprint 0 : US-002, US-003, US-004.1, US-005.1 à .5 | 27 | 73 % (donnée le 13/12 à 22:45) |
| Lundi 14/12 | 0 : pause totale demandée par Milan (14/12 01:10 au 15/12 18:02) | 27 | non donnée |
| Mardi 15/12 | 7 : US-010 (5, v0.908), US-007 (2, v0.896) ; US-134 corrigé (v0.880), non compté | 20 | 73 % (rappelée à la reprise, 18:02) |
| Mercredi 16/12 (à 14:45) | 10 : US-008 (5, v0.923), US-009 (3, v0.931), US-107 (2, v0.945) | 10 | non donnée |
| Jeudi 17/12 | à compléter | | |
| Vendredi 18/12 | à compléter | | |
| Samedi 19/12 | à compléter | | |
| Dimanche 20/12 | à compléter (revue) | | |

## Budget et TCO (au 16/12 14:45)

- Jauge de budget : 73 % donnée par Milan le 13/12 à 22:45 (relais esme-simu-2-10) : seulement P0 et P1 jusqu'au
  jeudi 17/12 à 06:00, 4 agents au plus, aucun nouveau P1 avant jeudi sauf P0 ; rappelée à la reprise du 15/12
  (18:02) ; le 15/12 à 21:05 : P1 seulement jusqu'à jeudi, P2 si la jauge passe sous 70 %. Aucune autre valeur au relais.
  Nuages vs2 (US-016) et ménage en pause pour cette raison.
- Tokens : non mesuré.
- Heures de travail : non mesuré.
- Temps machine (carte graphique, chaine.log) : 23 check:full menés à terme du 15/12 au 16/12 14:42, 681 min
  (11 h 21), dont 16 verts (474 min) et 7 rouges (207 min, 3 h 27, 30 % du total) ; plus un check:full interrompu
  par une erreur du train (backlog-statuts-1612, 16/12 09:20 à 09:38, 18 min) et celui de train-detection, fusionné à
  la main (27 min, relais). Tests longs : test:images de gel-qualite-vol 90 min (15/12), test:anomalies d'US-135
  73 min (16/12). Aucun check:full le 14/12 (pause).
- Durée d'un check:full : 20 à 22 min le 15/12 au soir, 28 à 33 min depuis le 15/12 21:25 (US-007 et suivants) :
  moins de deux fusions par heure.

## Décisions de Milan (relais, datées)

- 13/12 22:45 : jauge 73 % : P0 et P1 seulement jusqu'au jeudi 17/12 06:00 ; 4 agents au plus ; Sonnet ou Haiku pour
  les lectures et rédactions simples, Opus pour le code et la sécurité. Nuages vs2 et ménage en pause.
- 14/12 01:10 : pause totale (chaîne arrêtée pendant le test:images de gel-qualite-vol).
- 15/12 18:02 : reprise ; budget P0 et P1 jusqu'au jeudi 17/12 06:00 toujours en vigueur.
- 15/12 21:05 : passer aux chantiers en attente, P1 seulement jusqu'à jeudi (P2 si jauge < 70 %).
- 15/12 21:10 : US-135 : critères acceptés (gel > 1 s en vol = grave ; > 1 s au hangar et au départ = alerte ; > 5 s
  partout = grave), code autorisé.
- 15/12 21:25 : non à la liste de refus ; `git push` reste refusé ; `npm run pousser` créé à la place.
- 15/12 : textes du joueur au « vous » partout ; US-135 : gel > 1 s à l'aérodrome = alerte ; première image après un
  écran de chargement non jugée.
- 16/12 09:45 : inventaire des 14 vieux chantiers avec une proposition chacun, rien supprimé sans accord ; 3e check:full
  rouge = arrêt du seul récit ; US-131 en P1 tout de suite ; critères courts d'US-001, US-107 et US-109 à lui montrer.
- 16/12 : critères d'US-107 et d'US-109 relus ; niveaux C, D et E : critères écrits avant la branche, sans attendre
  sa relecture (US-107).
- 16/12 12:20 : proposition de l'inventaire acceptée ; 10 branches supprimées (derniers commits gardés au relais).
- 16/12 ~13:00 : « fais tout le nécessaire pour avancer sans rien perdre » : étiquettes `archive/*` des nuages,
  sauvegarde `sorties/sauvegardes/archive-nuages-2026-12-16.bundle` (12:35), que Milan met sur son Google Drive.

## Risques

- Tests instables (rouges qui ne viennent pas du récit, temps machine perdu) :
  - US-131, `alarmes.spec.js:117` (rebonds du train, C172) : le 16/12, environ 1 h 30 de carte graphique sur
    ci-historique (trois check:full rouges, 03:28 à 05:39) et 33 min sur US-107 (check:full n°1, 13:22 à 13:55, puis
    13 min de rejeu seul et de comparaison à main) ; en P1 depuis le 16/12 09:45, cause dans le banc (recalé niveau C).
  - US-142, `lecon-autorotation.spec.js:15` (vitesse de départ lue à 0) : deux check:full rouges (15/12 19:57,
    16/12 03:27), environ 21 + 30 min.
  - US-132, `contexte-perdu.spec.js:37` : avec US-131 dans le rouge de ci-historique du 16/12 03:59.
- Durée du check:full passée de ~20 à ~30 min : le train fait moins de deux fusions par heure ; chaque rouge instable
  coûte une demi-heure.
- US-134 (5 pts) attend l'essai de Milan sur le vrai iPad ; US-001 (2 pts) attend la fin des chantiers du sprint 0
  (nuages en pause) pour archiver la feuille de route : 7 des 10 points restants ne dépendent pas des agents.
- Budget : jauge à 73 % jusqu'au jeudi 17/12 06:00 ; les tokens ne sont pas mesurés, le TCO de ce sprint n'a que le
  temps machine.
- Train : sorti une fois sur une erreur de Windows (0xC0000142 au lancement de git, 16/12 09:38), check:full de 18 min
  perdu.

## Où le train écrit les fusions (choix d'US-109)

Le train ajoute chaque fusion à `sorties/chaine/sprints/sprint-N-fusions.md`, **hors du dépôt**, dans son propre
dossier (comme `chaine.log`) ; à la clôture du sprint, sur une branche, `npm run train -- --reporter-sprint N` recopie
ces lignes dans la section ci-dessous (entre les marques, lignes déjà présentes ignorées), et la note passe par le train
comme tout autre changement.

Pourquoi : écrire dans `docs/sprints/` de la copie `fusion` (où main est extraite) laisserait main modifiée sans commit
(le prochain `npm run fusion` et le relevé check:full exigent une copie propre) ; un commit automatique du train sur
main contournerait le verrou de fusion (aucun check:full sur ce commit). Le fichier hors du dépôt garde main propre,
ne demande aucun commit au train, et survit aux redémarrages du train ; le numéro du sprint vient de la date
(sprint 1 = lundi 14/12/2026, une semaine chacun, `numeroSprint` de `tools/train-decisions.mjs`).

## Fusions (ajoutées par le train)

Du 14 au 16/12 14:42 : lignes recopiées de `chaine.log` au format du train (récit : US-xxx du nom de la branche, sinon
« — »), avant que le train les écrive seul. train-detection : fusion à la main (`npm run fusion`), absente de
chaine.log, heure et durée du relais. Les fusions faites par un train lancé avant la fusion d'US-109 ne sont pas notées
dans `sorties/chaine/sprints/` : à recopier de chaine.log à la clôture.

<!-- train:fusions:debut -->
| Date | Branche | Récit | Version | check:full |
| --- | --- | --- | --- | --- |
| 15/12/2026 19:33 | chantier/gel-qualite-vol | — | 0.880 | 20 min (1241 s) |
| 15/12/2026 20:19 | chantier/rapport-v767-recits | — | 0.883 | 21 min (1296 s) |
| 15/12/2026 20:43 | chantier/rapports-issues | — | 0.891 | 21 min (1315 s) |
| 15/12/2026 21:53 | chantier/US-007-ci | US-007 | 0.896 | 28 min (1680 s) |
| 15/12/2026 22:31 | chantier/turnstile-diagnostic | — | 0.903 | 29 min (1778 s) |
| 15/12/2026 23:07 | chantier/US-010-pas-manques | US-010 | 0.908 | 31 min (1918 s) |
| 16/12/2026 01:44 | chantier/US-135-gel-grave | US-135 | 0.916 | 30 min (1800 s) |
| 16/12/2026 02:19 | chantier/backlog-recits-1512 | — | 0.918 | 30 min (1819 s) |
| 16/12/2026 02:53 | chantier/US-008-chantiers | US-008 | 0.923 | 30 min (1819 s) |
| 16/12/2026 04:33 | chantier/us142-occurrence | — | 0.925 | 30 min (1811 s) |
| 16/12/2026 06:13 | chantier/US-009-fumee | US-009 | 0.931 | 30 min (1823 s) |
| 16/12/2026 06:47 | chantier/ci-historique | — | 0.934 | 30 min (1818 s) |
| 16/12/2026 07:35 | chantier/ci-annotations | — | 0.936 | 30 min (1825 s) |
| 16/12/2026 08:23 | chantier/ci-linux | — | 0.938 | 30 min (1825 s) |
| 16/12/2026 09:15 | chantier/train-detection | — | 0.940 | 27 min (relais, fusion à la main) |
| 16/12/2026 10:13 | chantier/backlog-statuts-1612 | — | 0.942 | 31 min |
| 16/12/2026 13:06 | chantier/US-143-archive-nuages | US-143 | 0.944 | 33 min |
| 16/12/2026 14:42 | chantier/US-107-criteres | US-107 | 0.945 | 33 min |
<!-- train:fusions:fin -->

## Revue et rétrospective (dimanche 20/12)

À compléter : points acceptés en revue (vélocité), essai de la bêta par Milan (PC et iPhone), amélioration retenue,
registre des risques relu.
