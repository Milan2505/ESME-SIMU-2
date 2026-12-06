# Lot 11 : pannes programmables et poste instructeur

Compte rendu du chantier `chantier/lot-11-pannes` (consigne : `docs/consignes/02-programme-des-lots.md`, « Lot 11 »).
Carte du code : `docs/lot-11-carte.md`.

## Décisions

Prises sans question, au plus proche du réel (06/12/2026, étape « carte du code ») :

- Un seul module pur pour l'état des pannes et leurs déclencheurs (`js/Failures.js`), avancé au pas de la physique dans
  `systemsTick` (simulator.js) : même effet à toute cadence d'images, déclencheurs à l'instant exact, rejouable au banc.
- Les pannes agissent par les getters existants des systèmes (`alternatorOn`, `vacuum`, `power`, `flapsPowered`,
  `Avionics.powered`) : tout ce qui les lit (cabine, voyants, KAP 140, ATC, son, réseau) suit sans branchement de plus.
- Pannes d'instruments (Pitot, statique, instrument bloqué) : un seul filtre entre les valeurs vraies et leurs lecteurs
  (cabine, HUD extérieur, capteurs du KAP 140, leçon, carnet) ; `model.indicatedSpeed` reste la vitesse vraie de
  l'anémomètre pour la physique et les tests de performances. Le HUD extérieur montre les instruments en panne, comme
  la cabine (le joueur en vue extérieure ne doit pas contourner la panne).
- Déclencheurs « altitude » et « vitesse » jugés sur les valeurs vraies (altitude au-dessus du terrain de départ, vitesse
  indiquée vraie), pas sur un instrument éventuellement en panne.
- Panne moteur des leçons (lot 6) reprise par la panne « moteur totale » du module, même effet.
- Multijoueur : la fenêtre n'agit que sur son propre avion ; rien de nouveau n'est envoyé, les autres voient les
  conséquences par les champs existants (gaz × puissance, régime, feux).
- Pannes aléatoires : tirage à graine (`Random.js`), graine fixe en mode test.
- Transpondeur en panne : lampe REPLY éteinte ; le contrôleur ne réagit à l'absence de réponse que si l'étape ATC est
  faite (décision à confirmer à l'étape du transpondeur).

## Non relu

Valeurs à marquer « non relu » dans le code tant que leur source primaire n'est pas relue (liste tenue au fil du lot) :

- `BATTERY_LIFE = 1800` s (Systems.js l. 25) et charges électriques de `Systems.update` : autonomie de la batterie après
  une panne d'alternateur (POH 172P section 3 « Electrical power supply system malfunctions » à relire).
- Vitesse de dérive de l'horizon et du conservateur après une panne de dépression (IFH FAA-H-8083-15B, chapitre
  « Flight Instruments », à relire).
- Délai avant arrêt du moteur après une perte de pression d'huile.
- Coefficient de lacet d'une traînée de volets dissymétrique (absent de `data/C172pAero.js`).
- Écarts de la prise statique de secours (POH 172P section 5, étalonnage « alternate static source », à relire).
- Pannes du F-15 (T.O. 1F-15A-1 non public en entier) : efficacité des gouvernes sans hydraulique.
- R44 : comportement du régulateur en panne, patinage de l'embrayage (POH R44 II section 3, à relire).
