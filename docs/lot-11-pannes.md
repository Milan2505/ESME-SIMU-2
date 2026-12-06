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

Prises à l'étape « sources des pannes » (06/12/2026, détail et pages dans `docs/lot-11-sources.md`) :

- Tension du réseau du 172P : le POH (p. 7-24) donne un réseau de 28 V, le code affiche 14,1 V / ~12 V
  (`Systems.volts`). Le voltmètre et les seuils de la panne d'alternateur passent à 28 V (batterie de 24 V) à l'étape
  de l'alternateur ; le seuil du voyant LOW VOLTAGE, que le POH ne chiffre pas, est marqué non relu.
- Voyants de dépression (`vacL`, `vacR`) et de pression d'huile (`oilPress`) : le POH 172P de 1981 lu ne décrit qu'une
  jauge de dépression et un manomètre d'huile, pas de voyants (p. 7-34, 7-36 ; IFH p. 11-7 : beaucoup d'avions légers
  n'ont pas d'alarme de dépression). Ils restent (panneau d'annonciateurs du tableau du jeu, déjà là) ; la panne se lit
  d'abord sur la jauge et le manomètre, comme dans l'avion.
- Panne de dépression : gyroscopes qui ralentissent et dérivent peu à peu (IFH p. 11-7, PHAK p. 8-21), au lieu d'être
  figés d'un coup comme aujourd'hui (`Cockpit.js`).
- Magnéto en panne avec la clé sur cette magnéto : plus d'allumage, le moteur s'arrête (conséquence du circuit) ; sur
  BOTH, il tourne sur l'autre (chute de régime de l'essai, dans la plage du POH : 125 tr/min au plus).
- Panne partielle : paliers de puissance choisis par le lot (aucune source ne chiffre une perte partielle).
- Givrage forcé : la zone la plus sévère de `CarbIcing.js`, quelle que soit la météo ; mêmes remèdes.
- Instrument bloqué : aiguille figée à sa dernière valeur.
- Panne de batterie (non décrite par le POH 172P) : batterie à zéro, plus de recharge ; le réseau reste alimenté tant que
  l'alternateur débite, plus de démarrage possible.
- F-15 : pas de procédure ni de seuil relus (T.O. 1F-15A-1 non public) ; perte d'hydraulique : entrées d'air en position
  haute de secours et commande dégradée (NASA TM-4590, TM-4320) ; architecture PC-1 / PC-2 / UTILITY d'après une source
  secondaire, marquée non relue.

## Non relu

Valeurs à marquer « non relu » dans le code tant que leur source primaire n'est pas relue (liste tenue au fil du lot ;
détail par panne : `docs/lot-11-sources.md`, « non relu » de chaque section). Valeurs du POH 172P lues par l'OCR de
ManualsLib : à écrire « OCR ManualsLib, scan non relu » dans le code, comme `CarbIcing.js`.

- `BATTERY_LIFE = 1800` s (Systems.js l. 25) et charges électriques de `Systems.update` : autonomie de la batterie après
  une panne d'alternateur. Intensité de l'alternateur et capacité de la batterie du 172P absentes du texte lu ; ordre de
  grandeur seulement : 45 min ou quelques minutes (IFH p. 11-6), 10 à 15 min sous 40 A pour 25 Ah (AFH p. 18-13).
- Seuil du voyant LOW VOLTAGE du 172P (« below normal », POH p. 7-27, sans chiffre).
- Temps de ralentissement des gyroscopes et vitesse de leur dérive après une panne de dépression (IFH p. 11-7 et PHAK
  p. 8-21 décrivent sans chiffrer) ; décroissance de la jauge de dépression.
- Délai avant arrêt du moteur après une perte de pression d'huile, montée de la température d'huile.
- Rythme et amplitude des ratés (magnéto, panne partielle) ; paliers de la panne partielle.
- Moments de roulis et de lacet d'un seul volet sorti (à tirer de `data/C172pAero.js` par demi-aile si possible).
- Correction de l'altimètre sur prise statique de secours (pas de table trouvée dans le POH 172P lu) ; table de
  l'anémomètre sur prise de secours (POH fig. 5-1 feuille 2, p. 5-9) lue par l'OCR : correspondance colonnes et
  conditions à relire sur scan.
- Température d'huile du 172P : bas de l'arc vert lu « 1000 » par l'OCR (100 °F probable, POH fig. 2-3).
- F-15 : tout (procédures, voyants, rallumage en vol, efficacité des gouvernes sans hydraulique, pressions) ;
  architecture PC-1 / PC-2 / UTILITY d'après R. S. Andrews (McDonnell), reproduit par f15sim.com.
- R44 : forme de la panne du régulateur ; durée de tension des courroies (code : 20 s ; le POH dit seulement « pales
  qui tournent dans les 5 s ») et patinage ; seuil de décrochage du rotor (80 % + 1 % par 1 000 ft : copie tierce).

## Reprise (arrêt du PC, 06/12/2026 14 h 35)

Étude faite (carte, sources) ; workflow arrêté pendant le plan. Reprendre au plan (sections Décisions, Non relu, État),
puis réalisation : noyau + pannes C172, F-15/R44, fenêtre Pannes/tablette/carnet/rejeu/e2e, leçon Pannes/manuel/feuille
de route ; vérification ; check:full, rebase sur origin/main, version.sh, npm run fusion.
